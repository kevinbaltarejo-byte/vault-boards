import { Notice, TextFileView, TFile, WorkspaceLeaf, normalizePath } from 'obsidian';
import { type BoardsHost } from './host';
import { commandIsAvailable, type BoardCommandScope } from './hotkeys';
import {
	CARD_COLORS,
	CARD_DEFAULTS,
	type Card,
	type CardType,
	type Rect,
	addArrow,
	addCard,
	addTodoItem,
	createCard,
	createEmptyBoard,
	createRandomId,
	disconnectCard,
	duplicateCard,
	getCard,
	layoutBoard,
	parseBoard,
	placeCard,
	prefersLightText,
	randomIdGenerator,
	removeArrow,
	removeCard,
	removeTodoItem,
	serializeBoard,
	toggleTodoItem,
	updateCard,
	updateTodoItem,
	arrowEndpoints,
	findColumnAt,
} from './model';
import { fileBaseName, baseName, joinPath, jumpToCrumb, parentPath, pushCrumb, relativeBoardLink, resolveBoardLink, safeImageUrl, uniqueBoardPath } from './paths';
import {
	LONG_PRESS_MS,
	type Gesture,
	type GestureResult,
	fitViewport,
	gestureDown,
	gestureLongPress,
	gestureMove,
	gestureUp,
	idleGesture,
	screenToBoard,
	zoomAt,
} from './touch';
import { ensureFolder } from './vault';
import { FilePickModal } from './modals';

export const VIEW_TYPE_BOARD = 'vault-boards-view';

const SVG_NS = 'http://www.w3.org/2000/svg';
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif']);

/**
 * Phone board surface. One finger drags a card or pans empty space.
 * Two fingers pinch-zoom and pan. A long-press, or the card menu button, opens actions.
 */
export class BoardView extends TextFileView {
	private readonly plugin: BoardsHost;
	private board: ReturnType<typeof createEmptyBoard> | null = null;
	private pristine = true;
	private brokenRaw: string | null = null;
	private loadingPath: string | null = null;
	private gesture: Gesture = idleGesture({ x: 0, y: 0, zoom: 1 });
	private lift: { id: string; x: number; y: number } | null = null;
	private viewportMoved = false;
	private connectFrom: string | null = null;
	private selectedId: string | null = null;
	private pressTimer: number | null = null;
	private readonly markerId = `vb-${createRandomId()}`;
	private readonly unbind: Array<() => void> = [];
	private root: HTMLElement | null = null;
	private toolbarEl: HTMLElement | null = null;
	private viewportEl: HTMLElement | null = null;
	private worldEl: HTMLElement | null = null;
	private cardsEl: HTMLElement | null = null;
	private arrowHitsEl: HTMLElement | null = null;
	private arrowsEl: SVGSVGElement | null = null;
	private emptyEl: HTMLElement | null = null;
	private bannerEl: HTMLElement | null = null;
	private sheetEl: HTMLElement | null = null;
	private readonly cardEls = new Map<string, HTMLElement>();

	constructor(leaf: WorkspaceLeaf, plugin: BoardsHost) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType(): string {
		return VIEW_TYPE_BOARD;
	}

	getDisplayText(): string {
		return this.board?.title || this.file?.basename || 'Board';
	}

	getIcon(): string {
		return 'columns';
	}

	getViewData(): string {
		if (this.pristine || !this.board) return this.data ?? '';
		if (this.brokenRaw) return this.brokenRaw;
		return serializeBoard(this.board);
	}

	setViewData(data: string, clear: boolean): void {
		if (clear) this.clear();
		this.data = data;
		const parsed = parseBoard(data, this.file?.basename ?? 'Board');
		this.pristine = true;
		this.brokenRaw = parsed.error && data.trim() ? data : null;
		this.board = parsed.board;
		this.lift = null;
		this.connectFrom = null;
		this.selectedId = null;
		this.viewportMoved = false;
		this.gesture = idleGesture(parsed.board.viewport);
		this.noteNavigation();
		this.render();
		if (parsed.error && data.trim()) {
			new Notice('This board file is not valid JSON, so it will not be overwritten until you start over.');
		}
	}

	clear(): void {
		this.clearPressTimer();
		this.closeSheet();
		this.clearBanner();
		this.board = null;
		this.lift = null;
		this.connectFrom = null;
		this.selectedId = null;
		this.cardEls.clear();
		this.clearBindings();
		this.contentEl.empty();
		this.root = null;
		this.toolbarEl = null;
		this.viewportEl = null;
		this.worldEl = null;
		this.cardsEl = null;
		this.arrowHitsEl = null;
		this.arrowsEl = null;
		this.emptyEl = null;
	}

	override async onLoadFile(file: TFile): Promise<void> {
		this.loadingPath = file.path;
		try {
			await super.onLoadFile(file);
		} finally {
			this.loadingPath = null;
		}
	}

	override async onClose(): Promise<void> {
		this.clearPressTimer();
		try {
			await this.flush();
		} catch (error) {
			console.error('Vault Boards could not save before closing', error);
		}
		await super.onClose();
	}

	commandEnabled(scope: BoardCommandScope): boolean {
		return commandIsAvailable(scope, {
			editable: this.canEdit(),
			viewport: this.canUseViewport(),
			selected: this.hasSelection(),
			canGoBack: this.canGoBack(),
			typing: this.typingInBoard(),
		});
	}

	runCommand(id: string): void {
		switch (id) {
			case 'add-text-card':
				void this.addCard('text');
				return;
			case 'add-todo':
				void this.addCard('todo');
				return;
			case 'add-vault-note':
				void this.addCard('note');
				return;
			case 'add-color-swatch':
				void this.addCard('color');
				return;
			case 'add-image':
				void this.addCard('image');
				return;
			case 'add-nested-board':
				void this.addCard('board');
				return;
			case 'add-column':
				void this.addCard('column');
				return;
			case 'connect-selected':
				this.beginConnect();
				return;
			case 'delete-selected':
				this.deleteSelected();
				return;
			case 'duplicate-selected':
				this.duplicateSelected();
				return;
			case 'zoom-in':
				this.zoomBy(1.2);
				return;
			case 'zoom-out':
				this.zoomBy(1 / 1.2);
				return;
			case 'fit-board':
				this.fit();
				return;
			case 'back-to-parent':
				this.goBack();
				return;
			case 'save-board-as-template':
				this.promptSaveTemplate();
				return;
			default:
				return;
		}
	}

	promptSaveTemplate(): void {
		if (!this.file || !this.board) {
			new Notice('Open a board first.');
			return;
		}
		if (this.brokenRaw) {
			new Notice('This board file is not valid JSON.');
			return;
		}
		const current = this.board.title;
		this.openSheet('Save as template', (body, close) => {
			const input = this.field(body, 'Template name', current);
			this.wideButton(body, 'Save template', () => {
				const path = this.file?.path;
				const board = this.board;
				if (!path || !board) return;
				const name = input.value.trim() || board.title || 'Template';
				close();
				void this.plugin.saveBoardAsTemplate(board, path, name).catch((error: unknown) => {
					new Notice(error instanceof Error ? error.message : 'Could not save the template');
				});
			});
		});
	}

	private render(): void {
		this.ensureShell();
		if (!this.root || !this.toolbarEl || !this.cardsEl || !this.board) return;
		this.toolbarEl.empty();
		this.clearBanner();
		this.renderToolbar();
		if (this.brokenRaw) this.renderBrokenBanner();
		else if (this.connectFrom) this.renderConnectBanner();
		this.cardsEl.empty();
		this.cardEls.clear();
		const columns = this.board.cards.filter((card) => card.type === 'column');
		const rest = this.board.cards.filter((card) => card.type !== 'column');
		for (const card of [...columns, ...rest]) this.renderCard(card);
		this.paint();
	}

	private ensureShell(): void {
		if (this.root?.isConnected) return;
		this.clearBindings();
		this.contentEl.empty();
		this.contentEl.style.padding = '0';
		this.contentEl.style.overflow = 'hidden';
		this.root = this.contentEl.createDiv({ cls: 'vault-boards' });
		this.toolbarEl = this.root.createDiv({ cls: 'vault-boards-toolbar' });
		this.viewportEl = this.root.createDiv({ cls: 'vault-boards-viewport' });
		this.emptyEl = this.viewportEl.createDiv({ cls: 'vault-boards-empty' });
		this.emptyEl.createDiv({ text: 'This board is empty.' });
		this.emptyEl.createDiv({ text: 'Tap Add to put a card here.' });
		this.worldEl = this.viewportEl.createDiv({ cls: 'vault-boards-world' });
		const svg = this.containerEl.ownerDocument.createElementNS(SVG_NS, 'svg');
		svg.setAttribute('class', 'vault-boards-arrows');
		svg.setAttribute('width', '8000');
		svg.setAttribute('height', '8000');
		this.worldEl.appendChild(svg);
		this.arrowsEl = svg;
		this.cardsEl = this.worldEl.createDiv({ cls: 'vault-boards-cards' });
		this.arrowHitsEl = this.worldEl.createDiv({ cls: 'vault-boards-arrow-hits' });
		this.bindPointers();
	}

	private bindPointers(): void {
		const el = this.viewportEl;
		if (!el) return;
		const listen = <K extends keyof HTMLElementEventMap>(type: K, handler: (event: HTMLElementEventMap[K]) => void) => {
			const listener = handler as EventListener;
			el.addEventListener(type, listener, { passive: false });
			this.unbind.push(() => el.removeEventListener(type, listener));
		};
		listen('pointerdown', (event) => this.onPointerDown(event));
		listen('pointermove', (event) => this.onPointerMove(event));
		listen('pointerup', (event) => this.onPointerUp(event));
		listen('pointercancel', (event) => this.onPointerUp(event));
		listen('wheel', (event) => this.onWheel(event));
		listen('contextmenu', (event) => event.preventDefault());
		listen('dragstart', (event) => event.preventDefault());
	}

	private renderToolbar(): void {
		const toolbar = this.toolbarEl;
		if (!toolbar || !this.board) return;
		const nav = this.plugin.getNav(this.leafKey());
		const top = toolbar.createDiv({ cls: 'vault-boards-toolbar-row' });
		if (nav.stack.length > 0) {
			this.chip(top, 'Back', () => {
				void this.goTo(nav.stack.length - 1);
			});
		}
		const crumbs = top.createDiv({ cls: 'vault-boards-crumbs' });
		nav.stack.forEach((crumb, index) => {
			this.chip(crumbs, crumb.title || 'Board', () => {
				void this.goTo(index);
			});
			crumbs.createSpan({ cls: 'vault-boards-crumb-sep', text: '/' });
		});
		const current = crumbs.createSpan({
			cls: 'vault-boards-crumb is-current',
			text: this.board.title || 'Untitled board',
		});
		current.dataset.currentTitle = 'true';

		const controls = toolbar.createDiv({ cls: 'vault-boards-toolbar-row' });
		this.chip(controls, 'Add', () => this.openAddMenu());
		this.chip(controls, '−', () => this.zoomBy(1 / 1.2));
		const zoom = controls.createSpan({ cls: 'vault-boards-zoom', text: '100%' });
		zoom.dataset.zoom = 'true';
		this.chip(controls, '+', () => this.zoomBy(1.2));
		this.chip(controls, 'Fit', () => this.fit());
		this.chip(controls, 'More', () => this.openBoardMenu());
	}

	private renderCard(card: Card): void {
		const parent = this.cardsEl;
		if (!parent) return;
		const el = parent.createDiv({ cls: `vault-boards-card vault-boards-card-${card.type}` });
		el.dataset.cardId = card.id;
		if (card.color) el.style.background = card.color;
		if (prefersLightText(card.color)) el.addClass('is-ink');
		const header = el.createDiv({ cls: 'vault-boards-card-header' });
		header.createDiv({ cls: 'vault-boards-grip', text: '⠿', attr: { 'aria-hidden': 'true' } });
		const title = header.createEl('input', { type: 'text', cls: 'vault-boards-title' });
		title.value = card.title;
		title.setAttr('aria-label', 'Card title');
		this.keepTyping(title);
		title.addEventListener('input', () => {
			if (!this.board) return;
			this.board = updateCard(this.board, card.id, { title: title.value });
			this.touch(false, false);
		});
		const menu = header.createEl('button', { text: 'Menu', cls: 'vault-boards-icon-btn' });
		menu.type = 'button';
		menu.setAttr('aria-label', 'Card menu');
		this.hold(menu, () => this.openCardMenu(card.id));
		const body = el.createDiv({ cls: 'vault-boards-card-body' });
		this.renderCardBody(body, card);
		this.cardEls.set(card.id, el);
	}

	private renderCardBody(body: HTMLElement, card: Card): void {
		switch (card.type) {
			case 'text': {
				const area = body.createEl('textarea', { cls: 'vault-boards-body' });
				area.value = card.body ?? '';
				area.placeholder = 'Write…';
				this.keepTyping(area);
				area.addEventListener('input', () => {
					if (!this.board) return;
					this.board = updateCard(this.board, card.id, { body: area.value });
					this.touch(false, false);
				});
				return;
			}
			case 'todo': {
				for (const item of card.items ?? []) {
					const row = body.createDiv({ cls: 'vault-boards-todo-row' });
					const box = row.createEl('input', { type: 'checkbox', cls: 'vault-boards-check' });
					box.checked = item.done;
					box.setAttr('aria-label', item.text || 'To-do item');
					this.keepTyping(box);
					box.addEventListener('change', () => {
						if (!this.board) return;
						this.board = toggleTodoItem(this.board, card.id, item.id);
						this.touch(false, false);
					});
					const text = row.createEl('input', { type: 'text', cls: 'vault-boards-item-text' });
					text.value = item.text;
					text.placeholder = 'Item';
					this.keepTyping(text);
					text.addEventListener('input', () => {
						if (!this.board) return;
						this.board = updateTodoItem(this.board, card.id, item.id, { text: text.value });
						this.touch(false, false);
					});
					const remove = row.createEl('button', { text: '×', cls: 'vault-boards-icon-btn' });
					remove.type = 'button';
					remove.setAttr('aria-label', 'Remove item');
					this.hold(remove, () => {
						if (!this.board) return;
						this.board = removeTodoItem(this.board, card.id, item.id);
						this.touch(true, true);
					});
				}
				this.wideButton(body, 'Add item', () => {
					if (!this.board) return;
					const before = new Set(getCard(this.board, card.id)?.items?.map((item) => item.id) ?? []);
					this.board = addTodoItem(this.board, card.id, randomIdGenerator(), '');
					const added = getCard(this.board, card.id)?.items?.find((item) => !before.has(item.id));
					this.touch(true, true);
					if (!added) return;
					const inputs = this.cardsEl?.querySelectorAll(
						`[data-card-id="${cssEscape(card.id)}"] input.vault-boards-item-text`,
					);
					const input = inputs?.item(inputs.length - 1);
					if (input instanceof HTMLInputElement) input.focus();
				});
				return;
			}
			case 'note': {
				this.wideButton(body, card.notePath ? 'Open note' : 'Choose note', () => {
					const current = this.currentCard(card.id);
					if (!current) return;
					if (current.notePath) void this.openNote(current.notePath);
					else this.pickNote(current.id);
				});
				if (card.notePath) body.createDiv({ cls: 'vault-boards-path', text: card.notePath });
				return;
			}
			case 'board': {
				this.wideButton(body, 'Open board', () => {
					const current = this.currentCard(card.id);
					if (current) void this.openNested(current);
				});
				if (card.boardPath) body.createDiv({ cls: 'vault-boards-path', text: card.boardPath });
				return;
			}
			case 'image': {
				const src = this.imageSource(card);
				if (src) {
					const image = body.createEl('img', { cls: 'vault-boards-image' });
					image.src = src;
					image.alt = card.title || 'Board image';
					image.draggable = false;
				} else {
					body.createDiv({ cls: 'vault-boards-image-empty', text: 'Add an image from the vault, or a link.' });
				}
				const row = body.createDiv({ cls: 'vault-boards-action-row' });
				this.wideButton(row, 'Vault', () => this.pickImage(card.id));
				this.wideButton(row, 'Link', () => this.editImageLink(card.id));
				return;
			}
			case 'color':
				body.createDiv({ cls: 'vault-boards-hex', text: card.color ?? '' });
				return;
			case 'column':
				if ((card.childIds ?? []).length === 0) {
					body.createDiv({ cls: 'vault-boards-column-hint', text: 'Drop cards here' });
				}
				return;
		}
	}

	private paint(): void {
		if (!this.board || !this.worldEl || !this.viewportEl) return;
		const { x, y, zoom } = this.board.viewport;
		this.worldEl.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
		this.viewportEl.style.backgroundPosition = `${x}px ${y}px`;
		this.viewportEl.style.backgroundSize = `${22 * zoom}px ${22 * zoom}px`;
		const rects = layoutBoard(this.board, this.lift ?? undefined);
		const hover = this.hoverColumn();
		const lifted = this.lift ? getCard(this.board, this.lift.id) : undefined;
		const liftedChildren = lifted?.type === 'column' ? new Set(lifted.childIds ?? []) : null;
		for (const [id, el] of this.cardEls) {
			const rect = rects.get(id);
			if (!rect) continue;
			el.style.left = `${rect.x}px`;
			el.style.top = `${rect.y}px`;
			el.style.width = `${rect.width}px`;
			el.style.height = `${rect.height}px`;
			el.classList.toggle('is-lifted', this.lift?.id === id || liftedChildren?.has(id) === true);
			el.classList.toggle('is-drop', hover === id);
			el.classList.toggle('is-connect', this.connectFrom === id);
			el.classList.toggle('is-selected', this.selectedId === id);
			if (this.selectedId === id) el.setAttr('aria-selected', 'true');
			else el.removeAttribute('aria-selected');
		}
		this.paintArrows(rects);
		if (this.emptyEl) this.emptyEl.style.display = this.board.cards.length === 0 ? 'flex' : 'none';
		const zoomLabel = this.root?.querySelector('[data-zoom]');
		if (zoomLabel) zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
	}

	private paintArrows(rects: Map<string, Rect>): void {
		const svg = this.arrowsEl;
		const hits = this.arrowHitsEl;
		if (!svg || !hits || !this.board) return;
		while (svg.firstChild) svg.removeChild(svg.firstChild);
		hits.empty();
		const doc = svg.ownerDocument;
		if (!doc) return;
		const defs = doc.createElementNS(SVG_NS, 'defs');
		const marker = doc.createElementNS(SVG_NS, 'marker');
		marker.setAttribute('id', this.markerId);
		marker.setAttribute('markerWidth', '12');
		marker.setAttribute('markerHeight', '12');
		marker.setAttribute('refX', '10');
		marker.setAttribute('refY', '6');
		marker.setAttribute('orient', 'auto');
		const head = doc.createElementNS(SVG_NS, 'path');
		head.setAttribute('d', 'M0,0 L12,6 L0,12 Z');
		head.setAttribute('fill', '#5c5346');
		marker.appendChild(head);
		defs.appendChild(marker);
		svg.appendChild(defs);
		for (const arrow of this.board.arrows) {
			const from = rects.get(arrow.from);
			const to = rects.get(arrow.to);
			if (!from || !to) continue;
			const ends = arrowEndpoints(from, to);
			const line = doc.createElementNS(SVG_NS, 'line');
			line.setAttribute('x1', String(ends.x1));
			line.setAttribute('y1', String(ends.y1));
			line.setAttribute('x2', String(ends.x2));
			line.setAttribute('y2', String(ends.y2));
			line.setAttribute('stroke', '#5c5346');
			line.setAttribute('stroke-width', '3');
			line.setAttribute('marker-end', `url(#${this.markerId})`);
			svg.appendChild(line);
			const midX = (ends.x1 + ends.x2) / 2;
			const midY = (ends.y1 + ends.y2) / 2;
			if (arrow.label) {
				const label = doc.createElementNS(SVG_NS, 'text');
				label.setAttribute('x', String(midX));
				label.setAttribute('y', String(midY - 16));
				label.setAttribute('text-anchor', 'middle');
				label.textContent = arrow.label;
				svg.appendChild(label);
			}
			const button = hits.createEl('button', { text: '×', cls: 'vault-boards-arrow-hit' });
			button.type = 'button';
			button.setAttr('aria-label', 'Remove connection');
			button.style.left = `${midX}px`;
			button.style.top = `${midY}px`;
			const arrowId = arrow.id;
			this.hold(button, () => {
				if (!this.board) return;
				this.board = removeArrow(this.board, arrowId);
				this.touch(true, true);
			});
		}
	}

	private onPointerDown(event: PointerEvent): void {
		if (!this.board || !this.viewportEl) return;
		if (event.pointerType === 'mouse' && event.button !== 0) return;
		const hit = this.hitFromEvent(event);
		if (hit.cardId) this.selectedId = hit.cardId;
		else if (!hit.interactive) this.selectedId = null;
		const point = this.localPoint(event);
		const origin = hit.cardId ? this.cardOrigin(hit.cardId) : undefined;
		const result = gestureDown(this.gesture, { id: event.pointerId, ...point }, hit, this.board.viewport, origin);
		this.applyMove(result);
		if (result.gesture.mode === 'pending-card') this.armLongPress();
		else this.clearPressTimer();
		if (!hit.interactive) {
			event.preventDefault();
			try {
				this.viewportEl.setPointerCapture(event.pointerId);
			} catch {
				// A finger can lift before capture completes.
			}
		}
	}

	private onPointerMove(event: PointerEvent): void {
		if (!this.board) return;
		const point = this.localPoint(event);
		const result = gestureMove(this.gesture, { id: event.pointerId, ...point }, this.board.viewport);
		if (result.gesture.mode !== 'pending-card') this.clearPressTimer();
		this.applyMove(result);
		if (result.gesture.mode === 'drag' || result.gesture.mode === 'pan' || result.gesture.mode === 'pinch') {
			event.preventDefault();
		}
	}

	private onPointerUp(event: PointerEvent): void {
		if (!this.board) return;
		const result = gestureUp(this.gesture, event.pointerId, this.board.viewport);
		this.clearPressTimer();
		this.gesture = result.gesture;
		let structural = false;
		if (result.droppedCardId && this.lift && this.lift.id === result.droppedCardId) {
			this.board = placeCard(this.board, this.lift.id, this.lift.x, this.lift.y);
			this.lift = null;
			structural = true;
		}
		const shouldSave = structural || this.viewportMoved;
		this.viewportMoved = false;
		if (shouldSave) this.touch(structural, true);
		else this.paint();
		if (result.tapCardId) {
			const cardId = result.tapCardId;
			void this.flush().then(() => this.handleTap(cardId));
		}
	}

	private onWheel(event: WheelEvent): void {
		if (!this.board || !this.viewportEl || this.brokenRaw) return;
		event.preventDefault();
		const rect = this.viewportEl.getBoundingClientRect();
		const anchor = { x: event.clientX - rect.left, y: event.clientY - rect.top };
		const factor = event.deltaY > 0 ? 1 / 1.08 : 1.08;
		this.board = {
			...this.board,
			viewport: zoomAt(this.board.viewport, anchor, this.board.viewport.zoom * factor),
		};
		this.viewportMoved = true;
		this.paint();
		this.pristine = false;
		this.requestSave();
	}

	private applyMove(result: GestureResult): void {
		this.gesture = result.gesture;
		if (!this.board) return;
		if (result.restoreCard) this.lift = null;
		if ((result.gesture.mode === 'pan' || result.gesture.mode === 'pinch') && result.viewport) {
			const next = result.viewport;
			const current = this.board.viewport;
			if (next.x !== current.x || next.y !== current.y || next.zoom !== current.zoom) {
				this.board = { ...this.board, viewport: next };
				this.viewportMoved = true;
			}
		}
		if (result.card) this.lift = { id: result.card.id, x: result.card.x, y: result.card.y };
		if (result.longPressCardId) this.openCardMenu(result.longPressCardId);
		this.paint();
	}

	private handleTap(cardId: string): void {
		if (!this.board) return;
		if (this.connectFrom) {
			const from = this.connectFrom;
			this.connectFrom = null;
			this.clearBanner();
			if (from !== cardId) {
				this.board = addArrow(this.board, from, cardId, randomIdGenerator());
				this.touch(true, true);
			} else {
				this.render();
			}
			return;
		}
		const card = getCard(this.board, cardId);
		if (!card) return;
		if (card.type === 'board') void this.openNested(card);
		else if (card.type === 'note') {
			if (card.notePath) void this.openNote(card.notePath);
			else this.pickNote(card.id);
		}
	}

	private async openNested(card: Card): Promise<void> {
		const parent = this.file;
		if (!parent || !this.board) return;
		await this.flush();
		const link = card.boardPath?.trim();
		if (!link) {
			new Notice('This card has no linked board yet.');
			return;
		}
		const previous = this.plugin.getNav(this.leafKey());
		try {
			const target = normalizePath(resolveBoardLink(parent.path, link));
			const existing = this.app.vault.getAbstractFileByPath(target);
			let boardFile: TFile;
			if (existing instanceof TFile) {
				boardFile = existing;
			} else {
				const folder = parentPath(target);
				if (folder) await ensureFolder(this.app, folder);
				boardFile = await this.app.vault.create(target, serializeBoard(createEmptyBoard(card.title || 'Nested board')));
			}
			this.plugin.setNav(this.leafKey(), {
				stack: pushCrumb(previous.stack, { path: parent.path, title: this.board.title || parent.basename }),
				pendingPath: boardFile.path,
				loadedPath: previous.loadedPath,
			});
			try {
				await this.leaf.openFile(boardFile);
			} catch (error) {
				this.plugin.setNav(this.leafKey(), previous);
				throw error;
			}
		} catch (error) {
			new Notice(error instanceof Error ? error.message : 'Could not open that board');
		}
	}

	private async goTo(index: number): Promise<void> {
		const key = this.leafKey();
		const previous = this.plugin.getNav(key);
		const jumped = jumpToCrumb(previous.stack, index);
		if (!jumped.crumb) return;
		await this.flush();
		const file = this.app.vault.getAbstractFileByPath(jumped.crumb.path);
		if (!(file instanceof TFile)) {
			new Notice('That board is no longer in the vault.');
			return;
		}
		this.plugin.setNav(key, { stack: jumped.stack, pendingPath: file.path, loadedPath: previous.loadedPath });
		try {
			await this.leaf.openFile(file);
		} catch (error) {
			this.plugin.setNav(key, previous);
			new Notice(error instanceof Error ? error.message : 'Could not open that board');
		}
	}

	private async openNote(path: string): Promise<void> {
		const file = this.app.vault.getAbstractFileByPath(normalizePath(path));
		if (!(file instanceof TFile)) {
			new Notice('That note is not in the vault.');
			return;
		}
		await this.app.workspace.getLeaf(true).openFile(file);
	}

	private async addCard(type: CardType): Promise<void> {
		if (!this.board) return;
		if (this.brokenRaw) {
			new Notice('This board file is not valid JSON.');
			return;
		}
		const size = CARD_DEFAULTS[type];
		const rect = this.viewportEl?.getBoundingClientRect();
		const center = screenToBoard(
			{ x: (rect?.width ?? 360) / 2, y: (rect?.height ?? 520) / 2 },
			this.board.viewport,
		);
		const stagger = (this.board.cards.length % 6) * 18;
		const card = createCard(type, randomIdGenerator(), {
			x: center.x - size.width / 2 + stagger,
			y: center.y - size.height / 2 + stagger,
		});
		if (type === 'board' && this.file) {
			try {
				const folder = joinPath(parentPath(this.file.path), fileBaseName(baseName(this.file.path)));
				const taken = new Set(this.app.vault.getFiles().map((file) => file.path));
				const child = normalizePath(uniqueBoardPath(folder, card.title || 'Nested board', taken));
				await ensureFolder(this.app, folder);
				await this.app.vault.create(child, serializeBoard(createEmptyBoard(card.title || 'Nested board')));
				card.boardPath = relativeBoardLink(this.file.path, child);
			} catch (error) {
				new Notice(error instanceof Error ? error.message : 'Could not create the nested board');
			}
		}
		this.board = addCard(this.board, card);
		this.selectedId = card.id;
		this.touch(true, true);
	}

	private openAddMenu(): void {
		this.openSheet('Add a card', (body, close) => {
			const choices: Array<{ type: CardType; label: string; detail: string }> = [
				{ type: 'text', label: 'Text', detail: 'A note you can write on the board' },
				{ type: 'todo', label: 'To-do', detail: 'A checklist with big checkboxes' },
				{ type: 'note', label: 'Vault note', detail: 'Opens a note in the vault' },
				{ type: 'color', label: 'Color swatch', detail: 'A palette chip' },
				{ type: 'image', label: 'Image', detail: 'A vault image or a link' },
				{ type: 'board', label: 'Nested board', detail: 'A card that opens another board' },
				{ type: 'column', label: 'Column', detail: 'Stacks cards vertically' },
			];
			for (const choice of choices) {
				this.menuButton(body, choice.label, choice.detail, () => {
					close();
					void this.addCard(choice.type);
				});
			}
		});
	}

	private openBoardMenu(): void {
		this.openSheet('Board', (body, close) => {
			const input = this.field(body, 'Board title', this.board?.title ?? '');
			input.addEventListener('input', () => {
				if (!this.board) return;
				this.board = { ...this.board, title: input.value };
				const label = this.root?.querySelector('[data-current-title]');
				if (label) label.textContent = input.value || 'Untitled board';
				this.touch(false, false);
			});
			this.menuButton(body, 'Fit cards', 'Zoom so every card is on screen', () => {
				close();
				this.fit();
			});
			this.menuButton(body, 'Save as template', 'Copy this board into the templates folder', () => {
				close();
				this.promptSaveTemplate();
			});
			this.menuButton(body, 'New board', 'Create another board from a template', () => {
				close();
				this.plugin.openCreateModal();
			});
		});
	}

	private openCardMenu(cardId: string): void {
		const card = this.currentCard(cardId);
		if (!card || !this.board) return;
		this.selectedId = cardId;
		const links = this.board.arrows.filter((arrow) => arrow.from === cardId || arrow.to === cardId).length;
		this.openSheet(card.title || 'Card', (body, close) => {
			this.menuButton(body, 'Color', 'Choose a swatch', () => {
				close();
				this.openColorMenu(cardId);
			});
			this.menuButton(body, 'Duplicate', 'Make a copy of this card', () => {
				close();
				this.duplicateCardById(cardId);
			});
			this.menuButton(body, 'Connect', 'Then tap the card it should point to', () => {
				close();
				this.beginConnect(cardId);
			});
			if (links > 0) {
				this.menuButton(body, 'Remove connections', `${links} line${links === 1 ? '' : 's'}`, () => {
					if (!this.board) return;
					this.board = disconnectCard(this.board, cardId);
					this.touch(true, true);
					close();
				});
			}
			if (card.type === 'note') {
				this.menuButton(body, 'Choose note', card.notePath || 'Pick a markdown note', () => {
					close();
					this.pickNote(cardId);
				});
			}
			if (card.type === 'image') {
				this.menuButton(body, 'Vault image', 'Choose an image that is already in the vault', () => {
					close();
					this.pickImage(cardId);
				});
				this.menuButton(body, 'Image link', 'Use an http or https link', () => {
					close();
					this.editImageLink(cardId);
				});
			}
			if (card.type === 'board') {
				this.menuButton(body, 'Open board', card.boardPath || 'Create the linked board', () => {
					close();
					const current = this.currentCard(cardId);
					if (current) void this.openNested(current);
				});
				this.menuButton(body, 'Link existing board', 'Point this card at a board already in the vault', () => {
					close();
					this.pickBoard(cardId);
				});
			}
			if (card.type === 'todo') {
				this.menuButton(body, 'Add item', 'Add a checkbox row', () => {
					if (!this.board) return;
					this.board = addTodoItem(this.board, cardId, randomIdGenerator(), '');
					this.touch(true, true);
					close();
				});
			}
			this.menuButton(body, 'Delete', 'Remove this card from the board', () => {
				close();
				this.confirmDelete(cardId);
			});
		});
	}

	private openColorMenu(cardId: string): void {
		this.openSheet('Color', (body, close) => {
			const grid = body.createDiv({ cls: 'vault-boards-swatches' });
			for (const color of CARD_COLORS) {
				const swatch = grid.createEl('button', { text: color, cls: 'vault-boards-swatch' });
				swatch.type = 'button';
				swatch.style.background = color;
				if (prefersLightText(color)) swatch.style.color = '#f7f4ee';
				this.hold(swatch, () => {
					if (!this.board) return;
					this.board = updateCard(this.board, cardId, { color });
					this.touch(true, true);
					close();
				});
			}
		});
	}

	private confirmDelete(cardId: string): void {
		this.openSheet('Delete card?', (body, close) => {
			body.createEl('p', { text: 'This removes the card from the board. Linked notes and nested boards stay in the vault.' });
			const danger = body.createEl('button', { text: 'Delete card', cls: 'vault-boards-wide-btn vault-boards-danger' });
			danger.type = 'button';
			this.hold(danger, () => {
				if (!this.board) return;
				this.board = removeCard(this.board, cardId);
				if (this.connectFrom === cardId) this.connectFrom = null;
				if (this.selectedId === cardId) this.selectedId = null;
				this.touch(true, true);
				close();
			});
		});
	}

	private pickNote(cardId: string): void {
		const files = this.app.vault.getFiles()
			.filter((file) => file.extension === 'md')
			.sort((a, b) => a.path.localeCompare(b.path));
		new FilePickModal(this.app, files, 'Search notes', (file) => {
			if (!this.board) return;
			this.board = updateCard(this.board, cardId, { notePath: file.path });
			this.touch(true, true);
		}).open();
	}

	private pickImage(cardId: string): void {
		const files = this.app.vault.getFiles()
			.filter((file) => IMAGE_EXTENSIONS.has(file.extension))
			.sort((a, b) => a.path.localeCompare(b.path));
		if (files.length === 0) {
			new Notice('Put an image in the vault first, then choose it here.');
		}
		new FilePickModal(this.app, files, 'Search images', (file) => {
			if (!this.board) return;
			this.board = updateCard(this.board, cardId, { imagePath: file.path, imageUrl: undefined });
			this.touch(true, true);
		}).open();
	}

	private pickBoard(cardId: string): void {
		const files = this.app.vault.getFiles()
			.filter((file) => file.extension === 'board' && file.path !== this.file?.path)
			.sort((a, b) => a.path.localeCompare(b.path));
		new FilePickModal(this.app, files, 'Search boards', (file) => {
			if (!this.board || !this.file) return;
			this.board = updateCard(this.board, cardId, { boardPath: relativeBoardLink(this.file.path, file.path) });
			this.touch(true, true);
		}).open();
	}

	private editImageLink(cardId: string): void {
		const card = this.currentCard(cardId);
		this.openSheet('Image link', (body, close) => {
			const input = this.field(body, 'https://…', card?.imageUrl ?? '');
			input.inputMode = 'url';
			this.wideButton(body, 'Use link', () => {
				const url = safeImageUrl(input.value);
				if (!url) {
					new Notice('Enter an http or https link.');
					return;
				}
				if (!this.board) return;
				this.board = updateCard(this.board, cardId, { imageUrl: url, imagePath: undefined });
				this.touch(true, true);
				close();
			});
		});
	}

	private zoomBy(factor: number): void {
		if (!this.board || !this.viewportEl || this.brokenRaw) return;
		const rect = this.viewportEl.getBoundingClientRect();
		this.board = {
			...this.board,
			viewport: zoomAt(this.board.viewport, { x: rect.width / 2, y: rect.height / 2 }, this.board.viewport.zoom * factor),
		};
		this.touch(false, true);
	}

	private fit(): void {
		if (!this.board || !this.viewportEl || this.brokenRaw) return;
		const rect = this.viewportEl.getBoundingClientRect();
		this.board = {
			...this.board,
			viewport: fitViewport([...layoutBoard(this.board).values()], rect.width, rect.height),
		};
		this.touch(false, true);
	}

	private canEdit(): boolean {
		return !!this.board && !this.brokenRaw;
	}

	private canUseViewport(): boolean {
		return this.canEdit() && !!this.viewportEl;
	}

	private hasSelection(): boolean {
		return !!this.board && !!this.selectedId && !!getCard(this.board, this.selectedId);
	}

	private canGoBack(): boolean {
		return this.plugin.getNav(this.leafKey()).stack.length > 0;
	}

	private typingInBoard(): boolean {
		try {
			const active = document.activeElement;
			if (!(active instanceof HTMLElement) || !this.root?.contains(active)) return false;
			return active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || active.isContentEditable;
		} catch {
			return false;
		}
	}

	private goBack(): void {
		const nav = this.plugin.getNav(this.leafKey());
		if (nav.stack.length === 0) return;
		void this.goTo(nav.stack.length - 1);
	}

	private beginConnect(cardId: string | null = this.selectedId): void {
		if (!this.canEdit() || !cardId || !this.board || !getCard(this.board, cardId)) return;
		this.selectedId = cardId;
		this.connectFrom = cardId;
		this.render();
	}

	private deleteSelected(): void {
		if (!this.hasSelection() || !this.selectedId || !this.canEdit()) return;
		this.confirmDelete(this.selectedId);
	}

	private duplicateSelected(): void {
		if (!this.hasSelection() || !this.selectedId) return;
		this.duplicateCardById(this.selectedId);
	}

	private duplicateCardById(cardId: string): void {
		if (!this.board || !this.canEdit()) return;
		const before = new Set(this.board.cards.map((card) => card.id));
		const next = duplicateCard(this.board, cardId, randomIdGenerator());
		if (next === this.board) return;
		this.board = next;
		const added = next.cards.find((card) => !before.has(card.id));
		if (added) this.selectedId = added.id;
		this.touch(true, true);
	}

	private selectFromControl(el: HTMLElement): void {
		const card = el.closest('[data-card-id]');
		if (!(card instanceof HTMLElement) || !card.dataset.cardId) return;
		this.selectedId = card.dataset.cardId;
		this.paint();
	}

	private imageSource(card: Card): string | null {
		if (card.imagePath) {
			const file = this.app.vault.getAbstractFileByPath(normalizePath(card.imagePath));
			if (file instanceof TFile) return this.app.vault.getResourcePath(file);
		}
		return safeImageUrl(card.imageUrl);
	}

	private hoverColumn(): string | null {
		if (!this.board || !this.lift) return null;
		const card = getCard(this.board, this.lift.id);
		if (!card || card.type === 'column') return null;
		const center = { x: this.lift.x + card.width / 2, y: this.lift.y + card.height / 2 };
		return findColumnAt(this.board, center, this.lift)?.id ?? null;
	}

	private cardOrigin(cardId: string): { x: number; y: number } | undefined {
		if (!this.board) return undefined;
		const rect = layoutBoard(this.board, this.lift ?? undefined).get(cardId);
		if (!rect) return undefined;
		return { x: rect.x, y: rect.y };
	}

	private currentCard(cardId: string): Card | undefined {
		return this.board ? getCard(this.board, cardId) : undefined;
	}

	private hitFromEvent(event: PointerEvent): { cardId?: string; interactive: boolean } {
		const target = event.target;
		if (!(target instanceof Element)) return { interactive: false };
		const card = target.closest('[data-card-id]');
		const cardId = card instanceof HTMLElement ? card.dataset.cardId : undefined;
		if (target.closest('button, input, textarea, a, label')) return { cardId, interactive: true };
		if (!cardId) return { interactive: false };
		return { cardId, interactive: false };
	}

	private localPoint(event: PointerEvent): { x: number; y: number } {
		const rect = this.viewportEl?.getBoundingClientRect();
		return {
			x: event.clientX - (rect?.left ?? 0),
			y: event.clientY - (rect?.top ?? 0),
		};
	}

	private noteNavigation(): void {
		const path = this.loadingPath || this.file?.path || '';
		const key = this.leafKey();
		const nav = this.plugin.getNav(key);
		if (nav.pendingPath) {
			if (path !== nav.pendingPath) nav.stack = [];
			nav.pendingPath = null;
		} else if (nav.loadedPath && nav.loadedPath !== path) {
			nav.stack = [];
		}
		nav.loadedPath = path;
		this.plugin.setNav(key, nav);
	}

	private leafKey(): string {
		const id = (this.leaf as unknown as { id?: string }).id;
		return id && id.length > 0 ? id : 'active-leaf';
	}

	private touch(rerender: boolean, immediate: boolean): void {
		if (!this.board) return;
		if (this.brokenRaw) {
			if (rerender) this.render();
			else this.paint();
			return;
		}
		this.pristine = false;
		if (rerender) this.render();
		else this.paint();
		if (immediate) {
			void this.save(false).catch((error: unknown) => {
				new Notice(error instanceof Error ? error.message : 'Could not save the board');
			});
		} else {
			this.requestSave();
		}
	}

	private async flush(): Promise<void> {
		if (this.pristine || !this.board || this.brokenRaw) return;
		await this.save(false);
	}

	private armLongPress(): void {
		this.clearPressTimer();
		this.pressTimer = window.setTimeout(() => {
			this.pressTimer = null;
			const result = gestureLongPress(this.gesture);
			this.gesture = result.gesture;
			if (result.longPressCardId) this.openCardMenu(result.longPressCardId);
		}, LONG_PRESS_MS);
	}

	private clearPressTimer(): void {
		if (this.pressTimer !== null) {
			window.clearTimeout(this.pressTimer);
			this.pressTimer = null;
		}
	}

	private openSheet(title: string, build: (body: HTMLElement, close: () => void) => void): void {
		if (!this.root) return;
		this.closeSheet();
		const overlay = this.root.createDiv({ cls: 'vault-boards-sheet-overlay' });
		const sheet = overlay.createDiv({ cls: 'vault-boards-sheet' });
		const header = sheet.createDiv({ cls: 'vault-boards-sheet-header' });
		header.createEl('h2', { text: title });
		const close = () => overlay.remove();
		const closeButton = header.createEl('button', { text: 'Close', cls: 'vault-boards-chip' });
		closeButton.type = 'button';
		this.hold(closeButton, close);
		overlay.addEventListener('click', (event) => {
			if (event.target === overlay) close();
		});
		const body = sheet.createDiv({ cls: 'vault-boards-sheet-body' });
		build(body, close);
		this.sheetEl = overlay;
	}

	private closeSheet(): void {
		this.sheetEl?.remove();
		this.sheetEl = null;
	}

	private renderBrokenBanner(): void {
		if (!this.root) return;
		const banner = this.root.createDiv({ cls: 'vault-boards-banner is-error' });
		banner.createSpan({ text: 'This file is not valid JSON.' });
		this.chip(banner, 'Start over', () => {
			this.brokenRaw = null;
			this.board = createEmptyBoard(this.file?.basename ?? 'Board');
			this.touch(true, true);
		});
		this.bannerEl = banner;
		this.viewportEl?.before(banner);
	}

	private renderConnectBanner(): void {
		if (!this.root) return;
		const banner = this.root.createDiv({ cls: 'vault-boards-banner' });
		banner.createSpan({ text: 'Tap the card to connect.' });
		this.chip(banner, 'Cancel', () => {
			this.connectFrom = null;
			this.render();
		});
		this.bannerEl = banner;
		this.viewportEl?.before(banner);
	}

	private clearBanner(): void {
		this.bannerEl?.remove();
		this.bannerEl = null;
	}

	private chip(parent: HTMLElement, text: string, onClick: () => void): HTMLButtonElement {
		const button = parent.createEl('button', { text, cls: 'vault-boards-chip' });
		button.type = 'button';
		this.hold(button, onClick);
		return button;
	}

	private wideButton(parent: HTMLElement, text: string, onClick: () => void): HTMLButtonElement {
		const button = parent.createEl('button', { text, cls: 'vault-boards-wide-btn' });
		button.type = 'button';
		this.hold(button, onClick);
		return button;
	}

	private menuButton(parent: HTMLElement, title: string, detail: string, onClick: () => void): void {
		const button = parent.createEl('button', { cls: 'vault-boards-choice' });
		button.type = 'button';
		button.createDiv({ cls: 'vault-boards-suggestion-title', text: title });
		button.createDiv({ cls: 'vault-boards-suggestion-path', text: detail });
		this.hold(button, onClick);
	}

	private field(parent: HTMLElement, placeholder: string, value = ''): HTMLInputElement {
		const input = parent.createEl('input', { type: 'text', cls: 'vault-boards-field' });
		input.placeholder = placeholder;
		input.value = value;
		input.autocomplete = 'off';
		this.keepTyping(input);
		return input;
	}

	/** Keep the press on a control from also dragging the board. */
	private hold(el: HTMLElement, onClick: () => void): void {
		el.addEventListener('pointerdown', (event) => {
			event.stopPropagation();
			this.selectFromControl(el);
		});
		el.addEventListener('click', (event) => {
			event.preventDefault();
			event.stopPropagation();
			onClick();
		});
	}

	private keepTyping(el: HTMLElement): void {
		el.addEventListener('pointerdown', (event) => {
			event.stopPropagation();
			this.selectFromControl(el);
		});
		el.addEventListener('keydown', (event) => event.stopPropagation());
	}

	private clearBindings(): void {
		for (const unbind of this.unbind) unbind();
		this.unbind.length = 0;
	}
}

function cssEscape(value: string): string {
	if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(value);
	return value.replace(/"/g, '');
}
