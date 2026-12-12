import { SearchComponent, type Component } from 'obsidian';
import { SEARCH_DEBOUNCE_MS } from '../constants';
import type { SearchScope } from '../types/Settings';
import { debounce } from '../utils/debounce';

export interface SearchBarHandlers {
	/** Called with the debounced query; empty queries are delivered immediately. */
	onQuery: (query: string) => void;
	onSubmit: () => void;
	onArrowDown: () => void;
	onScopeChange: (scope: SearchScope) => void;
}

/** Search input with a clear button and an optional collection scope switch. */
export class SearchBar {
	readonly el: HTMLElement;
	private readonly search: SearchComponent;
	private readonly scopeEl: HTMLElement;
	private readonly vaultChip: HTMLButtonElement;
	private readonly collectionChip: HTMLButtonElement;
	private readonly statusEl: HTMLElement;
	private readonly emit = debounce(
		(query: string) => this.handlers.onQuery(query),
		SEARCH_DEBOUNCE_MS,
	);

	constructor(
		parent: HTMLElement,
		owner: Component,
		private readonly handlers: SearchBarHandlers,
	) {
		this.el = parent.createDiv({ cls: 'noteshelf-search' });
		this.search = new SearchComponent(this.el);
		this.search.setPlaceholder('Search');
		this.search.inputEl.addClass('noteshelf-search-input');
		this.search.inputEl.setAttr('aria-label', 'Search notes');
		this.search.onChange((value) => {
			if (value.trim().length === 0) {
				this.emit.cancel();
				this.handlers.onQuery('');
			} else {
				this.emit(value);
			}
		});

		owner.registerDomEvent(this.search.inputEl, 'keydown', (event: KeyboardEvent) => {
			if (event.isComposing) return;
			if (event.key === 'ArrowDown') {
				event.preventDefault();
				this.emit.flush();
				this.handlers.onArrowDown();
			} else if (event.key === 'Enter') {
				event.preventDefault();
				this.emit.flush();
				this.handlers.onSubmit();
			} else if (event.key === 'Escape' && this.search.getValue() !== '') {
				event.preventDefault();
				event.stopPropagation();
				this.clear();
			}
		});

		this.scopeEl = this.el.createDiv({ cls: 'noteshelf-search-scope noteshelf-hidden' });
		this.vaultChip = this.scopeEl.createEl('button', {
			cls: 'noteshelf-chip',
			text: 'All notes',
		});
		this.collectionChip = this.scopeEl.createEl('button', { cls: 'noteshelf-chip' });
		this.vaultChip.addEventListener('click', () => this.handlers.onScopeChange('vault'));
		this.collectionChip.addEventListener('click', () =>
			this.handlers.onScopeChange('collection'),
		);
		this.statusEl = this.el.createDiv({
			cls: 'noteshelf-search-status',
			attr: { 'aria-live': 'polite' },
		});
	}

	get value(): string {
		return this.search.getValue();
	}

	focus(selectAll = true): void {
		this.search.inputEl.focus();
		if (selectAll) this.search.inputEl.select();
	}

	clear(): void {
		this.emit.cancel();
		this.search.setValue('');
		this.handlers.onQuery('');
	}

	setValue(query: string): void {
		if (this.search.getValue() !== query) this.search.setValue(query);
	}

	/** Shows the scope switch only while searching with a collection selected. */
	setScope(options: { visible: boolean; scope: SearchScope; collectionName: string }): void {
		this.scopeEl.toggleClass('noteshelf-hidden', !options.visible);
		if (!options.visible) return;
		this.collectionChip.setText(`In “${options.collectionName}”`);
		this.vaultChip.toggleClass('is-active', options.scope === 'vault');
		this.collectionChip.toggleClass('is-active', options.scope === 'collection');
		this.vaultChip.setAttr('aria-pressed', String(options.scope === 'vault'));
		this.collectionChip.setAttr('aria-pressed', String(options.scope === 'collection'));
	}

	setStatus(text: string): void {
		this.statusEl.setText(text);
	}

	destroy(): void {
		this.emit.cancel();
	}
}
