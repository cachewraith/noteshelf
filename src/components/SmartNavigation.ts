import { setIcon, type Component } from 'obsidian';
import type { SmartSectionId } from '../types/Navigation';

export interface SmartItem {
	id: SmartSectionId;
	label: string;
	icon: string;
	count: number;
	visible: boolean;
}

export const SMART_SECTION_META: Record<SmartSectionId, { label: string; icon: string }> = {
	all: { label: 'All notes', icon: 'notebook' },
	recent: { label: 'Recently edited', icon: 'clock' },
	pinned: { label: 'Pinned', icon: 'pin' },
	created: { label: 'Recently created', icon: 'calendar-plus' },
};

interface Row {
	el: HTMLElement;
	countEl: HTMLElement;
}

/** Built-in lists backed by real vault data: all notes, recent, pinned, created. */
export class SmartNavigation {
	readonly el: HTMLElement;
	private readonly rows = new Map<SmartSectionId, Row>();

	constructor(
		parent: HTMLElement,
		owner: Component,
		private readonly onSelect: (id: SmartSectionId) => void,
	) {
		this.el = parent.createDiv({ cls: 'noteshelf-smart-list', attr: { role: 'list' } });
		for (const [id, meta] of Object.entries(SMART_SECTION_META) as [
			SmartSectionId,
			{ label: string; icon: string },
		][]) {
			const el = this.el.createDiv({
				cls: 'noteshelf-smart-item',
				attr: { role: 'button', tabindex: '0', 'data-id': id },
			});
			const icon = el.createSpan({ cls: 'noteshelf-smart-icon' });
			setIcon(icon, meta.icon);
			el.createSpan({ cls: 'noteshelf-smart-label', text: meta.label });
			const countEl = el.createSpan({ cls: 'noteshelf-smart-count' });
			this.rows.set(id, { el, countEl });
		}

		owner.registerDomEvent(this.el, 'click', (event) => {
			const id = this.resolve(event.target);
			if (id) this.onSelect(id);
		});
		owner.registerDomEvent(this.el, 'keydown', (event) => {
			const id = this.resolve(event.target);
			if (!id) return;
			if (event.key === 'Enter' || event.key === ' ') {
				event.preventDefault();
				this.onSelect(id);
			} else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
				event.preventDefault();
				const visible = [...this.rows.values()]
					.map((row) => row.el)
					.filter((el) => !el.hasClass('noteshelf-hidden'));
				const index = visible.findIndex((el) => el.getAttr('data-id') === id);
				visible[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
			}
		});
	}

	update(items: SmartItem[], selectedId: SmartSectionId | null, showCounts: boolean): void {
		for (const item of items) {
			const row = this.rows.get(item.id);
			if (!row) continue;
			row.el.toggleClass('noteshelf-hidden', !item.visible);
			const selected = item.id === selectedId;
			row.el.toggleClass('is-selected', selected);
			row.el.setAttr('aria-current', selected ? 'true' : 'false');
			const count = showCounts ? String(item.count) : '';
			if (row.countEl.textContent !== count) row.countEl.setText(count);
		}
	}

	private resolve(target: EventTarget | null): SmartSectionId | null {
		if (!(target instanceof Element)) return null;
		const id = target.closest<HTMLElement>('.noteshelf-smart-item')?.getAttr('data-id');
		return id && id in SMART_SECTION_META ? (id as SmartSectionId) : null;
	}
}
