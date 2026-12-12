import type { AiTaskService } from '../ai/AiTaskService';
import type { SettingsStore } from '../state/SettingsState';
import { Emitter, type Unsubscribe } from '../utils/emitter';
import {
	MCP_HOST,
	MCP_PATH,
	startHttpServer,
	type HttpServerOptions,
	type RunningServer,
} from './httpTransport';
import { McpProtocol, parseMessage } from './protocol';

export type McpState = 'off' | 'unsupported' | 'starting' | 'listening' | 'error';

export interface McpStatus {
	state: McpState;
	port: number;
	/** Why the server could not start. */
	error: string | null;
	/** Name the most recent client gave when it connected. */
	clientName: string | null;
	lastRequestAt: number | null;
}

export interface McpControllerDeps {
	settings: SettingsStore;
	service: AiTaskService;
	version: string;
	/** True in the desktop app, where Node.js networking exists. */
	isDesktop: boolean;
	start?: (options: HttpServerOptions) => Promise<RunningServer>;
	now?: () => number;
}

/** A random 256-bit token as 64 hex characters. */
export function generateToken(): string {
	const bytes = new Uint8Array(32);
	crypto.getRandomValues(bytes);
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function endpointUrl(port: number): string {
	return `http://${MCP_HOST}:${port}${MCP_PATH}`;
}

/**
 * Starts, restarts and stops the local MCP server to match the settings, and
 * reports its status to the AI context panel and the settings tab.
 */
export class McpController {
	private server: RunningServer | null = null;
	private running: { port: number; token: string } | null = null;
	private queue: Promise<void> = Promise.resolve();
	private readonly changes = new Emitter<void>();
	private readonly protocol: McpProtocol;
	private readonly now: () => number;
	private current: McpStatus;

	constructor(private readonly deps: McpControllerDeps) {
		this.now = deps.now ?? ((): number => Date.now());
		this.protocol = new McpProtocol(deps.service, deps.version, {
			onInitialize: (client) => this.patch({ clientName: client.name }),
		});
		this.current = {
			state: deps.isDesktop ? 'off' : 'unsupported',
			port: deps.settings.value.mcpPort,
			error: null,
			clientName: null,
			lastRequestAt: null,
		};
	}

	get status(): Readonly<McpStatus> {
		return this.current;
	}

	get endpoint(): string {
		return endpointUrl(this.running?.port ?? this.deps.settings.value.mcpPort);
	}

	onChange(listener: () => void): Unsubscribe {
		return this.changes.on(listener);
	}

	/** Handles one request body. Exposed for tests and the HTTP transport. */
	async handleBody(body: string): Promise<string | null> {
		const parsed = parseMessage(body);
		if (!parsed.ok) return JSON.stringify(parsed.response);
		const response = await this.protocol.handle(parsed.message);
		return response === null ? null : JSON.stringify(response);
	}

	/** Brings the server in line with the settings. Calls are serialized. */
	sync(): Promise<void> {
		this.queue = this.queue
			.then(() => this.reconcile())
			.catch((error: unknown) => {
				console.error('NoteShelf MCP: could not update the server.', error);
			});
		return this.queue;
	}

	/** Stops the server, for example when the plugin unloads. */
	stop(): Promise<void> {
		this.queue = this.queue.then(() => this.shutdown('off'));
		return this.queue;
	}

	/** The vault's access token, created now if it does not exist yet. */
	ensureToken(): string {
		let token = this.deps.settings.value.mcpToken;
		if (token === '') {
			token = generateToken();
			this.deps.settings.update({ mcpToken: token });
		}
		return token;
	}

	regenerateToken(): void {
		this.deps.settings.update({ mcpToken: generateToken() });
	}

	private async reconcile(): Promise<void> {
		const { mcpEnabled, mcpPort } = this.deps.settings.value;
		if (!this.deps.isDesktop) {
			await this.shutdown('unsupported');
			return;
		}
		if (!mcpEnabled) {
			await this.shutdown('off');
			return;
		}
		const token = this.ensureToken();
		if (this.server && this.running?.port === mcpPort && this.running.token === token) return;

		await this.shutdown('starting');
		this.patch({ state: 'starting', port: mcpPort, error: null });
		try {
			const start = this.deps.start ?? startHttpServer;
			this.server = await start({
				port: mcpPort,
				token,
				handle: (body) => this.handleBody(body),
				onRequest: () => this.patch({ lastRequestAt: this.now() }),
			});
			this.running = { port: this.server.port, token };
			this.patch({ state: 'listening', port: this.server.port });
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			console.error('NoteShelf MCP: could not start the server.', error);
			this.patch({ state: 'error', port: mcpPort, error: message });
		}
	}

	private async shutdown(state: McpState): Promise<void> {
		const server = this.server;
		this.server = null;
		this.running = null;
		if (server) await server.close();
		if (state !== 'starting') this.patch({ state, error: null });
	}

	private patch(patch: Partial<McpStatus>): void {
		const next = { ...this.current, ...patch };
		if (JSON.stringify(next) === JSON.stringify(this.current)) return;
		this.current = next;
		this.changes.emit();
	}
}
