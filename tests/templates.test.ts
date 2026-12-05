import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCard, createEmptyBoard, createIdGenerator } from '../src/model';
import { builtinTemplates, getBuiltinTemplate, materializeTemplate, planBoardCopy } from '../src/templates';

test('built-in templates cover the phone starting points', () => {
	const ids = builtinTemplates().map((pack) => pack.id);
	assert.deepEqual(ids, ['blank', 'mood', 'project', 'character', 'study']);

	const blank = getBuiltinTemplate('blank');
	assert.equal(blank?.board.cards.length, 0);

	const project = getBuiltinTemplate('project');
	assert.deepEqual(
		project?.board.cards.filter((card) => card.type === 'column').map((card) => card.title),
		['To do', 'Doing', 'Done'],
	);
	assert.equal(project?.board.arrows.length, 1);

	const study = getBuiltinTemplate('study');
	assert.ok(study?.board.cards.some((card) => card.type === 'todo'));
	assert.ok(study?.board.cards.some((card) => card.type === 'note'));
	assert.ok(study?.board.cards.some((card) => card.type === 'color'));

	const character = getBuiltinTemplate('character');
	assert.equal(character?.board.cards.find((card) => card.type === 'board')?.boardPath, 'nested://scenes');
	assert.ok(character?.nested.scenes);
});

test('creating a mood board writes a nested board and fresh ids', () => {
	const pack = getBuiltinTemplate('mood');
	assert.ok(pack);
	const files = materializeTemplate(pack, 'Boards/My mood.board', 'My mood', createIdGenerator('new'));
	const root = files[0];
	assert.equal(root?.path, 'Boards/My mood.board');
	assert.equal(root?.board.title, 'My mood');
	const link = root?.board.cards.find((card) => card.type === 'board');
	assert.equal(link?.boardPath, 'My mood/References.board');
	const child = files.find((file) => file.path === 'Boards/My mood/References.board');
	assert.equal(child?.board.title, 'References');
	assert.ok((child?.board.cards.length ?? 0) >= 2);
	const original = pack.board.cards.find((card) => card.type === 'board');
	assert.notEqual(link?.id, original?.id);
	assert.equal(files.some((file) => file.board.cards.some((card) => card.boardPath?.startsWith('nested://'))), false);
});

test('copying a board duplicates nested files instead of sharing them, and cycles stop', () => {
	const ids = createIdGenerator();
	const scene = createEmptyBoard('Scenes');
	scene.cards = [createCard('image', ids, { title: 'Scene 1', x: 16, y: 16 })];
	const source = createEmptyBoard('Hero');
	source.cards = [createCard('board', ids, { title: 'Scenes', boardPath: 'vault:Boards/Hero/Scenes.board' })];
	const copied = planBoardCopy({
		board: source,
		nested: new Map([['Boards/Hero/Scenes.board', scene]]),
		sourcePath: 'Boards/Hero.board',
		destPath: 'Boards/Templates/Hero.board',
		ids: createIdGenerator('tpl'),
		title: 'Hero template',
	});
	assert.equal(copied[0]?.board.title, 'Hero template');
	assert.equal(copied[0]?.board.cards[0]?.boardPath, 'Hero/Scenes.board');
	assert.equal(copied[1]?.path, 'Boards/Templates/Hero/Scenes.board');
	assert.notEqual(copied[1]?.board.cards[0]?.id, scene.cards[0]?.id);

	const loopIds = createIdGenerator('loop');
	const boardA = createEmptyBoard('A');
	const boardB = createEmptyBoard('B');
	boardA.cards = [createCard('board', loopIds, { title: 'B', boardPath: 'vault:Boards/B.board' })];
	boardB.cards = [createCard('board', loopIds, { title: 'A', boardPath: 'vault:Boards/A.board' })];
	const planned = planBoardCopy({
		board: boardA,
		nested: new Map([
			['Boards/A.board', boardA],
			['Boards/B.board', boardB],
		]),
		sourcePath: 'Boards/A.board',
		destPath: 'Boards/Copy.board',
		ids: createIdGenerator('copy'),
	});
	assert.equal(planned.length, 3);
	assert.ok(planned.every((file) => file.path.startsWith('Boards/')));
});
