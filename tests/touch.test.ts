import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	LONG_PRESS_MS,
	MAX_ZOOM,
	MIN_ZOOM,
	boardToScreen,
	fitViewport,
	gestureDown,
	gestureLongPress,
	gestureMove,
	gestureUp,
	idleGesture,
	screenToBoard,
	zoomAt,
} from '../src/touch';

const origin = { x: 0, y: 0, zoom: 1 };

test('screen and board coordinates round-trip and zoom keeps the anchor still', () => {
	const viewport = { x: 12, y: -4, zoom: 1.5 };
	const board = { x: 40, y: 80 };
	assert.deepEqual(screenToBoard(boardToScreen(board, viewport), viewport), board);
	const zoomed = zoomAt(origin, { x: 100, y: 100 }, 2);
	assert.equal(zoomed.zoom, 2);
	assert.deepEqual(boardToScreen({ x: 100, y: 100 }, zoomed), { x: 100, y: 100 });
	assert.equal(zoomAt(origin, { x: 0, y: 0 }, 99).zoom, MAX_ZOOM);
	assert.equal(zoomAt(origin, { x: 0, y: 0 }, 0.01).zoom, MIN_ZOOM);
});

test('fit frames the cards inside the phone viewport', () => {
	assert.deepEqual(fitViewport([], 390, 700), { x: 16, y: 16, zoom: 1 });
	const fitted = fitViewport([{ x: 0, y: 0, width: 100, height: 100 }], 200, 200, 32);
	assert.equal(fitted.zoom, 1.36);
	assert.equal(fitted.x, 32);
	assert.equal(fitted.y, 32);
});

test('one finger drags a card in board units and a short press is a tap', () => {
	const viewport = { x: 0, y: 0, zoom: 2 };
	let step = gestureDown(
		idleGesture(viewport),
		{ id: 1, x: 100, y: 100 },
		{ cardId: 'card' },
		viewport,
		{ x: 10, y: 20 },
	);
	assert.equal(step.gesture.mode, 'pending-card');
	step = gestureMove(step.gesture, { id: 1, x: 104, y: 100 }, viewport);
	assert.equal(step.gesture.mode, 'pending-card');
	const tap = gestureUp(step.gesture, 1, viewport);
	assert.equal(tap.tapCardId, 'card');

	step = gestureDown(
		idleGesture(viewport),
		{ id: 1, x: 100, y: 100 },
		{ cardId: 'card' },
		viewport,
		{ x: 10, y: 20 },
	);
	step = gestureMove(step.gesture, { id: 1, x: 140, y: 80 }, viewport);
	assert.equal(step.gesture.mode, 'drag');
	assert.deepEqual(step.card, { id: 'card', x: 30, y: 10 });
	const dropped = gestureUp(step.gesture, 1, viewport);
	assert.equal(dropped.droppedCardId, 'card');
	assert.equal(dropped.tapCardId, undefined);
});

test('long-press is only for a finger that has not started dragging', () => {
	assert.ok(LONG_PRESS_MS >= 400);
	const viewport = origin;
	const pending = gestureDown(
		idleGesture(viewport),
		{ id: 1, x: 10, y: 10 },
		{ cardId: 'card' },
		viewport,
		{ x: 0, y: 0 },
	);
	const menu = gestureLongPress(pending.gesture);
	assert.equal(menu.longPressCardId, 'card');
	assert.equal(menu.gesture.mode, 'menu');
	const dragged = gestureMove(pending.gesture, { id: 1, x: 40, y: 10 }, viewport);
	assert.equal(gestureLongPress(dragged.gesture).longPressCardId, undefined);
	assert.equal(gestureUp(menu.gesture, 1, viewport).tapCardId, undefined);
});

test('a second finger pinch-zooms around the fingers and can restore a dragged card', () => {
	let dragged = gestureDown(idleGesture(origin), { id: 1, x: 0, y: 0 }, { cardId: 'card' }, origin, { x: 5, y: 5 });
	dragged = gestureMove(dragged.gesture, { id: 1, x: 30, y: 0 }, origin);
	assert.equal(dragged.gesture.mode, 'drag');
	const restored = gestureDown(dragged.gesture, { id: 2, x: 100, y: 0 }, {}, origin);
	assert.equal(restored.gesture.mode, 'pinch');
	assert.deepEqual(restored.restoreCard, { id: 'card', x: 5, y: 5 });

	let step = gestureDown(idleGesture(origin), { id: 1, x: 0, y: 0 }, {}, origin);
	step = gestureDown(step.gesture, { id: 2, x: 100, y: 0 }, {}, origin);
	step = gestureMove(step.gesture, { id: 2, x: 200, y: 0 }, step.viewport);
	assert.equal(step.viewport.zoom, 2);
	assert.equal(step.viewport.x, 0);
	assert.equal(step.viewport.y, 0);

	const huge = gestureMove(step.gesture, { id: 2, x: 10000, y: 0 }, step.viewport);
	assert.equal(huge.viewport.zoom, MAX_ZOOM);
});

test('one finger on empty space pans, and controls do not drag cards', () => {
	let step = gestureDown(idleGesture(origin), { id: 1, x: 20, y: 30 }, {}, origin);
	assert.equal(step.gesture.mode, 'pending-pan');
	step = gestureMove(step.gesture, { id: 1, x: 50, y: 40 }, origin);
	assert.equal(step.gesture.mode, 'pan');
	assert.equal(step.viewport.x, 30);
	assert.equal(step.viewport.y, 10);

	const pressed = gestureDown(
		idleGesture(origin),
		{ id: 1, x: 0, y: 0 },
		{ cardId: 'card', interactive: true },
		origin,
		{ x: 1, y: 1 },
	);
	assert.equal(pressed.gesture.mode, 'idle');
	const moved = gestureMove(pressed.gesture, { id: 1, x: 40, y: 40 }, origin);
	assert.equal(moved.card, undefined);
	assert.equal(moved.gesture.mode, 'idle');
});
