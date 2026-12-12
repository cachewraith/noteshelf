import type { ButtonComponent } from 'obsidian';

/**
 * Styles a button as destructive. `setDestructive` exists from Obsidian 1.13;
 * on older versions the equivalent is Obsidian's `mod-warning` button class.
 */
export function markDestructive(button: ButtonComponent): ButtonComponent {
	const modern = button as ButtonComponent & { setDestructive?: () => ButtonComponent };
	if (typeof modern.setDestructive === 'function') return modern.setDestructive();
	button.buttonEl.addClass('mod-warning');
	return button;
}
