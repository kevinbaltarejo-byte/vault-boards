import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	addArrow,
	arrowEndpoints,
	cloneBoard,
	createCard,
	createEmptyBoard,
	createIdGenerator,
	duplicateCard,
	getCard,
	layoutBoard,
	parseBoard,
	placeCard,
	prefersLightText,
	removeCard,
	serializeBoard,
	toggleTodoItem,
} from '../src/model';

test('parse keeps readable JSON and repairs column membership', () => {
	const raw = {
		format: 1,
		title: 'T',
		cards: [
			{
				id: 'col',
				type: 'column',
				x: 0,
				y: 0,
				width: 300,
				height: 200,
				title: 'C',
				childIds: ['col', 'missing', 'text'],
			},
			{ id: 'text', type: 'text', x: 0, y: 0, width: 120, height: 80, title: 'N' },
			{ id: 'nope', type: 'widget', x: 0, y: 0, width: 100, height: 100, title: 'W' },
		],
		arrows: [
			{ id: 'a', from: 'text', to: 'text' },
			{ id: 'b', from: 'text', to: 'missing' },
		],
	};
	const parsed = parseBoard(JSON.stringify(raw));
	assert.equal(parsed.error, undefined);
	assert.deepEqual(parsed.board.cards.map((card) => card.id).sort(), ['col', 'text']);
	assert.deepEqual(getCard(parsed.board, 'col')?.childIds, ['text']);
	assert.equal(getCard(parsed.board, 'text')?.columnId, 'col');
	assert.equal(parsed.board.arrows.length, 0);

	const text = serializeBoard(parsed.board);
	assert.ok(text.endsWith('\n'));
	assert.match(text, /"format": 1/);
	const again = parseBoard(text);
	assert.equal(serializeBoard(again.board), text);
});

test('invalid JSON does not throw and empty files become a blank board', () => {
	const broken = parseBoard('{');
	assert.ok(broken.error);
	assert.equal(broken.board.cards.length, 0);
	const empty = parseBoard('   ', 'Fresh');
	assert.equal(empty.error, undefined);
	assert.equal(empty.board.title, 'Fresh');
});

test('placeCard drops a card into a column between siblings, or back out', () => {
	const ids = createIdGenerator();
	const column = createCard('column', ids, { title: 'Col', x: 0, y: 0, width: 300, height: 400 });
	const a = createCard('text', ids, { title: 'A', height: 100, width: 200, columnId: column.id });
	const b = createCard('text', ids, { title: 'B', height: 100, width: 200, columnId: column.id });
	column.childIds = [a.id, b.id];
	const c = createCard('text', ids, { title: 'C', width: 276, height: 100 });
	let board = { ...createEmptyBoard('t'), cards: [column, a, b, c] };

	board = placeCard(board, c.id, 12, 140);
	assert.deepEqual(getCard(board, column.id)?.childIds, [a.id, c.id, b.id]);
	assert.equal(getCard(board, c.id)?.columnId, column.id);

	board = placeCard(board, c.id, 800, 800);
	assert.equal(getCard(board, c.id)?.columnId, undefined);
	assert.equal(getCard(board, column.id)?.childIds?.includes(c.id), false);
	assert.equal(getCard(board, c.id)?.x, 800);
});

test('columns cannot be nested, and deleting one frees its cards where they were shown', () => {
	const ids = createIdGenerator();
	const outer = createCard('column', ids, { title: 'Outer', x: 0, y: 0, width: 300, height: 400 });
	const inner = createCard('column', ids, { title: 'Inner', x: 40, y: 40, width: 280, height: 200 });
	const child = createCard('todo', ids, { title: 'List', height: 100, width: 200, columnId: outer.id });
	outer.childIds = [child.id];
	let board = { ...createEmptyBoard('t'), cards: [outer, inner, child] };
	const shown = layoutBoard(board).get(child.id);
	board = placeCard(board, inner.id, 10, 80);
	assert.equal(getCard(board, inner.id)?.columnId, undefined);
	assert.equal(getCard(board, outer.id)?.childIds?.includes(inner.id), false);

	board = removeCard(board, outer.id);
	assert.equal(getCard(board, outer.id), undefined);
	assert.equal(getCard(board, child.id)?.columnId, undefined);
	assert.equal(getCard(board, child.id)?.x, shown?.x);
	assert.equal(getCard(board, child.id)?.y, shown?.y);
});

test('lifting a column child pulls it out of the flow and closes the gap', () => {
	const ids = createIdGenerator();
	const column = createCard('column', ids, { title: 'Col', x: 0, y: 0, width: 300, height: 400 });
	const a = createCard('text', ids, { title: 'A', height: 100, width: 200, columnId: column.id });
	const b = createCard('text', ids, { title: 'B', height: 100, width: 200, columnId: column.id });
	column.childIds = [a.id, b.id];
	const board = { ...createEmptyBoard('t'), cards: [column, a, b] };
	const resting = layoutBoard(board);
	const lifted = layoutBoard(board, { id: a.id, x: 500, y: 500 });
	assert.equal(lifted.get(a.id)?.x, 500);
	assert.equal(lifted.get(a.id)?.y, 500);
	assert.ok((lifted.get(b.id)?.y ?? 0) < (resting.get(b.id)?.y ?? 0));
	assert.equal(resting.get(a.id)?.y, 68);
});

test('arrows meet card edges and are removed with their cards', () => {
	const ends = arrowEndpoints(
		{ x: 0, y: 0, width: 100, height: 100 },
		{ x: 200, y: 0, width: 100, height: 100 },
	);
	assert.deepEqual(ends, { x1: 100, y1: 50, x2: 200, y2: 50 });

	const ids = createIdGenerator();
	const left = createCard('text', ids, { title: 'Left' });
	const right = createCard('text', ids, { title: 'Right' });
	let board = { ...createEmptyBoard('t'), cards: [left, right] };
	board = addArrow(board, left.id, right.id, ids);
	board = addArrow(board, left.id, right.id, ids);
	board = addArrow(board, left.id, left.id, ids);
	assert.equal(board.arrows.length, 1);
	board = removeCard(board, left.id);
	assert.equal(board.arrows.length, 0);
});

test('duplicating a column copies its cards with new ids, and todos can be checked', () => {
	const ids = createIdGenerator();
	const column = createCard('column', ids, { title: 'Col', x: 0, y: 0, width: 300, height: 300 });
	const todo = createCard('todo', ids, {
		title: 'List',
		columnId: column.id,
		items: [{ id: 'item-1', text: 'Ship it', done: false }],
	});
	column.childIds = [todo.id];
	let board = { ...createEmptyBoard('t'), cards: [column, todo] };
	board = toggleTodoItem(board, todo.id, 'item-1');
	assert.equal(getCard(board, todo.id)?.items?.[0]?.done, true);

	const copyIds = createIdGenerator('copy');
	board = duplicateCard(board, column.id, copyIds);
	const copies = board.cards.filter((card) => card.id.startsWith('copy-'));
	assert.equal(copies.length, 2);
	const copiedTodo = copies.find((card) => card.type === 'todo');
	const copiedColumn = copies.find((card) => card.type === 'column');
	assert.equal(copiedTodo?.columnId, copiedColumn?.id);
	assert.notEqual(copiedTodo?.items?.[0]?.id, 'item-1');
	assert.equal(copiedColumn?.childIds?.includes(copiedTodo?.id ?? ''), true);
});

test('cloneBoard remaps every id and dark swatches prefer light text', () => {
	const ids = createIdGenerator();
	const card = createCard('color', ids, { title: 'Ink', color: '#1f1d1a' });
	const board = { ...createEmptyBoard('Palette'), cards: [card] };
	const cloned = cloneBoard(board, createIdGenerator('new'));
	assert.notEqual(cloned.cards[0]?.id, card.id);
	assert.equal(cloned.cards[0]?.color, '#1f1d1a');
	assert.equal(prefersLightText('#1f1d1a'), true);
	assert.equal(prefersLightText('#f0b429'), false);
});
