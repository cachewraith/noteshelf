import type { ButtonComponent } from 'obsidian';

/** Styles a button as destructive, for actions that delete or reset something. */
export function markDestructive(button: ButtonComponent): ButtonComponent {
	return button.setDestructive();
}
