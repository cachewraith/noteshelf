import type { AiTaskService } from '../ai/AiTaskService';
import { UserFacingError } from '../services/VaultService';

/**
 * A small, dependency-free implementation of the parts of the Model Context
 * Protocol NoteShelf needs: lifecycle, tools and resources over JSON-RPC 2.0.
 * It is transport-agnostic so it can be tested without opening a socket.
 */

export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const;
export const LATEST_PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0];

export const JSONRPC_PARSE_ERROR = -32700;
export const JSONRPC_INVALID_REQUEST = -32600;
export const JSONRPC_METHOD_NOT_FOUND = -32601;
export const JSONRPC_INVALID_PARAMS = -32602;
export const JSONRPC_INTERNAL_ERROR = -32603;
/** MCP's error code for a resource that does not exist. */
export const MCP_RESOURCE_NOT_FOUND = -32002;

export type JsonRpcId = string | number;

export interface JsonRpcResponse {
	jsonrpc: '2.0';
	id: JsonRpcId | null;
	result?: unknown;
	error?: { code: number; message: string; data?: unknown };
}

interface ToolDefinition {
	name: string;
	title: string;
	description: string;
	inputSchema: Record<string, unknown>;
	annotations: Record<string, boolean | string>;
	run: (service: AiTaskService, args: Record<string, unknown>) => unknown;
}

const projectProperty = {
	type: 'string',
	description:
		'Vault path of the board note, as returned by list_projects, for example "Projects/Website/Board.md".',
};
const taskProperty = {
	type: 'string',
	description:
		'Task id from get_board, for example "t1k2j3h4". Ids change when a task\'s text changes.',
};
const readOnly = { readOnlyHint: true, openWorldHint: false };
const writes = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

const TOOLS: ToolDefinition[] = [
	{
		name: 'list_projects',
		title: 'List boards',
		description:
			'Lists the board notes the user shared with AI, with their stages, the labels (tags) a task needs before AI may work on it, and how many such tasks are in each stage.',
		inputSchema: { type: 'object', properties: {}, additionalProperties: false },
		annotations: readOnly,
		run: (service) => service.listProjects(),
	},
	{
		name: 'get_board',
		title: 'Get board',
		description:
			'Returns the stages of a board in order and the tasks in each, with their ids, labels, done state and notes.',
		inputSchema: {
			type: 'object',
			properties: { project: projectProperty },
			required: ['project'],
			additionalProperties: false,
		},
		annotations: readOnly,
		run: (service, args) => service.getBoard(args.project),
	},
	{
		name: 'get_task',
		title: 'Get task',
		description:
			"Returns one task: its text, labels, stage, done state, notes and the board's stages.",
		inputSchema: {
			type: 'object',
			properties: { project: projectProperty, task: taskProperty },
			required: ['project', 'task'],
			additionalProperties: false,
		},
		annotations: readOnly,
		run: (service, args) => service.getTask(args.project, args.task),
	},
	{
		name: 'move_task',
		title: 'Move task',
		description:
			'Moves a task to another stage. Give "stage" to move to a named stage, or "direction" ("next" or "previous") to move one step. With neither, the task moves to the next stage. Tasks in the last stage are ticked as done.',
		inputSchema: {
			type: 'object',
			properties: {
				project: projectProperty,
				task: taskProperty,
				stage: { type: 'string', description: 'Name of the target stage.' },
				direction: {
					type: 'string',
					enum: ['next', 'previous'],
					description: 'Move one stage forward or back. Ignored when "stage" is given.',
				},
			},
			required: ['project', 'task'],
			additionalProperties: false,
		},
		annotations: { ...writes, idempotentHint: true },
		run: (service, args) =>
			service.moveTask(args.project, args.task, args.stage, args.direction),
	},
	{
		name: 'create_task',
		title: 'Create task',
		description:
			'Adds a checkbox task to a board, in the given stage (the first stage by default). #labels in the title become labels.',
		inputSchema: {
			type: 'object',
			properties: {
				project: projectProperty,
				title: { type: 'string', description: 'Task text, on one line.' },
				stage: { type: 'string', description: 'Stage of the new task.' },
				notes: {
					type: 'string',
					description: 'Optional notes, shown indented under the task.',
				},
			},
			required: ['project', 'title'],
			additionalProperties: false,
		},
		annotations: { ...writes, idempotentHint: false },
		run: (service, args) =>
			service.createTask(args.project, args.title, args.stage, args.notes),
	},
	{
		name: 'add_task_note',
		title: 'Add task note',
		description:
			'Adds a dated comment or progress note under a task. Existing text is never changed.',
		inputSchema: {
			type: 'object',
			properties: {
				project: projectProperty,
				task: taskProperty,
				note: { type: 'string', description: 'The note, on one line.' },
			},
			required: ['project', 'task', 'note'],
			additionalProperties: false,
		},
		annotations: { ...writes, idempotentHint: false },
		run: (service, args) => service.addTaskNote(args.project, args.task, args.note),
	},
];

export const TOOL_NAMES = TOOLS.map((tool) => tool.name);

export const ACTIVITY_URI = 'noteshelf://activity';
const PROJECT_URI = /^noteshelf:\/\/project\/([^/]+)\/(board|context)$/;

export function projectUri(path: string, kind: 'board' | 'context'): string {
	return `noteshelf://project/${encodeURIComponent(path)}/${kind}`;
}

const SERVER_INSTRUCTIONS = [
	'NoteShelf exposes Kanban boards from an Obsidian vault.',
	'Each board is one Markdown note: its ## headings are the stages and the checkboxes under them are the tasks.',
	'Call list_projects first, then get_board. Use the board paths and task ids it returns.',
	'The user decides which tasks you may work on: when a project has aiLabels, only tasks tagged with one of them are visible, and tasks you create get the first label.',
	'Every change is shown to the user in Obsidian and can be undone there. Notes cannot be deleted.',
].join(' ');

export interface ClientInfo {
	name: string;
	version: string;
}

export interface ProtocolHooks {
	/** Called after a successful initialize with the client's self-description. */
	onInitialize?: (client: ClientInfo) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isId(value: unknown): value is JsonRpcId {
	return typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));
}

function failure(id: JsonRpcId | null, code: number, message: string): JsonRpcResponse {
	return { jsonrpc: '2.0', id, error: { code, message } };
}

class RpcError extends Error {
	constructor(
		readonly code: number,
		message: string,
	) {
		super(message);
	}
}

/** Dispatches MCP requests to the AI task service. */
export class McpProtocol {
	constructor(
		private readonly service: AiTaskService,
		private readonly serverVersion: string,
		private readonly hooks: ProtocolHooks = {},
	) {}

	/**
	 * Handles one decoded JSON-RPC message, or a batch. Returns the response to
	 * send, or null when nothing should be sent (notifications and responses).
	 */
	async handle(message: unknown): Promise<JsonRpcResponse | JsonRpcResponse[] | null> {
		if (Array.isArray(message)) {
			if (message.length === 0) return failure(null, JSONRPC_INVALID_REQUEST, 'Empty batch.');
			const responses: JsonRpcResponse[] = [];
			for (const entry of message) {
				const response = await this.handleOne(entry);
				if (response) responses.push(response);
			}
			return responses.length > 0 ? responses : null;
		}
		return this.handleOne(message);
	}

	private async handleOne(message: unknown): Promise<JsonRpcResponse | null> {
		if (!isRecord(message) || message.jsonrpc !== '2.0') {
			return failure(null, JSONRPC_INVALID_REQUEST, 'Expected a JSON-RPC 2.0 message.');
		}
		// Responses from the client (we never send requests) and notifications need no reply.
		if (typeof message.method !== 'string') return null;
		if (!('id' in message) || message.id === undefined) return null;
		if (!isId(message.id)) return failure(null, JSONRPC_INVALID_REQUEST, 'Invalid id.');
		const id = message.id;
		const params = isRecord(message.params) ? message.params : {};
		try {
			const result = await this.dispatch(message.method, params);
			return { jsonrpc: '2.0', id, result };
		} catch (error) {
			if (error instanceof RpcError) return failure(id, error.code, error.message);
			console.error('NoteShelf MCP: request failed.', error);
			return failure(id, JSONRPC_INTERNAL_ERROR, 'Internal error.');
		}
	}

	private async dispatch(method: string, params: Record<string, unknown>): Promise<unknown> {
		switch (method) {
			case 'initialize':
				return this.initialize(params);
			case 'ping':
				return {};
			case 'tools/list':
				return {
					tools: TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({
						name,
						title,
						description,
						inputSchema,
						annotations,
					})),
				};
			case 'tools/call':
				return this.callTool(params);
			case 'resources/list':
				return { resources: await this.listResources() };
			case 'resources/templates/list':
				return {
					resourceTemplates: [
						{
							uriTemplate: 'noteshelf://project/{project}/board',
							name: 'Project board',
							description:
								'Stages and tasks of a shared board, as JSON. {project} is the URL-encoded path of the board note.',
							mimeType: 'application/json',
						},
						{
							uriTemplate: 'noteshelf://project/{project}/context',
							name: 'Project context',
							description: 'A Markdown overview of a shared board and its tasks.',
							mimeType: 'text/markdown',
						},
					],
				};
			case 'resources/read':
				return this.readResource(params);
			default:
				throw new RpcError(JSONRPC_METHOD_NOT_FOUND, `Method not found: ${method}`);
		}
	}

	private initialize(params: Record<string, unknown>): unknown {
		const requested = params.protocolVersion;
		const protocolVersion = (SUPPORTED_PROTOCOL_VERSIONS as readonly unknown[]).includes(
			requested,
		)
			? (requested as string)
			: LATEST_PROTOCOL_VERSION;
		const info = isRecord(params.clientInfo) ? params.clientInfo : {};
		this.hooks.onInitialize?.({
			name: typeof info.name === 'string' ? info.name.slice(0, 100) : 'Unknown client',
			version: typeof info.version === 'string' ? info.version.slice(0, 50) : '',
		});
		return {
			protocolVersion,
			capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
			serverInfo: { name: 'noteshelf', title: 'NoteShelf', version: this.serverVersion },
			instructions: SERVER_INSTRUCTIONS,
		};
	}

	private async callTool(params: Record<string, unknown>): Promise<unknown> {
		const tool = TOOLS.find((candidate) => candidate.name === params.name);
		if (!tool)
			throw new RpcError(JSONRPC_INVALID_PARAMS, `Unknown tool: ${String(params.name)}`);
		const args = params.arguments === undefined ? {} : params.arguments;
		if (!isRecord(args))
			throw new RpcError(JSONRPC_INVALID_PARAMS, 'arguments must be an object.');
		try {
			const result = await tool.run(this.service, args);
			return {
				content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
				structuredContent: result,
				isError: false,
			};
		} catch (error) {
			// Tool failures are reported to the model so it can correct itself.
			if (error instanceof UserFacingError) {
				return { content: [{ type: 'text', text: error.message }], isError: true };
			}
			throw error;
		}
	}

	private async listResources(): Promise<unknown[]> {
		const resources: unknown[] = [
			{
				uri: ACTIVITY_URI,
				name: 'activity',
				title: 'Recent AI activity',
				description: 'Changes AI clients made to shared boards during this session.',
				mimeType: 'application/json',
			},
		];
		for (const project of (await this.service.listProjects()).projects) {
			resources.push(
				{
					uri: projectUri(project.path, 'board'),
					name: `${project.name} board`,
					description: `Stages and tasks of ${project.path}.`,
					mimeType: 'application/json',
				},
				{
					uri: projectUri(project.path, 'context'),
					name: `${project.name} context`,
					description: `Overview of ${project.path} and its notes.`,
					mimeType: 'text/markdown',
				},
			);
		}
		return resources;
	}

	private async readResource(params: Record<string, unknown>): Promise<unknown> {
		const uri = params.uri;
		if (typeof uri !== 'string') throw new RpcError(JSONRPC_INVALID_PARAMS, 'uri is required.');
		try {
			if (uri === ACTIVITY_URI) {
				return {
					contents: [
						{
							uri,
							mimeType: 'application/json',
							text: JSON.stringify(this.service.activitySnapshot(), null, 2),
						},
					],
				};
			}
			const match = PROJECT_URI.exec(uri);
			if (match?.[1] && match[2]) {
				let project: string;
				try {
					project = decodeURIComponent(match[1]);
				} catch {
					throw new RpcError(MCP_RESOURCE_NOT_FOUND, `Resource not found: ${uri}`);
				}
				if (match[2] === 'board') {
					return {
						contents: [
							{
								uri,
								mimeType: 'application/json',
								text: JSON.stringify(await this.service.getBoard(project), null, 2),
							},
						],
					};
				}
				return {
					contents: [
						{
							uri,
							mimeType: 'text/markdown',
							text: await this.service.projectContext(project),
						},
					],
				};
			}
		} catch (error) {
			if (error instanceof UserFacingError)
				throw new RpcError(MCP_RESOURCE_NOT_FOUND, error.message);
			throw error;
		}
		throw new RpcError(MCP_RESOURCE_NOT_FOUND, `Resource not found: ${uri}`);
	}
}

/** Parses a request body. Returns a ready-made error response when it is not JSON. */
export function parseMessage(
	body: string,
): { ok: true; message: unknown } | { ok: false; response: JsonRpcResponse } {
	try {
		return { ok: true, message: JSON.parse(body) as unknown };
	} catch {
		return { ok: false, response: failure(null, JSONRPC_PARSE_ERROR, 'Parse error.') };
	}
}
