/** Vault path helpers. Pure functions so nesting and templates can be tested without Obsidian. */

export interface Crumb {
	path: string;
	title: string;
}

export function normalizeSlashes(filePath: string): string {
	return filePath.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\//, '').replace(/\/$/, '');
}

export function parentPath(filePath: string): string {
	const parts = normalizeSlashes(filePath).split('/');
	parts.pop();
	return parts.join('/');
}

export function fileName(filePath: string): string {
	const parts = normalizeSlashes(filePath).split('/');
	return parts[parts.length - 1] ?? '';
}

/** File name without its last extension. */
export function baseName(filePath: string): string {
	const name = fileName(filePath);
	const dot = name.lastIndexOf('.');
	return dot > 0 ? name.slice(0, dot) : name;
}

/**
 * Resolve a board link stored in a card.
 * `vault:Boards/Other.board` is a vault-absolute path.
 * `nested://key` is a template token and is returned unchanged.
 * Anything else is relative to the directory of `fromFile`.
 */
export function resolveBoardLink(fromFile: string, boardPath: string): string {
	const link = boardPath.trim();
	if (!link || link.startsWith('nested://')) return link;
	if (link.startsWith('vault:')) return normalizeSlashes(link.slice('vault:'.length));
	if (link.startsWith('/')) return normalizeSlashes(link.slice(1));
	return joinPath(parentPath(fromFile), link);
}

export function joinPath(dir: string, extra: string): string {
	const base = normalizeSlashes(dir);
	const parts = base ? base.split('/') : [];
	for (const part of normalizeSlashes(extra).split('/')) {
		if (!part || part === '.') continue;
		if (part === '..') {
			parts.pop();
			continue;
		}
		parts.push(part);
	}
	return parts.join('/');
}

/** Path of `targetFile` relative to the directory that contains `fromFile`. */
export function relativeBoardLink(fromFile: string, targetFile: string): string {
	const fromDir = parentPath(fromFile);
	const fromParts = fromDir ? fromDir.split('/') : [];
	const toParts = normalizeSlashes(targetFile).split('/').filter((part) => part.length > 0);
	let shared = 0;
	while (shared < fromParts.length && shared < toParts.length && fromParts[shared] === toParts[shared]) {
		shared += 1;
	}
	const ups = new Array<string>(fromParts.length - shared).fill('..');
	const relative = [...ups, ...toParts.slice(shared)].join('/');
	return relative || '.';
}

/** Safe single path segment for a board file name. */
export function fileBaseName(name: string): string {
	const cleaned = name.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim();
	return cleaned.slice(0, 80) || 'Untitled board';
}

export function isDirectChild(folder: string, filePath: string): boolean {
	return normalizeSlashes(parentPath(filePath)) === normalizeSlashes(folder);
}

/** First free `folder/title.board`, then `folder/title 2.board`, and so on. */
export function uniqueBoardPath(folder: string, title: string, taken: ReadonlySet<string>): string {
	const base = fileBaseName(title);
	let path = joinPath(folder, `${base}.board`);
	let n = 2;
	while (taken.has(path)) {
		path = joinPath(folder, `${base} ${n}.board`);
		n += 1;
	}
	return path;
}

export function pushCrumb(stack: readonly Crumb[], crumb: Crumb): Crumb[] {
	const last = stack[stack.length - 1];
	if (last && last.path === crumb.path) return [...stack];
	return [...stack, crumb];
}

export function popCrumb(stack: readonly Crumb[]): { stack: Crumb[]; crumb: Crumb | null } {
	if (stack.length === 0) return { stack: [...stack], crumb: null };
	const crumb = stack[stack.length - 1] ?? null;
	return { stack: stack.slice(0, -1), crumb };
}

/** `index` is a position in the current stack. The chosen crumb is removed from the stack so it can be opened. */
export function jumpToCrumb(stack: readonly Crumb[], index: number): { stack: Crumb[]; crumb: Crumb | null } {
	if (index < 0 || index >= stack.length) return { stack: [...stack], crumb: null };
	const crumb = stack[index] ?? null;
	return { stack: stack.slice(0, index), crumb };
}

export function safeImageUrl(url: string | undefined): string | null {
	if (!url) return null;
	const trimmed = url.trim();
	try {
		const parsed = new URL(trimmed);
		if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.toString();
	} catch {
		return null;
	}
	return null;
}
