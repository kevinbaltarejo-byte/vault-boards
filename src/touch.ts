/**
 * Phone gesture math: one-finger card drags, one-finger pans on empty space,
 * and two-finger pinch-zoom. The view owns timers and DOM; this module is pure.
 */

import { type Point, type Rect, type Viewport } from './model';

export const TAP_SLOP_PX = 10;
export const LONG_PRESS_MS = 480;
export const MIN_ZOOM = 0.4;
export const MAX_ZOOM = 2.5;

export interface GesturePointer {
	id: number;
	x: number;
	y: number;
	originX: number;
	originY: number;
}

export type GestureMode = 'idle' | 'pending-card' | 'pending-pan' | 'drag' | 'pan' | 'pinch' | 'menu';

export interface PinchStart {
	startDistance: number;
	startZoom: number;
	boardAnchor: Point;
}

export interface Gesture {
	mode: GestureMode;
	pointers: GesturePointer[];
	cardId?: string;
	moved: boolean;
	longPressFired: boolean;
	cardOrigin?: Point;
	originViewport: Viewport;
	pinch?: PinchStart;
	/** The finger left over after a pinch should not start a new drag. */
	suppress: boolean;
}

export interface DownHit {
	cardId?: string;
	/** True when the pointer is on a control that should keep the tap. */
	interactive?: boolean;
}

export interface GestureResult {
	gesture: Gesture;
	viewport: Viewport;
	card?: { id: string; x: number; y: number };
	restoreCard?: { id: string; x: number; y: number };
	tapCardId?: string;
	droppedCardId?: string;
	longPressCardId?: string;
}

export function idleGesture(viewport: Viewport): Gesture {
	return {
		mode: 'idle',
		pointers: [],
		moved: false,
		longPressFired: false,
		originViewport: viewport,
		suppress: false,
	};
}

export function clampZoom(zoom: number): number {
	if (!Number.isFinite(zoom)) return 1;
	return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

export function screenToBoard(screen: Point, viewport: Viewport): Point {
	const zoom = viewport.zoom || 1;
	return {
		x: (screen.x - viewport.x) / zoom,
		y: (screen.y - viewport.y) / zoom,
	};
}

export function boardToScreen(point: Point, viewport: Viewport): Point {
	return {
		x: point.x * viewport.zoom + viewport.x,
		y: point.y * viewport.zoom + viewport.y,
	};
}

/** Zoom while keeping the board point under `anchor` fixed on screen. */
export function zoomAt(viewport: Viewport, anchor: Point, nextZoom: number): Viewport {
	const zoom = clampZoom(nextZoom);
	const boardPoint = screenToBoard(anchor, viewport);
	return {
		zoom,
		x: anchor.x - boardPoint.x * zoom,
		y: anchor.y - boardPoint.y * zoom,
	};
}

export function panBy(viewport: Viewport, dx: number, dy: number): Viewport {
	return { ...viewport, x: viewport.x + dx, y: viewport.y + dy };
}

export function distance(a: Point, b: Point): number {
	return Math.hypot(a.x - b.x, a.y - b.y);
}

export function midpoint(a: Point, b: Point): Point {
	return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

export function viewportFromPinch(
	start: PinchStart,
	current: { distance: number; center: Point },
): Viewport {
	const ratio = current.distance / Math.max(start.startDistance, 1);
	const zoom = clampZoom(start.startZoom * ratio);
	return {
		zoom,
		x: current.center.x - start.boardAnchor.x * zoom,
		y: current.center.y - start.boardAnchor.y * zoom,
	};
}

export function fitViewport(rects: readonly Rect[], viewWidth: number, viewHeight: number, padding = 32): Viewport {
	if (rects.length === 0 || viewWidth <= 0 || viewHeight <= 0) {
		return { x: 16, y: 16, zoom: 1 };
	}
	let minX = Number.POSITIVE_INFINITY;
	let minY = Number.POSITIVE_INFINITY;
	let maxX = Number.NEGATIVE_INFINITY;
	let maxY = Number.NEGATIVE_INFINITY;
	for (const rect of rects) {
		minX = Math.min(minX, rect.x);
		minY = Math.min(minY, rect.y);
		maxX = Math.max(maxX, rect.x + rect.width);
		maxY = Math.max(maxY, rect.y + rect.height);
	}
	const boundsW = Math.max(1, maxX - minX);
	const boundsH = Math.max(1, maxY - minY);
	const availableW = Math.max(1, viewWidth - padding * 2);
	const availableH = Math.max(1, viewHeight - padding * 2);
	const zoom = clampZoom(Math.min(availableW / boundsW, availableH / boundsH));
	return {
		zoom,
		x: padding + (availableW - boundsW * zoom) / 2 - minX * zoom,
		y: padding + (availableH - boundsH * zoom) / 2 - minY * zoom,
	};
}

export function gestureDown(
	gesture: Gesture,
	pointer: { id: number; x: number; y: number },
	hit: DownHit,
	viewport: Viewport,
	cardOrigin?: Point,
): GestureResult {
	if (gesture.pointers.some((item) => item.id === pointer.id)) return pack(gesture, viewport);
	const nextPointer: GesturePointer = {
		id: pointer.id,
		x: pointer.x,
		y: pointer.y,
		originX: pointer.x,
		originY: pointer.y,
	};
	const pointers = [...gesture.pointers, nextPointer];
	if (gesture.suppress) return pack({ ...gesture, pointers }, viewport);

	if (pointers.length >= 2) {
		const first = pointers[0];
		const second = pointers[1];
		if (!first || !second) return pack({ ...gesture, pointers }, viewport);
		const center = midpoint(first, second);
		const restore = gesture.cardId && gesture.cardOrigin && (gesture.mode === 'drag' || gesture.mode === 'pending-card')
			? { id: gesture.cardId, x: gesture.cardOrigin.x, y: gesture.cardOrigin.y }
			: undefined;
		return pack({
			mode: 'pinch',
			pointers,
			moved: true,
			longPressFired: false,
			originViewport: viewport,
			suppress: false,
			pinch: {
				startDistance: Math.max(distance(first, second), 1),
				startZoom: viewport.zoom,
				boardAnchor: screenToBoard(center, viewport),
			},
		}, viewport, { restoreCard: restore });
	}

	if (hit.interactive || !hit.cardId) {
		return pack({
			mode: hit.interactive ? 'idle' : 'pending-pan',
			pointers,
			moved: false,
			longPressFired: false,
			originViewport: viewport,
			suppress: false,
		}, viewport);
	}

	return pack({
		mode: 'pending-card',
		pointers,
		cardId: hit.cardId,
		cardOrigin,
		moved: false,
		longPressFired: false,
		originViewport: viewport,
		suppress: false,
	}, viewport);
}

export function gestureMove(
	gesture: Gesture,
	pointer: { id: number; x: number; y: number },
	viewport: Viewport,
): GestureResult {
	const index = gesture.pointers.findIndex((item) => item.id === pointer.id);
	if (index < 0) return pack(gesture, viewport);
	const pointers = gesture.pointers.map((item) => (
		item.id === pointer.id ? { ...item, x: pointer.x, y: pointer.y } : item
	));
	const current = pointers[index];
	if (!current) return pack(gesture, viewport);
	if (gesture.suppress) return pack({ ...gesture, pointers }, viewport);

	if (gesture.mode === 'pinch' && gesture.pinch && pointers.length >= 2) {
		const first = pointers[0];
		const second = pointers[1];
		if (!first || !second) return pack({ ...gesture, pointers }, viewport);
		return pack({ ...gesture, pointers, moved: true }, viewportFromPinch(gesture.pinch, {
			distance: distance(first, second),
			center: midpoint(first, second),
		}));
	}

	if (gesture.mode === 'menu') return pack({ ...gesture, pointers }, viewport);

	const traveled = Math.hypot(current.x - current.originX, current.y - current.originY);
	if ((gesture.mode === 'pending-card' || gesture.mode === 'drag') && gesture.cardId && gesture.cardOrigin) {
		if (gesture.mode === 'pending-card' && traveled <= TAP_SLOP_PX) {
			return pack({ ...gesture, pointers }, viewport);
		}
		const zoom = gesture.originViewport.zoom || 1;
		return pack({ ...gesture, mode: 'drag', pointers, moved: true }, viewport, {
			card: {
				id: gesture.cardId,
				x: gesture.cardOrigin.x + (current.x - current.originX) / zoom,
				y: gesture.cardOrigin.y + (current.y - current.originY) / zoom,
			},
		});
	}

	if (gesture.mode === 'pending-pan' || gesture.mode === 'pan') {
		if (gesture.mode === 'pending-pan' && traveled <= TAP_SLOP_PX) {
			return pack({ ...gesture, pointers }, viewport);
		}
		return pack({ ...gesture, mode: 'pan', pointers, moved: true }, {
			...gesture.originViewport,
			x: gesture.originViewport.x + (current.x - current.originX),
			y: gesture.originViewport.y + (current.y - current.originY),
		});
	}

	return pack({ ...gesture, pointers }, viewport);
}

export function gestureUp(gesture: Gesture, pointerId: number, viewport: Viewport): GestureResult {
	const pointers = gesture.pointers.filter((item) => item.id !== pointerId);
	if (gesture.suppress) {
		if (pointers.length === 0) return pack(idleGesture(viewport), viewport);
		return pack({ ...gesture, pointers }, viewport);
	}
	if (gesture.mode === 'pinch') {
		if (pointers.length === 0) return pack(idleGesture(viewport), viewport);
		return pack({ ...idleGesture(viewport), pointers, suppress: true, originViewport: viewport }, viewport);
	}
	if (pointers.length > 0) return pack({ ...gesture, pointers }, viewport);
	const tapCardId = gesture.mode === 'pending-card' && gesture.cardId && !gesture.moved && !gesture.longPressFired
		? gesture.cardId
		: undefined;
	const droppedCardId = gesture.mode === 'drag' && gesture.cardId ? gesture.cardId : undefined;
	return pack(idleGesture(viewport), viewport, { tapCardId, droppedCardId });
}

export function gestureLongPress(gesture: Gesture): GestureResult {
	if (gesture.mode !== 'pending-card' || !gesture.cardId || gesture.moved || gesture.longPressFired) {
		return pack(gesture, gesture.originViewport);
	}
	return pack({ ...gesture, mode: 'menu', longPressFired: true }, gesture.originViewport, {
		longPressCardId: gesture.cardId,
	});
}

function pack(gesture: Gesture, viewport: Viewport, extra: Partial<GestureResult> = {}): GestureResult {
	return { gesture, viewport, ...extra };
}
