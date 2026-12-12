import { setIcon } from 'obsidian';
import { PLUGIN_DISPLAY_NAME } from '../constants';

export interface HeaderHandlers {
	onNewNote: () => void;
	onNewCollection: () => void;
	onViewOptions: (event: MouseEvent) => void;
}

export function createIconButton(
	parent: HTMLElement,
	icon: string,
	label: string,
	onClick: (event: MouseEvent) => void,
): HTMLButtonElement {
	const button = parent.createEl('button', {
		cls: ['clickable-icon', 'noteshelf-icon-button'],
		attr: { 'aria-label': label, type: 'button' },
	});
	setIcon(button, icon);
	button.addEventListener('click', onClick);
	return button;
}

/** Title row with the primary actions. */
export class Header {
	readonly el: HTMLElement;

	constructor(parent: HTMLElement, handlers: HeaderHandlers) {
		this.el = parent.createDiv({ cls: 'noteshelf-header' });
		this.el.createDiv({ cls: 'noteshelf-header-title', text: PLUGIN_DISPLAY_NAME });
		const actions = this.el.createDiv({ cls: 'noteshelf-header-actions' });
		createIconButton(actions, 'folder-plus', 'New collection', () =>
			handlers.onNewCollection(),
		);
		createIconButton(actions, 'square-pen', 'New note', () => handlers.onNewNote());
		createIconButton(actions, 'sliders-horizontal', 'View options', (event) =>
			handlers.onViewOptions(event),
		);
	}
}
