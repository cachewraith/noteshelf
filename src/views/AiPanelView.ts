import { ItemView, Notice, setIcon, type WorkspaceLeaf } from 'obsidian';
import type { ActivityEntry, ActivityState } from '../ai/ActivityLog';
import { formatLabelList, parseLabelList } from '../board/labels';
import { createIconButton } from '../components/Header';
import { AI_PANEL_ICON, VIEW_TYPE_AI_PANEL } from '../constants';
import type { NoteShelfContext } from '../context';
import { ClientSetupModal } from '../modals/ClientSetupModal';
import type { Board } from '../services/BoardService';
import type { McpStatus } from '../mcp/McpController';
import { UserFacingError } from '../services/VaultService';
import { formatFullDate, formatNoteDate } from '../utils/date';
import { lastSegment } from '../utils/path';

function plural(count: number, singular: string, pluralForm: string): string {
	return `${count.toLocaleString()} ${count === 1 ? singular : pluralForm}`;
}

const STATE_LABELS: Record<ActivityState, string> = {
	applied: 'Applied',
	undone: 'Undone',
	declined: 'Declined',
	failed: 'Failed',
};

function connectionText(status: McpStatus, endpoint: string): { label: string; detail: string } {
	switch (status.state) {
		case 'unsupported':
			return {
				label: 'Not available',
				detail: 'AI access over MCP needs the Obsidian desktop app. Boards work everywhere.',
			};
		case 'off':
			return {
				label: 'Off',
				detail: 'Turn on “AI access over MCP” in Settings → NoteShelf to let an AI client work with shared projects.',
			};
		case 'starting':
			return { label: 'Starting…', detail: endpoint };
		case 'listening':
			return { label: 'Listening', detail: endpoint };
		case 'error':
			return { label: 'Error', detail: status.error ?? 'The server could not start.' };
	}
}

/**
 * Right-sidebar panel for the AI integration: the active project, what an AI
 * client can see, the server status, and a log of AI changes with undo.
 */
export class AiPanelView extends ItemView {
	private frame: number | null = null;
	private renderRun = 0;
	private board: Board | null = null;

	constructor(
		leaf: WorkspaceLeaf,
		private readonly ctx: NoteShelfContext,
	) {
		super(leaf);
		this.navigation = false;
	}

	getViewType(): string {
		return VIEW_TYPE_AI_PANEL;
	}

	getDisplayText(): string {
		return 'AI context';
	}

	override getIcon(): string {
		return AI_PANEL_ICON;
	}

	override async onOpen(): Promise<void> {
		this.contentEl.addClass('noteshelf-ai-panel');
		this.register(this.ctx.activity.onChange(() => this.schedule()));
		this.register(this.ctx.mcp.onChange(() => this.schedule()));
		this.register(this.ctx.onActiveBoardChanged(() => this.schedule()));
		this.register(this.ctx.onDataChanged(() => this.schedule()));
		this.register(
			this.ctx.settingsStore.onChange((keys) => {
				if (keys.has('boards') || keys.has('mcpEnabled') || keys.has('mcpRequireApproval'))
					this.schedule();
			}),
		);
		// Keeps “last request” times current.
		this.registerInterval(window.setInterval(() => this.schedule(), 30_000));
		await this.render();
	}

	override async onClose(): Promise<void> {
		if (this.frame !== null) window.cancelAnimationFrame(this.frame);
		this.frame = null;
		this.contentEl.empty();
	}

	private schedule(): void {
		if (this.frame !== null) return;
		this.frame = window.requestAnimationFrame(() => {
			this.frame = null;
			void this.render();
		});
	}

	/** Reads the active board note, then renders. Overlapping renders keep the latest. */
	async render(): Promise<void> {
		const run = ++this.renderRun;
		const path = this.ctx.getActiveBoard();
		const file = path === null ? null : this.ctx.boards.getBoardFile(path);
		const board = file ? await this.ctx.boards.read(file) : null;
		if (run !== this.renderRun) return;
		this.board = board;
		const root = this.contentEl;
		root.empty();
		const header = root.createDiv({ cls: 'noteshelf-ai-header' });
		header.createDiv({ cls: 'noteshelf-ai-title', text: 'AI context' });
		this.renderProject(root);
		this.renderConnection(root);
		this.renderActivity(root);
	}

	private section(parent: HTMLElement, title: string): HTMLElement {
		const section = parent.createDiv({ cls: 'noteshelf-ai-section' });
		section.createDiv({ cls: 'noteshelf-ai-section-title', text: title });
		return section;
	}

	private renderProject(root: HTMLElement): void {
		const section = this.section(root, 'Board');
		const board = this.board;
		if (!board) {
			section.createDiv({
				cls: 'noteshelf-ai-muted',
				text: 'Open a board to see what is shared. Create one with “NoteShelf: Create board”.',
			});
			return;
		}
		const name = section.createDiv({ cls: 'noteshelf-ai-project' });
		setIcon(name.createSpan({ cls: 'noteshelf-ai-project-icon' }), 'kanban');
		name.createSpan({ text: board.name });
		section.createDiv({ cls: 'noteshelf-ai-muted', text: board.path });

		const shared = board.config.shareWithAi;
		const toggle = section.createEl('label', { cls: 'noteshelf-ai-share' });
		const checkbox = toggle.createEl('input', { type: 'checkbox' });
		checkbox.checked = shared;
		toggle.appendText('Share this board with AI');
		checkbox.addEventListener('change', () => {
			try {
				this.ctx.boards.setShareWithAi(board.path, checkbox.checked);
			} catch (error) {
				if (error instanceof UserFacingError) new Notice(error.message);
			}
		});

		this.renderLabels(section, board.path, board.config.aiLabels);

		const labels = board.config.aiLabels;
		const all = board.parsed.columns.flatMap((column) => column.tasks);
		const tasks = all.filter((task) => this.ctx.boards.isAiEligible(task, board.config)).length;
		const total = all.length;
		const list = section.createEl('ul', { cls: 'noteshelf-ai-shared' });
		if (shared) {
			list.createEl('li', {
				text:
					labels.length === 0
						? `All ${plural(tasks, 'task', 'tasks')} on “${board.name}”: text, labels and notes`
						: `${tasks.toLocaleString()} of ${plural(total, 'task', 'tasks')}, the ones labelled ${formatLabelList(labels)}: text, labels and notes`,
			});
			list.createEl('li', {
				text: `Stages: ${board.parsed.columns.map((column) => column.name).join(' → ')}`,
			});
			list.createEl('li', { text: 'The AI activity log for this board' });
			list.createEl('li', {
				text: this.ctx.settingsStore.value.mcpRequireApproval
					? 'Changes wait for your approval'
					: 'Changes apply right away and can be undone below',
			});
		} else {
			list.createEl('li', {
				text: 'Not shared. AI clients cannot see or change this board.',
			});
		}
	}

	/** The labels a task needs before AI may work on it. Saved when the field loses focus. */
	private renderLabels(section: HTMLElement, path: string, labels: readonly string[]): void {
		const helpId = `noteshelf-ai-labels-${Math.random().toString(36).slice(2, 8)}`;
		const field = section.createEl('label', { cls: 'noteshelf-ai-labels' });
		field.createSpan({
			cls: 'noteshelf-ai-labels-name',
			text: 'AI may work on tasks labelled',
		});
		const input = field.createEl('input', {
			type: 'text',
			value: formatLabelList(labels),
			placeholder: 'Any task (for example #ai, #ready)',
			attr: { 'aria-describedby': helpId },
		});
		const help = section.createDiv({
			cls: 'noteshelf-ai-muted',
			text: 'Leave empty to allow every task. Separate labels with commas. Nested tags count too: #ai includes #ai/backend.',
			attr: { id: helpId },
		});
		const save = (): void => {
			const result = parseLabelList(input.value);
			if (!result.ok) {
				help.setText(result.reason);
				help.addClass('is-error');
				return;
			}
			if (result.labels.join('\u0000') === labels.join('\u0000')) return;
			this.ctx.boards.setAiLabels(path, result.labels);
		};
		input.addEventListener('change', save);
		input.addEventListener('keydown', (event) => {
			if (event.key === 'Enter') {
				event.preventDefault();
				save();
			}
		});
	}

	private renderConnection(root: HTMLElement): void {
		const section = this.section(root, 'Connection');
		const status = this.ctx.mcp.status;
		const { label, detail } = connectionText(status, this.ctx.mcp.endpoint);
		const row = section.createDiv({ cls: 'noteshelf-ai-status' });
		row.createSpan({
			cls: `noteshelf-ai-dot is-${status.state}`,
			attr: { 'aria-hidden': 'true' },
		});
		row.createSpan({ cls: 'noteshelf-ai-status-label', text: label });
		section.createDiv({ cls: 'noteshelf-ai-muted noteshelf-ai-endpoint', text: detail });
		if (status.state === 'listening') {
			const client = status.clientName ?? 'No client has connected yet';
			const last =
				status.lastRequestAt === null
					? ''
					: ` · last request ${formatNoteDate(status.lastRequestAt, Date.now()).toLowerCase()}`;
			section.createDiv({ cls: 'noteshelf-ai-muted', text: `${client}${last}` });
			const actions = section.createDiv({ cls: 'noteshelf-ai-actions' });
			const setup = actions.createEl('button', { text: 'Connect a client…' });
			setup.addEventListener('click', () =>
				new ClientSetupModal(
					this.app,
					this.ctx.mcp.endpoint,
					this.ctx.mcp.ensureToken(),
				).open(),
			);
		}
	}

	private renderActivity(root: HTMLElement): void {
		const section = this.section(root, 'AI activity');
		const entries = this.ctx.activity.list();
		if (entries.length > 0) {
			createIconButton(
				section.querySelector<HTMLElement>('.noteshelf-ai-section-title') ?? section,
				'list-x',
				'Clear log',
				() => this.ctx.activity.clear(),
			);
		}
		if (entries.length === 0) {
			section.createDiv({
				cls: 'noteshelf-ai-muted',
				text: 'Changes an AI makes to shared projects appear here, and you can undo them.',
			});
			return;
		}
		const list = section.createDiv({ cls: 'noteshelf-ai-log', attr: { role: 'list' } });
		for (const entry of entries) this.renderEntry(list, entry);
	}

	private renderEntry(list: HTMLElement, entry: ActivityEntry): void {
		const item = list.createDiv({
			cls: `noteshelf-ai-entry is-${entry.state}`,
			attr: { role: 'listitem', 'data-id': String(entry.id) },
		});
		const top = item.createDiv({ cls: 'noteshelf-ai-entry-top' });
		top.createSpan({
			cls: 'noteshelf-ai-entry-time',
			text: formatNoteDate(entry.time, Date.now()),
			attr: { title: formatFullDate(entry.time) },
		});
		top.createSpan({ cls: 'noteshelf-ai-entry-state', text: STATE_LABELS[entry.state] });
		if (entry.project !== null) {
			top.createSpan({ cls: 'noteshelf-ai-entry-project', text: lastSegment(entry.project) });
		}
		item.createDiv({ cls: 'noteshelf-ai-entry-summary', text: entry.summary });
		if (entry.detail) item.createDiv({ cls: 'noteshelf-ai-entry-detail', text: entry.detail });
		if (entry.state === 'applied' && entry.undo) {
			const undo = item.createEl('button', { cls: 'noteshelf-ai-undo', text: 'Undo' });
			undo.addEventListener('click', () => void this.undo(entry.id));
		}
	}

	async undo(id: number): Promise<void> {
		try {
			await this.ctx.ai.undo(id);
			new Notice('AI change undone.', 2000);
		} catch (error) {
			if (error instanceof UserFacingError) {
				this.ctx.activity.update(id, { detail: error.message });
				new Notice(error.message);
				return;
			}
			console.error('NoteShelf: could not undo the AI change.', error);
			new Notice(
				'NoteShelf could not undo the change. See the developer console for details.',
			);
		}
	}
}
