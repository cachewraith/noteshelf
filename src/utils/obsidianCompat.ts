import type { ButtonComponent } from 'obsidian';

/**
 * Styles a button as destructive with Obsidian's warning style, which every
 * supported version (1.7.2 and later) provides.
 */
export function markDestructive(button: ButtonComponent): ButtonComponent {
	button.buttonEl.addClass('mod-warning');
	return button;
}
