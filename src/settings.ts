import { App, PluginSettingTab, Setting } from 'obsidian';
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
	}
}
