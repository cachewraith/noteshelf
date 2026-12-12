/**
 * Minimal typings for the Node modules the tests use. The project does not
 * load @types/node globally, because the plugin also runs on mobile where
 * Node.js does not exist. The plugin itself uses src/mcp/nodeHttpTypes.ts.
 */
declare module 'node:http' {
	type Listener = (...args: never[]) => void;

	interface EventSource {
		on(event: string, listener: Listener): this;
		once(event: string, listener: Listener): this;
	}

	export interface IncomingMessage extends EventSource {
		method?: string;
		url?: string;
		headers: Record<string, string | string[] | undefined>;
		statusCode?: number;
		setEncoding(encoding: 'utf8'): void;
		destroy(error?: Error): void;
		resume(): void;
	}

	export interface ServerResponse {
		headersSent: boolean;
		writeHead(status: number, headers?: Record<string, string | number>): this;
		end(body?: string): void;
	}

	export interface AddressInfo {
		address: string;
		port: number;
	}

	export interface Server extends EventSource {
		requestTimeout: number;
		headersTimeout: number;
		listen(port: number, host: string, callback?: () => void): this;
		close(callback?: (error?: Error) => void): this;
		closeAllConnections(): void;
		address(): AddressInfo | string | null;
	}

	export function createServer(
		handler: (request: IncomingMessage, response: ServerResponse) => void,
	): Server;

	export interface ClientRequest extends EventSource {
		end(body?: string): void;
	}

	export function request(
		options: {
			host: string;
			port: number;
			path: string;
			method: string;
			headers?: Record<string, string>;
		},
		callback: (response: IncomingMessage) => void,
	): ClientRequest;
}

declare module 'node:module' {
	export function createRequire(path: string): (id: string) => unknown;
}
