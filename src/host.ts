import { type BoardFile } from './model';
import { type Crumb } from './paths';
import { type VaultBoardsSettings } from './settings';

/** Breadcrumbs for one leaf, so Back still works if the view is recreated. */
export interface NavState {
	stack: Crumb[];
	/** Path we expect the next file load to be, after a board card or breadcrumb opens it. */
	pendingPath: string | null;
	loadedPath: string | null;
}

export function emptyNav(): NavState {
	return { stack: [], pendingPath: null, loadedPath: null };
}

/** The slice of the plugin the board view is allowed to call. */
export interface BoardsHost {
	settings: VaultBoardsSettings;
	getNav(leafId: string): NavState;
	setNav(leafId: string, nav: NavState): void;
	saveBoardAsTemplate(board: BoardFile, sourcePath: string, name: string): Promise<void>;
	openCreateModal(): void;
}
