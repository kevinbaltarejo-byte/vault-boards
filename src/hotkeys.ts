/**
 * Command catalog and hotkey helpers. No Node and no Obsidian imports:
 * mobile builds can call these even when hotkeyManager is missing.
 *
 * Default hotkeys are intentionally empty. Obsidian already claims the common
 * chords (command palette, quick switcher, new note, zoom, navigation), and a
 * checkCallback does not stop two commands from sharing a chord.
 */

export type BoardCommandScope = 'global' | 'board' | 'board-editable' | 'selection' | 'back';

export interface BoardCommandSpec {
	id: string;
	name: string;
	scope: BoardCommandScope;
	detail: string;
}

export const BOARD_COMMANDS: BoardCommandSpec[] = [
	{ id: 'add-text-card', name: 'Add text card', scope: 'board-editable', detail: 'On an open board' },
	{ id: 'add-todo', name: 'Add to-do', scope: 'board-editable', detail: 'On an open board' },
	{ id: 'add-vault-note', name: 'Add vault note', scope: 'board-editable', detail: 'On an open board' },
	{ id: 'add-color-swatch', name: 'Add color swatch', scope: 'board-editable', detail: 'On an open board' },
	{ id: 'add-image', name: 'Add image', scope: 'board-editable', detail: 'On an open board' },
	{ id: 'add-nested-board', name: 'Add nested board', scope: 'board-editable', detail: 'On an open board' },
	{ id: 'add-column', name: 'Add column', scope: 'board-editable', detail: 'On an open board' },
	{ id: 'connect-selected', name: 'Connect selected card', scope: 'selection', detail: 'Arrow from the selected card' },
	{ id: 'delete-selected', name: 'Delete selected card', scope: 'selection', detail: 'Asks before removing it' },
	{ id: 'duplicate-selected', name: 'Duplicate selected card', scope: 'selection', detail: 'Copy of the selected card' },
	{ id: 'zoom-in', name: 'Zoom in', scope: 'board', detail: 'On an open board' },
	{ id: 'zoom-out', name: 'Zoom out', scope: 'board', detail: 'On an open board' },
	{ id: 'fit-board', name: 'Fit board', scope: 'board', detail: 'Frame every card' },
	{ id: 'back-to-parent', name: 'Back to parent board', scope: 'back', detail: 'When a parent board is open behind this one' },
	{ id: 'new-board', name: 'New board', scope: 'global', detail: 'Also on the ribbon' },
	{ id: 'open-board', name: 'Open board', scope: 'global', detail: 'Search .board files' },
	{ id: 'save-board-as-template', name: 'Save as template', scope: 'board-editable', detail: 'On an open board' },
];

export interface CommandAvailability {
	editable: boolean;
	viewport: boolean;
	selected: boolean;
	canGoBack: boolean;
	typing: boolean;
}

export function commandIsAvailable(scope: BoardCommandScope, state: CommandAvailability): boolean {
	if (scope === 'global') return true;
	if (state.typing && (scope === 'board-editable' || scope === 'selection')) return false;
	switch (scope) {
		case 'board':
			return state.viewport;
		case 'board-editable':
			return state.editable;
		case 'selection':
			return state.editable && state.selected;
		case 'back':
			return state.canGoBack;
		default:
			return false;
	}
}

export function obsidianCommandId(pluginId: string, commandId: string): string {
	return `${pluginId}:${commandId}`;
}

export interface HotkeyCombo {
	modifiers: string[];
	key: string;
}

interface HotkeyManagerLike {
	customKeys?: Record<string, unknown> | null;
	bakedHotkeys?: Record<string, unknown> | null;
	getHotkeys?: (id: string) => unknown;
}

interface InputLike {
	value: string;
	dispatchEvent?: (event: Event) => void;
}

export interface HotkeySettingsHost {
	setting?: {
		open?: () => void;
		openTabById?: (id: string) => void;
		activeTab?: unknown;
	} | null;
}

/** Custom bindings win, including an empty list when the user cleared the default. */
export function readCommandHotkeys(app: unknown, commandId: string): HotkeyCombo[] {
	try {
		if (!app || typeof app !== 'object') return [];
		const manager = (app as { hotkeyManager?: HotkeyManagerLike | null }).hotkeyManager;
		if (!manager || typeof manager !== 'object') return [];
		if (typeof manager.getHotkeys === 'function') {
			try {
				const listed = manager.getHotkeys(commandId);
				if (Array.isArray(listed)) return sanitizeHotkeys(listed);
			} catch {
				// A partial mobile stub can throw; fall through to the maps.
			}
		}
		const custom = manager.customKeys?.[commandId];
		if (Array.isArray(custom)) return sanitizeHotkeys(custom);
		const baked = manager.bakedHotkeys?.[commandId];
		if (Array.isArray(baked)) return sanitizeHotkeys(baked);
		return [];
	} catch {
		return [];
	}
}

export function formatHotkey(combo: HotkeyCombo, mac: boolean): string {
	const order = ['Mod', 'Ctrl', 'Meta', 'Alt', 'Shift'];
	const modifiers = [...combo.modifiers].sort((a, b) => {
		const ai = order.indexOf(a);
		const bi = order.indexOf(b);
		return (ai === -1 ? order.length : ai) - (bi === -1 ? order.length : bi);
	});
	const parts = modifiers.map((modifier) => modifierLabel(modifier, mac));
	parts.push(keyLabel(combo.key));
	return mac ? parts.join('') : parts.join('+');
}

export function formatHotkeyList(combos: HotkeyCombo[], mac: boolean): string {
	return combos.map((combo) => formatHotkey(combo, mac)).filter((label) => label.length > 0).join(', ');
}

/**
 * Open the app Hotkeys tab and filter it. Returns false when the settings
 * shell is missing so the caller can tell the user to search for Vault Boards.
 * A filter that the current app version does not support still counts as
 * opened.
 */
export function openHotkeysTab(app: HotkeySettingsHost, query: string): boolean {
	try {
		const setting = app.setting;
		if (!setting || typeof setting.open !== 'function' || typeof setting.openTabById !== 'function') return false;
		setting.open();
		setting.openTabById('hotkeys');
		try {
			applyHotkeyFilter(setting.activeTab, query);
		} catch {
			// The tab is open. The user can type the query.
		}
		return true;
	} catch {
		return false;
	}
}

export function applyHotkeyFilter(tab: unknown, query: string): void {
	if (!tab || typeof tab !== 'object') return;
	const record = tab as Record<string, unknown>;
	if (typeof record.setQuery === 'function') {
		(record.setQuery as (value: string) => void)(query);
		return;
	}
	const search = record.searchComponent;
	if (search && typeof search === 'object') {
		const component = search as {
			setValue?: (value: string) => void;
			onChanged?: () => void;
		};
		if (typeof component.setValue === 'function') component.setValue(query);
		if (typeof component.onChanged === 'function') component.onChanged();
		return;
	}
	const direct = asInput(record.searchInputEl);
	const input = direct ?? inputFromContainer(record.containerEl);
	if (!input) return;
	input.value = query;
	dispatchInput(input);
	if (typeof record.updateHotkeyVisibility === 'function') {
		record.textFilter = query.toLowerCase();
		(record.updateHotkeyVisibility as () => void)();
	}
}

function sanitizeHotkeys(list: unknown[]): HotkeyCombo[] {
	const combos: HotkeyCombo[] = [];
	for (const item of list) {
		if (!item || typeof item !== 'object') continue;
		const key = (item as { key?: unknown }).key;
		if (typeof key !== 'string' || key.length === 0) continue;
		const rawModifiers = (item as { modifiers?: unknown }).modifiers;
		const modifiers = Array.isArray(rawModifiers)
			? rawModifiers.filter((modifier): modifier is string => typeof modifier === 'string' && modifier.length > 0)
			: [];
		combos.push({ modifiers, key });
	}
	return combos;
}

function modifierLabel(modifier: string, mac: boolean): string {
	switch (modifier) {
		case 'Mod':
			return mac ? '⌘' : 'Ctrl';
		case 'Ctrl':
			return mac ? '⌃' : 'Ctrl';
		case 'Meta':
			return mac ? '⌘' : 'Win';
		case 'Alt':
			return mac ? '⌥' : 'Alt';
		case 'Shift':
			return mac ? '⇧' : 'Shift';
		default:
			return modifier;
	}
}

function keyLabel(key: string): string {
	const named: Record<string, string> = {
		ArrowUp: '↑',
		ArrowDown: '↓',
		ArrowLeft: '←',
		ArrowRight: '→',
		' ': 'Space',
		Escape: 'Esc',
		Enter: 'Enter',
		Backspace: 'Backspace',
		Delete: 'Delete',
		Tab: 'Tab',
	};
	const label = named[key];
	if (label) return label;
	return key.length === 1 ? key.toUpperCase() : key;
}

function asInput(value: unknown): InputLike | null {
	if (!value || typeof value !== 'object' || !('value' in value)) return null;
	return value as InputLike;
}

function inputFromContainer(container: unknown): InputLike | null {
	if (!container || typeof container !== 'object') return null;
	const query = (container as { querySelector?: (selector: string) => unknown }).querySelector;
	if (typeof query !== 'function') return null;
	return asInput(query.call(container, 'input[type="search"], input[type="text"]'));
}

function dispatchInput(input: InputLike): void {
	if (typeof input.dispatchEvent !== 'function') return;
	if (typeof Event !== 'function') return;
	input.dispatchEvent(new Event('input', { bubbles: true }));
}
