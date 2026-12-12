import { Modal, setIcon, type App } from 'obsidian';
import { ACCENT_COLORS, type AccentColor } from '../types/Settings';

export const ACCENT_LABELS: Record<AccentColor, string> = {
	default: 'Default',
	yellow: 'Yellow',
	orange: 'Orange',
	red: 'Red',
	pink: 'Pink',
	purple: 'Purple',
	blue: 'Blue',
	cyan: 'Cyan',
	green: 'Green',
	gray: 'Gray',
};

/** Swatch picker for a collection accent color. Resolves to null when dismissed. */
export class ColorModal extends Modal {
	private resolved = false;

	constructor(
		app: App,
		private readonly collectionName: string,
		private readonly current: AccentColor,
		private readonly resolve: (color: AccentColor | null) => void,
	) {
		super(app);
	}

	static pick(
		app: App,
		collectionName: string,
		current: AccentColor,
	): Promise<AccentColor | null> {
		return new Promise((resolve) =>
			new ColorModal(app, collectionName, current, resolve).open(),
		);
	}

	override onOpen(): void {
		this.modalEl.addClass('noteshelf-modal');
		this.titleEl.setText(`Accent color for “${this.collectionName}”`);
		const grid = this.contentEl.createDiv({
			cls: 'noteshelf-swatches',
			attr: { role: 'radiogroup' },
		});
		for (const color of ACCENT_COLORS) {
			const selected = color === this.current;
			const swatch = grid.createEl('button', {
				cls: [
					'noteshelf-swatch',
					`noteshelf-accent-${color}`,
					...(selected ? ['is-selected'] : []),
				],
				attr: {
					type: 'button',
					role: 'radio',
					'aria-checked': String(selected),
					'aria-label': ACCENT_LABELS[color],
				},
			});
			const dot = swatch.createSpan({ cls: 'noteshelf-swatch-dot' });
			if (selected) setIcon(dot, 'check');
			swatch.createSpan({ cls: 'noteshelf-swatch-label', text: ACCENT_LABELS[color] });
			swatch.addEventListener('click', () => {
				this.resolved = true;
				this.resolve(color);
				this.close();
			});
		}
	}

	override onClose(): void {
		this.contentEl.empty();
		if (!this.resolved) {
			this.resolved = true;
			this.resolve(null);
		}
	}
}
