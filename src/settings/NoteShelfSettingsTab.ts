import {
	Platform,
	PluginSettingTab,
	type App,
	type Plugin,
	type SettingDefinition,
	type SettingDefinitionItem,
	type SettingGroupItem,
} from 'obsidian';
import { formatLabelList, parseLabelList } from '../board/labels';
import { formatColumnList, parseColumnList } from '../board/stages';
import { SORT_LABELS } from '../components/ContextMenu';
import { RECENT_LIMIT_MAX, RECENT_LIMIT_MIN } from '../constants';
import type { NoteShelfContext } from '../context';
import { ClientSetupModal } from '../modals/ClientSetupModal';
import { ConfirmModal } from '../modals/ConfirmModal';
import type { DefaultSection, NoteShelfSettings } from '../types/Settings';
import { normalizeFolderPath } from '../utils/path';
import { MCP_PORT_MAX, MCP_PORT_MIN } from '../utils/validation';

const DEFAULT_SECTION_LABELS: Record<DefaultSection, string> = {
	last: 'Last used',
	all: 'All notes',
	recent: 'Recently edited',
	pinned: 'Pinned',
	created: 'Recently created',
	collection: 'Default collection',
};

type SettingsKey = keyof NoteShelfSettings;
type BooleanKey = {
	[K in SettingsKey]: NoteShelfSettings[K] extends boolean ? K : never;
}[SettingsKey];

function toggle(key: BooleanKey, name: string, desc: string): SettingDefinition {
	return { name, desc, control: { type: 'toggle', key } };
}

/**
 * NoteShelf's settings, built with Obsidian's declarative settings API so
 * they appear in the settings search. Values are read from and written to the
 * plugin's SettingsStore, which validates and persists them.
 */
export class NoteShelfSettingsTab extends PluginSettingTab {
	constructor(
		app: App,
		private readonly plugin: Plugin & NoteShelfContext,
	) {
		super(app, plugin);
		// Conditional settings follow the values they depend on without a re-render,
		// so fields keep their focus while the user types.
		plugin.register(plugin.settingsStore.onChange(() => this.refreshDomState()));
		// The board list is rebuilt only when board notes are added, removed or renamed.
		plugin.register(
			plugin.onDataChanged(() => {
				const signature = this.boardSignature();
				if (signature !== this.lastBoards) {
					this.lastBoards = signature;
					this.update();
				}
			}),
		);
		plugin.register(plugin.mcp.onChange(() => this.refreshDomState()));
	}

	private lastBoards = '';

	private boardSignature(): string {
		return this.plugin.boards
			.getBoardFiles()
			.map((file) => file.path)
			.join('\u0000');
	}

	private get value(): Readonly<NoteShelfSettings> {
		return this.plugin.settingsStore.value;
	}

	override getControlValue(key: string): unknown {
		const value = this.value[key as SettingsKey];
		if (key === 'defaultColumns') return formatColumnList(this.value.defaultColumns);
		return value;
	}

	override setControlValue(key: string, value: unknown): void {
		const patch = this.toPatch(key, value);
		if (patch) this.plugin.settingsStore.update(patch);
	}

	/** Converts a control value into a settings change, or null when it is not valid. */
	private toPatch(key: string, value: unknown): Partial<NoteShelfSettings> | null {
		switch (key) {
			case 'defaultColumns': {
				const result = typeof value === 'string' ? parseColumnList(value) : null;
				return result?.ok ? { defaultColumns: result.columns } : null;
			}
			case 'defaultCollection':
				return typeof value === 'string'
					? { defaultCollection: normalizeFolderPath(value) }
					: null;
			case 'mcpPort':
				return typeof value === 'number' &&
					Number.isInteger(value) &&
					value >= MCP_PORT_MIN &&
					value <= MCP_PORT_MAX
					? { mcpPort: value }
					: null;
			default:
				return key in this.value ? { [key]: value } : null;
		}
	}

	override getSettingDefinitions(): SettingDefinitionItem[] {
		return [
			this.appearance(),
			this.navigation(),
			this.behavior(),
			this.search(),
			this.boards(),
			this.boardList(),
			this.ai(),
			this.maintenance(),
		];
	}

	private appearance(): SettingDefinitionItem {
		return {
			type: 'group',
			heading: 'Appearance',
			items: [
				{
					name: 'Collection layout',
					desc: 'Show collections as cards, or as a simple list.',
					control: {
						type: 'dropdown',
						key: 'cardLayout',
						options: { grid: 'Cards', list: 'List' },
					},
				},
				toggle(
					'compactMode',
					'Compact layout',
					'Tighter spacing and smaller cards for narrow sidebars.',
				),
				toggle(
					'showFolderCounts',
					'Show counts',
					'Show the number of notes on collections and lists.',
				),
				toggle(
					'showNotePreviews',
					'Show note previews',
					'Show a line of text from each note in the list.',
				),
				toggle('showIcons', 'Show icons', 'Show icons on collections, lists and notes.'),
				toggle(
					'groupByDate',
					'Group notes by date',
					'Group notes under Today, Yesterday, Previous 7 days and so on when sorted by date.',
				),
				{
					name: 'Accent color',
					desc: 'Use the warm NoteShelf accent, or the accent color of your theme.',
					control: {
						type: 'dropdown',
						key: 'accentSource',
						options: { noteshelf: 'NoteShelf yellow', theme: 'Theme accent' },
					},
				},
				{
					name: 'Animations',
					desc: 'Follow your system setting, or always reduce motion.',
					control: {
						type: 'dropdown',
						key: 'motion',
						options: { system: 'Follow system', reduced: 'Reduce motion' },
					},
				},
			],
		};
	}

	private navigation(): SettingDefinitionItem {
		return {
			type: 'group',
			heading: 'Navigation',
			items: [
				{
					name: 'Default section',
					desc: 'What NoteShelf shows when Obsidian starts.',
					control: {
						type: 'dropdown',
						key: 'defaultSection',
						options: DEFAULT_SECTION_LABELS,
					},
				},
				{
					name: 'Default collection',
					desc: 'The collection shown at startup. When empty, All notes is shown.',
					visible: () => this.value.defaultSection === 'collection',
					control: {
						type: 'folder',
						key: 'defaultCollection',
						placeholder: 'Choose a folder',
					},
				},
				{
					name: 'Recent notes limit',
					desc: 'How many notes Recently edited and Recently created show.',
					control: {
						type: 'slider',
						key: 'recentLimit',
						min: RECENT_LIMIT_MIN,
						max: RECENT_LIMIT_MAX,
						step: 5,
						displayFormat: (value) => String(value),
					},
				},
				{
					name: 'Sort notes by',
					control: { type: 'dropdown', key: 'sortOrder', options: SORT_LABELS },
				},
				toggle(
					'includeSubfolderNotes',
					'Include notes from subfolders',
					'When a collection is selected, also list notes stored in its subfolders.',
				),
			],
		};
	}

	private behavior(): SettingDefinitionItem {
		return {
			type: 'group',
			heading: 'Behavior',
			items: [
				{
					name: 'Open notes in',
					desc: 'Hold Ctrl (Cmd on macOS) while clicking to always open a new tab.',
					control: {
						type: 'dropdown',
						key: 'openMode',
						options: { active: 'Current tab', 'new-tab': 'New tab' },
					},
				},
				toggle(
					'confirmFolderDelete',
					'Confirm before deleting empty folders',
					'Folders that contain anything always ask for confirmation.',
				),
				toggle(
					'showPinnedSection',
					'Show pinned',
					'Show the Pinned list and keep pinned notes at the top of collections.',
				),
				toggle(
					'showRecentlyEdited',
					'Show recently edited',
					'Show the Recently edited list.',
				),
				toggle(
					'showRecentlyCreated',
					'Show recently created',
					'Show the Recently created list.',
				),
			],
		};
	}

	private search(): SettingDefinitionItem {
		return {
			type: 'group',
			heading: 'Search',
			items: [
				toggle(
					'searchContent',
					'Search note contents',
					'Match text inside notes as well as titles, tags and folders. Turn off to use less memory in very large vaults.',
				),
				{
					name: 'Default search scope',
					desc: 'When a collection is selected, search the whole vault or only that collection.',
					control: {
						type: 'dropdown',
						key: 'searchScope',
						options: { vault: 'All notes', collection: 'Selected collection' },
					},
				},
			],
		};
	}

	private boards(): SettingDefinitionItem {
		return {
			type: 'group',
			heading: 'Boards',
			items: [
				{
					name: 'Open tasks in',
					desc: 'What clicking a card does. Hold Ctrl (Cmd on macOS) while clicking for the other one.',
					aliases: ['task', 'popup', 'card'],
					control: {
						type: 'dropdown',
						key: 'taskOpenMode',
						options: { popup: 'A popup', editor: 'The editor, at the task' },
					},
				},
				toggle(
					'openBoardsAsBoards',
					'Open board notes as boards',
					'When you open a board note, show it as a board. Turn off to open board notes in the editor and switch with “Switch between board and Markdown”.',
				),
				{
					name: 'Default stages',
					desc: 'Stages for new boards, separated by commas. Each board note can change its own headings.',
					control: {
						type: 'text',
						key: 'defaultColumns',
						validate: (value) => {
							const result = parseColumnList(value);
							return result.ok ? undefined : result.reason;
						},
					},
				},
			],
		};
	}

	/** One row per board note: AI labels, sharing and a shortcut to open it. */
	private boardList(): SettingDefinitionItem {
		const files = this.plugin.boards.getBoardFiles();
		return {
			type: 'list',
			id: 'board-list',
			heading: 'Your boards',
			emptyState:
				'No boards yet. Run “NoteShelf: Create board”, or right-click a collection and choose “New board”.',
			items: files.map((file): SettingGroupItem => this.boardRow(file.path)),
		};
	}

	private boardRow(path: string): SettingDefinition {
		const board = this.plugin.boards.getConfig(path);
		return {
			id: `board:${path}`,
			name: path,
			desc: 'AI labels (the tasks an AI may work on; empty means all), and whether AI clients can see this board.',
			aliases: ['board', 'kanban', 'project'],
			render: (setting) => {
				setting
					.addText((text) =>
						text
							.setPlaceholder('AI labels, e.g. #ai')
							.setValue(formatLabelList(board.aiLabels))
							.onChange((value) => {
								const result = parseLabelList(value);
								if (result.ok) this.plugin.boards.setAiLabels(path, result.labels);
							}),
					)
					.addToggle((control) =>
						control
							.setTooltip('Share with AI')
							.setValue(board.shareWithAi)
							.onChange((value) => this.plugin.boards.setShareWithAi(path, value)),
					)
					.addExtraButton((button) =>
						button
							.setIcon('kanban')
							.setTooltip('Open board')
							.onClick(() => void this.plugin.openBoard(path)),
					);
			},
		};
	}

	private ai(): SettingDefinitionItem {
		const enabled = (): boolean => Platform.isDesktopApp && this.value.mcpEnabled;
		return {
			type: 'group',
			heading: 'AI access over MCP',
			items: [
				{
					name: 'Desktop only',
					desc: 'AI access needs the Obsidian desktop app. Boards work on every device.',
					visible: !Platform.isDesktopApp,
				},
				{
					name: 'Allow AI clients to work with boards',
					desc: 'Runs a Model Context Protocol server on this computer at 127.0.0.1 (never on the network). MCP clients can then read shared projects and move, create and comment on tasks. They cannot delete notes. Off by default.',
					aliases: ['mcp', 'ai', 'assistant', 'claude'],
					visible: Platform.isDesktopApp,
					control: { type: 'toggle', key: 'mcpEnabled' },
				},
				{
					name: 'Status',
					visible: enabled,
					searchable: false,
					render: (setting) => {
						const update = (): void => {
							const status = this.plugin.mcp.status;
							setting.setDesc(
								status.state === 'listening'
									? `Listening on ${this.plugin.mcp.endpoint}${status.clientName ? ` · last client: ${status.clientName}` : ''}`
									: status.state === 'error'
										? `Not running: ${status.error ?? 'unknown error'}`
										: status.state === 'starting'
											? 'Starting…'
											: 'Off',
							);
						};
						update();
						return this.plugin.mcp.onChange(update);
					},
				},
				{
					name: 'Port',
					desc: `Local port of the server, between ${MCP_PORT_MIN} and ${MCP_PORT_MAX}.`,
					visible: enabled,
					control: {
						type: 'number',
						key: 'mcpPort',
						min: MCP_PORT_MIN,
						max: MCP_PORT_MAX,
						step: 1,
						validate: (value) =>
							Number.isInteger(value) &&
							value >= MCP_PORT_MIN &&
							value <= MCP_PORT_MAX
								? undefined
								: `Enter a whole number between ${MCP_PORT_MIN} and ${MCP_PORT_MAX}.`,
					},
				},
				toggleVisible(
					toggle(
						'mcpRequireApproval',
						'Ask before applying AI changes',
						'Show a confirmation in Obsidian before an AI moves, creates or comments on a task.',
					),
					enabled,
				),
				{
					name: 'Connect a client',
					desc: 'Show the setup for Claude Code, for clients that start local servers (through a bridge), and for clients that accept a URL. It contains your access token.',
					visible: enabled,
					action: () =>
						new ClientSetupModal(
							this.app,
							this.plugin.mcp.endpoint,
							this.plugin.mcp.ensureToken(),
						).open(),
				},
				{
					name: 'Regenerate access token',
					desc: "Clients must send this vault's token, stored in its plugin data. A new token disconnects every client.",
					visible: enabled,
					action: () => void this.regenerateToken(),
				},
				{
					name: 'Shared projects',
					desc: 'AI clients only see boards you share, under Your boards above or in the AI context panel.',
					visible: enabled,
					action: () => void this.plugin.openAiPanel(),
				},
			],
		};
	}

	private maintenance(): SettingDefinitionItem {
		return {
			type: 'group',
			heading: 'Maintenance',
			items: [
				{
					name: 'Refresh navigation',
					desc: 'Re-read folders and notes. Useful after large changes made outside Obsidian.',
					action: () => this.plugin.refresh(),
				},
				{
					name: 'Rebuild search index',
					desc: 'Clear the search index. Note contents are read again on the next search.',
					action: () => this.plugin.rebuildSearchIndex(),
				},
				{
					name: 'Reset settings',
					desc: 'Restore every setting to its default. Pinned notes, collection colors and boards are kept.',
					action: () => void this.resetSettings(),
				},
			],
		};
	}

	private async regenerateToken(): Promise<void> {
		const confirmed = await ConfirmModal.open(this.app, {
			title: 'Regenerate the access token?',
			message: 'Connected AI clients stop working until you give them the new token.',
			confirmText: 'Regenerate',
			destructive: true,
		});
		if (confirmed) this.plugin.mcp.regenerateToken();
	}

	private async resetSettings(): Promise<void> {
		const confirmed = await ConfirmModal.open(this.app, {
			title: 'Reset NoteShelf settings?',
			message:
				'All preferences return to their defaults. Pinned notes, collection colors and boards are kept.',
			confirmText: 'Reset',
			destructive: true,
		});
		if (!confirmed) return;
		this.plugin.settingsStore.resetPreferences();
		this.update();
	}
}

function toggleVisible(definition: SettingDefinition, visible: () => boolean): SettingDefinition {
	return { ...definition, visible };
}
