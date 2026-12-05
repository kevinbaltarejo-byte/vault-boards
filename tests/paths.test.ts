import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	fileBaseName,
	isDirectChild,
	joinPath,
	jumpToCrumb,
	pushCrumb,
	popCrumb,
	relativeBoardLink,
	resolveBoardLink,
	safeImageUrl,
	uniqueBoardPath,
} from '../src/paths';

test('board links resolve relative to the parent file and round-trip', () => {
	assert.equal(resolveBoardLink('Boards/Hero.board', 'Hero/Scenes.board'), 'Boards/Hero/Scenes.board');
	assert.equal(resolveBoardLink('Boards/Hero.board', 'vault:Boards/Other.board'), 'Boards/Other.board');
	assert.equal(resolveBoardLink('Boards/Hero.board', 'nested://scenes'), 'nested://scenes');
	assert.equal(resolveBoardLink('Boards/Hero.board', '../Shared.board'), 'Shared.board');
	assert.equal(relativeBoardLink('Boards/Hero.board', 'Boards/Hero/Scenes.board'), 'Hero/Scenes.board');
	assert.equal(
		resolveBoardLink('Boards/Hero.board', relativeBoardLink('Boards/Hero.board', 'Boards/Hero/Scenes.board')),
		'Boards/Hero/Scenes.board',
	);
	assert.equal(joinPath('Boards', '../Archive/Note.board'), 'Archive/Note.board');
});

test('file names, template folders, and image links stay safe', () => {
	assert.equal(fileBaseName(' My/Plan: one '), 'My Plan one');
	assert.equal(fileBaseName('   '), 'Untitled board');
	assert.equal(uniqueBoardPath('Boards', 'Plan', new Set(['Boards/Plan.board'])), 'Boards/Plan 2.board');
	assert.equal(isDirectChild('Boards/Templates', 'Boards/Templates/Mood.board'), true);
	assert.equal(isDirectChild('Boards/Templates', 'Boards/Templates/Mood/Scenes.board'), false);
	assert.equal(safeImageUrl('https://example.com/a.png'), 'https://example.com/a.png');
	assert.equal(safeImageUrl('javascript:alert(1)'), null);
	assert.equal(safeImageUrl('not a url'), null);
});

test('breadcrumbs push, pop, and jump without losing the trail', () => {
	const root = { path: 'Boards/Root.board', title: 'Root' };
	const child = { path: 'Boards/Root/Child.board', title: 'Child' };
	const pushed = pushCrumb(pushCrumb([], root), child);
	assert.equal(pushed.length, 2);
	assert.equal(pushCrumb(pushed, child).length, 2);
	const popped = popCrumb(pushed);
	assert.equal(popped.crumb?.path, child.path);
	assert.deepEqual(popped.stack, [root]);
	const jumped = jumpToCrumb(pushed, 0);
	assert.equal(jumped.crumb?.title, 'Root');
	assert.deepEqual(jumped.stack, []);
	assert.equal(jumpToCrumb(pushed, 5).crumb, null);
});
