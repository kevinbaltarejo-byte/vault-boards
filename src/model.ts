/**
 * Board document model.
 * Boards are pretty-printed JSON so they stay readable in the vault and sync offline.
 * This module does not import Obsidian, Node, or Electron.
 */

export const BOARD_FORMAT = 1;
export const BOARD_EXTENSION = 'board';

export const COLUMN_HEADER = 56;
export const COLUMN_PAD = 12;
export const COLUMN_GAP = 12;

export type CardType = 'text' | 'note' | 'todo' | 'color' | 'image' | 'board' | 'column';

export const CARD_TYPES: readonly CardType[] = ['text', 'note', 'todo', 'color', 'image', 'board', 'column'];

export interface TodoItem {
	id: string;
	text: string;
	done: boolean;
}

export interface Card {
	id: string;
	type: CardType;
	x: number;
	y: number;
	width: number;
	height: number;
	title: string;
	body?: string;
	color?: string;
	notePath?: string;
	imagePath?: string;
	imageUrl?: string;
	boardPath?: string;
	items?: TodoItem[];
	columnId?: string;
	childIds?: string[];
}

export interface Arrow {
	id: string;
	from: string;
	to: string;
	label?: string;
}

export interface Viewport {
	x: number;
	y: number;
	zoom: number;
}

export interface BoardFile {
	format: typeof BOARD_FORMAT;
	title: string;
	viewport: Viewport;
	cards: Card[];
	arrows: Arrow[];
}

export interface Rect {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface Point {
	x: number;
	y: number;
}

export interface Lift {
	id: string;
	x: number;
	y: number;
}

export interface IdGenerator {
	next(): string;
}

export interface ParseResult {
	board: BoardFile;
	/** Set when the file could not be read. Callers should keep the original text until the user edits. */
	error?: string;
}

export const CARD_DEFAULTS: Record<CardType, { width: number; height: number }> = {
	text: { width: 280, height: 180 },
	note: { width: 280, height: 156 },
	todo: { width: 280, height: 220 },
	color: { width: 168, height: 112 },
	image: { width: 260, height: 220 },
	board: { width: 280, height: 168 },
	column: { width: 300, height: 480 },
};

export const CARD_COLORS = [
	'#fffdf8',
	'#fde2e4',
	'#fce7c8',
	'#e7f4ea',
	'#d9ecfb',
	'#ece4fb',
	'#ffe8d6',
	'#ffffff',
	'#f0b429',
	'#e85d4c',
	'#3d9a6a',
	'#3b82c4',
	'#7c5cbf',
	'#1f1d1a',
] as const;

const DEFAULT_VIEWPORT: Viewport = { x: 0, y: 0, zoom: 1 };

export function createIdGenerator(prefix = 'id'): IdGenerator {
	let n = 1;
	return {
		next(): string {
			const id = `${prefix}-${n}`;
			n += 1;
			return id;
		},
	};
}

export function createRandomId(): string {
	const cryptoObj = globalThis.crypto;
	if (cryptoObj && typeof cryptoObj.randomUUID === 'function') return cryptoObj.randomUUID();
	return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function randomIdGenerator(): IdGenerator {
	return { next: createRandomId };
}

export function defaultColor(type: CardType): string {
	switch (type) {
		case 'column':
			return '#f7f4ee';
		case 'note':
			return '#e7f0fb';
		case 'board':
			return '#efe8fb';
		case 'todo':
			return '#ffffff';
		case 'image':
			return '#ffffff';
		case 'color':
			return '#f0b429';
		case 'text':
			return '#fffdf8';
	}
}

export function defaultTitle(type: CardType): string {
	switch (type) {
		case 'text':
			return 'Note';
		case 'note':
			return 'Vault note';
		case 'todo':
			return 'To-do';
		case 'color':
			return 'Swatch';
		case 'image':
			return 'Image';
		case 'board':
			return 'Nested board';
		case 'column':
			return 'Column';
	}
}

export function createEmptyBoard(title: string): BoardFile {
	return {
		format: BOARD_FORMAT,
		title: title.trim() || 'Untitled board',
		viewport: { ...DEFAULT_VIEWPORT },
		cards: [],
		arrows: [],
	};
}

export function createCard(type: CardType, ids: IdGenerator, partial: Partial<Card> = {}): Card {
	const size = CARD_DEFAULTS[type];
	const card: Card = {
		id: partial.id ?? ids.next(),
		type,
		x: finite(partial.x, 24),
		y: finite(partial.y, 24),
		width: Math.max(88, finite(partial.width, size.width)),
		height: Math.max(44, finite(partial.height, size.height)),
		title: partial.title ?? defaultTitle(type),
		color: partial.color ?? defaultColor(type),
	};
	if (partial.body !== undefined) card.body = partial.body;
	if (partial.notePath) card.notePath = partial.notePath;
	if (partial.imagePath) card.imagePath = partial.imagePath;
	if (partial.imageUrl) card.imageUrl = partial.imageUrl;
	if (partial.boardPath) card.boardPath = partial.boardPath;
	if (type === 'todo') {
		card.items = partial.items ? partial.items.map((item) => ({ ...item })) : [
			{ id: ids.next(), text: 'First item', done: false },
		];
	} else if (partial.items) {
		card.items = partial.items.map((item) => ({ ...item }));
	}
	if (type === 'column') card.childIds = [...(partial.childIds ?? [])];
	if (partial.columnId) card.columnId = partial.columnId;
	return card;
}

export function todoHeight(itemCount: number): number {
	return Math.max(CARD_DEFAULTS.todo.height, 108 + itemCount * 52);
}

export function getCard(board: BoardFile, cardId: string): Card | undefined {
	return board.cards.find((card) => card.id === cardId);
}

export function addCard(board: BoardFile, card: Card): BoardFile {
	return repairBoard({ ...board, cards: [...board.cards, card] });
}

export function updateCard(board: BoardFile, cardId: string, patch: Partial<Card>): BoardFile {
	return {
		...board,
		cards: board.cards.map((card) => {
			if (card.id !== cardId) return card;
			return {
				...card,
				...patch,
				id: card.id,
				type: card.type,
			};
		}),
	};
}

export function addTodoItem(board: BoardFile, cardId: string, ids: IdGenerator, text = ''): BoardFile {
	const card = getCard(board, cardId);
	if (!card || card.type !== 'todo') return board;
	const items = [...(card.items ?? []), { id: ids.next(), text, done: false }];
	return updateCard(board, cardId, { items, height: todoHeight(items.length) });
}

export function updateTodoItem(board: BoardFile, cardId: string, itemId: string, patch: Partial<TodoItem>): BoardFile {
	const card = getCard(board, cardId);
	if (!card || !card.items) return board;
	return updateCard(board, cardId, {
		items: card.items.map((item) => (item.id === itemId ? { ...item, ...patch, id: item.id } : item)),
	});
}

export function toggleTodoItem(board: BoardFile, cardId: string, itemId: string): BoardFile {
	const card = getCard(board, cardId);
	const item = card?.items?.find((candidate) => candidate.id === itemId);
	if (!item) return board;
	return updateTodoItem(board, cardId, itemId, { done: !item.done });
}

export function removeTodoItem(board: BoardFile, cardId: string, itemId: string): BoardFile {
	const card = getCard(board, cardId);
	if (!card || !card.items) return board;
	const items = card.items.filter((item) => item.id !== itemId);
	return updateCard(board, cardId, { items, height: todoHeight(items.length) });
}

export function addArrow(board: BoardFile, from: string, to: string, ids: IdGenerator, label?: string): BoardFile {
	if (!from || !to || from === to) return board;
	if (!getCard(board, from) || !getCard(board, to)) return board;
	if (board.arrows.some((arrow) => arrow.from === from && arrow.to === to)) return board;
	const arrow: Arrow = { id: ids.next(), from, to };
	if (label) arrow.label = label;
	return { ...board, arrows: [...board.arrows, arrow] };
}

export function removeArrow(board: BoardFile, arrowId: string): BoardFile {
	return { ...board, arrows: board.arrows.filter((arrow) => arrow.id !== arrowId) };
}

export function disconnectCard(board: BoardFile, cardId: string): BoardFile {
	return {
		...board,
		arrows: board.arrows.filter((arrow) => arrow.from !== cardId && arrow.to !== cardId),
	};
}

export function layoutBoard(board: BoardFile, lift?: Lift): Map<string, Rect> {
	const byId = new Map(board.cards.map((card) => [card.id, card]));
	const rects = new Map<string, Rect>();
	const lifted = lift ? byId.get(lift.id) : undefined;

	for (const card of board.cards) {
		if (card.type === 'column') {
			const origin = lift && lift.id === card.id ? lift : card;
			rects.set(card.id, {
				x: origin.x,
				y: origin.y,
				width: card.width,
				height: measureColumn(card, byId, lift?.id),
			});
			continue;
		}
		if (lift && card.id === lift.id) {
			rects.set(card.id, { x: lift.x, y: lift.y, width: card.width, height: card.height });
			continue;
		}
		if (!card.columnId) {
			rects.set(card.id, { x: card.x, y: card.y, width: card.width, height: card.height });
		}
	}

	for (const card of board.cards) {
		if (card.type !== 'column') continue;
		const origin = rects.get(card.id) ?? { x: card.x, y: card.y, width: card.width, height: card.height };
		const innerWidth = Math.max(80, card.width - COLUMN_PAD * 2);
		let y = origin.y + COLUMN_HEADER + COLUMN_PAD;
		for (const childId of card.childIds ?? []) {
			if (lift && childId === lift.id) continue;
			const child = byId.get(childId);
			if (!child || child.type === 'column') continue;
			const height = Math.max(44, child.height);
			rects.set(child.id, {
				x: origin.x + COLUMN_PAD,
				y,
				width: innerWidth,
				height,
			});
			y += height + COLUMN_GAP;
		}
	}

	if (lift && lifted && lifted.type !== 'column' && !rects.has(lift.id)) {
		rects.set(lift.id, { x: lift.x, y: lift.y, width: lifted.width, height: lifted.height });
	}
	return rects;
}

export function findColumnAt(board: BoardFile, point: Point, lift?: Lift): Card | null {
	const rects = layoutBoard(board, lift);
	for (const card of [...board.cards].reverse()) {
		if (card.type !== 'column') continue;
		if (lift && card.id === lift.id) continue;
		const rect = rects.get(card.id);
		if (rect && pointInRect(point, rect)) return card;
	}
	return null;
}

export function hitTest(board: BoardFile, point: Point, lift?: Lift): string | null {
	const rects = layoutBoard(board, lift);
	for (const card of [...board.cards].reverse()) {
		if (card.type === 'column') continue;
		const rect = rects.get(card.id);
		if (rect && pointInRect(point, rect)) return card.id;
	}
	for (const card of [...board.cards].reverse()) {
		if (card.type !== 'column') continue;
		const rect = rects.get(card.id);
		if (rect && pointInRect(point, rect)) return card.id;
	}
	return null;
}

export function pointInRect(point: Point, rect: Rect): boolean {
	return point.x >= rect.x && point.y >= rect.y && point.x <= rect.x + rect.width && point.y <= rect.y + rect.height;
}

export function placeCard(board: BoardFile, cardId: string, x: number, y: number): BoardFile {
	const existing = getCard(board, cardId);
	if (!existing) return board;
	let next = detachCard(board, cardId);
	next = updateCard(next, cardId, { x, y });
	const card = getCard(next, cardId);
	if (!card || card.type === 'column') return next;
	const center = { x: x + card.width / 2, y: y + card.height / 2 };
	const column = findColumnAt(next, center);
	if (!column) return next;
	return insertIntoColumn(next, cardId, column.id, indexForColumn(next, column, center.y));
}

export function detachCard(board: BoardFile, cardId: string): BoardFile {
	const card = getCard(board, cardId);
	if (!card) return board;
	const rect = layoutBoard(board).get(cardId);
	return {
		...board,
		cards: board.cards.map((candidate) => {
			if (candidate.id === cardId) {
				const detached: Card = {
					...candidate,
					x: rect?.x ?? candidate.x,
					y: rect?.y ?? candidate.y,
				};
				delete detached.columnId;
				return detached;
			}
			if (candidate.type === 'column' && candidate.childIds?.includes(cardId)) {
				return { ...candidate, childIds: candidate.childIds.filter((id) => id !== cardId) };
			}
			return candidate;
		}),
	};
}

export function insertIntoColumn(board: BoardFile, cardId: string, columnId: string, index: number): BoardFile {
	const card = getCard(board, cardId);
	const column = getCard(board, columnId);
	if (!card || !column || column.type !== 'column' || card.type === 'column' || cardId === columnId) return board;
	return repairBoard({
		...board,
		cards: board.cards.map((candidate) => {
			if (candidate.id === cardId) return { ...candidate, columnId };
			if (candidate.type !== 'column') return candidate;
			const without = (candidate.childIds ?? []).filter((id) => id !== cardId);
			if (candidate.id !== columnId) {
				return without.length === (candidate.childIds ?? []).length
					? candidate
					: { ...candidate, childIds: without };
			}
			const nextIds = [...without];
			const at = Math.max(0, Math.min(index, nextIds.length));
			nextIds.splice(at, 0, cardId);
			return { ...candidate, childIds: nextIds };
		}),
	});
}

export function removeCard(board: BoardFile, cardId: string): BoardFile {
	const card = getCard(board, cardId);
	if (!card) return board;
	let next = board;
	if (card.type === 'column') {
		for (const childId of [...(card.childIds ?? [])]) next = detachCard(next, childId);
	}
	return {
		...next,
		cards: next.cards
			.filter((candidate) => candidate.id !== cardId)
			.map((candidate) => {
				if (candidate.type === 'column' && candidate.childIds?.includes(cardId)) {
					return { ...candidate, childIds: candidate.childIds.filter((id) => id !== cardId) };
				}
				if (candidate.columnId === cardId) {
					const detached = { ...candidate };
					delete detached.columnId;
					return detached;
				}
				return candidate;
			}),
		arrows: next.arrows.filter((arrow) => arrow.from !== cardId && arrow.to !== cardId),
	};
}

export function duplicateCard(board: BoardFile, cardId: string, ids: IdGenerator): BoardFile {
	const card = getCard(board, cardId);
	if (!card) return board;
	if (card.type === 'column') {
		const columnCopyId = ids.next();
		const childCopies: Card[] = [];
		const childIds: string[] = [];
		for (const childId of card.childIds ?? []) {
			const child = getCard(board, childId);
			if (!child || child.type === 'column') continue;
			const copy = cloneSingleCard(child, ids);
			copy.columnId = columnCopyId;
			copy.x += 32;
			copy.y += 32;
			childCopies.push(copy);
			childIds.push(copy.id);
		}
		const columnCopy: Card = {
			...cloneSingleCard(card, ids),
			id: columnCopyId,
			x: card.x + 40,
			y: card.y + 40,
			title: card.title ? `${card.title} copy` : 'Column copy',
			childIds,
		};
		delete columnCopy.columnId;
		return repairBoard({ ...board, cards: [...board.cards, columnCopy, ...childCopies] });
	}
	const copy = cloneSingleCard(card, ids);
	copy.x += 24;
	copy.y += 24;
	delete copy.columnId;
	if (card.columnId) {
		const column = getCard(board, card.columnId);
		const index = column?.childIds?.indexOf(card.id) ?? -1;
		return insertIntoColumn({ ...board, cards: [...board.cards, copy] }, copy.id, card.columnId, index + 1);
	}
	return { ...board, cards: [...board.cards, copy] };
}

export function cloneBoard(board: BoardFile, ids: IdGenerator): BoardFile {
	const map = new Map<string, string>();
	for (const card of board.cards) map.set(card.id, ids.next());
	const remap = (id: string): string => map.get(id) ?? id;
	return repairBoard({
		format: BOARD_FORMAT,
		title: board.title,
		viewport: { ...board.viewport },
		cards: board.cards.map((card) => {
			const copy: Card = {
				...card,
				id: remap(card.id),
				items: card.items?.map((item) => ({ ...item, id: ids.next() })),
			};
			if (card.columnId && map.has(card.columnId)) copy.columnId = remap(card.columnId);
			else delete copy.columnId;
			if (card.childIds) copy.childIds = card.childIds.map(remap);
			else delete copy.childIds;
			if (!copy.items) delete copy.items;
			return copy;
		}),
		arrows: board.arrows
			.filter((arrow) => map.has(arrow.from) && map.has(arrow.to))
			.map((arrow) => ({
				id: ids.next(),
				from: remap(arrow.from),
				to: remap(arrow.to),
				...(arrow.label ? { label: arrow.label } : {}),
			})),
	});
}

export function arrowEndpoints(from: Rect, to: Rect): { x1: number; y1: number; x2: number; y2: number } {
	const startCenter = centerOf(from);
	const endCenter = centerOf(to);
	const start = clipRect(from, startCenter, endCenter);
	const end = clipRect(to, endCenter, startCenter);
	return { x1: start.x, y1: start.y, x2: end.x, y2: end.y };
}

export function prefersLightText(color: string | undefined): boolean {
	const rgb = parseHex(color);
	if (!rgb) return false;
	const luminance = (0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b) / 255;
	return luminance < 0.45;
}

export function parseBoard(raw: string, fallbackTitle = 'Board'): ParseResult {
	const trimmed = raw.trim();
	if (!trimmed) return { board: createEmptyBoard(fallbackTitle) };
	try {
		const value: unknown = JSON.parse(trimmed);
		if (!value || typeof value !== 'object' || Array.isArray(value)) {
			return { board: createEmptyBoard(fallbackTitle), error: 'Board file must be a JSON object.' };
		}
		return { board: boardFromUnknown(value, fallbackTitle) };
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Invalid JSON';
		return { board: createEmptyBoard(fallbackTitle), error: message };
	}
}

export function serializeBoard(board: BoardFile): string {
	return `${JSON.stringify(toDocument(repairBoard(board)), null, 2)}\n`;
}

export function repairBoard(board: BoardFile): BoardFile {
	const seen = new Set<string>();
	let fallback = 1;
	const idMap = new Map<string, string>();
	const cards: Card[] = [];
	for (const input of board.cards) {
		if (!isCardType(input.type)) continue;
		let id = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : '';
		if (!id || seen.has(id)) {
			do {
				id = `card-${fallback}`;
				fallback += 1;
			} while (seen.has(id));
		}
		seen.add(id);
		if (input.id) idMap.set(input.id, id);
		cards.push(sanitizeCard({ ...input, id }));
	}
	const byId = new Map(cards.map((card) => [card.id, card]));
	const membership = new Map<string, string>();
	for (const card of cards) {
		if (card.type !== 'column') continue;
		const children: string[] = [];
		for (const childId of card.childIds ?? []) {
			const mapped = idMap.get(childId) ?? childId;
			const child = byId.get(mapped);
			if (!child || child.type === 'column' || child.id === card.id || membership.has(child.id)) continue;
			membership.set(child.id, card.id);
			children.push(child.id);
		}
		card.childIds = children;
	}
	for (const card of cards) {
		if (card.type === 'column') {
			delete card.columnId;
			continue;
		}
		const mappedColumn = card.columnId ? (idMap.get(card.columnId) ?? card.columnId) : undefined;
		const assigned = membership.get(card.id);
		if (assigned) {
			card.columnId = assigned;
			continue;
		}
		const column = mappedColumn ? byId.get(mappedColumn) : undefined;
		if (column && column.type === 'column') {
			column.childIds = [...(column.childIds ?? []), card.id];
			membership.set(card.id, column.id);
			card.columnId = column.id;
			continue;
		}
		delete card.columnId;
	}
	const arrows: Arrow[] = [];
	const pairs = new Set<string>();
	let arrowFallback = 1;
	const arrowIds = new Set<string>();
	for (const arrow of board.arrows) {
		const from = idMap.get(arrow.from) ?? arrow.from;
		const to = idMap.get(arrow.to) ?? arrow.to;
		if (!byId.has(from) || !byId.has(to) || from === to) continue;
		const pair = `${from}->${to}`;
		if (pairs.has(pair)) continue;
		pairs.add(pair);
		let id = arrow.id?.trim() ?? '';
		if (!id || arrowIds.has(id)) {
			do {
				id = `arrow-${arrowFallback}`;
				arrowFallback += 1;
			} while (arrowIds.has(id));
		}
		arrowIds.add(id);
		const next: Arrow = { id, from, to };
		if (arrow.label) next.label = arrow.label;
		arrows.push(next);
	}
	return {
		format: BOARD_FORMAT,
		title: board.title.trim() || 'Untitled board',
		viewport: sanitizeViewport(board.viewport),
		cards,
		arrows,
	};
}

function boardFromUnknown(value: object, fallbackTitle: string): BoardFile {
	const record = value as Record<string, unknown>;
	const title = typeof record.title === 'string' ? record.title : fallbackTitle;
	const cards = Array.isArray(record.cards) ? record.cards.flatMap(cardFromUnknown) : [];
	const arrows = Array.isArray(record.arrows) ? record.arrows.flatMap(arrowFromUnknown) : [];
	const viewport = viewportFromUnknown(record.viewport);
	return repairBoard({ format: BOARD_FORMAT, title, viewport, cards, arrows });
}

function cardFromUnknown(value: unknown): Card[] {
	if (!value || typeof value !== 'object') return [];
	const record = value as Record<string, unknown>;
	if (!isCardType(record.type)) return [];
	const type = record.type;
	const size = CARD_DEFAULTS[type];
	const card: Card = {
		id: typeof record.id === 'string' ? record.id : '',
		type,
		x: finite(record.x, 0),
		y: finite(record.y, 0),
		width: Math.max(88, finite(record.width, size.width)),
		height: Math.max(44, finite(record.height, size.height)),
		title: typeof record.title === 'string' ? record.title : defaultTitle(type),
	};
	if (typeof record.body === 'string') card.body = record.body;
	if (typeof record.color === 'string') card.color = record.color;
	if (typeof record.notePath === 'string') card.notePath = record.notePath;
	if (typeof record.imagePath === 'string') card.imagePath = record.imagePath;
	if (typeof record.imageUrl === 'string') card.imageUrl = record.imageUrl;
	if (typeof record.boardPath === 'string') card.boardPath = record.boardPath;
	if (typeof record.columnId === 'string') card.columnId = record.columnId;
	if (Array.isArray(record.childIds)) {
		card.childIds = record.childIds.filter((id): id is string => typeof id === 'string');
	}
	if (Array.isArray(record.items)) card.items = record.items.flatMap(todoFromUnknown);
	return [card];
}

function todoFromUnknown(value: unknown): TodoItem[] {
	if (!value || typeof value !== 'object') return [];
	const record = value as Record<string, unknown>;
	return [{
		id: typeof record.id === 'string' && record.id ? record.id : createRandomId(),
		text: typeof record.text === 'string' ? record.text : '',
		done: record.done === true,
	}];
}

function arrowFromUnknown(value: unknown): Arrow[] {
	if (!value || typeof value !== 'object') return [];
	const record = value as Record<string, unknown>;
	if (typeof record.from !== 'string' || typeof record.to !== 'string') return [];
	const arrow: Arrow = {
		id: typeof record.id === 'string' ? record.id : '',
		from: record.from,
		to: record.to,
	};
	if (typeof record.label === 'string' && record.label) arrow.label = record.label;
	return [arrow];
}

function viewportFromUnknown(value: unknown): Viewport {
	if (!value || typeof value !== 'object') return { ...DEFAULT_VIEWPORT };
	const record = value as Record<string, unknown>;
	return sanitizeViewport({
		x: finite(record.x, 0),
		y: finite(record.y, 0),
		zoom: finite(record.zoom, 1),
	});
}

function sanitizeViewport(viewport: Viewport | undefined): Viewport {
	return {
		x: round(finite(viewport?.x, 0)),
		y: round(finite(viewport?.y, 0)),
		zoom: round(Math.min(2.5, Math.max(0.4, finite(viewport?.zoom, 1)))),
	};
}

function sanitizeCard(card: Card): Card {
	const size = CARD_DEFAULTS[card.type];
	const next: Card = {
		id: card.id,
		type: card.type,
		x: round(finite(card.x, 0)),
		y: round(finite(card.y, 0)),
		width: round(Math.max(88, finite(card.width, size.width))),
		height: round(Math.max(44, finite(card.height, size.height))),
		title: card.title ?? defaultTitle(card.type),
	};
	if (card.body) next.body = card.body;
	if (card.color) next.color = card.color;
	if (card.notePath) next.notePath = card.notePath;
	if (card.imagePath) next.imagePath = card.imagePath;
	if (card.imageUrl) next.imageUrl = card.imageUrl;
	if (card.boardPath) next.boardPath = card.boardPath;
	if (card.columnId) next.columnId = card.columnId;
	if (card.type === 'column') next.childIds = [...(card.childIds ?? [])];
	if (card.items) {
		next.items = card.items.map((item, index) => ({
			id: item.id || `${card.id}-item-${index + 1}`,
			text: item.text ?? '',
			done: item.done === true,
		}));
	} else if (card.type === 'todo') {
		next.items = [];
	}
	return next;
}

function toDocument(board: BoardFile): BoardFile {
	return {
		format: BOARD_FORMAT,
		title: board.title,
		viewport: sanitizeViewport(board.viewport),
		cards: board.cards.map(toCardDocument),
		arrows: board.arrows.map((arrow) => {
			const next: Arrow = { id: arrow.id, from: arrow.from, to: arrow.to };
			if (arrow.label) next.label = arrow.label;
			return next;
		}),
	};
}

function toCardDocument(card: Card): Card {
	const next: Card = {
		id: card.id,
		type: card.type,
		x: round(card.x),
		y: round(card.y),
		width: round(card.width),
		height: round(card.height),
		title: card.title,
	};
	if (card.body) next.body = card.body;
	if (card.color) next.color = card.color;
	if (card.notePath) next.notePath = card.notePath;
	if (card.imagePath) next.imagePath = card.imagePath;
	if (card.imageUrl) next.imageUrl = card.imageUrl;
	if (card.boardPath) next.boardPath = card.boardPath;
	if (card.columnId) next.columnId = card.columnId;
	if (card.type === 'column') next.childIds = [...(card.childIds ?? [])];
	if (card.type === 'todo' || card.items) {
		next.items = (card.items ?? []).map((item) => ({ id: item.id, text: item.text, done: item.done === true }));
	}
	return next;
}

function cloneSingleCard(card: Card, ids: IdGenerator): Card {
	const copy: Card = {
		...card,
		id: ids.next(),
		items: card.items?.map((item) => ({ ...item, id: ids.next() })),
	};
	if (card.childIds) copy.childIds = [...card.childIds];
	else delete copy.childIds;
	if (!copy.items) delete copy.items;
	return copy;
}

function measureColumn(column: Card, byId: Map<string, Card>, liftId?: string): number {
	let body = COLUMN_PAD;
	let count = 0;
	for (const childId of column.childIds ?? []) {
		if (childId === liftId) continue;
		const child = byId.get(childId);
		if (!child || child.type === 'column') continue;
		body += Math.max(44, child.height);
		count += 1;
	}
	if (count > 1) body += COLUMN_GAP * (count - 1);
	body += COLUMN_PAD;
	return Math.max(column.height, COLUMN_HEADER + body);
}

function indexForColumn(board: BoardFile, column: Card, boardY: number): number {
	const rects = layoutBoard(board);
	const children = (column.childIds ?? []).filter((id) => {
		const child = getCard(board, id);
		return Boolean(child && child.type !== 'column');
	});
	for (let index = 0; index < children.length; index += 1) {
		const childId = children[index];
		if (!childId) continue;
		const rect = rects.get(childId);
		if (!rect) continue;
		if (boardY < rect.y + rect.height / 2) return index;
	}
	return children.length;
}

function centerOf(rect: Rect): Point {
	return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

function clipRect(rect: Rect, origin: Point, toward: Point): Point {
	const dx = toward.x - origin.x;
	const dy = toward.y - origin.y;
	if (dx === 0 && dy === 0) return origin;
	const halfW = rect.width / 2;
	const halfH = rect.height / 2;
	let t = Number.POSITIVE_INFINITY;
	if (dx !== 0) t = Math.min(t, halfW / Math.abs(dx));
	if (dy !== 0) t = Math.min(t, halfH / Math.abs(dy));
	if (!Number.isFinite(t)) return origin;
	return { x: origin.x + dx * t, y: origin.y + dy * t };
}

function parseHex(color: string | undefined): { r: number; g: number; b: number } | null {
	if (!color) return null;
	const match = /^#([\da-f]{6})$/i.exec(color.trim());
	if (!match?.[1]) return null;
	const value = Number.parseInt(match[1], 16);
	return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

function isCardType(value: unknown): value is CardType {
	return typeof value === 'string' && (CARD_TYPES as readonly string[]).includes(value);
}

function finite(value: unknown, fallback: number): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function round(value: number): number {
	return Math.round(value * 100) / 100;
}
