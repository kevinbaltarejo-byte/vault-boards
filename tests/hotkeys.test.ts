import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	BOARD_COMMANDS,
	applyHotkeyFilter,
	commandIsAvailable,
	formatHotkey,
	formatHotkeyList,
	obsidianCommandId,
	openHotkeysTab,
	readCommandHotkeys,
	type CommandAvailability,
} from '../src/hotkeys';

const ready: CommandAvailability = {
	editable: true,
	viewport: true,
	selected: true,
	canGoBack: true,
	typing: false,
};

test('every board action is a command and none ship a default hotkey', () => {
	const ids = BOARD_COMMANDS.map((command) => command.id);
	assert.deepEqual(ids, [
		'add-text-card',
		'add-todo',
		'add-vault-note',
		'add-color-swatch',
		'add-image',
		'add-nested-board',
		'add-column',
		'connect-selected',
		'delete-selected',
		'duplicate-selected',
		'zoom-in',
		'zoom-out',
		'fit-board',
		'back-to-parent',
		'new-board',
		'open-board',
		'save-board-as-template',
	]);
	assert.equal(new Set(ids).size, ids.length);
	for (const command of BOARD_COMMANDS) {
		assert.equal('hotkeys' in command, false);
		assert.ok(command.name.length > 0);
	}
	assert.equal(obsidianCommandId('vault-boards', 'fit-board'), 'vault-boards:fit-board');
});

test('commands are active only in the scope they need', () => {
	assert.equal(commandIsAvailable('global', { ...ready, editable: false, viewport: false }), true);
	assert.equal(commandIsAvailable('board', ready), true);
	assert.equal(commandIsAvailable('board', { ...ready, viewport: false }), false);
	assert.equal(commandIsAvailable('board-editable', { ...ready, editable: false }), false);
	assert.equal(commandIsAvailable('selection', { ...ready, selected: false }), false);
	assert.equal(commandIsAvailable('selection', { ...ready, editable: false }), false);
	assert.equal(commandIsAvailable('back', { ...ready, canGoBack: false }), false);
	assert.equal(commandIsAvailable('board-editable', { ...ready, typing: true }), false);
	assert.equal(commandIsAvailable('selection', { ...ready, typing: true }), false);
	assert.equal(commandIsAvailable('board', { ...ready, typing: true }), true);
	assert.equal(commandIsAvailable('back', { ...ready, typing: true }), true);
});

test('hotkey lookup never throws and prefers a cleared custom binding', () => {
	const chord = { modifiers: ['Mod', 'Shift'], key: 'k' };
	assert.deepEqual(readCommandHotkeys(null, 'vault-boards:fit-board'), []);
	assert.deepEqual(readCommandHotkeys({}, 'vault-boards:fit-board'), []);
	assert.deepEqual(readCommandHotkeys({ hotkeyManager: null }, 'vault-boards:fit-board'), []);
	assert.deepEqual(readCommandHotkeys({
		get hotkeyManager(): unknown {
			throw new Error('missing on this phone');
		},
	}, 'vault-boards:fit-board'), []);

	const id = 'vault-boards:zoom-in';
	assert.deepEqual(readCommandHotkeys({
		hotkeyManager: {
			customKeys: { [id]: [] },
			bakedHotkeys: { [id]: [chord] },
		},
	}, id), []);

	assert.deepEqual(readCommandHotkeys({
		hotkeyManager: {
			getHotkeys: () => [{ modifiers: ['Alt'], key: 'f' }],
			bakedHotkeys: { [id]: [chord] },
		},
	}, id), [{ modifiers: ['Alt'], key: 'f' }]);

	assert.deepEqual(readCommandHotkeys({
		hotkeyManager: {
			getHotkeys() {
				throw new Error('stub');
			},
			bakedHotkeys: {
				[id]: [{ modifiers: 'Mod', key: 1 }, null, { modifiers: ['Alt', 2], key: 'b' }],
			},
		},
	}, id), [{ modifiers: ['Alt'], key: 'b' }]);
});

test('hotkey labels follow the keyboard and stay empty when nothing is assigned', () => {
	const combo = { modifiers: ['Shift', 'Mod'], key: 'k' };
	assert.equal(formatHotkey(combo, true), '⌘⇧K');
	assert.equal(formatHotkey(combo, false), 'Ctrl+Shift+K');
	assert.equal(formatHotkey({ modifiers: ['Alt', 'Meta'], key: 'ArrowLeft' }, true), '⌘⌥←');
	assert.equal(formatHotkey({ modifiers: [], key: ' ' }, false), 'Space');
	assert.equal(formatHotkeyList([], false), '');
	assert.equal(formatHotkeyList([combo, { modifiers: [], key: 'Delete' }], false), 'Ctrl+Shift+K, Delete');
});

test('opening hotkeys uses the settings tab and can filter one command', () => {
	assert.equal(openHotkeysTab({}, 'Fit board'), false);
	assert.equal(openHotkeysTab({
		setting: {
			open() {
				throw new Error('no settings on this build');
			},
			openTabById() {},
		},
	}, 'Vault Boards'), false);

	let opened = '';
	const queries: string[] = [];
	assert.equal(openHotkeysTab({
		setting: {
			open() {
				opened += 'open';
			},
			openTabById(id: string) {
				opened += `:${id}`;
			},
			activeTab: {
				setQuery(value: string) {
					queries.push(value);
				},
				searchComponent: {
					setValue(value: string) {
						queries.push(`search:${value}`);
					},
				},
			},
		},
	}, 'Fit board'), true);
	assert.equal(opened, 'open:hotkeys');
	assert.deepEqual(queries, ['Fit board']);

	const component = { value: '', changed: 0 };
	applyHotkeyFilter({
		searchComponent: {
			setValue(value: string) {
				component.value = value;
			},
			onChanged() {
				component.changed += 1;
			},
		},
	}, 'Vault Boards');
	assert.equal(component.value, 'Vault Boards');
	assert.equal(component.changed, 1);

	const input: { value: string; events: string[]; dispatchEvent?: (event: Event) => void } = {
		value: '',
		events: [],
	};
	let textFilter = '';
	applyHotkeyFilter({
		searchInputEl: input,
		updateHotkeyVisibility() {
			textFilter = 'ran';
		},
	}, 'Add text card');
	assert.equal(input.value, 'Add text card');
	assert.equal(input.events.length, 0);
	input.dispatchEvent = (event: Event) => {
		input.events.push(event.type);
	};
	applyHotkeyFilter({ searchInputEl: input, textFilter: '', updateHotkeyVisibility() {} }, 'Add to-do');
	assert.equal(input.value, 'Add to-do');
	assert.deepEqual(input.events, ['input']);
	assert.equal(textFilter, 'ran');

	assert.equal(openHotkeysTab({
		setting: {
			open() {},
			openTabById() {},
			activeTab: {
				setQuery() {
					throw new Error('old tab');
				},
			},
		},
	}, 'Vault Boards'), true);
});
