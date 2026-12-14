/**
 * In-memory test double for the parts of the Obsidian API NoteShelf uses.
 * It mirrors Obsidian's observable behavior (paths, events, view lifecycle)
 * closely enough for unit and integration tests. It does not replace testing
 * inside the real application; see docs/manual-qa.md.
 */

type Callback = (...args: never[]) => unknown;

export interface EventRef {
	emitter: Events;
	name: string;
	callback: Callback;
}

export class Events {
	private handlers = new Map<string, Set<Callback>>();

	on(name: string, callback: Callback): EventRef {
		if (!this.handlers.has(name)) this.handlers.set(name, new Set());
		this.handlers.get(name)?.add(callback);
		return { emitter: this, name, callback };
	}

	off(name: string, callback: Callback): void {
		this.handlers.get(name)?.delete(callback);
	}

	offref(ref: EventRef): void {
		this.off(ref.name, ref.callback);
	}

	trigger(name: string, ...data: unknown[]): void {
		for (const handler of [...(this.handlers.get(name) ?? [])]) {
			(handler as (...args: unknown[]) => unknown)(...data);
		}
	}

	listenerCount(name: string): number {
		return this.handlers.get(name)?.size ?? 0;
	}
}

// ---------------------------------------------------------------- Files

export class TAbstractFile {
	vault!: Vault;
	path = '';
	name = '';
	parent: TFolder | null = null;
}

export interface FileStats {
	ctime: number;
	mtime: number;
	size: number;
}

export class TFile extends TAbstractFile {
	stat: FileStats = { ctime: 0, mtime: 0, size: 0 };
	get basename(): string {
		const dot = this.name.lastIndexOf('.');
		return dot > 0 ? this.name.slice(0, dot) : this.name;
	}
	get extension(): string {
		const dot = this.name.lastIndexOf('.');
		return dot > 0 ? this.name.slice(dot + 1) : '';
	}
}

export class TFolder extends TAbstractFile {
	children: TAbstractFile[] = [];
	isRoot(): boolean {
		return this.path === '/';
	}
}

function parentOf(path: string): string {
	const index = path.lastIndexOf('/');
	return index === -1 ? '' : path.slice(0, index);
}

function nameOf(path: string): string {
	return path.slice(path.lastIndexOf('/') + 1);
}

export function normalizePath(path: string): string {
	const cleaned = path
		.replace(/\\/g, '/')
		.replace(/\/+/g, '/')
		.replace(/^\/|\/$/g, '');
	return cleaned === '' ? '/' : cleaned;
}

// ---------------------------------------------------------------- Frontmatter

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n?---(?:\r?\n|$)/;

function parseScalar(raw: string): unknown {
	const value = raw.trim();
	if (value === '') return null;
	if (/^".*"$/.test(value)) return JSON.parse(value);
	if (/^'.*'$/.test(value)) return value.slice(1, -1).replace(/''/g, "'");
	if (/^\[.*\]$/.test(value))
		return value
			.slice(1, -1)
			.split(',')
			.map((item) => parseScalar(item))
			.filter((item) => item !== null);
	if (value === 'true' || value === 'false') return value === 'true';
	if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
	return value;
}

/** Test helper: a tiny YAML subset (flat `key: value` lines and inline lists). */
export function parseFrontmatter(content: string): Record<string, unknown> | null {
	const match = FRONTMATTER.exec(content);
	if (!match) return null;
	const result: Record<string, unknown> = {};
	for (const line of (match[1] ?? '').split(/\r?\n/)) {
		const index = line.indexOf(':');
		if (index <= 0) continue;
		result[line.slice(0, index).trim()] = parseScalar(line.slice(index + 1));
	}
	return result;
}

function serializeScalar(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(serializeScalar).join(', ')}]`;
	if (typeof value === 'string')
		return /^[\w][\w .-]*$/.test(value) && value.trim() === value
			? value
			: JSON.stringify(value);
	if (typeof value === 'number' || typeof value === 'boolean') return String(value);
	return value === null || value === undefined ? '' : JSON.stringify(value);
}

export function replaceFrontmatter(content: string, data: Record<string, unknown>): string {
	const body = content.replace(FRONTMATTER, '');
	const keys = Object.keys(data);
	if (keys.length === 0) return body;
	const yaml = keys.map((key) => `${key}: ${serializeScalar(data[key])}`).join('\n');
	return `---\n${yaml}\n---\n${body}`;
}

export class Vault extends Events {
	private readonly root = new TFolder();
	private readonly items = new Map<string, TAbstractFile>();
	private readonly contents = new Map<string, string>();
	private clock = 1_700_000_000_000;
	readCount = 0;
	/** Called by the mock App to keep the metadata cache in step with writes. */
	hooks: {
		written?: (file: TAbstractFile) => void;
		renamed?: (file: TAbstractFile, oldPath: string) => void;
	} = {};

	constructor() {
		super();
		this.root.path = '/';
		this.root.vault = this;
	}

	/** Advances the fake clock used for ctime and mtime. */
	tick(ms = 1000): number {
		this.clock += ms;
		return this.clock;
	}

	getRoot(): TFolder {
		return this.root;
	}

	getAbstractFileByPath(path: string): TAbstractFile | null {
		if (path === '/' || path === '') return this.root;
		return this.items.get(path) ?? null;
	}

	getFileByPath(path: string): TFile | null {
		const item = this.items.get(path);
		return item instanceof TFile ? item : null;
	}

	getFolderByPath(path: string): TFolder | null {
		const item = this.getAbstractFileByPath(path);
		return item instanceof TFolder ? item : null;
	}

	getMarkdownFiles(): TFile[] {
		return [...this.items.values()].filter(
			(item): item is TFile => item instanceof TFile && item.extension === 'md',
		);
	}

	getFiles(): TFile[] {
		return [...this.items.values()].filter((item): item is TFile => item instanceof TFile);
	}

	getAllFolders(includeRoot = false): TFolder[] {
		const folders = [...this.items.values()].filter(
			(item): item is TFolder => item instanceof TFolder,
		);
		return includeRoot ? [this.root, ...folders] : folders;
	}

	getAllLoadedFiles(): TAbstractFile[] {
		return [this.root, ...this.items.values()];
	}

	async cachedRead(file: TFile): Promise<string> {
		this.readCount += 1;
		return this.contents.get(file.path) ?? '';
	}

	async read(file: TFile): Promise<string> {
		return this.cachedRead(file);
	}

	/** Test helper: adds a folder (and missing parents) without firing events. */
	addFolder(path: string): TFolder {
		const existing = this.getFolderByPath(path);
		if (existing) return existing;
		const parentPath = parentOf(path);
		const parent = parentPath === '' ? this.root : this.addFolder(parentPath);
		const folder = new TFolder();
		folder.vault = this;
		folder.path = path;
		folder.name = nameOf(path);
		folder.parent = parent;
		parent.children.push(folder);
		this.items.set(path, folder);
		return folder;
	}

	/** Test helper: adds a file without firing events. */
	addFile(path: string, content = '', times: Partial<FileStats> = {}): TFile {
		const parentPath = parentOf(path);
		const parent = parentPath === '' ? this.root : this.addFolder(parentPath);
		const file = new TFile();
		file.vault = this;
		file.path = path;
		file.name = nameOf(path);
		file.parent = parent;
		const now = this.tick();
		file.stat = { ctime: times.ctime ?? now, mtime: times.mtime ?? now, size: content.length };
		parent.children.push(file);
		this.items.set(path, file);
		this.contents.set(path, content);
		return file;
	}

	async create(path: string, data: string): Promise<TFile> {
		if (this.items.has(path)) throw new Error('File already exists.');
		const parentPath = parentOf(path);
		if (parentPath !== '' && !this.getFolderByPath(parentPath))
			throw new Error('Folder does not exist.');
		const file = this.addFile(path, data);
		this.trigger('create', file);
		this.hooks.written?.(file);
		return file;
	}

	getResourcePath(file: TFile): string {
		return `app://local/${file.path}`;
	}

	/** Binary files are stored by size only; tests check the path and the link. */
	async createBinary(path: string, data: ArrayBuffer): Promise<TFile> {
		return this.create(path, `<binary ${data.byteLength} bytes>`);
	}

	async createFolder(path: string): Promise<TFolder> {
		if (this.items.has(path)) throw new Error('Folder already exists.');
		const missing: string[] = [];
		for (
			let current = path;
			current !== '' && !this.items.has(current);
			current = parentOf(current)
		) {
			missing.unshift(current);
		}
		let folder = this.root;
		for (const folderPath of missing) {
			folder = this.addFolder(folderPath);
			this.trigger('create', folder);
		}
		return folder;
	}

	async modify(file: TFile, data: string): Promise<void> {
		if (!this.items.has(file.path)) throw new Error('File does not exist.');
		this.contents.set(file.path, data);
		file.stat = { ...file.stat, mtime: this.tick(), size: data.length };
		this.trigger('modify', file);
		this.hooks.written?.(file);
	}

	async process(file: TFile, fn: (data: string) => string): Promise<string> {
		const current = this.contents.get(file.path);
		if (current === undefined) throw new Error('File does not exist.');
		const next = fn(current);
		await this.modify(file, next);
		return next;
	}

	/** Test helper: current contents without counting a read. */
	peek(path: string): string | undefined {
		return this.contents.get(path);
	}

	/** Moves an item and its descendants, firing rename for each like Obsidian does. */
	async rename(item: TAbstractFile, newPath: string): Promise<void> {
		if (this.items.has(newPath)) throw new Error('Destination already exists.');
		const newParentPath = parentOf(newPath);
		const newParent = newParentPath === '' ? this.root : this.getFolderByPath(newParentPath);
		if (!newParent) throw new Error('Destination folder does not exist.');

		const oldPath = item.path;
		const moved: [TAbstractFile, string][] = [];
		const relocate = (current: TAbstractFile, path: string): void => {
			moved.push([current, current.path]);
			this.items.delete(current.path);
			const content = this.contents.get(current.path);
			this.contents.delete(current.path);
			current.path = path;
			current.name = nameOf(path);
			this.items.set(path, current);
			if (content !== undefined) this.contents.set(path, content);
			if (current instanceof TFolder) {
				for (const child of current.children) relocate(child, `${path}/${child.name}`);
			}
		};

		item.parent?.children.splice(item.parent.children.indexOf(item), 1);
		relocate(item, newPath);
		item.parent = newParent;
		newParent.children.push(item);
		void oldPath;
		for (const [current, previousPath] of moved) {
			this.hooks.renamed?.(current, previousPath);
			this.trigger('rename', current, previousPath);
		}
	}

	/** Removes an item and its descendants, firing delete for each (deepest first). */
	async delete(item: TAbstractFile): Promise<void> {
		const removed: TAbstractFile[] = [];
		const collect = (current: TAbstractFile): void => {
			if (current instanceof TFolder) current.children.forEach(collect);
			removed.push(current);
		};
		collect(item);
		item.parent?.children.splice(item.parent.children.indexOf(item), 1);
		for (const current of removed) {
			this.items.delete(current.path);
			this.contents.delete(current.path);
		}
		for (const current of removed) this.trigger('delete', current);
	}

	static recurseChildren(root: TFolder, cb: (file: TAbstractFile) => unknown): void {
		cb(root);
		for (const child of root.children) {
			if (child instanceof TFolder) Vault.recurseChildren(child, cb);
			else cb(child);
		}
	}
}

// ---------------------------------------------------------------- Metadata

export interface CachedMetadata {
	tags?: { tag: string }[];
	frontmatter?: Record<string, unknown>;
	embeds?: { link: string }[];
}

export class MetadataCache extends Events {
	private readonly caches = new Map<string, CachedMetadata>();

	constructor(private readonly vault?: Vault) {
		super();
	}

	/** Resolves a link by exact path, then by file name anywhere in the vault. */
	getFirstLinkpathDest(linkpath: string, _sourcePath: string): TFile | null {
		if (!this.vault) return null;
		return (
			this.vault.getFileByPath(linkpath) ??
			this.vault.getFiles().find((file) => file.name === linkpath) ??
			null
		);
	}

	getFileCache(file: TFile): CachedMetadata | null {
		return this.caches.get(file.path) ?? null;
	}

	getFileCacheByPath(path: string): CachedMetadata | null {
		return this.caches.get(path) ?? null;
	}

	/** Test helper: stores metadata and fires "changed" like Obsidian after parsing. */
	setCache(file: TFile, cache: CachedMetadata, content = ''): void {
		this.caches.set(file.path, cache);
		this.trigger('changed', file, content, cache);
	}

	setCacheSilently(path: string, cache: CachedMetadata): void {
		this.caches.set(path, cache);
	}

	/**
	 * Test helper: re-parses frontmatter like Obsidian does after a file changes,
	 * keeping other cached fields such as tags.
	 */
	updateFrontmatter(file: TFile, content: string, silent = false): void {
		const frontmatter = parseFrontmatter(content);
		const previous = this.caches.get(file.path);
		if (!frontmatter && !previous?.frontmatter) return;
		const next: CachedMetadata = { ...previous };
		if (frontmatter) next.frontmatter = frontmatter;
		else delete next.frontmatter;
		if (silent) this.caches.set(file.path, next);
		else this.setCache(file, next, content);
	}

	forget(path: string): void {
		this.caches.delete(path);
	}
}

export function getAllTags(cache: CachedMetadata): string[] | null {
	const tags = (cache.tags ?? []).map((entry) => entry.tag);
	const fm = cache.frontmatter?.tags;
	const fmTags = Array.isArray(fm) ? fm : typeof fm === 'string' ? fm.split(/[,\s]+/) : [];
	for (const tag of fmTags)
		if (typeof tag === 'string' && tag) tags.push(tag.startsWith('#') ? tag : `#${tag}`);
	return tags.length > 0 ? tags : null;
}

// ---------------------------------------------------------------- Components

export class Component {
	private cleanups: (() => void)[] = [];
	private loaded = false;

	load(): void {
		this.loaded = true;
		this.onload();
	}

	onload(): void {}

	unload(): void {
		this.loaded = false;
		while (this.cleanups.length > 0) this.cleanups.pop()?.();
		this.onunload();
	}

	onunload(): void {}

	get isLoaded(): boolean {
		return this.loaded;
	}

	register(cb: () => unknown): void {
		this.cleanups.push(() => void cb());
	}

	registerEvent(ref: EventRef): void {
		this.register(() => ref.emitter.offref(ref));
	}

	registerDomEvent<E extends Event>(
		el: EventTarget,
		type: string,
		callback: (event: E) => unknown,
	): void {
		const listener = callback as unknown as EventListener;
		el.addEventListener(type, listener);
		this.register(() => el.removeEventListener(type, listener));
	}

	registerInterval(id: number): number {
		this.register(() => window.clearInterval(id));
		return id;
	}

	get cleanupCount(): number {
		return this.cleanups.length;
	}
}

export class Scope {
	readonly keys: { modifiers: string[]; key: string; func: () => unknown }[] = [];
	constructor(public parent?: Scope) {}
	register(modifiers: string[], key: string, func: () => unknown): void {
		this.keys.push({ modifiers, key, func });
	}
}

// ---------------------------------------------------------------- Workspace

export type PaneType = 'tab' | 'split' | 'window';

export abstract class View extends Component {
	app: App;
	containerEl: HTMLElement;
	scope: Scope | null = null;
	navigation = true;

	constructor(public leaf: WorkspaceLeaf) {
		super();
		this.app = leaf.app;
		this.containerEl = createDiv({ cls: 'workspace-leaf-content' });
	}

	abstract getViewType(): string;
	abstract getDisplayText(): string;
	getIcon(): string {
		return '';
	}
	async onOpen(): Promise<void> {}
	async onClose(): Promise<void> {}
	getState(): Record<string, unknown> {
		return {};
	}
	async setState(_state: unknown, _result: ViewStateResult): Promise<void> {}
}

export interface ViewStateResult {
	history: boolean;
}

export abstract class ItemView extends View {
	contentEl: HTMLElement;
	constructor(leaf: WorkspaceLeaf) {
		super(leaf);
		this.containerEl.createDiv({ cls: 'view-header' });
		this.contentEl = this.containerEl.createDiv({ cls: 'view-content' });
	}
}

/** Stand-in for Obsidian's Markdown editor view. */
export class MarkdownView extends View {
	file: TFile | null = null;
	/** The line the editor was asked to show, from openFile's eState. */
	line: number | null = null;
	mode = 'source';
	getViewType(): string {
		return 'markdown';
	}
	getDisplayText(): string {
		return this.file?.basename ?? '';
	}
	override async setState(state: unknown, _result: ViewStateResult): Promise<void> {
		const record = (state ?? {}) as { file?: string; mode?: string };
		if (typeof record.file === 'string') {
			this.file = this.app.vault.getFileByPath(record.file);
		}
		if (typeof record.mode === 'string') this.mode = record.mode;
	}
	override getState(): Record<string, unknown> {
		return { file: this.file?.path, mode: this.mode };
	}
}

class EmptyView extends View {
	getViewType(): string {
		return 'empty';
	}
	getDisplayText(): string {
		return 'New tab';
	}
}

export class WorkspaceLeaf {
	view: View;
	readonly openedFiles: TFile[] = [];

	constructor(
		public app: App,
		public side: 'left' | 'right' | 'main',
	) {
		this.view = new EmptyView(this);
	}

	async setViewState(state: { type: string; active?: boolean; state?: unknown }): Promise<void> {
		const factory = this.app.viewRegistry.get(state.type);
		if (!factory) throw new Error(`Unknown view type ${state.type}`);
		await this.view.onClose();
		this.view.unload();
		this.view = factory(this);
		document.body.appendChild(this.view.containerEl);
		this.view.load();
		await this.view.onOpen();
		if (state.state !== undefined) await this.view.setState(state.state, { history: false });
		if (state.active) this.app.workspace.setActiveLeaf(this);
	}

	/** Like Obsidian: shows the file in a Markdown view and fires file-open. */
	async openFile(file: TFile, openState: { eState?: { line?: number } } = {}): Promise<void> {
		this.openedFiles.push(file);
		if (!(this.view instanceof MarkdownView)) {
			await this.view.onClose();
			this.view.unload();
			this.view = new MarkdownView(this);
			this.view.load();
		}
		const view = this.view as MarkdownView;
		view.file = file;
		view.line = openState.eState?.line ?? null;
		this.app.workspace.activeFile = file;
		this.app.workspace.setActiveLeaf(this);
		this.app.workspace.trigger('file-open', file);
	}

	async detach(): Promise<void> {
		await this.view.onClose();
		this.view.unload();
		this.view.containerEl.remove();
		this.app.workspace.removeLeaf(this);
	}
}

export class Workspace extends Events {
	leaves: WorkspaceLeaf[] = [];
	revealed: WorkspaceLeaf[] = [];
	activeFile: TFile | null = null;
	layoutReady = false;
	leftSplit = { collapsed: false, collapse: (): void => void (this.leftSplit.collapsed = true) };
	private readyCallbacks: (() => void)[] = [];
	private mainLeaf: WorkspaceLeaf;

	constructor(private readonly app: App) {
		super();
		this.mainLeaf = new WorkspaceLeaf(app, 'main');
		this.leaves.push(this.mainLeaf);
	}

	/** Links opened with openLinkText, for tests. */
	openedLinks: string[] = [];

	async openLinkText(linktext: string, _sourcePath: string, _newLeaf?: unknown): Promise<void> {
		this.openedLinks.push(linktext);
	}

	onLayoutReady(callback: () => void): void {
		if (this.layoutReady) callback();
		else this.readyCallbacks.push(callback);
	}

	/** Test helper: simulates Obsidian finishing startup. */
	triggerLayoutReady(): void {
		this.layoutReady = true;
		const callbacks = this.readyCallbacks;
		this.readyCallbacks = [];
		callbacks.forEach((cb) => cb());
	}

	getLeavesOfType(type: string): WorkspaceLeaf[] {
		return this.leaves.filter((leaf) => leaf.view.getViewType() === type);
	}

	getLeftLeaf(_split: boolean): WorkspaceLeaf {
		const leaf = new WorkspaceLeaf(this.app, 'left');
		this.leaves.push(leaf);
		return leaf;
	}

	getRightLeaf(_split: boolean): WorkspaceLeaf {
		const leaf = new WorkspaceLeaf(this.app, 'right');
		this.leaves.push(leaf);
		return leaf;
	}

	async ensureSideLeaf(
		type: string,
		side: 'left' | 'right',
		options: { active?: boolean; reveal?: boolean; state?: unknown } = {},
	): Promise<WorkspaceLeaf> {
		const existing = this.getLeavesOfType(type)[0];
		if (existing) {
			if (options.reveal !== false) await this.revealLeaf(existing);
			return existing;
		}
		const leaf = side === 'left' ? this.getLeftLeaf(false) : this.getRightLeaf(false);
		await leaf.setViewState({ type, active: options.active, state: options.state });
		if (options.reveal !== false) await this.revealLeaf(leaf);
		return leaf;
	}

	activeLeaf: WorkspaceLeaf | null = null;

	getMostRecentLeaf(): WorkspaceLeaf | null {
		return this.activeLeaf;
	}
	saveLayoutRequests = 0;

	setActiveLeaf(leaf: WorkspaceLeaf): void {
		this.activeLeaf = leaf;
		this.trigger('active-leaf-change', leaf);
	}

	requestSaveLayout = (): Promise<void> => {
		this.saveLayoutRequests += 1;
		return Promise.resolve();
	};

	getLeaf(newLeaf?: PaneType | boolean): WorkspaceLeaf {
		if (!newLeaf) return this.mainLeaf;
		const leaf = new WorkspaceLeaf(this.app, 'main');
		this.leaves.push(leaf);
		return leaf;
	}

	async revealLeaf(leaf: WorkspaceLeaf): Promise<void> {
		this.revealed.push(leaf);
	}

	getActiveFile(): TFile | null {
		return this.activeFile;
	}

	removeLeaf(leaf: WorkspaceLeaf): void {
		this.leaves = this.leaves.filter((candidate) => candidate !== leaf);
	}
}

export class FileManager {
	/** Simulates the user's answer to Obsidian's delete confirmation. */
	confirmDeletion = true;

	constructor(private readonly vault: Vault) {}

	getNewFileParent(_sourcePath: string): TFolder {
		return this.vault.getRoot();
	}

	/** Like Obsidian's default: next to the note, numbered when the name is taken. */
	async getAvailablePathForAttachment(filename: string, sourcePath = ''): Promise<string> {
		const folder = sourcePath.includes('/')
			? sourcePath.slice(0, sourcePath.lastIndexOf('/'))
			: '';
		const dot = filename.lastIndexOf('.');
		const base = dot > 0 ? filename.slice(0, dot) : filename;
		const ext = dot > 0 ? filename.slice(dot) : '';
		for (let i = 0; ; i += 1) {
			const name = i === 0 ? `${base}${ext}` : `${base} ${i}${ext}`;
			const path = folder === '' ? name : `${folder}/${name}`;
			if (!this.vault.getAbstractFileByPath(path)) return path;
		}
	}

	generateMarkdownLink(file: TFile, _sourcePath: string): string {
		return `[[${file.name}]]`;
	}

	async renameFile(file: TAbstractFile, newPath: string): Promise<void> {
		await this.vault.rename(file, newPath);
	}

	/** Rewrites only the YAML block, like Obsidian. Throwing in `fn` leaves the file unchanged. */
	async processFrontMatter(
		file: TFile,
		fn: (frontmatter: Record<string, unknown>) => void,
	): Promise<void> {
		await this.vault.process(file, (content) => {
			const data = parseFrontmatter(content) ?? {};
			fn(data);
			return replaceFrontmatter(content, data);
		});
	}

	async trashFile(file: TAbstractFile): Promise<boolean> {
		await this.vault.delete(file);
		return true;
	}

	async promptForDeletion(file: TAbstractFile): Promise<boolean> {
		if (!this.confirmDeletion) return false;
		await this.vault.delete(file);
		return true;
	}
}

export class App {
	vault = new Vault();
	metadataCache = new MetadataCache(this.vault);
	fileManager = new FileManager(this.vault);
	workspace: Workspace;
	scope = new Scope();
	viewRegistry = new Map<string, (leaf: WorkspaceLeaf) => View>();
	commands = new Map<string, Command>();
	settingTabs: PluginSettingTab[] = [];

	constructor() {
		this.workspace = new Workspace(this);
		this.viewRegistry.set('markdown', (leaf) => new MarkdownView(leaf));
		// Obsidian re-parses a note after it changes and then fires "changed".
		const reparse = (file: TAbstractFile): void => {
			if (!(file instanceof TFile) || file.extension !== 'md') return;
			this.metadataCache.updateFrontmatter(file, this.vault.peek(file.path) ?? '');
		};
		// Wired as hooks rather than events so plugin listener counts stay exact.
		this.vault.hooks.written = reparse;
		this.vault.hooks.renamed = (file, oldPath) => {
			if (!(file instanceof TFile)) return;
			const cache = this.metadataCache.getFileCacheByPath(oldPath);
			if (cache) {
				this.metadataCache.forget(oldPath);
				this.metadataCache.setCacheSilently(file.path, cache);
			}
		};
	}
}

// ---------------------------------------------------------------- Plugin

export interface PluginManifest {
	id: string;
	name: string;
	version: string;
	minAppVersion: string;
	description: string;
	author: string;
	isDesktopOnly?: boolean;
}

export interface Command {
	id: string;
	name: string;
	callback?: () => unknown;
	checkCallback?: (checking: boolean) => boolean | void;
}

export abstract class Plugin extends Component {
	/** Raw value returned by loadData, for tests. */
	storedData: unknown = null;
	saveCount = 0;
	ribbonIcons: { icon: string; title: string; callback: () => unknown }[] = [];

	constructor(
		public app: App,
		public manifest: PluginManifest,
	) {
		super();
	}

	async loadData(): Promise<unknown> {
		return this.storedData === null ? null : JSON.parse(JSON.stringify(this.storedData));
	}

	async saveData(data: unknown): Promise<void> {
		this.saveCount += 1;
		this.storedData = JSON.parse(JSON.stringify(data));
	}

	registerView(type: string, factory: (leaf: WorkspaceLeaf) => View): void {
		this.app.viewRegistry.set(type, factory);
		this.register(() => this.app.viewRegistry.delete(type));
	}

	addRibbonIcon(icon: string, title: string, callback: () => unknown): HTMLElement {
		this.ribbonIcons.push({ icon, title, callback });
		return createDiv();
	}

	addCommand(command: Command): Command {
		this.app.commands.set(command.id, command);
		return command;
	}

	addSettingTab(tab: PluginSettingTab): void {
		this.app.settingTabs.push(tab);
	}

	onUserEnable(): void {}
	async onExternalSettingsChange(): Promise<void> {}
}

// ---------------------------------------------------------------- UI

export class Notice {
	static messages: string[] = [];
	constructor(
		public message: string,
		_timeout?: number,
	) {
		Notice.messages.push(message);
	}
	hide(): void {}
}

export class MenuItem {
	title = '';
	icon = '';
	checked: boolean | null = null;
	warning = false;
	callback: (() => unknown) | null = null;
	setTitle(title: string): this {
		this.title = title;
		return this;
	}
	setIcon(icon: string): this {
		this.icon = icon;
		return this;
	}
	setChecked(checked: boolean | null): this {
		this.checked = checked;
		return this;
	}
	setWarning(warning: boolean): this {
		this.warning = warning;
		return this;
	}
	setSection(_section: string): this {
		return this;
	}
	onClick(callback: () => unknown): this {
		this.callback = callback;
		return this;
	}
}

export class Menu {
	static last: Menu | null = null;
	items: (MenuItem | 'separator')[] = [];

	addItem(cb: (item: MenuItem) => unknown): this {
		const item = new MenuItem();
		cb(item);
		this.items.push(item);
		return this;
	}
	addSeparator(): this {
		this.items.push('separator');
		return this;
	}
	showAtMouseEvent(_event: MouseEvent): this {
		Menu.last = this;
		return this;
	}
	showAtPosition(_position: { x: number; y: number }): this {
		Menu.last = this;
		return this;
	}
	hide(): this {
		return this;
	}
	/** Test helper: finds an item by title and runs it. */
	click(title: string): unknown {
		const item = this.items.find(
			(candidate) => candidate !== 'separator' && candidate.title === title,
		);
		if (!item || item === 'separator') throw new Error(`No menu item "${title}"`);
		return item.callback?.();
	}
	titles(): string[] {
		return this.items.flatMap((item) => (item === 'separator' ? [] : [item.title]));
	}
}

export class Modal {
	static openModals: Modal[] = [];
	containerEl = createDiv({ cls: 'modal-container' });
	modalEl = this.containerEl.createDiv({ cls: 'modal' });
	titleEl = this.modalEl.createDiv({ cls: 'modal-title' });
	contentEl = this.modalEl.createDiv({ cls: 'modal-content' });
	scope = new Scope();

	constructor(public app: App) {}

	static closeAll(): void {
		for (const modal of [...Modal.openModals]) modal.close();
	}

	/** Test helper: the most recently opened modal of a plugin modal class. */
	static latest<T>(type: abstract new (...args: never[]) => T): T {
		const modal = [...Modal.openModals]
			.reverse()
			.find((candidate) => candidate instanceof type);
		if (!modal) throw new Error(`No open ${type.name}`);
		return modal as unknown as T;
	}

	open(): void {
		Modal.openModals.push(this);
		document.body.appendChild(this.containerEl);
		this.onOpen();
	}

	close(): void {
		const index = Modal.openModals.indexOf(this);
		if (index === -1) return;
		Modal.openModals.splice(index, 1);
		this.containerEl.remove();
		this.onClose();
	}

	onOpen(): void {}
	onClose(): void {}
}

export abstract class FuzzySuggestModal<T> extends Modal {
	placeholder = '';
	setPlaceholder(placeholder: string): void {
		this.placeholder = placeholder;
	}
	abstract getItems(): T[];
	abstract getItemText(item: T): string;
	abstract onChooseItem(item: T, evt: MouseEvent | KeyboardEvent): void;

	/** Test helper: mimics Obsidian, which closes the modal before calling onChooseItem. */
	choose(item: T): void {
		this.close();
		this.onChooseItem(item, new MouseEvent('click'));
	}
}

abstract class ValueComponent<T> {
	protected changeHandler: ((value: T) => unknown) | null = null;
	disabled = false;
	onChange(cb: (value: T) => unknown): this {
		this.changeHandler = cb;
		return this;
	}
	setDisabled(disabled: boolean): this {
		this.disabled = disabled;
		return this;
	}
}

export class TextComponent extends ValueComponent<string> {
	inputEl: HTMLInputElement;
	constructor(containerEl: HTMLElement) {
		super();
		this.inputEl = containerEl.createEl('input', { type: 'text' });
		this.inputEl.addEventListener('input', () => this.changeHandler?.(this.inputEl.value));
	}
	setValue(value: string): this {
		this.inputEl.value = value;
		return this;
	}
	getValue(): string {
		return this.inputEl.value;
	}
	setPlaceholder(placeholder: string): this {
		this.inputEl.placeholder = placeholder;
		return this;
	}
}

export class SearchComponent extends TextComponent {
	clearButtonEl: HTMLElement;
	containerEl: HTMLElement;
	constructor(parent: HTMLElement) {
		const container = parent.createDiv({ cls: 'search-input-container' });
		super(container);
		this.containerEl = container;
		this.inputEl.type = 'search';
		this.clearButtonEl = container.createDiv({ cls: 'search-input-clear-button' });
		this.clearButtonEl.addEventListener('click', () => {
			this.setValue('');
			this.changeHandler?.('');
		});
	}
}

export class ToggleComponent extends ValueComponent<boolean> {
	value = false;
	tooltip = '';
	setTooltip(tooltip: string): this {
		this.tooltip = tooltip;
		return this;
	}
	toggleEl = createDiv({ cls: 'checkbox-container' });
	setValue(value: boolean): this {
		this.value = value;
		return this;
	}
	getValue(): boolean {
		return this.value;
	}
	/** Test helper. */
	toggle(): void {
		this.value = !this.value;
		this.changeHandler?.(this.value);
	}
}

export class DropdownComponent extends ValueComponent<string> {
	selectEl = createEl('select');
	options: Record<string, string> = {};
	addOptions(options: Record<string, string>): this {
		Object.assign(this.options, options);
		return this;
	}
	addOption(value: string, display: string): this {
		this.options[value] = display;
		const option = this.selectEl.createEl('option', { text: display });
		option.value = value;
		return this;
	}
	setValue(value: string): this {
		this.selectEl.value = value;
		(this as { current?: string }).current = value;
		return this;
	}
	getValue(): string {
		return (this as { current?: string }).current ?? '';
	}
	/** Test helper. */
	select(value: string): void {
		this.setValue(value);
		this.changeHandler?.(value);
	}
}

export class SliderComponent extends ValueComponent<number> {
	value = 0;
	setLimits(_min: number, _max: number, _step: number): this {
		return this;
	}
	setValue(value: number): this {
		this.value = value;
		return this;
	}
	getValue(): number {
		return this.value;
	}
}

export class ButtonComponent {
	buttonEl = createEl('button');
	private handler: (() => unknown) | null = null;
	constructor(containerEl?: HTMLElement) {
		containerEl?.appendChild(this.buttonEl);
		this.buttonEl.addEventListener('click', () => void this.handler?.());
	}
	setButtonText(text: string): this {
		this.buttonEl.textContent = text;
		return this;
	}
	setCta(): this {
		this.buttonEl.classList.add('mod-cta');
		return this;
	}
	setWarning(): this {
		this.buttonEl.classList.add('mod-warning');
		return this;
	}
	setDestructive(): this {
		this.buttonEl.classList.add('mod-destructive');
		return this;
	}
	setIcon(_icon: string): this {
		return this;
	}
	setTooltip(_tooltip: string): this {
		return this;
	}
	onClick(cb: () => unknown): this {
		this.handler = cb;
		return this;
	}
}

export class ExtraButtonComponent extends ButtonComponent {}

export class Setting {
	static all: Setting[] = [];
	settingEl: HTMLElement;
	nameEl: HTMLElement;
	descEl: HTMLElement;
	controlEl: HTMLElement;
	components: unknown[] = [];
	isHeading = false;

	constructor(containerEl: HTMLElement) {
		this.settingEl = containerEl.createDiv({ cls: 'setting-item' });
		this.nameEl = this.settingEl.createDiv({ cls: 'setting-item-name' });
		this.descEl = this.settingEl.createDiv({ cls: 'setting-item-description' });
		this.controlEl = this.settingEl.createDiv({ cls: 'setting-item-control' });
		Setting.all.push(this);
	}

	setName(name: string): this {
		this.nameEl.textContent = name;
		return this;
	}
	setDesc(desc: string): this {
		this.descEl.textContent = desc;
		return this;
	}
	setHeading(): this {
		this.isHeading = true;
		return this;
	}
	setClass(cls: string): this {
		this.settingEl.classList.add(cls);
		return this;
	}
	private add<T>(component: T, cb: (component: T) => unknown): this {
		this.components.push(component);
		cb(component);
		return this;
	}
	addText(cb: (component: TextComponent) => unknown): this {
		return this.add(new TextComponent(this.controlEl), cb);
	}
	addToggle(cb: (component: ToggleComponent) => unknown): this {
		return this.add(new ToggleComponent(), cb);
	}
	addDropdown(cb: (component: DropdownComponent) => unknown): this {
		return this.add(new DropdownComponent(), cb);
	}
	addSlider(cb: (component: SliderComponent) => unknown): this {
		return this.add(new SliderComponent(), cb);
	}
	addButton(cb: (component: ButtonComponent) => unknown): this {
		return this.add(new ButtonComponent(this.controlEl), cb);
	}
	addExtraButton(cb: (component: ExtraButtonComponent) => unknown): this {
		return this.add(new ExtraButtonComponent(this.controlEl), cb);
	}
}

export class PluginSettingTab {
	containerEl = createDiv();
	settingItems: unknown[] = [];
	updateCount = 0;
	refreshCount = 0;
	constructor(
		public app: App,
		public plugin: Plugin,
	) {}
	display(): void {}
	hide(): void {}
	getSettingDefinitions(): unknown[] {
		return [];
	}
	/** Like Obsidian: stores the definitions; the test renderer draws them. */
	update(): void {
		this.updateCount += 1;
		this.settingItems = this.getSettingDefinitions();
	}
	refreshDomState(): void {
		this.refreshCount += 1;
	}
	getControlValue(_key: string): unknown {
		return undefined;
	}
	setControlValue(_key: string, _value: unknown): void | Promise<void> {}
}

export const Platform = { isMobile: false, isPhone: false, isDesktop: true, isDesktopApp: true };

export function setIcon(el: HTMLElement, icon: string): void {
	el.setAttribute('data-icon', icon);
}

export const Keymap = {
	isModEvent(event?: MouseEvent | KeyboardEvent | null): PaneType | boolean {
		if (!event) return false;
		return event.ctrlKey || event.metaKey ? 'tab' : false;
	},
};
