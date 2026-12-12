import { setIcon } from 'obsidian';

export interface EmptyStateOptions {
	icon: string;
	title: string;
	message: string;
	action?: { label: string; onClick: () => void };
	compact?: boolean;
}

/** Renders a centered, low-key message with an optional action button. */
export function renderEmptyState(parent: HTMLElement, options: EmptyStateOptions): HTMLElement {
	const el = parent.createDiv({ cls: 'noteshelf-empty' });
	if (options.compact) el.addClass('is-compact');
	const icon = el.createDiv({ cls: 'noteshelf-empty-icon' });
	setIcon(icon, options.icon);
	el.createDiv({ cls: 'noteshelf-empty-title', text: options.title });
	el.createDiv({ cls: 'noteshelf-empty-message', text: options.message });
	const action = options.action;
	if (action) {
		const button = el.createEl('button', { cls: 'noteshelf-empty-action', text: action.label });
		button.addEventListener('click', () => action.onClick());
	}
	return el;
}
