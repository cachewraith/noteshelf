import { setIcon } from 'obsidian';

/** A titled sidebar section that can optionally collapse. */
export class Section {
	readonly el: HTMLElement;
	readonly headerEl: HTMLElement;
	readonly titleEl: HTMLElement;
	readonly actionsEl: HTMLElement;
	readonly bodyEl: HTMLElement;
	private readonly toggleEl: HTMLElement | null = null;
	private collapsed = false;

	constructor(
		parent: HTMLElement,
		options: {
			cls: string;
			title: string;
			collapsible: boolean;
			onToggle?: (collapsed: boolean) => void;
		},
	) {
		this.el = parent.createEl('section', { cls: ['noteshelf-section', options.cls] });
		this.headerEl = this.el.createDiv({ cls: 'noteshelf-section-header' });

		if (options.collapsible) {
			const toggle = this.headerEl.createEl('button', {
				cls: 'noteshelf-section-toggle',
				attr: { 'aria-expanded': 'true' },
			});
			const chevron = toggle.createSpan({ cls: 'noteshelf-section-chevron' });
			setIcon(chevron, 'chevron-down');
			this.titleEl = toggle.createSpan({
				cls: 'noteshelf-section-title',
				text: options.title,
			});
			toggle.addEventListener('click', () => {
				this.setCollapsed(!this.collapsed);
				options.onToggle?.(this.collapsed);
			});
			this.toggleEl = toggle;
		} else {
			this.titleEl = this.headerEl.createSpan({
				cls: 'noteshelf-section-title',
				text: options.title,
			});
		}

		this.actionsEl = this.headerEl.createDiv({ cls: 'noteshelf-section-actions' });
		this.bodyEl = this.el.createDiv({ cls: 'noteshelf-section-body' });
	}

	setTitle(title: string): void {
		if (this.titleEl.textContent !== title) this.titleEl.setText(title);
	}

	setCollapsed(collapsed: boolean): void {
		if (this.collapsed === collapsed) return;
		this.collapsed = collapsed;
		this.el.toggleClass('is-collapsed', collapsed);
		this.toggleEl?.setAttr('aria-expanded', String(!collapsed));
	}
}
