import { setIcon } from 'obsidian';
import type { Collection } from '../types/Collection';
import type { AccentColor } from '../types/Settings';

export interface CardDisplayOptions {
	selected: boolean;
	showCounts: boolean;
	includeSubfolders: boolean;
}

function pluralize(count: number, singular: string, plural: string): string {
	return `${count} ${count === 1 ? singular : plural}`;
}

/** One folder shown as a card. Only changed parts of the DOM are touched on update. */
export class CollectionCard {
	readonly el: HTMLElement;
	private readonly countEl: HTMLElement;
	private readonly countValueEl: HTMLElement;
	private readonly countLabelEl: HTMLElement;
	private readonly nameEl: HTMLElement;
	private readonly metaEl: HTMLElement;
	private readonly drillEl: HTMLButtonElement;
	private color: AccentColor = 'default';
	private signature = '';

	constructor(
		parent: HTMLElement,
		readonly path: string,
	) {
		this.el = parent.createDiv({
			cls: 'noteshelf-card',
			attr: { role: 'button', tabindex: '0', 'data-path': path },
		});
		// Laid out with CSS grid: icon and count on top, then the name and footer
		// in the card layout, or one row in the list and compact layouts.
		const icon = this.el.createDiv({ cls: 'noteshelf-card-icon' });
		setIcon(icon, 'folder');
		this.countEl = this.el.createDiv({ cls: 'noteshelf-card-count' });
		this.countValueEl = this.countEl.createSpan();
		// Read by screen readers only; the visible card shows just the number.
		this.countLabelEl = this.countEl.createSpan({ cls: 'noteshelf-sr-only' });
		this.nameEl = this.el.createDiv({ cls: 'noteshelf-card-name' });
		const footer = this.el.createDiv({ cls: 'noteshelf-card-footer' });
		this.metaEl = footer.createDiv({ cls: 'noteshelf-card-meta' });
		this.drillEl = footer.createEl('button', {
			cls: ['clickable-icon', 'noteshelf-card-drill'],
			attr: { type: 'button', 'data-action': 'drill' },
		});
		setIcon(this.drillEl, 'chevron-right');
	}

	update(collection: Collection, options: CardDisplayOptions): void {
		const count = options.includeSubfolders ? collection.totalNoteCount : collection.noteCount;
		const signature = [
			collection.name,
			count,
			collection.childCount,
			collection.color,
			options.selected,
			options.showCounts,
		].join('\u0000');
		if (signature === this.signature) return;
		this.signature = signature;

		this.nameEl.setText(collection.name);
		this.countValueEl.setText(String(count));
		this.countLabelEl.setText(count === 1 ? ' note' : ' notes');
		this.countEl.toggleClass('noteshelf-hidden', !options.showCounts);

		const folderLabel =
			collection.childCount > 0 ? pluralize(collection.childCount, 'folder', 'folders') : '';
		this.metaEl.setText(folderLabel);
		this.el.toggleClass('has-children', collection.childCount > 0);
		this.drillEl.toggleClass('noteshelf-hidden', collection.childCount === 0);
		this.drillEl.setAttr('aria-label', `Show folders in ${collection.name}`);

		this.el.toggleClass('is-selected', options.selected);
		this.el.setAttr('aria-current', options.selected ? 'true' : 'false');

		if (collection.color !== this.color) {
			this.el.removeClass(`noteshelf-accent-${this.color}`);
			this.color = collection.color;
		}
		this.el.addClass(`noteshelf-accent-${this.color}`);
	}
}
