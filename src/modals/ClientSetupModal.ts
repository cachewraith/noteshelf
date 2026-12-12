import { Modal, type App } from 'obsidian';
import { claudeCodeCommand, httpClientConfig, stdioBridgeConfig } from '../mcp/clientConfig';

/**
 * Shows ready-to-paste MCP client setup. The text is selected for copying
 * with Ctrl/Cmd+C instead of being put on the clipboard, so the access token
 * does not end up in clipboard history unless the user copies it.
 */
export class ClientSetupModal extends Modal {
	constructor(
		app: App,
		private readonly endpoint: string,
		private readonly token: string,
	) {
		super(app);
	}

	override onOpen(): void {
		this.modalEl.addClass('noteshelf-modal', 'noteshelf-setup-modal');
		this.titleEl.setText('Connect an AI client');
		this.contentEl.createEl('p', {
			cls: 'noteshelf-setup-warning',
			text: 'Each setup contains your access token. Keep it private: anyone with it can work with the projects you share while Obsidian is open.',
		});
		this.section(
			'Claude Code',
			'Run this command in a terminal.',
			claudeCodeCommand(this.endpoint, this.token),
		);
		this.section(
			'Claude Desktop and other clients that start local servers',
			'Merge this into the client’s configuration file. It uses the mcp-remote bridge, which needs Node.js.',
			stdioBridgeConfig(this.endpoint, this.token),
		);
		this.section(
			'Clients that accept a URL and headers',
			'Add this server to the client’s MCP configuration.',
			httpClientConfig(this.endpoint, this.token),
		);
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private section(title: string, help: string, text: string): void {
		const section = this.contentEl.createDiv({ cls: 'noteshelf-setup-section' });
		section.createEl('h3', { cls: 'noteshelf-setup-title', text: title });
		section.createDiv({ cls: 'noteshelf-setup-help', text: help });
		const area = section.createEl('textarea', {
			cls: 'noteshelf-setup-text',
			attr: {
				readonly: 'true',
				spellcheck: 'false',
				rows: String(Math.max(3, Math.min(14, text.split('\n').length + 1))),
				'aria-label': `${title} setup. Select it and press Ctrl or Cmd+C to copy.`,
			},
		});
		area.value = text;
		// Selecting the whole text on focus makes copying a single keystroke.
		area.addEventListener('focus', () => area.select());
		const hint = section.createDiv({
			cls: 'noteshelf-setup-hint',
			text: 'Click to select, then press Ctrl/Cmd+C.',
		});
		hint.setAttr('aria-hidden', 'true');
	}
}
