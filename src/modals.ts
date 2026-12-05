import { App, Modal, Notice, SuggestModal, TFile } from 'obsidian';
import { builtinTemplates } from './templates';
import type VaultBoardsPlugin from './main';

export type TemplateChoice =
	| { kind: 'builtin'; id: string; name: string }
	| { kind: 'file'; path: string; name: string };

export class CreateBoardModal extends Modal {
	private picked: TemplateChoice;

	constructor(app: App, private readonly plugin: VaultBoardsPlugin) {
		super(app);
		this.picked = { kind: 'builtin', id: 'blank', name: 'Blank board' };
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass('vault-boards-modal');
		contentEl.createEl('h2', { text: 'New board' });
		const name = contentEl.createEl('input', { type: 'text', cls: 'vault-boards-field' });
		name.placeholder = 'Board name';
		name.autocomplete = 'off';

		const choices: TemplateChoice[] = [
			...builtinTemplates().map((pack): TemplateChoice => ({ kind: 'builtin', id: pack.id, name: pack.name })),
			...this.plugin.listUserTemplates().map((template): TemplateChoice => ({
				kind: 'file',
				path: template.path,
				name: template.name,
			})),
		];
		const list = contentEl.createDiv({ cls: 'vault-boards-choices' });
		for (const choice of choices) {
			const button = list.createEl('button', { cls: 'vault-boards-choice' });
			button.type = 'button';
			button.createDiv({ cls: 'vault-boards-suggestion-title', text: choice.name });
			const pack = choice.kind === 'builtin' ? builtinTemplates().find((item) => item.id === choice.id) : undefined;
			button.createDiv({
				cls: 'vault-boards-suggestion-path',
				text: pack?.description ?? (choice.kind === 'file' ? choice.path : ''),
			});
			if (choice.kind === 'builtin' && choice.id === 'blank') button.addClass('is-selected');
			button.addEventListener('click', () => {
				this.picked = choice;
				for (const node of Array.from(list.children)) {
					if (node instanceof HTMLElement) node.removeClass('is-selected');
				}
				button.addClass('is-selected');
				if (!name.value.trim()) name.placeholder = choice.name;
			});
		}

		const create = contentEl.createEl('button', { text: 'Create board', cls: 'vault-boards-wide-btn' });
		create.type = 'button';
		const run = () => {
			void this.create(name.value);
		};
		create.addEventListener('click', run);
		name.addEventListener('keydown', (event) => {
			if (event.key !== 'Enter') return;
			event.preventDefault();
			run();
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private async create(rawName: string): Promise<void> {
		const name = rawName.trim() || this.picked.name;
		try {
			const file = await this.plugin.createFromChoice(name, this.picked);
			this.close();
			await this.app.workspace.getLeaf(true).openFile(file);
		} catch (error) {
			new Notice(error instanceof Error ? error.message : 'Could not create the board');
		}
	}
}

export class FilePickModal extends SuggestModal<TFile> {
	constructor(
		app: App,
		private readonly files: TFile[],
		placeholder: string,
		private readonly onPick: (file: TFile) => void,
	) {
		super(app);
		this.setPlaceholder(placeholder);
		this.emptyStateText = files.length === 0 ? 'Nothing in the vault matches this list' : 'No matches';
		this.limit = 50;
	}

	onOpen(): void {
		super.onOpen();
		this.modalEl.addClass('vault-boards-modal');
		this.inputEl.style.fontSize = '16px';
	}

	getSuggestions(query: string): TFile[] {
		const needle = query.trim().toLowerCase();
		return this.files.filter((file) => !needle || file.path.toLowerCase().includes(needle));
	}

	renderSuggestion(file: TFile, el: HTMLElement): void {
		el.addClass('vault-boards-suggestion');
		el.createDiv({ cls: 'vault-boards-suggestion-title', text: file.basename });
		el.createDiv({ cls: 'vault-boards-suggestion-path', text: file.path });
	}

	onChooseSuggestion(file: TFile): void {
		this.onPick(file);
		this.close();
	}
}
