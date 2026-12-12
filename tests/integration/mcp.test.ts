import { request } from 'node:http';
import { Modal, Notice } from '../mocks/obsidian';
import { afterEach, describe, expect, it } from 'vitest';
import { parseBoard } from '../../src/board/markdownBoard';
import { VIEW_TYPE_AI_PANEL } from '../../src/constants';
import { McpController } from '../../src/mcp/McpController';
import { startHttpServer, type RunningServer } from '../../src/mcp/httpTransport';
import { LATEST_PROTOCOL_VERSION, projectUri } from '../../src/mcp/protocol';
import { ConfirmModal } from '../../src/modals/ConfirmModal';
import type { AiPanelView } from '../../src/views/AiPanelView';
import { boardColumns, click, openBoard, settle, setup, type Harness } from './harness';

const BOARD = 'Projects/Website/Board.md';
const SECRET = 'Projects/Secret/Board.md';

const vault = {
	[BOARD]: [
		'---',
		'noteshelf-board: true',
		'---',
		'',
		'## To do',
		'',
		'- [ ] Fix login #ai #bug',
		'\tUsers cannot sign in.',
		'- [ ] Plan launch',
		'- [ ] Design logo #design',
		'',
		'## In progress',
		'',
		'## Done',
		'',
		'- [x] Write docs #ai',
		'',
	].join('\n'),
	[SECRET]: '---\nnoteshelf-board: true\n---\n\n## To do\n\n- [ ] Hidden task\n',
	'Projects/Website/Notes.md': 'Not a board.\n',
	'Private.md': 'top secret',
};

async function sharedSetup(): Promise<Harness> {
	const harness = await setup(vault);
	harness.plugin.boards.setShareWithAi(BOARD, true);
	return harness;
}

function board(harness: Harness, path = BOARD): string {
	return harness.app.vault.peek(path) ?? '';
}

async function taskId(harness: Harness, title: string, path = BOARD): Promise<string> {
	for (const column of parseBoard(board(harness, path)).columns) {
		const task = column.tasks.find((candidate) => candidate.title === title);
		if (task) return task.id;
	}
	throw new Error(`no task ${title}`);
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
			clientInfo: { name: 'Test client', version: '2.0' },
		});
		expect(response.result.protocolVersion).toBe('2025-03-26');
		expect(response.result.serverInfo.name).toBe('noteshelf');
		expect(response.result.capabilities).toHaveProperty('tools');
		expect(harness.plugin.mcp.status.clientName).toBe('Test client');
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
	it('lists only board notes the user shared', async () => {
		const harness = await sharedSetup();
		const result = await tool(harness, 'list_projects');
		expect(result.structuredContent.projects).toEqual([
			{
				path: BOARD,
				name: 'Board',
				stages: ['To do', 'In progress', 'Done'],
				aiLabels: [],
				taskCount: 4,
				tasksPerStage: { 'To do': 3, 'In progress': 0, Done: 1 },
			},
		]);
	});

	it('returns the board and task details with ids', async () => {
		const harness = await sharedSetup();
		const snapshot = (await tool(harness, 'get_board', { project: 'Projects/Website/Board' }))
			.structuredContent;
		expect(snapshot.columns[0].tasks[0]).toEqual({
			id: await taskId(harness, 'Fix login'),
			title: 'Fix login',
			text: 'Fix login #ai #bug',
			labels: ['ai', 'bug'],
			done: false,
			stage: 'To do',
			notes: 'Users cannot sign in.',
		});
		const task = (
			await tool(harness, 'get_task', {
				project: BOARD,
				task: await taskId(harness, 'Fix login'),
			})
		).structuredContent;
		expect(task).toMatchObject({ project: BOARD, stages: ['To do', 'In progress', 'Done'] });
	});

	it('keeps unshared boards, other notes and unknown tasks out of reach', async () => {
		const harness = await sharedSetup();
		for (const [name, args] of [
			['get_board', { project: SECRET }],
			['get_board', { project: 'Projects/Website/Notes.md' }],
			['get_board', { project: 'Private.md' }],
			['get_board', { project: 'Projects/Website/../Secret/Board.md' }],
			['get_task', { project: BOARD, task: 'tnope' }],
			['get_task', { project: BOARD, task: 42 }],
			['create_task', { project: SECRET, title: 'x' }],
		] as const) {
			const result = await tool(harness, name, args);
			expect(result.isError, `${name} ${JSON.stringify(args)}`).toBe(true);
		}
		expect(board(harness, SECRET)).not.toContain('- [ ] x');
	});

	it('serves the board, the board context and the activity log as resources', async () => {
		const harness = await sharedSetup();
		const { resources } = (await rpc(harness, 'resources/list')).result;
		expect(resources.map((r: { uri: string }) => r.uri)).toEqual([
			'noteshelf://activity',
			projectUri(BOARD, 'board'),
			projectUri(BOARD, 'context'),
		]);
		const context = await rpc(harness, 'resources/read', { uri: projectUri(BOARD, 'context') });
		const markdown: string = context.result.contents[0].text;
		expect(markdown).toContain('# Board: Board');
		expect(markdown).toContain(
			`- [ ] Fix login #ai #bug (id: ${await taskId(harness, 'Fix login')})`,
		);
		expect(markdown).toContain('  Users cannot sign in.');
		const secret = await rpc(harness, 'resources/read', { uri: projectUri(SECRET, 'board') });
		expect(secret.error.code).toBe(-32002);
	});
});

describe('changing boards', () => {
	it('moves a task to the next stage, changing only its lines, and undoes it', async () => {
		const harness = await sharedSetup();
		const before = board(harness);
		const id = await taskId(harness, 'Fix login');
		const result = await tool(harness, 'move_task', { project: BOARD, task: id });
		expect(result.structuredContent).toMatchObject({
			from: 'To do',
			to: 'In progress',
			task: id,
		});
		expect(board(harness)).toContain(
			'## In progress\n\n- [ ] Fix login #ai #bug\n\tUsers cannot sign in.\n\n## Done',
		);
		const [entry] = harness.plugin.activity.list();
		expect(entry).toMatchObject({
			tool: 'move_task',
			state: 'applied',
			project: BOARD,
			summary: 'Moved “Fix login”: To do → In progress',
		});
		await harness.plugin.ai.undo(entry?.id ?? 0);
		expect(board(harness)).toBe(before);
		expect(harness.plugin.activity.list()[0]?.state).toBe('undone');
		await expect(harness.plugin.ai.undo(entry?.id ?? 0)).rejects.toThrow('no longer be undone');
	});

	it('moves to a named stage or back, ticks done tasks, and explains impossible moves', async () => {
		const harness = await sharedSetup();
		const id = await taskId(harness, 'Plan launch');
		await tool(harness, 'move_task', { project: BOARD, task: id, stage: 'done' });
		expect(board(harness)).toContain('- [x] Plan launch');
		await tool(harness, 'move_task', { project: BOARD, task: id, direction: 'previous' });
		expect(board(harness)).toContain('## In progress\n\n- [ ] Plan launch');

		const bad = await tool(harness, 'move_task', {
			project: BOARD,
			task: id,
			stage: 'Shipped',
		});
		expect(bad.isError).toBe(true);
		expect(bad.content[0].text).toContain('Stages: To do, In progress, Done');
		const last = await tool(harness, 'move_task', {
			project: BOARD,
			task: await taskId(harness, 'Write docs'),
		});
		expect(last.content[0].text).toContain('already in the last stage');
		// Requests rejected before anything changes are not logged as changes.
		expect(harness.plugin.activity.list().map((entry) => entry.state)).toEqual([
			'applied',
			'applied',
		]);
	});

	it('does not undo a move after the task was moved again', async () => {
		const harness = await sharedSetup();
		const id = await taskId(harness, 'Fix login');
		await tool(harness, 'move_task', { project: BOARD, task: id });
		const view = await openBoard(harness, BOARD);
		await view.moveTask(id, 2, null);
		await expect(
			harness.plugin.ai.undo(harness.plugin.activity.list()[0]?.id ?? 0),
		).rejects.toThrow('moved again');
		expect(boardColumns(view).Done).toContain('✓ Fix login');
	});

	it('creates tasks, and removes them on undo only while their notes are unchanged', async () => {
		const harness = await sharedSetup();
		const created = await tool(harness, 'create_task', {
			project: BOARD,
			title: 'Add search #web',
			stage: 'in progress',
			notes: 'Index titles first.',
		});
		expect(created.structuredContent).toMatchObject({ stage: 'In progress' });
		expect(board(harness)).toContain(
			'## In progress\n\n- [ ] Add search #web\n\tIndex titles first.\n\n## Done',
		);
		await harness.plugin.ai.undo(harness.plugin.activity.list()[0]?.id ?? 0);
		expect(board(harness)).not.toContain('Add search');

		await tool(harness, 'create_task', { project: BOARD, title: 'Keep me' });
		const file = harness.app.vault.getFileByPath(BOARD);
		await harness.app.vault.modify(
			file as never,
			board(harness).replace('- [ ] Keep me', '- [ ] Keep me\n\tEdited by hand.'),
		);
		await expect(
			harness.plugin.ai.undo(harness.plugin.activity.list()[0]?.id ?? 0),
		).rejects.toThrow('edited after it was created');
		expect(board(harness)).toContain('Keep me');
	});

	it('adds dated notes under a task and removes them again on undo', async () => {
		const harness = await sharedSetup();
		const before = board(harness);
		await tool(harness, 'add_task_note', {
			project: BOARD,
			task: await taskId(harness, 'Fix login'),
			note: 'Found the cause:\nthe cookie.',
		});
		expect(board(harness)).toMatch(
			/\tUsers cannot sign in\.\n\tAI note \(\d{4}-\d{2}-\d{2} \d{2}:\d{2}\): Found the cause: the cookie\.\n- \[ \] Plan launch/,
		);
		await harness.plugin.ai.undo(harness.plugin.activity.list()[0]?.id ?? 0);
		expect(board(harness)).toBe(before);
	});

	it('keeps undo working after the board note is renamed', async () => {
		const harness = await sharedSetup();
		const before = board(harness);
		await tool(harness, 'move_task', {
			project: BOARD,
			task: await taskId(harness, 'Fix login'),
		});
		const file = harness.app.vault.getFileByPath(BOARD);
		await harness.app.fileManager.renameFile(file as never, 'Projects/Website/Roadmap.md');
		expect(harness.plugin.settingsStore.value.boards['Projects/Website/Roadmap.md']).toEqual({
			shareWithAi: true,
			aiLabels: [],
		});
		await harness.plugin.ai.undo(harness.plugin.activity.list()[0]?.id ?? 0);
		expect(board(harness, 'Projects/Website/Roadmap.md')).toBe(before);
	});

	it('asks before applying changes when approval is required', async () => {
		const harness = await sharedSetup();
		harness.plugin.settingsStore.update({ mcpRequireApproval: true });
		const id = await taskId(harness, 'Fix login');
		const declined = tool(harness, 'move_task', { project: BOARD, task: id });
		await settle(5);
		const modal = Modal.latest(ConfirmModal);
		expect(modal.contentEl.textContent).toContain('Move “Fix login”: To do → In progress');
		modal.close();
		const result = await declined;
		expect(result.content[0].text).toBe('The user declined this change in Obsidian.');
		expect(harness.plugin.activity.list()[0]?.state).toBe('declined');
		expect(board(harness)).toContain('## To do\n\n- [ ] Fix login');

		const approved = tool(harness, 'move_task', { project: BOARD, task: id });
		await settle(5);
		click(Modal.latest(ConfirmModal).contentEl.querySelectorAll('button')[1] as Element);
		expect((await approved).isError).toBe(false);
	});

	it('shows AI moves on an open board', async () => {
		const harness = await sharedSetup();
		const view = await openBoard(harness, BOARD);
		await tool(harness, 'move_task', {
			project: BOARD,
			task: await taskId(harness, 'Fix login'),
		});
		await settle();
		expect(boardColumns(view)['In progress']).toEqual(['Fix login']);
	});
});

describe('AI labels', () => {
	async function labelSetup(labels: string[]): Promise<Harness> {
		const harness = await sharedSetup();
		harness.plugin.boards.setAiLabels(BOARD, labels);
		return harness;
	}

	it('shows AI only the tasks with an allowed label, including nested labels', async () => {
		const harness = await labelSetup(['ai']);
		const file = harness.app.vault.getFileByPath(BOARD);
		await harness.app.vault.modify(
			file as never,
			board(harness).replace('- [ ] Plan launch', '- [ ] Plan launch #ai/later'),
		);
		const [project] = (await tool(harness, 'list_projects')).structuredContent.projects;
		expect(project).toMatchObject({ aiLabels: ['ai'], taskCount: 3 });
		const snapshot = (await tool(harness, 'get_board', { project: BOARD })).structuredContent;
		const titles = snapshot.columns.flatMap((c: { tasks: { title: string }[] }) =>
			c.tasks.map((t) => t.title),
		);
		expect(titles).toEqual(['Fix login', 'Plan launch', 'Write docs']);
	});

	it('refuses to read or change tasks without an allowed label', async () => {
		const harness = await labelSetup(['ai']);
		const id = await taskId(harness, 'Design logo');
		for (const [name, args] of [
			['get_task', { project: BOARD, task: id }],
			['move_task', { project: BOARD, task: id }],
			['add_task_note', { project: BOARD, task: id, note: 'x' }],
		] as const) {
			const result = await tool(harness, name, args);
			expect(result.isError).toBe(true);
			expect(result.content[0].text).toContain('may only work on tasks labelled #ai');
		}
		expect(board(harness)).toContain(
			'## To do\n\n- [ ] Fix login #ai #bug\n\tUsers cannot sign in.\n- [ ] Plan launch\n- [ ] Design logo #design',
		);
	});

	it('labels tasks the AI creates so it can keep working on them', async () => {
		const harness = await labelSetup(['ai', 'ready']);
		const created = await tool(harness, 'create_task', { project: BOARD, title: 'New thing' });
		expect(board(harness)).toContain('- [ ] New thing #ai');
		const task = await tool(harness, 'get_task', {
			project: BOARD,
			task: created.structuredContent.task,
		});
		expect(task.isError).toBe(false);
	});

	it('marks allowed cards on the board and edits labels in the panel', async () => {
		const harness = await labelSetup(['ai']);
		const view = await openBoard(harness, BOARD);
		const marked = Array.from(view.contentEl.querySelectorAll('.noteshelf-board-card'))
			.filter((card) => card.querySelector('.noteshelf-board-card-ai'))
			.map((card) => card.querySelector('.noteshelf-board-card-title')?.textContent);
		expect(marked).toEqual(['Fix login', 'Write docs']);

		await harness.plugin.openAiPanel();
		await settle(20);
		const panel = harness.app.workspace.getLeavesOfType(VIEW_TYPE_AI_PANEL)[0]?.view;
		const root = (panel as unknown as AiPanelView).contentEl;
		expect(root.textContent).toContain('2 of 4 tasks, the ones labelled #ai');
		const input = root.querySelector<HTMLInputElement>('.noteshelf-ai-labels input');
		if (!input) throw new Error('missing input');
		input.value = 'design';
		input.dispatchEvent(new Event('change'));
		await settle();
		expect(harness.plugin.settingsStore.value.boards[BOARD]?.aiLabels).toEqual(['design']);
		expect(root.textContent).toContain('1 of 4 tasks, the ones labelled #design');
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

	it('shows the active board, what is shared and the connection status', async () => {
		const harness = await sharedSetup();
		const panel = await openPanel(harness);
		expect(panel.contentEl.textContent).toContain('Open a board to see what is shared.');
		expect(panel.contentEl.textContent).toContain('Off');

		await openBoard(harness, SECRET);
		await settle();
		expect(panel.contentEl.textContent).toContain(
			'Not shared. AI clients cannot see or change this board.',
		);
		const checkbox = panel.contentEl.querySelector<HTMLInputElement>(
			'.noteshelf-ai-share input',
		);
		checkbox?.click();
		await settle();
		expect(harness.plugin.settingsStore.value.boards[SECRET]?.shareWithAi).toBe(true);
		expect(panel.contentEl.textContent).toContain('All 1 task on “Board”');
	});

	it('lists AI changes and undoes them from the log', async () => {
		const harness = await sharedSetup();
		const panel = await openPanel(harness);
		await tool(harness, 'move_task', {
			project: BOARD,
			task: await taskId(harness, 'Fix login'),
		});
		await settle();
		const entry = panel.contentEl.querySelector('.noteshelf-ai-entry');
		expect(entry?.textContent).toContain('Moved “Fix login”: To do → In progress');
		click(entry?.querySelector('.noteshelf-ai-undo') as Element);
		await settle();
		expect(board(harness)).toContain('## To do\n\n- [ ] Fix login');
		expect(panel.contentEl.querySelector('.noteshelf-ai-entry')?.textContent).toContain(
			'Undone',
		);
		expect(Notice.messages).toContain('AI change undone.');
	});

	it('opens next to a board when AI access is on', async () => {
		const harness = await sharedSetup();
		harness.plugin.settingsStore.update({
			mcpEnabled: true,
			mcpPort: 40000 + Math.floor(Math.random() * 20000),
		});
		await openBoard(harness, BOARD);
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
				params: {
					name: 'move_task',
					arguments: { project: BOARD, task: await taskId(harness, 'Fix login') },
				},
			}),
		});
		expect(JSON.parse(move.body).result.structuredContent.to).toBe('In progress');
		expect(board(harness)).toContain('## In progress\n\n- [ ] Fix login #ai');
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
