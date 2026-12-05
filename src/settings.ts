import { App, Notice, Platform, PluginSettingTab, Setting } from 'obsidian';
import { BOARD_COMMANDS, formatHotkeyList, obsidianCommandId, openHotkeysTab, readCommandHotkeys, type HotkeySettingsHost } from './hotkeys';
import type VaultBoardsPlugin from './main';

export interface VaultBoardsSettings {
	boardsFolder: string;
	templatesFolder: string;
}

export const DEFAULT_SETTINGS: VaultBoardsSettings = {
	boardsFolder: 'Boards',
	templatesFolder: 'Boards/Templates',
};

export class VaultBoardsSettingTab extends PluginSettingTab {
	plugin: VaultBoardsPlugin;

	constructor(app: App, plugin: VaultBoardsPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		containerEl.createEl('h2', { text: 'Vault Boards' });

		new Setting(containerEl)
			.setName('Boards folder')
			.setDesc('New boards are created in this vault folder.')
			.addText((text) => text
				.setPlaceholder(DEFAULT_SETTINGS.boardsFolder)
				.setValue(this.plugin.settings.boardsFolder)
				.onChange(async (value) => {
					this.plugin.settings.boardsFolder = value.trim() || DEFAULT_SETTINGS.boardsFolder;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName('Templates folder')
			.setDesc('Save board as template writes a .board file here. It syncs with the vault.')
			.addText((text) => text
				.setPlaceholder(DEFAULT_SETTINGS.templatesFolder)
				.setValue(this.plugin.settings.templatesFolder)
				.onChange(async (value) => {
					this.plugin.settings.templatesFolder = value.trim() || DEFAULT_SETTINGS.templatesFolder;
					await this.plugin.saveSettings();
				}));

		containerEl.createEl('h3', { text: 'Hotkeys' });
		const note = containerEl.createEl('p', { cls: 'vault-boards-hotkey-note' });
		note.setText('Hotkeys need a physical keyboard. Nothing is assigned by default, so these do not replace Obsidian’s own shortcuts. Every action is also in the command palette, and on a phone it is on the board toolbar, the Add sheet, or the card menu.');

		const pluginId = this.plugin.manifest?.id || 'vault-boards';
		for (const command of BOARD_COMMANDS) {
			const assigned = this.hotkeyLabel(obsidianCommandId(pluginId, command.id));
			new Setting(containerEl)
				.setName(command.name)
				.setDesc(assigned ? `${command.detail}. Current hotkey: ${assigned}` : `${command.detail}. No hotkey assigned.`)
				.addButton((button) => button
					.setButtonText('Set hotkey')
					.setTooltip(`Open Hotkeys filtered to ${command.name}`)
					.onClick(() => {
						this.openHotkeys(command.name);
					}));
		}
	}

	private hotkeyLabel(commandId: string): string {
		try {
			return formatHotkeyList(readCommandHotkeys(this.app, commandId), Platform.isMacOS);
		} catch {
			return '';
		}
	}

	private openHotkeys(query: string): void {
		let opened = false;
		try {
			opened = openHotkeysTab(this.app as unknown as HotkeySettingsHost, query);
		} catch {
			opened = false;
		}
		if (!opened) {
			new Notice('Open Settings → Hotkeys and search for Vault Boards.');
		}
	}
}
