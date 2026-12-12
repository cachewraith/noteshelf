import { setIcon, type Component } from 'obsidian';
import type { Collection } from '../types/Collection';
import { CollectionCard } from './CollectionCard';
import { renderEmptyState } from './EmptyState';

export interface CollectionGridHandlers {
	onSelect: (path: string) => void;
	onDrill: (path: string) => void;
	onNavigate: (path: string) => void;
	onContextMenu: (event: MouseEvent | KeyboardEvent, path: string) => void;
	onCreate: (parentPath: string) => void;
}

export interface Crumb {
	path: string;
	name: string;
}

export interface CollectionGridModel {
	collections: Collection[];
	selectedPath: string | null;
	browsePath: string;
	crumbs: Crumb[];
	showCounts: boolean;
	includeSubfolders: boolean;
}

/**
 * Collection cards for one folder level, with breadcrumbs for nested folders.
 * Cards are keyed by folder path and reused between updates.
 */
export class CollectionGrid {
	readonly el: HTMLElement;
	private readonly crumbsEl: HTMLElement;
	private readonly gridEl: HTMLElement;
	private readonly emptyEl: HTMLElement;
	private readonly cards = new Map<string, CollectionCard>();

	constructor(
		parent: HTMLElement,
		owner: Component,
		private readonly handlers: CollectionGridHandlers,
	) {
		this.el = parent.createDiv({ cls: 'noteshelf-collections-body' });
		this.crumbsEl = this.el.createEl('nav', {
			cls: 'noteshelf-breadcrumbs noteshelf-hidden',
			attr: { 'aria-label': 'Collection path' },
		});
		this.gridEl = this.el.createDiv({
			cls: 'noteshelf-collection-grid',
			attr: { role: 'list' },
		});
		this.emptyEl = this.el.createDiv({ cls: 'noteshelf-hidden' });

		owner.registerDomEvent(this.gridEl, 'click', (event) => {
			const target = this.resolveTarget(event.target);
			if (!target) return;
			if (target.action === 'drill') this.handlers.onDrill(target.path);
			else this.handlers.onSelect(target.path);
		});
		owner.registerDomEvent(this.gridEl, 'contextmenu', (event) => {
			const target = this.resolveTarget(event.target);
			if (!target) return;
			event.preventDefault();
			this.handlers.onSelect(target.path);
			this.handlers.onContextMenu(event, target.path);
		});
		owner.registerDomEvent(this.gridEl, 'keydown', (event) => this.handleKeydown(event));
	}

	update(model: CollectionGridModel): void {
		this.renderCrumbs(model);

		if (model.collections.length === 0) {
			this.gridEl.addClass('noteshelf-hidden');
			this.renderEmpty(model);
		} else {
			this.gridEl.removeClass('noteshelf-hidden');
			this.emptyEl.addClass('noteshelf-hidden');
		}

		const wanted = new Set(model.collections.map((collection) => collection.path));
		for (const [path, card] of this.cards) {
			if (!wanted.has(path)) {
				card.el.remove();
				this.cards.delete(path);
			}
		}

		let previous: HTMLElement | null = null;
		for (const collection of model.collections) {
			let card = this.cards.get(collection.path);
			if (!card) {
				card = new CollectionCard(this.gridEl, collection.path);
				this.cards.set(collection.path, card);
			}
			card.update(collection, {
				selected: collection.path === model.selectedPath,
				showCounts: model.showCounts,
				includeSubfolders: model.includeSubfolders,
			});
			const expected: Element | null = previous
				? previous.nextElementSibling
				: this.gridEl.firstElementChild;
			if (expected !== card.el) {
				if (previous) previous.after(card.el);
				else this.gridEl.prepend(card.el);
			}
			previous = card.el;
		}
	}

	private cardElements(): HTMLElement[] {
		return Array.from(this.gridEl.querySelectorAll<HTMLElement>('.noteshelf-card'));
	}

	private resolveTarget(
		target: EventTarget | null,
	): { path: string; action: string | null } | null {
		if (!(target instanceof Element)) return null;
		const cardEl = target.closest<HTMLElement>('.noteshelf-card');
		const path = cardEl?.getAttr('data-path');
		if (!cardEl || path === null || path === undefined) return null;
		const actionEl = target.closest<HTMLElement>('[data-action]');
		return { path, action: actionEl ? actionEl.getAttr('data-action') : null };
	}

	private handleKeydown(event: KeyboardEvent): void {
		const target = this.resolveTarget(event.target);
		if (!target || target.action !== null) return;
		const cards = this.cardElements();
		const index = cards.findIndex((el) => el.getAttr('data-path') === target.path);
		const columns = this.columnCount();
		let next: number;
		switch (event.key) {
			case 'Enter':
			case ' ':
				event.preventDefault();
				this.handlers.onSelect(target.path);
				return;
			case 'ContextMenu':
				event.preventDefault();
				this.handlers.onContextMenu(event, target.path);
				return;
			case 'ArrowRight':
				next = index + 1;
				break;
			case 'ArrowLeft':
				next = index - 1;
				break;
			case 'ArrowDown':
				next = index + columns;
				break;
			case 'ArrowUp':
				next = index - columns;
				break;
			case 'Home':
				next = 0;
				break;
			case 'End':
				next = cards.length - 1;
				break;
			default:
				if (event.key === 'F10' && event.shiftKey) {
					event.preventDefault();
					this.handlers.onContextMenu(event, target.path);
				}
				return;
		}
		event.preventDefault();
		cards[Math.max(0, Math.min(cards.length - 1, next))]?.focus();
	}

	private columnCount(): number {
		const cards = this.cardElements();
		const top = cards[0]?.offsetTop;
		if (top === undefined) return 1;
		let count = 0;
		for (const card of cards) {
			if (card.offsetTop !== top) break;
			count += 1;
		}
		return Math.max(1, count);
	}

	private renderCrumbs(model: CollectionGridModel): void {
		this.crumbsEl.empty();
		const visible = model.browsePath !== '';
		this.crumbsEl.toggleClass('noteshelf-hidden', !visible);
		if (!visible) return;

		const parent =
			model.crumbs.length > 1 ? (model.crumbs[model.crumbs.length - 2]?.path ?? '') : '';
		const back = this.crumbsEl.createEl('button', {
			cls: ['clickable-icon', 'noteshelf-crumb-back'],
			attr: { type: 'button', 'aria-label': 'Back' },
		});
		setIcon(back, 'chevron-left');
		back.addEventListener('click', () => this.handlers.onNavigate(parent));

		const all = this.crumbsEl.createEl('button', {
			cls: 'noteshelf-crumb',
			text: 'All',
			attr: { type: 'button' },
		});
		all.addEventListener('click', () => this.handlers.onNavigate(''));
		for (const crumb of model.crumbs) {
			this.crumbsEl.createSpan({ cls: 'noteshelf-crumb-separator', text: '/' });
			const isCurrent = crumb.path === model.browsePath;
			const button = this.crumbsEl.createEl('button', {
				cls: ['noteshelf-crumb', ...(isCurrent ? ['is-current'] : [])],
				text: crumb.name,
				attr: { type: 'button', ...(isCurrent ? { 'aria-current': 'location' } : {}) },
			});
			button.addEventListener('click', () => {
				if (isCurrent) this.handlers.onSelect(crumb.path);
				else this.handlers.onNavigate(crumb.path);
			});
		}
	}

	private renderEmpty(model: CollectionGridModel): void {
		this.emptyEl.empty();
		this.emptyEl.removeClass('noteshelf-hidden');
		const atRoot = model.browsePath === '';
		const name = model.crumbs[model.crumbs.length - 1]?.name ?? '';
		renderEmptyState(this.emptyEl, {
			icon: 'folder-open',
			title: atRoot ? 'No collections yet' : 'No subfolders',
			message: atRoot
				? 'Collections are the folders in your vault. Create one to start organizing notes.'
				: `“${name}” has no subfolders.`,
			action: {
				label: atRoot ? 'Create collection' : 'Create subfolder',
				onClick: () => this.handlers.onCreate(model.browsePath),
			},
			compact: !atRoot,
		});
	}
}
