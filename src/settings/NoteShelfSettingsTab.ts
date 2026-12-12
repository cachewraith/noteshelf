import { PluginSettingTab, Setting, type App, type Plugin } from 'obsidian';
import { SORT_LABELS } from '../components/ContextMenu';
import { RECENT_LIMIT_MAX, RECENT_LIMIT_MIN } from '../constants';
import { ConfirmModal } from '../modals/ConfirmModal';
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
		this.renderMaintenance(containerEl);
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
