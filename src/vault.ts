import { App, normalizePath, TFolder } from 'obsidian';

/** Create every missing folder along a vault path. Uses the vault API, which works on mobile. */
export async function ensureFolder(app: App, folderPath: string): Promise<void> {
	const normalized = normalizePath(folderPath);
	if (!normalized) return;
	const parts = normalized.split('/').filter((part) => part.length > 0);
	let current = '';
	for (const part of parts) {
		current = current ? `${current}/${part}` : part;
		const existing = app.vault.getAbstractFileByPath(current);
		if (existing instanceof TFolder) continue;
		if (existing) throw new Error(`${current} is a file, so a folder cannot be created there.`);
		await app.vault.createFolder(current);
	}
}
