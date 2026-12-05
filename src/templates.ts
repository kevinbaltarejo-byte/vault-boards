/**
 * Built-in board templates and the copy planner that gives each new board its own files.
 */

import {
	type BoardFile,
	type Card,
	type IdGenerator,
	addArrow,
	createCard,
	createEmptyBoard,
	createIdGenerator,
	cloneBoard,
} from './model';
import { fileBaseName, joinPath, parentPath, relativeBoardLink, resolveBoardLink } from './paths';

export interface PlannedFile {
	path: string;
	board: BoardFile;
}

export interface TemplatePack {
	id: string;
	name: string;
	description: string;
	board: BoardFile;
	/** Nested boards addressed by cards as `nested://<key>`. */
	nested: Record<string, BoardFile>;
}

const MAX_DEPTH = 8;

export function builtinTemplates(): TemplatePack[] {
	return [blankTemplate(), moodTemplate(), projectTemplate(), characterTemplate(), studyTemplate()];
}

export function getBuiltinTemplate(id: string): TemplatePack | undefined {
	return builtinTemplates().find((pack) => pack.id === id);
}

export function materializeTemplate(
	pack: TemplatePack,
	destPath: string,
	title: string,
	ids: IdGenerator,
	taken: Iterable<string> = [],
): PlannedFile[] {
	const nested = new Map<string, BoardFile>();
	for (const [key, board] of Object.entries(pack.nested)) nested.set(`nested://${key}`, board);
	return planBoardCopy({
		board: pack.board,
		nested,
		sourcePath: `builtin://${pack.id}`,
		destPath,
		ids,
		title,
		taken,
	});
}

export function planBoardCopy(args: {
	board: BoardFile;
	nested: ReadonlyMap<string, BoardFile>;
	sourcePath: string;
	destPath: string;
	ids: IdGenerator;
	title?: string;
	taken?: Iterable<string>;
}): PlannedFile[] {
	const taken = new Set(args.taken ?? []);
	taken.add(args.destPath);
	return copyRecursive({ ...args, taken, depth: 0, chain: new Set<string>() });
}

function copyRecursive(args: {
	board: BoardFile;
	nested: ReadonlyMap<string, BoardFile>;
	sourcePath: string;
	destPath: string;
	ids: IdGenerator;
	title?: string;
	taken: Set<string>;
	depth: number;
	chain: Set<string>;
}): PlannedFile[] {
	const { board, nested, sourcePath, destPath, ids, title, taken, depth, chain } = args;
	if (chain.has(sourcePath) || depth > MAX_DEPTH) {
		return [{ path: destPath, board: finish(createEmptyBoard(title || board.title || 'Nested board')) }];
	}
	const nextChain = new Set(chain);
	nextChain.add(sourcePath);
	const cloned = cloneBoard(board, ids);
	cloned.title = title?.trim() || cloned.title;
	cloned.viewport = { x: 0, y: 0, zoom: 1 };
	const children: PlannedFile[] = [];
	const cards = cloned.cards.map((card) => {
		if (card.type !== 'board' || !card.boardPath) return card;
		const resolved = resolveBoardLink(sourcePath, card.boardPath);
		const childSource = nested.get(resolved);
		const childTitle = childSource?.title || card.title || 'Nested board';
		const folder = joinPath(parentPath(destPath), fileBaseName(baseStem(destPath)));
		const childPath = allocate(folder, childTitle, taken);
		const nestedFiles = copyRecursive({
			board: childSource ?? createEmptyBoard(childTitle),
			nested,
			sourcePath: resolved || childPath,
			destPath: childPath,
			ids,
			title: childTitle,
			taken,
			depth: depth + 1,
			chain: nextChain,
		});
		children.push(...nestedFiles);
		return { ...card, boardPath: relativeBoardLink(destPath, childPath) };
	});
	return [{ path: destPath, board: finish({ ...cloned, cards }) }, ...children];
}

function finish(board: BoardFile): BoardFile {
	return { ...board, viewport: { x: 0, y: 0, zoom: 1 } };
}

function baseStem(filePath: string): string {
	const name = filePath.split('/').pop() ?? filePath;
	const dot = name.lastIndexOf('.');
	return dot > 0 ? name.slice(0, dot) : name;
}

function allocate(folder: string, title: string, taken: Set<string>): string {
	const base = fileBaseName(title);
	let path = joinPath(folder, `${base}.board`);
	let n = 2;
	while (taken.has(path)) {
		path = joinPath(folder, `${base} ${n}.board`);
		n += 1;
	}
	taken.add(path);
	return path;
}

function blankTemplate(): TemplatePack {
	return {
		id: 'blank',
		name: 'Blank board',
		description: 'An empty board.',
		board: createEmptyBoard('Untitled board'),
		nested: {},
	};
}

function moodTemplate(): TemplatePack {
	const ids = createIdGenerator('mood');
	const palette = columnOf(ids, 'Palette', 16, 16, '#f7f4ee', [
		swatch(ids, 'Blush', '#fde2e4'),
		swatch(ids, 'Sand', '#fce7c8'),
		swatch(ids, 'Sage', '#e7f4ea'),
		swatch(ids, 'Sky', '#d9ecfb'),
		swatch(ids, 'Ink', '#1f1d1a'),
	]);
	const images = columnOf(ids, 'Images', 332, 16, '#f7f4ee', [
		createCard('image', ids, { title: 'Photo', height: 180, body: 'Choose a vault image, or paste a link.' }),
		createCard('image', ids, { title: 'Texture', height: 180 }),
		createCard('image', ids, { title: 'Detail', height: 180 }),
	]);
	const feeling = createCard('text', ids, {
		title: 'The feeling',
		x: 648,
		y: 16,
		width: 280,
		height: 200,
		body: 'What should this feel like?',
	});
	const inspiration = createCard('note', ids, { title: 'Inspiration note', x: 648, y: 236 });
	const more = createCard('board', ids, {
		title: 'More references',
		x: 648,
		y: 412,
		boardPath: 'nested://references',
	});
	const nestedIds = createIdGenerator('mood-ref');
	return {
		id: 'mood',
		name: 'Mood board',
		description: 'Palette, images, and a nested references board.',
		board: {
			...createEmptyBoard('Mood board'),
			cards: [...palette, ...images, feeling, inspiration, more],
		},
		nested: {
			references: {
				...createEmptyBoard('References'),
				cards: [
					createCard('image', nestedIds, { title: 'Reference 1', x: 16, y: 16 }),
					createCard('image', nestedIds, { title: 'Reference 2', x: 292, y: 16 }),
					createCard('text', nestedIds, {
						title: 'Why these',
						x: 16,
						y: 256,
						width: 536,
						height: 140,
						body: 'Notes on the references.',
					}),
				],
			},
		},
	};
}

function projectTemplate(): TemplatePack {
	const ids = createIdGenerator('plan');
	const goal = createCard('text', ids, {
		title: 'Outcome',
		x: 16,
		y: 16,
		width: 300,
		height: 140,
		body: 'What does done look like?',
	});
	const todo = columnOf(ids, 'To do', 16, 180, '#fffdf8', [
		todoCard(ids, 'Start', ['Define the outcome', 'List the tasks', 'Pick a first step']),
	]);
	const doing = columnOf(ids, 'Doing', 332, 180, '#e7f0fb', [
		todoCard(ids, 'In progress', ['Current focus']),
	]);
	const done = columnOf(ids, 'Done', 648, 180, '#e7f4ea', [
		todoCard(ids, 'Shipped', ['First version'], [true]),
	]);
	const doingColumn = doing[0];
	let board: BoardFile = {
		...createEmptyBoard('Project plan'),
		cards: [goal, ...todo, ...doing, ...done],
	};
	if (doingColumn) board = addArrow(board, goal.id, doingColumn.id, ids);
	return {
		id: 'project',
		name: 'Project plan',
		description: 'Outcome plus To do, Doing, and Done columns.',
		board,
		nested: {},
	};
}

function characterTemplate(): TemplatePack {
	const ids = createIdGenerator('hero');
	const portrait = createCard('image', ids, { title: 'Portrait', x: 16, y: 16, width: 260, height: 300 });
	const palette = columnOf(ids, 'Palette', 292, 16, '#f7f4ee', [
		swatch(ids, 'Skin', '#f0c7a8'),
		swatch(ids, 'Cloth', '#3b82c4'),
		swatch(ids, 'Accent', '#e85d4c'),
		swatch(ids, 'Metal', '#d9d3c7'),
		swatch(ids, 'Shadow', '#1f1d1a'),
	]);
	const backstory = createCard('text', ids, {
		title: 'Backstory',
		x: 608,
		y: 16,
		width: 280,
		height: 220,
		body: 'Who they are, and what they want.',
	});
	const note = createCard('note', ids, { title: 'Character note', x: 608, y: 252 });
	const outfit = createCard('image', ids, { title: 'Outfit', x: 16, y: 336, width: 260, height: 200 });
	const scenes = createCard('board', ids, {
		title: 'Scenes',
		x: 608,
		y: 428,
		boardPath: 'nested://scenes',
	});
	const sceneIds = createIdGenerator('scene');
	return {
		id: 'character',
		name: 'Character board',
		description: 'Portrait, palette, notes, and a nested scenes board.',
		board: {
			...createEmptyBoard('Character'),
			cards: [...palette, portrait, backstory, note, outfit, scenes],
		},
		nested: {
			scenes: {
				...createEmptyBoard('Scenes'),
				cards: [
					createCard('image', sceneIds, { title: 'Scene 1', x: 16, y: 16 }),
					createCard('image', sceneIds, { title: 'Scene 2', x: 292, y: 16 }),
					createCard('image', sceneIds, { title: 'Scene 3', x: 568, y: 16 }),
					createCard('text', sceneIds, {
						title: 'Story beat',
						x: 16,
						y: 256,
						width: 536,
						height: 140,
						body: 'What changes in this scene?',
					}),
				],
			},
		},
	};
}

function studyTemplate(): TemplatePack {
	const ids = createIdGenerator('study');
	const topic = createCard('text', ids, {
		title: 'Topic',
		x: 16,
		y: 16,
		width: 300,
		height: 140,
		body: 'The question I am trying to answer.',
	});
	const highlight = createCard('color', ids, { title: 'Subject color', x: 332, y: 16, color: '#f0b429' });
	const questions = columnOf(ids, 'Questions', 16, 180, '#fffdf8', [
		todoCard(ids, 'Review', ['Read the source', 'Write the summary', 'Test myself']),
	]);
	const sources = columnOf(ids, 'Sources', 332, 180, '#e7f0fb', [
		createCard('note', ids, { title: 'Source 1', height: 140 }),
		createCard('note', ids, { title: 'Source 2', height: 140 }),
	]);
	const summary = createCard('text', ids, {
		title: 'Summary',
		x: 648,
		y: 180,
		width: 280,
		height: 240,
		body: 'In my own words.',
	});
	return {
		id: 'study',
		name: 'Study board',
		description: 'Topic, questions, source notes, and a summary.',
		board: {
			...createEmptyBoard('Study'),
			cards: [topic, highlight, ...questions, ...sources, summary],
		},
		nested: {},
	};
}

function swatch(ids: IdGenerator, title: string, color: string): Card {
	return createCard('color', ids, { title, color, height: 72 });
}

function todoCard(ids: IdGenerator, title: string, items: string[], done: boolean[] = []): Card {
	return createCard('todo', ids, {
		title,
		height: 108 + items.length * 52,
		items: items.map((text, index) => ({
			id: ids.next(),
			text,
			done: done[index] === true,
		})),
	});
}

function columnOf(ids: IdGenerator, title: string, x: number, y: number, color: string, children: Card[]): Card[] {
	const column = createCard('column', ids, { title, x, y, color, width: 300, height: 480 });
	const placed = children.map((child) => ({ ...child, columnId: column.id }));
	column.childIds = placed.map((child) => child.id);
	return [column, ...placed];
}
