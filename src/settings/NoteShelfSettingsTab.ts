import { Notice, Platform, PluginSettingTab, Setting, type App, type Plugin } from 'obsidian';
import { formatLabelList, parseLabelList } from '../board/labels';
import { formatColumnList, isValidPropertyName, parseColumnList } from '../board/stages';
import { SORT_LABELS } from '../components/ContextMenu';
import { RECENT_LIMIT_MAX, RECENT_LIMIT_MIN } from '../constants';
import { claudeCodeCommand, httpClientConfig, stdioBridgeConfig } from '../mcp/clientConfig';
import { ConfirmModal } from '../modals/ConfirmModal';
import { MCP_PORT_MAX, MCP_PORT_MIN } from '../utils/validation';
import { FolderSuggestModal } from '../modals/FolderSuggestModal';
import type { NoteShelfContext } from '../context';
import type { DefaultSection, NoteShelfSettings, SortOrder } from '../types/Settings';
import { markDestructive } from '../utils/obsidianCompat';

const DEFAULT_SECTION_LABELS: Record<DefaultSection, string> = {
	last: 'Last used',
	all: 'All notes',
	recent: 'Recently edited',
	pinned: 'Pinned',
	created: 'Recently created',
	collection: 'Default collection',
};

export class NoteShelfSettingsTab extends PluginSettingTab {
	constructor(
		app: App,
		private readonly plugin: Plugin & NoteShelfContext,
	) {
		super(app, plugin);
	}

	override display(): void {
		const { containerEl } = this;
		containerEl.empty();
		containerEl.addClass('noteshelf-settings');
		this.renderAppearance(containerEl);
		this.renderNavigation(containerEl);
		this.renderBehavior(containerEl);
		this.renderSearch(containerEl);
		this.renderBoards(containerEl);
		this.renderAi(containerEl);
		this.renderMaintenance(containerEl);
	}

	override hide(): void {
		this.unsubscribeStatus?.();
		this.unsubscribeStatus = null;
	}

	private unsubscribeStatus: (() => void) | null = null;

	private copy(text: string, what: string): void {
		void navigator.clipboard.writeText(text).then(
			() => new Notice(`${what} copied. It contains your access token; keep it private.`),
			() => new Notice('Could not copy to the clipboard.'),
		);
	}

	private renderBoards(el: HTMLElement): void {
		new Setting(el).setName('Boards').setHeading();
		new Setting(el)
			.setName('Status property')
			.setDesc(
				"Frontmatter property that holds a task's stage. Moving a card changes only this property.",
			)
			.addText((text) =>
				text.setValue(this.value.statusProperty).onChange((value) => {
					if (isValidPropertyName(value)) this.save({ statusProperty: value.trim() });
				}),
			);
		new Setting(el)
			.setName('Default stages')
			.setDesc('Stages for new boards, separated by commas. Each board can change its own.')
			.addText((text) =>
				text.setValue(formatColumnList(this.value.defaultColumns)).onChange((value) => {
					const result = parseColumnList(value);
					if (result.ok) this.save({ defaultColumns: result.columns });
				}),
			);

		const boards = Object.entries(this.value.boards).sort(([a], [b]) => a.localeCompare(b));
		if (boards.length === 0) {
			new Setting(el)
				.setName('No boards yet')
				.setDesc('Right-click a collection and choose “Open as board”.');
			return;
		}
		for (const [path, board] of boards) {
			new Setting(el)
				.setName(path)
				.setDesc(
					`${formatColumnList(board.columns)}${board.shareWithAi ? ' · Shared with AI' : ''}`,
				)
				.addText((text) =>
					text
						.setPlaceholder('AI labels, e.g. #ai')
						.setValue(formatLabelList(board.aiLabels))
						.onChange((value) => {
							const result = parseLabelList(value);
							if (result.ok) this.plugin.boards.setAiLabels(path, result.labels);
						}),
				)
				.addToggle((toggle) =>
					toggle.setValue(board.shareWithAi).onChange((value) => {
						this.plugin.boards.setShareWithAi(path, value);
						this.display();
					}),
				)
				.addExtraButton((button) =>
					button
						.setIcon('kanban')
						.setTooltip('Open board')
						.onClick(() => void this.plugin.openBoard(path)),
				)
				.addExtraButton((button) =>
					button
						.setIcon('trash-2')
						.setTooltip('Remove board (notes are kept)')
						.onClick(() => {
							this.plugin.boards.removeBoard(path);
							this.display();
						}),
				);
		}
	}

	private renderAi(el: HTMLElement): void {
		new Setting(el).setName('AI access over MCP').setHeading();
		if (!Platform.isDesktopApp) {
			new Setting(el)
				.setName('Desktop only')
				.setDesc('AI access needs the Obsidian desktop app. Boards work on every device.');
			return;
		}
		new Setting(el)
			.setName('Allow AI clients to work with boards')
			.setDesc(
				'Runs a Model Context Protocol server on this computer at 127.0.0.1 (never on the network). MCP clients such as Claude Code can then read shared projects and move, create and comment on tasks. They cannot delete notes. Off by default.',
			)
			.addToggle((toggle) =>
				toggle.setValue(this.value.mcpEnabled).onChange((value) => {
					this.save({ mcpEnabled: value });
					this.display();
				}),
			);
		if (!this.value.mcpEnabled) return;

		const status = new Setting(el).setName('Status');
		const updateStatus = (): void => {
			const current = this.plugin.mcp.status;
			const text =
				current.state === 'listening'
					? `Listening on ${this.plugin.mcp.endpoint}${current.clientName ? ` · last client: ${current.clientName}` : ''}`
					: current.state === 'error'
						? `Not running: ${current.error ?? 'unknown error'}`
						: current.state === 'starting'
							? 'Starting…'
							: 'Off';
			status.setDesc(text);
		};
		updateStatus();
		this.unsubscribeStatus?.();
		this.unsubscribeStatus = this.plugin.mcp.onChange(updateStatus);

		new Setting(el)
			.setName('Port')
			.setDesc(`Local port of the server, between ${MCP_PORT_MIN} and ${MCP_PORT_MAX}.`)
			.addText((text) =>
				text.setValue(String(this.value.mcpPort)).onChange((value) => {
					const port = Number(value);
					if (Number.isInteger(port) && port >= MCP_PORT_MIN && port <= MCP_PORT_MAX)
						this.save({ mcpPort: port });
				}),
			);
		new Setting(el)
			.setName('Access token')
			.setDesc(
				"Clients must send this token. It is stored in this vault's plugin data. Regenerate it to disconnect every client.",
			)
			.addButton((button) =>
				button.setButtonText('Copy').onClick(() => this.copy(this.value.mcpToken, 'Token')),
			)
			.addButton((button) =>
				markDestructive(button.setButtonText('Regenerate')).onClick(async () => {
					const confirmed = await ConfirmModal.open(this.app, {
						title: 'Regenerate the access token?',
						message:
							'Connected AI clients stop working until you give them the new token.',
						confirmText: 'Regenerate',
						destructive: true,
					});
					if (!confirmed) return;
					this.plugin.mcp.regenerateToken();
					this.display();
				}),
			);
		this.toggle(
			el,
			'Ask before applying AI changes',
			'Show a confirmation in Obsidian before an AI moves, creates or comments on a task.',
			'mcpRequireApproval',
		);
		new Setting(el)
			.setName('Connect a client')
			.setDesc(
				'Claude Code: run the command in a terminal. Claude Desktop and other clients that start local servers: add the bridge configuration (needs Node.js). Clients that accept a URL: use the HTTP configuration.',
			)
			.addButton((button) =>
				button
					.setButtonText('Claude Code command')
					.onClick(() =>
						this.copy(
							claudeCodeCommand(this.plugin.mcp.endpoint, this.value.mcpToken),
							'Command',
						),
					),
			)
			.addButton((button) =>
				button
					.setButtonText('Bridge config')
					.onClick(() =>
						this.copy(
							stdioBridgeConfig(this.plugin.mcp.endpoint, this.value.mcpToken),
							'Configuration',
						),
					),
			)
			.addButton((button) =>
				button
					.setButtonText('HTTP config')
					.onClick(() =>
						this.copy(
							httpClientConfig(this.plugin.mcp.endpoint, this.value.mcpToken),
							'Configuration',
						),
					),
			);
		new Setting(el)
			.setName('Shared projects')
			.setDesc(
				'AI clients only see boards you share, under Boards above or in the AI context panel.',
			)
			.addButton((button) =>
				button
					.setButtonText('Open AI context panel')
					.onClick(() => void this.plugin.openAiPanel()),
			);
	}

	private get value(): Readonly<NoteShelfSettings> {
		return this.plugin.settingsStore.value;
	}

	private save(patch: Partial<NoteShelfSettings>): void {
		this.plugin.settingsStore.update(patch);
	}

	private toggle(
		parent: HTMLElement,
		name: string,
		description: string,
		key: {
			[K in keyof NoteShelfSettings]: NoteShelfSettings[K] extends boolean ? K : never;
		}[keyof NoteShelfSettings],
	): void {
		new Setting(parent)
			.setName(name)
			.setDesc(description)
			.addToggle((toggle) =>
				toggle.setValue(this.value[key]).onChange((value) => this.save({ [key]: value })),
			);
	}

	private renderAppearance(el: HTMLElement): void {
		new Setting(el).setName('Appearance').setHeading();
		new Setting(el)
			.setName('Collection layout')
			.setDesc('Show collections as cards, or as a simple list.')
			.addDropdown((dropdown) =>
				dropdown
					.addOptions({ grid: 'Cards', list: 'List' })
					.setValue(this.value.cardLayout)
					.onChange((value) =>
						this.save({ cardLayout: value === 'list' ? 'list' : 'grid' }),
					),
			);
		this.toggle(
			el,
			'Compact layout',
			'Tighter spacing and smaller cards for narrow sidebars.',
			'compactMode',
		);
		this.toggle(
			el,
			'Show counts',
			'Show the number of notes on collections and lists.',
			'showFolderCounts',
		);
		this.toggle(
			el,
			'Show note previews',
			'Show a line of text from each note in the list.',
			'showNotePreviews',
		);
		this.toggle(el, 'Show icons', 'Show icons on collections, lists and notes.', 'showIcons');
		this.toggle(
			el,
			'Group notes by date',
			'Group notes under Today, Yesterday, Previous 7 days and so on when sorted by date.',
			'groupByDate',
		);
		new Setting(el)
			.setName('Accent color')
			.setDesc('Use the warm NoteShelf accent, or the accent color of your theme.')
			.addDropdown((dropdown) =>
				dropdown
					.addOptions({ noteshelf: 'NoteShelf yellow', theme: 'Theme accent' })
					.setValue(this.value.accentSource)
					.onChange((value) =>
						this.save({ accentSource: value === 'theme' ? 'theme' : 'noteshelf' }),
					),
			);
		new Setting(el)
			.setName('Animations')
			.setDesc('Follow your system setting, or always reduce motion.')
			.addDropdown((dropdown) =>
				dropdown
					.addOptions({ system: 'Follow system', reduced: 'Reduce motion' })
					.setValue(this.value.motion)
					.onChange((value) =>
						this.save({ motion: value === 'reduced' ? 'reduced' : 'system' }),
					),
			);
	}

	private renderNavigation(el: HTMLElement): void {
		new Setting(el).setName('Navigation').setHeading();
		new Setting(el)
			.setName('Default section')
			.setDesc('What NoteShelf shows when Obsidian starts.')
			.addDropdown((dropdown) =>
				dropdown
					.addOptions(DEFAULT_SECTION_LABELS)
					.setValue(this.value.defaultSection)
					.onChange((value) => {
						const section = (
							Object.keys(DEFAULT_SECTION_LABELS) as DefaultSection[]
						).find((candidate) => candidate === value);
						if (section) this.save({ defaultSection: section });
						this.display();
					}),
			);

		if (this.value.defaultSection === 'collection') {
			const current = this.value.defaultCollection;
			new Setting(el)
				.setName('Default collection')
				.setDesc(
					current === '' ? 'No collection chosen. All notes is shown instead.' : current,
				)
				.addButton((button) =>
					button.setButtonText('Choose…').onClick(async () => {
						const folder = await FolderSuggestModal.pick(
							this.app,
							this.plugin.vault.getAllFolders(),
							'Choose the default collection…',
						);
						if (folder) {
							this.save({ defaultCollection: folder.path });
							this.display();
						}
					}),
				)
				.addExtraButton((button) =>
					button
						.setIcon('x')
						.setTooltip('Clear')
						.onClick(() => {
							this.save({ defaultCollection: '' });
							this.display();
						}),
				);
		}

		const limitDescription = (value: number): string =>
			`How many notes Recently edited and Recently created show. Currently ${value}.`;
		const limit = new Setting(el)
			.setName('Recent notes limit')
			.setDesc(limitDescription(this.value.recentLimit));
		limit.addSlider((slider) =>
			slider
				.setLimits(RECENT_LIMIT_MIN, RECENT_LIMIT_MAX, 5)
				.setValue(this.value.recentLimit)
				.onChange((value) => {
					this.save({ recentLimit: value });
					limit.setDesc(limitDescription(value));
				}),
		);
		new Setting(el).setName('Sort notes by').addDropdown((dropdown) =>
			dropdown
				.addOptions(SORT_LABELS)
				.setValue(this.value.sortOrder)
				.onChange((value) => {
					const order = (Object.keys(SORT_LABELS) as SortOrder[]).find(
						(candidate) => candidate === value,
					);
					if (order) this.save({ sortOrder: order });
				}),
		);
		this.toggle(
			el,
			'Include notes from subfolders',
			'When a collection is selected, also list notes stored in its subfolders.',
			'includeSubfolderNotes',
		);
	}

	private renderBehavior(el: HTMLElement): void {
		new Setting(el).setName('Behavior').setHeading();
		new Setting(el)
			.setName('Open notes in')
			.setDesc('Hold Ctrl (Cmd on macOS) while clicking to always open a new tab.')
			.addDropdown((dropdown) =>
				dropdown
					.addOptions({ active: 'Current tab', 'new-tab': 'New tab' })
					.setValue(this.value.openMode)
					.onChange((value) =>
						this.save({ openMode: value === 'new-tab' ? 'new-tab' : 'active' }),
					),
			);
		this.toggle(
			el,
			'Confirm before deleting empty folders',
			'Folders that contain anything always ask for confirmation.',
			'confirmFolderDelete',
		);
		this.toggle(
			el,
			'Show pinned',
			'Show the Pinned list and keep pinned notes at the top of collections.',
			'showPinnedSection',
		);
		this.toggle(
			el,
			'Show recently edited',
			'Show the Recently edited list.',
			'showRecentlyEdited',
		);
		this.toggle(
			el,
			'Show recently created',
			'Show the Recently created list.',
			'showRecentlyCreated',
		);
	}

	private renderSearch(el: HTMLElement): void {
		new Setting(el).setName('Search').setHeading();
		this.toggle(
			el,
			'Search note contents',
			'Match text inside notes as well as titles, tags and folders. Turn off to use less memory in very large vaults.',
			'searchContent',
		);
		new Setting(el)
			.setName('Default search scope')
			.setDesc(
				'When a collection is selected, search the whole vault or only that collection.',
			)
			.addDropdown((dropdown) =>
				dropdown
					.addOptions({ vault: 'All notes', collection: 'Selected collection' })
					.setValue(this.value.searchScope)
					.onChange((value) =>
						this.save({ searchScope: value === 'collection' ? 'collection' : 'vault' }),
					),
			);
	}

	private renderMaintenance(el: HTMLElement): void {
		new Setting(el).setName('Maintenance').setHeading();
		new Setting(el)
			.setName('Refresh navigation')
			.setDesc('Re-read folders and notes. Useful after large changes made outside Obsidian.')
			.addButton((button) =>
				button.setButtonText('Refresh').onClick(() => this.plugin.refresh()),
			);
		new Setting(el)
			.setName('Rebuild search index')
			.setDesc('Clear the search index. Note contents are read again on the next search.')
			.addButton((button) =>
				button.setButtonText('Rebuild').onClick(() => this.plugin.rebuildSearchIndex()),
			);
		new Setting(el)
			.setName('Reset settings')
			.setDesc(
				'Restore every setting to its default. Pinned notes and collection colors are kept.',
			)
			.addButton((button) =>
				markDestructive(button.setButtonText('Reset')).onClick(async () => {
					const confirmed = await ConfirmModal.open(this.app, {
						title: 'Reset NoteShelf settings?',
						message:
							'All preferences return to their defaults. Pinned notes and collection colors are kept.',
						confirmText: 'Reset',
						destructive: true,
					});
					if (!confirmed) return;
					this.plugin.settingsStore.resetPreferences();
					this.display();
				}),
			);
	}
}
