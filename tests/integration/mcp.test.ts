import { request } from 'node:http';
import { Modal, Notice } from '../mocks/obsidian';
import { afterEach, describe, expect, it } from 'vitest';
import { VIEW_TYPE_AI_PANEL } from '../../src/constants';
import { McpController } from '../../src/mcp/McpController';
import { startHttpServer, type RunningServer } from '../../src/mcp/httpTransport';
import { LATEST_PROTOCOL_VERSION, projectUri } from '../../src/mcp/protocol';
import { ConfirmModal } from '../../src/modals/ConfirmModal';
import type { AiPanelView } from '../../src/views/AiPanelView';
import { boardColumns, click, openBoard, settle, setup, type Harness } from './harness';

const vault = {
	'Projects/Website/Fix login.md':
		'---\nstatus: To do\npriority: high\n---\nUsers cannot log in.\n',
	'Projects/Website/Write docs.md': '---\nstatus: Done\n---\nDocs.\n',
	'Projects/Website/Plan launch.md': 'No status.\n',
	'Projects/Website/Sub/Nested.md': '---\nstatus: Done\n---\n',
	'Projects/Secret/Hidden.md': '---\nstatus: To do\n---\nprivate\n',
	'Private.md': 'top secret',
};

async function sharedSetup(): Promise<Harness> {
	const harness = await setup(vault);
	harness.plugin.boards.ensureBoard('Projects/Website');
	harness.plugin.boards.setShareWithAi('Projects/Website', true);
	// A board that exists but is not shared.
	harness.plugin.boards.ensureBoard('Projects/Secret');
	return harness;
}

let nextId = 1;

/** Decoded JSON responses, checked field by field like any other parsed JSON. */
type Loose = ReturnType<typeof JSON.parse>;

async function rpc(harness: Harness, method: string, params?: unknown): Promise<Loose> {
	const body = JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params });
	const response = await harness.plugin.mcp.handleBody(body);
	if (response === null) throw new Error('no response');
	return JSON.parse(response);
}

async function tool(
	harness: Harness,
	name: string,
	args: Record<string, unknown> = {},
): Promise<Loose> {
	const response = await rpc(harness, 'tools/call', { name, arguments: args });
	if (response.error) throw new Error(response.error.message);
	return response.result;
}

describe('MCP lifecycle', () => {
	it('negotiates the protocol version and records the client name', async () => {
		const harness = await sharedSetup();
		const response = await rpc(harness, 'initialize', {
			protocolVersion: '2025-03-26',
			capabilities: {},
			clientInfo: { name: 'Claude Code', version: '2.0' },
		});
		expect(response.result.protocolVersion).toBe('2025-03-26');
		expect(response.result.serverInfo.name).toBe('noteshelf');
		expect(response.result.capabilities).toHaveProperty('tools');
		expect(response.result.capabilities).toHaveProperty('resources');
		expect(harness.plugin.mcp.status.clientName).toBe('Claude Code');

		const unknown = await rpc(harness, 'initialize', { protocolVersion: '1999-01-01' });
		expect(unknown.result.protocolVersion).toBe(LATEST_PROTOCOL_VERSION);
	});

	it('ignores notifications and answers pings, batches and bad input', async () => {
		const harness = await sharedSetup();
		const { mcp } = harness.plugin;
		expect(
			await mcp.handleBody(
				JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
			),
		).toBeNull();
		expect((await rpc(harness, 'ping')).result).toEqual({});
		expect((await rpc(harness, 'nope')).error.code).toBe(-32601);
		expect(JSON.parse((await mcp.handleBody('{not json')) ?? '').error.code).toBe(-32700);
		expect(JSON.parse((await mcp.handleBody('{"id":1}')) ?? '').error.code).toBe(-32600);
		const batch = JSON.parse(
			(await mcp.handleBody(
				JSON.stringify([
					{ jsonrpc: '2.0', id: 1, method: 'ping' },
					{ jsonrpc: '2.0', method: 'notifications/initialized' },
				]),
			)) ?? '',
		);
		expect(batch).toEqual([{ jsonrpc: '2.0', id: 1, result: {} }]);
	});

	it('offers board tools and no way to delete', async () => {
		const harness = await sharedSetup();
		const { tools } = (await rpc(harness, 'tools/list')).result;
		expect(tools.map((entry: { name: string }) => entry.name)).toEqual([
			'list_projects',
			'get_board',
			'get_task',
			'move_task',
			'create_task',
			'add_task_note',
		]);
		for (const entry of tools) expect(entry.annotations.destructiveHint ?? false).toBe(false);
		expect((await rpc(harness, 'tools/call', { name: 'delete_task' })).error.code).toBe(-32602);
	});
});

describe('reading boards', () => {
	it('lists only projects the user shared', async () => {
		const harness = await sharedSetup();
		const result = await tool(harness, 'list_projects');
		expect(result.structuredContent.projects).toEqual([
			{
				path: 'Projects/Website',
				name: 'Website',
				stages: ['Backlog', 'To do', 'In progress', 'Review', 'Done'],
				aiLabels: [],
				taskCount: 3,
				tasksPerStage: { Backlog: 1, 'To do': 1, 'In progress': 0, Review: 0, Done: 1 },
			},
		]);
		expect(JSON.parse(result.content[0].text)).toEqual(result.structuredContent);
	});

	it('returns the board and task details', async () => {
		const harness = await sharedSetup();
		const board = (await tool(harness, 'get_board', { project: 'Projects/Website' }))
			.structuredContent;
		expect(
			board.columns.map((c: { stage: string; tasks: { title: string }[] }) => [
				c.stage,
				c.tasks.map((t) => t.title),
			]),
		).toEqual([
			['Backlog', ['Plan launch']],
			['To do', ['Fix login']],
			['In progress', []],
			['Review', []],
			['Done', ['Write docs']],
		]);
		const details = (await tool(harness, 'get_task', { task: 'Projects/Website/Fix login' }))
			.structuredContent;
		expect(details).toMatchObject({
			path: 'Projects/Website/Fix login.md',
			title: 'Fix login',
			project: 'Projects/Website',
			stage: 'To do',
			status: 'To do',
			frontmatter: { status: 'To do', priority: 'high' },
			truncated: false,
		});
		expect(details.content).toContain('Users cannot log in.');
	});

	it('keeps unshared projects, other folders and subfolders out of reach', async () => {
		const harness = await sharedSetup();
		for (const [name, args] of [
			['get_board', { project: 'Projects/Secret' }],
			['get_board', { project: 'Projects' }],
			['get_task', { task: 'Projects/Secret/Hidden.md' }],
			['get_task', { task: 'Private.md' }],
			['get_task', { task: 'Projects/Website/../../Private.md' }],
			['get_task', { task: 'Projects/Website/Sub/Nested.md' }],
			['get_task', { task: 42 }],
			['move_task', { task: 'Projects/Secret/Hidden.md', stage: 'Done' }],
			['create_task', { project: 'Projects/Secret', title: 'x' }],
		] as const) {
			const result = await tool(harness, name, args);
			expect(result.isError, `${name} ${JSON.stringify(args)}`).toBe(true);
		}
		expect(harness.app.vault.peek('Projects/Secret/Hidden.md')).toContain('status: To do');
		expect(harness.app.vault.getFileByPath('Projects/Secret/x.md')).toBeNull();
	});

	it('serves the board, the project context and the activity log as resources', async () => {
		const harness = await sharedSetup();
		const { resources } = (await rpc(harness, 'resources/list')).result;
		expect(resources.map((r: { uri: string }) => r.uri)).toEqual([
			'noteshelf://activity',
			projectUri('Projects/Website', 'board'),
			projectUri('Projects/Website', 'context'),
		]);
		const board = await rpc(harness, 'resources/read', {
			uri: projectUri('Projects/Website', 'board'),
		});
		expect(JSON.parse(board.result.contents[0].text).project).toBe('Projects/Website');
		const context = await rpc(harness, 'resources/read', {
			uri: projectUri('Projects/Website', 'context'),
		});
		const markdown: string = context.result.contents[0].text;
		expect(markdown).toContain('# Project: Website');
		expect(markdown).toContain('## To do (1)');
		expect(markdown).toContain(
			'**Fix login** (`Projects/Website/Fix login.md`): Users cannot log in.',
		);
		const secret = await rpc(harness, 'resources/read', {
			uri: projectUri('Projects/Secret', 'board'),
		});
		expect(secret.error.code).toBe(-32002);
		expect(
			(await rpc(harness, 'resources/read', { uri: 'file:///etc/passwd' })).error.code,
		).toBe(-32002);
	});
});

describe('changing boards', () => {
	it('moves a task to the next stage, logs it and undoes it', async () => {
		const harness = await sharedSetup();
		const path = 'Projects/Website/Fix login.md';
		const before = harness.app.vault.peek(path);
		const result = await tool(harness, 'move_task', { task: path });
		expect(result.structuredContent).toMatchObject({ from: 'To do', to: 'In progress' });
		expect(harness.app.vault.peek(path)).toBe(before?.replace('To do', 'In progress'));

		const [entry] = harness.plugin.activity.list();
		expect(entry).toMatchObject({
			tool: 'move_task',
			state: 'applied',
			project: 'Projects/Website',
			summary: 'Moved “Fix login”: To do → In progress',
		});
		await harness.plugin.ai.undo(entry?.id ?? 0);
		expect(harness.app.vault.peek(path)).toBe(before);
		expect(harness.plugin.activity.list()[0]?.state).toBe('undone');
		await expect(harness.plugin.ai.undo(entry?.id ?? 0)).rejects.toThrow('no longer be undone');
	});

	it('moves to a named stage or back, and explains impossible moves', async () => {
		const harness = await sharedSetup();
		const path = 'Projects/Website/Fix login.md';
		await tool(harness, 'move_task', { task: path, stage: 'review' });
		expect(harness.app.vault.peek(path)).toContain('status: Review');
		await tool(harness, 'move_task', { task: path, direction: 'previous' });
		expect(harness.app.vault.peek(path)).toContain('status: In progress');

		const bad = await tool(harness, 'move_task', { task: path, stage: 'Shipped' });
		expect(bad.isError).toBe(true);
		expect(bad.content[0].text).toContain('Stages: Backlog, To do, In progress, Review, Done');
		const last = await tool(harness, 'move_task', { task: 'Projects/Website/Write docs.md' });
		expect(last.content[0].text).toContain('already in the last stage');
		expect(harness.plugin.activity.list()[0]?.state).toBe('failed');
	});

	it('removes a status that did not exist before when undone', async () => {
		const harness = await sharedSetup();
		const path = 'Projects/Website/Plan launch.md';
		await tool(harness, 'move_task', { task: path });
		expect(harness.app.vault.peek(path)).toBe('---\nstatus: To do\n---\nNo status.\n');
		await harness.plugin.ai.undo(harness.plugin.activity.list()[0]?.id ?? 0);
		expect(harness.app.vault.peek(path)).toBe('No status.\n');
	});

	it('does not undo a move after the task was moved again', async () => {
		const harness = await sharedSetup();
		const path = 'Projects/Website/Fix login.md';
		await tool(harness, 'move_task', { task: path });
		const file = harness.app.vault.getFileByPath(path);
		await harness.plugin.boards.moveTask(file as never, 'Done');
		await expect(
			harness.plugin.ai.undo(harness.plugin.activity.list()[0]?.id ?? 0),
		).rejects.toThrow('moved again');
		expect(harness.app.vault.peek(path)).toContain('status: Done');
	});

	it('creates tasks, and undoes creation only while the note is unchanged', async () => {
		const harness = await sharedSetup();
		const created = await tool(harness, 'create_task', {
			project: 'Projects/Website',
			title: 'Add search',
			stage: 'in progress',
			content: 'Index titles first.\n',
		});
		expect(created.structuredContent).toMatchObject({
			path: 'Projects/Website/Add search.md',
			stage: 'In progress',
		});
		expect(harness.app.vault.peek('Projects/Website/Add search.md')).toBe(
			'---\nstatus: In progress\n---\nIndex titles first.\n',
		);
		const firstId = harness.plugin.activity.list()[0]?.id ?? 0;
		await harness.plugin.ai.undo(firstId);
		expect(harness.app.vault.getFileByPath('Projects/Website/Add search.md')).toBeNull();

		await tool(harness, 'create_task', { project: 'Projects/Website', title: 'Keep me' });
		const file = harness.app.vault.getFileByPath('Projects/Website/Keep me.md');
		expect(harness.app.vault.peek('Projects/Website/Keep me.md')).toBe(
			'---\nstatus: Backlog\n---\n',
		);
		await harness.app.vault.modify(file as never, 'edited');
		await expect(
			harness.plugin.ai.undo(harness.plugin.activity.list()[0]?.id ?? 0),
		).rejects.toThrow('edited after it was created');
		expect(harness.app.vault.getFileByPath('Projects/Website/Keep me.md')).not.toBeNull();

		const invalid = await tool(harness, 'create_task', {
			project: 'Projects/Website',
			title: 'a/b',
		});
		expect(invalid.isError).toBe(true);
	});

	it('appends notes as callouts and removes them again on undo', async () => {
		const harness = await sharedSetup();
		const path = 'Projects/Website/Fix login.md';
		const before = harness.app.vault.peek(path) ?? '';
		await tool(harness, 'add_task_note', {
			task: path,
			note: 'Found the cause.\nIt is the cookie.',
		});
		const after = harness.app.vault.peek(path) ?? '';
		expect(after.startsWith(before)).toBe(true);
		expect(after.slice(before.length)).toMatch(
			/^\n> \[!note\] AI note · \d{4}-\d{2}-\d{2} \d{2}:\d{2}\n> Found the cause\.\n> It is the cookie\.\n$/,
		);
		await harness.plugin.ai.undo(harness.plugin.activity.list()[0]?.id ?? 0);
		expect(harness.app.vault.peek(path)).toBe(before);

		await tool(harness, 'add_task_note', { task: path, note: 'Second.' });
		const file = harness.app.vault.getFileByPath(path);
		await harness.app.vault.modify(
			file as never,
			`${harness.app.vault.peek(path) ?? ''}more\n`,
		);
		await expect(
			harness.plugin.ai.undo(harness.plugin.activity.list()[0]?.id ?? 0),
		).rejects.toThrow('changed since');
	});

	it('keeps undo working after a task is renamed, and drops it after a delete', async () => {
		const harness = await sharedSetup();
		await tool(harness, 'move_task', { task: 'Projects/Website/Fix login.md' });
		const file = harness.app.vault.getFileByPath('Projects/Website/Fix login.md');
		await harness.app.fileManager.renameFile(file as never, 'Projects/Website/Login.md');
		await harness.plugin.ai.undo(harness.plugin.activity.list()[0]?.id ?? 0);
		expect(harness.app.vault.peek('Projects/Website/Login.md')).toContain('status: To do');

		await tool(harness, 'move_task', { task: 'Projects/Website/Login.md' });
		await harness.app.fileManager.trashFile(
			harness.app.vault.getFileByPath('Projects/Website/Login.md') as never,
		);
		expect(harness.plugin.activity.list()[0]).toMatchObject({
			undo: null,
			detail: 'The note was deleted.',
		});
	});

	it('asks before applying changes when approval is required', async () => {
		const harness = await sharedSetup();
		harness.plugin.settingsStore.update({ mcpRequireApproval: true });
		const path = 'Projects/Website/Fix login.md';

		const declined = tool(harness, 'move_task', { task: path });
		await settle(5);
		const modal = Modal.latest(ConfirmModal);
		expect(modal.contentEl.textContent).toContain('Move “Fix login”: To do → In progress');
		modal.close();
		const result = await declined;
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toBe('The user declined this change in Obsidian.');
		expect(harness.app.vault.peek(path)).toContain('status: To do');
		expect(harness.plugin.activity.list()[0]?.state).toBe('declined');

		const approved = tool(harness, 'move_task', { task: path });
		await settle(5);
		click(Modal.latest(ConfirmModal).contentEl.querySelectorAll('button')[1] as Element);
		expect((await approved).isError).toBe(false);
		expect(harness.app.vault.peek(path)).toContain('status: In progress');
	});

	it('shows AI moves on an open board', async () => {
		const harness = await sharedSetup();
		const view = await openBoard(harness, 'Projects/Website');
		await tool(harness, 'move_task', {
			task: 'Projects/Website/Fix login.md',
			stage: 'Review',
		});
		await settle();
		expect(boardColumns(view).Review).toEqual(['Fix login']);
	});
});

describe('AI labels', () => {
	const labelled = {
		'P/Ready.md': '---\nstatus: To do\ntags: [ai]\n---\nGo.\n',
		'P/Nested.md': '---\nstatus: Review\ntags: [ai/backend]\n---\n',
		'P/Human.md': '---\nstatus: To do\ntags: [design]\n---\nPeople only.\n',
		'P/Untagged.md': '---\nstatus: To do\n---\n',
	};

	async function labelSetup(labels: string[]): Promise<Harness> {
		const harness = await setup(labelled);
		harness.plugin.boards.ensureBoard('P');
		harness.plugin.boards.setShareWithAi('P', true);
		harness.plugin.boards.setAiLabels('P', labels);
		return harness;
	}

	it('shows AI only the tasks with an allowed label', async () => {
		const harness = await labelSetup(['ai']);
		const projects = (await tool(harness, 'list_projects')).structuredContent.projects;
		expect(projects[0]).toMatchObject({
			aiLabels: ['ai'],
			taskCount: 2,
			tasksPerStage: { 'To do': 1, Review: 1 },
		});
		const board = (await tool(harness, 'get_board', { project: 'P' })).structuredContent;
		const titles = board.columns.flatMap((c: { tasks: { title: string }[] }) =>
			c.tasks.map((t) => t.title),
		);
		expect(titles).toEqual(['Ready', 'Nested']);
		const context = await rpc(harness, 'resources/read', { uri: projectUri('P', 'context') });
		expect(context.result.contents[0].text).toContain('only work on tasks tagged #ai');
		expect(context.result.contents[0].text).not.toContain('Human');
	});

	it('refuses to read or change tasks without an allowed label', async () => {
		const harness = await labelSetup(['ai']);
		for (const [name, args] of [
			['get_task', { task: 'P/Human.md' }],
			['move_task', { task: 'P/Human.md' }],
			['add_task_note', { task: 'P/Untagged.md', note: 'x' }],
		] as const) {
			const result = await tool(harness, name, args);
			expect(result.isError).toBe(true);
			expect(result.content[0].text).toContain('may only work on tasks tagged #ai');
		}
		expect(harness.app.vault.peek('P/Human.md')).toContain('status: To do');
		expect((await tool(harness, 'move_task', { task: 'P/Ready.md' })).isError).toBe(false);
		expect(harness.app.vault.peek('P/Ready.md')).toContain('status: In progress');
	});

	it('follows label changes made to the note and to the setting', async () => {
		const harness = await labelSetup(['ai']);
		const human = harness.app.vault.getFileByPath('P/Human.md');
		await harness.app.vault.modify(
			human as never,
			'---\nstatus: To do\ntags: [design, ai]\n---\n',
		);
		expect((await tool(harness, 'get_task', { task: 'P/Human.md' })).isError).toBe(false);

		harness.plugin.boards.setAiLabels('P', []);
		const all = (await tool(harness, 'list_projects')).structuredContent.projects[0];
		expect(all.taskCount).toBe(4);
	});

	it('labels tasks the AI creates so it can keep working on them', async () => {
		const harness = await labelSetup(['ai', 'ready']);
		await tool(harness, 'create_task', { project: 'P', title: 'New' });
		expect(harness.app.vault.peek('P/New.md')).toBe('---\nstatus: Backlog\ntags: [ai]\n---\n');
		expect((await tool(harness, 'get_task', { task: 'P/New.md' })).isError).toBe(false);
	});

	it('marks allowed cards on the board and edits labels in the panel', async () => {
		const harness = await labelSetup(['ai']);
		const view = await openBoard(harness, 'P');
		const marked = Array.from(view.contentEl.querySelectorAll('.noteshelf-board-card'))
			.filter((card) => card.querySelector('.noteshelf-board-card-ai'))
			.map((card) => card.getAttribute('data-path'));
		expect(marked).toEqual(['P/Ready.md', 'P/Nested.md']);

		await harness.plugin.openAiPanel();
		await settle(20);
		const panel = harness.app.workspace.getLeavesOfType(VIEW_TYPE_AI_PANEL)[0]?.view;
		const root = (panel as unknown as AiPanelView).contentEl;
		expect(root.textContent).toContain('2 of 4 task notes, the ones tagged #ai');
		const input = root.querySelector<HTMLInputElement>('.noteshelf-ai-labels input');
		expect(input?.value).toBe('#ai');
		if (!input) throw new Error('missing input');
		input.value = 'design';
		input.dispatchEvent(new Event('change'));
		await settle();
		expect(harness.plugin.settingsStore.value.boards.P?.aiLabels).toEqual(['design']);
		expect(root.textContent).toContain('1 of 4 task notes, the ones tagged #design');

		const field = root.querySelector<HTMLInputElement>('.noteshelf-ai-labels input');
		if (!field) throw new Error('missing input');
		field.value = 'bad:label';
		field.dispatchEvent(new Event('change'));
		expect(root.querySelector('.noteshelf-ai-muted.is-error')?.textContent).toContain(
			'not a valid tag',
		);
		expect(harness.plugin.settingsStore.value.boards.P?.aiLabels).toEqual(['design']);
	});
});

describe('AI context panel', () => {
	async function openPanel(harness: Harness): Promise<AiPanelView> {
		await harness.plugin.openAiPanel();
		const leaf = harness.app.workspace.getLeavesOfType(VIEW_TYPE_AI_PANEL)[0];
		expect(leaf?.side).toBe('right');
		await settle(20);
		return leaf?.view as unknown as AiPanelView;
	}

	it('shows the active project, what is shared and the connection status', async () => {
		const harness = await sharedSetup();
		const panel = await openPanel(harness);
		expect(panel.contentEl.textContent).toContain('Open a board to see what is shared.');
		expect(panel.contentEl.textContent).toContain('Off');

		await openBoard(harness, 'Projects/Secret');
		await settle();
		expect(panel.contentEl.textContent).toContain(
			'Not shared. AI clients cannot see or change this project.',
		);
		const checkbox = panel.contentEl.querySelector<HTMLInputElement>(
			'.noteshelf-ai-share input',
		);
		expect(checkbox?.checked).toBe(false);
		checkbox?.click();
		await settle();
		expect(harness.plugin.settingsStore.value.boards['Projects/Secret']?.shareWithAi).toBe(
			true,
		);
		expect(panel.contentEl.textContent).toContain('1 task note in “Secret”');
	});

	it('lists AI changes and undoes them from the log', async () => {
		const harness = await sharedSetup();
		const panel = await openPanel(harness);
		const path = 'Projects/Website/Fix login.md';
		await tool(harness, 'move_task', { task: path });
		await settle();
		const entry = panel.contentEl.querySelector('.noteshelf-ai-entry');
		expect(entry?.textContent).toContain('Moved “Fix login”: To do → In progress');
		click(entry?.querySelector('.noteshelf-ai-undo') as Element);
		await settle();
		expect(harness.app.vault.peek(path)).toContain('status: To do');
		expect(panel.contentEl.querySelector('.noteshelf-ai-entry')?.textContent).toContain(
			'Undone',
		);
		expect(panel.contentEl.querySelector('.noteshelf-ai-undo')).toBeNull();
		expect(Notice.messages).toContain('AI change undone.');
	});

	it('opens next to a board when AI access is on', async () => {
		const harness = await sharedSetup();
		harness.plugin.settingsStore.update({
			mcpEnabled: true,
			mcpPort: 40000 + Math.floor(Math.random() * 20000),
		});
		await openBoard(harness, 'Projects/Website');
		expect(harness.app.workspace.getLeavesOfType(VIEW_TYPE_AI_PANEL)).toHaveLength(1);
		await harness.plugin.mcp.stop();
	});
});

describe('server lifecycle', () => {
	it('starts, restarts and stops with the settings', async () => {
		const harness = await setup();
		const started: { port: number; token: string }[] = [];
		let closed = 0;
		const controller = new McpController({
			settings: harness.plugin.settingsStore,
			service: harness.plugin.ai,
			version: '1.0.0',
			isDesktop: true,
			start: async ({ port, token }) => {
				started.push({ port, token });
				return { port, close: async () => void (closed += 1) };
			},
		});
		await controller.sync();
		expect(controller.status.state).toBe('off');

		harness.plugin.settingsStore.update({ mcpEnabled: true });
		await controller.sync();
		const token = harness.plugin.settingsStore.value.mcpToken;
		expect(token).toMatch(/^[0-9a-f]{64}$/);
		expect(started).toEqual([{ port: 27185, token }]);
		expect(controller.status).toMatchObject({ state: 'listening', port: 27185 });
		expect(controller.endpoint).toBe('http://127.0.0.1:27185/mcp');

		await controller.sync();
		expect(started).toHaveLength(1);
		harness.plugin.settingsStore.update({ mcpPort: 28000 });
		await controller.sync();
		expect(started[started.length - 1]?.port).toBe(28000);
		expect(closed).toBe(1);

		controller.regenerateToken();
		await controller.sync();
		expect(started[started.length - 1]?.token).not.toBe(token);

		harness.plugin.settingsStore.update({ mcpEnabled: false });
		await controller.sync();
		expect(controller.status.state).toBe('off');
		expect(closed).toBe(3);
	});

	it('reports start failures and stays off on mobile', async () => {
		const harness = await setup();
		harness.plugin.settingsStore.update({ mcpEnabled: true });
		const failing = new McpController({
			settings: harness.plugin.settingsStore,
			service: harness.plugin.ai,
			version: '1.0.0',
			isDesktop: true,
			start: async () => {
				throw new Error('Port 27185 is already in use.');
			},
		});
		await failing.sync();
		expect(failing.status).toMatchObject({
			state: 'error',
			error: 'Port 27185 is already in use.',
		});

		const mobile = new McpController({
			settings: harness.plugin.settingsStore,
			service: harness.plugin.ai,
			version: '1.0.0',
			isDesktop: false,
			start: async () => {
				throw new Error('must not start');
			},
		});
		await mobile.sync();
		expect(mobile.status.state).toBe('unsupported');
	});
});

describe('HTTP transport', () => {
	let server: RunningServer | null = null;
	afterEach(async () => {
		await server?.close();
		server = null;
	});

	function send(
		port: number,
		options: {
			method?: string;
			path?: string;
			headers?: Record<string, string>;
			body?: string;
		},
	): Promise<{ status: number; body: string; headers: Record<string, unknown> }> {
		return new Promise((resolve, reject) => {
			const req = request(
				{
					host: '127.0.0.1',
					port,
					path: options.path ?? '/mcp',
					method: options.method ?? 'POST',
					headers: options.headers ?? {},
				},
				(response) => {
					let body = '';
					response.setEncoding('utf8');
					response.on('data', (chunk: string) => (body += chunk));
					response.on('end', () =>
						resolve({
							status: response.statusCode ?? 0,
							body,
							headers: response.headers,
						}),
					);
				},
			);
			req.on('error', reject as never);
			req.end(options.body);
		});
	}

	it('serves MCP over localhost only to requests with the token', async () => {
		const harness = await sharedSetup();
		const token = 'a'.repeat(64);
		server = await startHttpServer({
			port: 0,
			token,
			handle: (body) => harness.plugin.mcp.handleBody(body),
		});
		const { port } = server;
		const json = {
			'Content-Type': 'application/json',
			Accept: 'application/json, text/event-stream',
			Authorization: `Bearer ${token}`,
		};
		const initialize = JSON.stringify({
			jsonrpc: '2.0',
			id: 1,
			method: 'initialize',
			params: {
				protocolVersion: '2025-06-18',
				capabilities: {},
				clientInfo: { name: 't', version: '1' },
			},
		});

		const noToken = await send(port, {
			headers: { 'Content-Type': 'application/json' },
			body: initialize,
		});
		expect(noToken.status).toBe(401);
		expect(noToken.headers['www-authenticate']).toContain('Bearer');
		expect(
			(
				await send(port, {
					headers: { ...json, Authorization: 'Bearer wrong' },
					body: initialize,
				})
			).status,
		).toBe(401);
		expect(
			(
				await send(port, {
					headers: { ...json, Origin: 'https://evil.example' },
					body: initialize,
				})
			).status,
		).toBe(403);
		expect(
			(
				await send(port, {
					headers: { ...json, Host: `evil.example:${port}` },
					body: initialize,
				})
			).status,
		).toBe(403);
		expect((await send(port, { path: '/other', headers: json, body: initialize })).status).toBe(
			404,
		);
		expect((await send(port, { method: 'GET', headers: json })).status).toBe(405);
		expect(
			(
				await send(port, {
					headers: { ...json, 'Content-Type': 'text/plain' },
					body: initialize,
				})
			).status,
		).toBe(415);
		expect((await send(port, { headers: json, body: 'x'.repeat(1_100_000) })).status).toBe(413);

		const ok = await send(port, { headers: json, body: initialize });
		expect(ok.status).toBe(200);
		expect(ok.headers['content-type']).toContain('application/json');
		expect(JSON.parse(ok.body).result.serverInfo.name).toBe('noteshelf');

		const notification = await send(port, {
			headers: json,
			body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
		});
		expect(notification.status).toBe(202);
		expect(notification.body).toBe('');

		const move = await send(port, {
			headers: json,
			body: JSON.stringify({
				jsonrpc: '2.0',
				id: 2,
				method: 'tools/call',
				params: { name: 'move_task', arguments: { task: 'Projects/Website/Fix login.md' } },
			}),
		});
		expect(JSON.parse(move.body).result.structuredContent.to).toBe('In progress');
		expect(harness.app.vault.peek('Projects/Website/Fix login.md')).toContain(
			'status: In progress',
		);
	});

	it('reports a port that is already in use', async () => {
		server = await startHttpServer({
			port: 0,
			token: 'b'.repeat(32),
			handle: async () => null,
		});
		await expect(
			startHttpServer({ port: server.port, token: 'b'.repeat(32), handle: async () => null }),
		).rejects.toThrow('already in use');
	});
});
