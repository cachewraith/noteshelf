/**
 * The parts of Node's `http` module used by the desktop-only MCP server.
 * Declared here instead of imported, so the plugin never references a Node
 * module statically; the module itself is loaded at runtime on desktop only.
 */

type Listener = (...args: never[]) => void;

interface EventSource {
	on(event: string, listener: Listener): this;
	once(event: string, listener: Listener): this;
}

export interface IncomingMessage extends EventSource {
	method?: string;
	url?: string;
	headers: Record<string, string | string[] | undefined>;
	setEncoding(encoding: 'utf8'): void;
	resume(): void;
}

export interface ServerResponse {
	headersSent: boolean;
	writeHead(status: number, headers?: Record<string, string | number>): this;
	end(body?: string): void;
}

export interface Server extends EventSource {
	requestTimeout: number;
	headersTimeout: number;
	listen(port: number, host: string, callback?: () => void): this;
	close(callback?: (error?: Error) => void): this;
	closeAllConnections(): void;
	address(): { address: string; port: number } | string | null;
}

export interface HttpModule {
	createServer(handler: (request: IncomingMessage, response: ServerResponse) => void): Server;
}
