import { Notice, Plugin, TFile, normalizePath } from 'obsidian';
import { BOARD_EXTENSION, type BoardFile, parseBoard, randomIdGenerator, serializeBoard } from './model';
import { isDirectChild, parentPath, resolveBoardLink, uniqueBoardPath } from './paths';
import { getBuiltinTemplate, materializeTemplate, planBoardCopy, type PlannedFile } from './templates';
import { DEFAULT_SETTINGS, VaultBoardsSettingTab, type VaultBoardsSettings } from './settings';
import { ensureFolder } from './vault';
import { BoardView, VIEW_TYPE_BOARD } from './view';
import { CreateBoardModal, FilePickModal, type TemplateChoice } from './modals';
import { emptyNav, type BoardsHost, type NavState } from './host';
import { BOARD_COMMANDS } from './hotkeys';

export default class VaultBoardsPlugin extends Plugin implements BoardsHost {
	settings: VaultBoardsSettings = { ...DEFAULT_SETTINGS };
	private navigation = new Map<string, NavState>();

	async onload(): Promise<void> {
		await this.loadSettings();
		this.registerView(VIEW_TYPE_BOARD, (leaf) => new BoardView(leaf, this));
		this.registerExtensions([BOARD_EXTENSION], VIEW_TYPE_BOARD);

		this.addRibbonIcon('columns', 'New board', () => {
			this.openCreateModal();
		});
		this.registerBoardCommands();
		this.addSettingTab(new VaultBoardsSettingTab(this.app, this));
	}

	onunload(): void {}

	private registerBoardCommands(): void {
		for (const command of BOARD_COMMANDS) {
			this.addCommand({
				id: command.id,
				name: command.name,
				checkCallback: (checking) => {
					if (command.scope === 'global') {
						if (!checking) this.runGlobalCommand(command.id);
						return true;
					}
					const view = this.app.workspace.getActiveViewOfType(BoardView);
					if (!view || !view.commandEnabled(command.scope)) return false;
					if (!checking) view.runCommand(command.id);
					return true;
				},
			});
		}
	}

	private runGlobalCommand(id: string): void {
		if (id === 'new-board') this.openCreateModal();
		else if (id === 'open-board') this.openBoardPicker();
	}

	async loadSettings(): Promise<void> {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData()) as VaultBoardsSettings;
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	getNav(leafId: string): NavState {
		return this.navigation.get(leafId) ?? emptyNav();
	}

	setNav(leafId: string, nav: NavState): void {
		this.navigation.set(leafId, nav);
	}

	openCreateModal(): void {
		new CreateBoardModal(this.app, this).open();
	}

	listUserTemplates(): { path: string; name: string }[] {
		const folder = normalizePath(this.settings.templatesFolder || DEFAULT_SETTINGS.templatesFolder);
		return this.app.vault.getFiles()
			.filter((file) => file.extension === BOARD_EXTENSION && isDirectChild(folder, file.path))
			.sort((a, b) => a.basename.localeCompare(b.basename))
			.map((file) => ({ path: file.path, name: file.basename }));
	}

	async createFromChoice(title: string, choice: TemplateChoice): Promise<TFile> {
		const folder = normalizePath(this.settings.boardsFolder || DEFAULT_SETTINGS.boardsFolder);
		await ensureFolder(this.app, folder);
		const taken = new Set(this.app.vault.getFiles().map((file) => file.path));
		const name = title.trim() || choice.name;
		const destPath = uniqueBoardPath(folder, name, taken);
		taken.add(destPath);
		const planned = choice.kind === 'builtin'
			? this.plannedBuiltin(choice.id, destPath, name, taken)
			: await this.plannedFromFile(choice.path, destPath, name, taken);
		await this.writePlanned(planned);
		const created = this.app.vault.getAbstractFileByPath(normalizePath(destPath));
		if (!(created instanceof TFile)) throw new Error('The board file was not created.');
		return created;
	}

	async saveBoardAsTemplate(board: BoardFile, sourcePath: string, name: string): Promise<void> {
		const folder = normalizePath(this.settings.templatesFolder || DEFAULT_SETTINGS.templatesFolder);
		await ensureFolder(this.app, folder);
		const taken = new Set(this.app.vault.getFiles().map((file) => file.path));
		const destPath = uniqueBoardPath(folder, name, taken);
		taken.add(destPath);
		const nested = new Map<string, BoardFile>();
		await this.collectNested(sourcePath, board, nested, new Set([sourcePath]));
		const planned = planBoardCopy({
			board,
			nested,
			sourcePath,
			destPath,
			ids: randomIdGenerator(),
			title: name,
			taken,
		});
		await this.writePlanned(planned);
		new Notice(`Saved template "${name}".`);
	}

	private plannedBuiltin(id: string, destPath: string, title: string, taken: Set<string>): PlannedFile[] {
		const pack = getBuiltinTemplate(id);
		if (!pack) throw new Error('That template is not available.');
		return materializeTemplate(pack, destPath, title, randomIdGenerator(), taken);
	}

	private async plannedFromFile(sourcePath: string, destPath: string, title: string, taken: Set<string>): Promise<PlannedFile[]> {
		const file = this.app.vault.getAbstractFileByPath(normalizePath(sourcePath));
		if (!(file instanceof TFile)) throw new Error('That template is no longer in the vault.');
		const parsed = parseBoard(await this.app.vault.read(file), file.basename);
		if (parsed.error) throw new Error('That template is not valid JSON.');
		const nested = new Map<string, BoardFile>();
		await this.collectNested(file.path, parsed.board, nested, new Set([file.path]));
		return planBoardCopy({
			board: parsed.board,
			nested,
			sourcePath: file.path,
			destPath,
			ids: randomIdGenerator(),
			title,
			taken,
		});
	}

	private async collectNested(
		sourcePath: string,
		board: BoardFile,
		into: Map<string, BoardFile>,
		chain: Set<string>,
		depth = 0,
	): Promise<void> {
		if (depth > 8) return;
		for (const card of board.cards) {
			if (card.type !== 'board' || !card.boardPath) continue;
			const resolved = resolveBoardLink(sourcePath, card.boardPath);
			if (!resolved || resolved.startsWith('nested://') || chain.has(resolved) || into.has(resolved)) continue;
			const file = this.app.vault.getAbstractFileByPath(normalizePath(resolved));
			if (!(file instanceof TFile)) continue;
			const parsed = parseBoard(await this.app.vault.read(file), file.basename);
			if (parsed.error) continue;
			into.set(resolved, parsed.board);
			const next = new Set(chain);
			next.add(resolved);
			await this.collectNested(resolved, parsed.board, into, next, depth + 1);
		}
	}

	private async writePlanned(planned: PlannedFile[]): Promise<void> {
		for (const plannedFile of planned) {
			const path = normalizePath(plannedFile.path);
			if (await this.app.vault.adapter.exists(path)) throw new Error(`${path} already exists.`);
		}
		for (const plannedFile of planned) {
			const path = normalizePath(plannedFile.path);
			const folder = parentPath(path);
			if (folder) await ensureFolder(this.app, folder);
			await this.app.vault.create(path, serializeBoard(plannedFile.board));
		}
	}

	private openBoardPicker(): void {
		const files = this.app.vault.getFiles()
			.filter((file) => file.extension === BOARD_EXTENSION)
			.sort((a, b) => a.path.localeCompare(b.path));
		if (files.length === 0) {
			new Notice('There are no .board files in the vault yet.');
			return;
		}
		new FilePickModal(this.app, files, 'Search boards', (file) => {
			void this.app.workspace.getLeaf(true).openFile(file);
		}).open();
	}
}
