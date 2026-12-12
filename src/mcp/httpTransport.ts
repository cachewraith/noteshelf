import { Platform } from 'obsidian';
import type * as NodeHttp from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';

/** The MCP endpoint path. */
export const MCP_PATH = '/mcp';
/** Only loopback is ever used. */
export const MCP_HOST = '127.0.0.1';
/** Largest accepted request body. */
export const MAX_BODY_BYTES = 1_000_000;

export interface RequestHead {
	method?: string | undefined;
	url?: string | undefined;
	headers: Record<string, string | string[] | undefined>;
}

export interface Rejection {
	status: number;
	message: string;
	headers?: Record<string, string>;
}

function header(headers: RequestHead['headers'], name: string): string | undefined {
	const value = headers[name];
	return Array.isArray(value) ? value[0] : value;
}

/** Compares two strings in time that does not depend on where they differ. */
export function safeEqual(a: string, b: string): boolean {
	let diff = a.length ^ b.length;
	for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
		diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
	}
	return diff === 0;
}

/**
 * Decides whether a request may reach the MCP handler. Requests must come
 * through a loopback host name (which blocks DNS rebinding), must not come
 * from a web page (browsers always send Origin), must use the MCP path, must
 * carry the vault's bearer token, and must be JSON POSTs.
 */
export function vetRequest(request: RequestHead, port: number, token: string): Rejection | null {
	const host = header(request.headers, 'host')?.toLowerCase();
	if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) {
		return { status: 403, message: 'Forbidden host.' };
	}
	if (header(request.headers, 'origin') !== undefined) {
		return { status: 403, message: 'Requests from web pages are not allowed.' };
	}
	const path = (request.url ?? '').split('?')[0];
	if (path !== MCP_PATH) return { status: 404, message: 'Not found.' };

	const authorization = header(request.headers, 'authorization') ?? '';
	const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
	if (token.length === 0 || !match?.[1] || !safeEqual(match[1], token)) {
		return {
			status: 401,
			message: 'Missing or wrong token. Copy it from NoteShelf settings.',
			headers: { 'WWW-Authenticate': 'Bearer realm="NoteShelf"' },
		};
	}
	// This server does not offer an SSE stream (GET) or sessions (DELETE).
	if (request.method !== 'POST') {
		return { status: 405, message: 'Method not allowed.', headers: { Allow: 'POST' } };
	}
	const contentType = header(request.headers, 'content-type') ?? '';
	if (!contentType.toLowerCase().startsWith('application/json')) {
		return { status: 415, message: 'Content-Type must be application/json.' };
	}
	return null;
}

export interface HttpServerOptions {
	port: number;
	token: string;
	/** Handles a request body; returns the JSON to send, or null for 202 Accepted. */
	handle: (body: string) => Promise<string | null>;
	/** Called for every request that passed vetting. */
	onRequest?: () => void;
}

export interface RunningServer {
	port: number;
	close(): Promise<void>;
}

function send(
	response: ServerResponse,
	status: number,
	body: string | null,
	headers: Record<string, string> = {},
): void {
	if (response.headersSent) return;
	const allHeaders: Record<string, string | number> = {
		'Cache-Control': 'no-store',
		'X-Content-Type-Options': 'nosniff',
		...headers,
	};
	if (body !== null) {
		allHeaders['Content-Type'] = 'application/json; charset=utf-8';
	}
	response.writeHead(status, allHeaders);
	response.end(body ?? undefined);
}

function errorBody(message: string): string {
	return JSON.stringify({ error: message });
}

function readBody(request: IncomingMessage): Promise<string | null> {
	return new Promise((resolve, reject) => {
		let size = 0;
		let body = '';
		let tooLarge = false;
		request.setEncoding('utf8');
		request.on('data', (chunk: string) => {
			if (tooLarge) return;
			size += chunk.length;
			if (size > MAX_BODY_BYTES) {
				tooLarge = true;
				resolve(null);
				request.resume();
				return;
			}
			body += chunk;
		});
		request.on('end', () => {
			if (!tooLarge) resolve(body);
		});
		request.on('error', (error: Error) => reject(error));
	});
}

/**
 * Loads Node's `http` module through the desktop app's `require`. Mobile has
 * neither, so nothing Node-specific is loaded there.
 */
function loadHttp(): typeof NodeHttp | null {
	if (!Platform.isDesktopApp) return null;
	const host = window as unknown as { require?: (id: string) => unknown };
	return (host.require?.('node:http') as typeof NodeHttp | undefined) ?? null;
}

/**
 * Starts the Streamable HTTP endpoint on 127.0.0.1. Desktop only: Node's
 * `http` module is loaded lazily so the plugin keeps working on mobile.
 */
export async function startHttpServer(options: HttpServerOptions): Promise<RunningServer> {
	const http = loadHttp();
	if (!http) throw new Error('The MCP server is only available in the desktop app.');

	// Port 0 asks the system for a free port; the real one is known after listen().
	let boundPort = options.port;
	const server: Server = http.createServer((request, response) => {
		const rejection = vetRequest(request, boundPort, options.token);
		if (rejection) {
			request.resume();
			send(response, rejection.status, errorBody(rejection.message), rejection.headers);
			return;
		}
		options.onRequest?.();
		void (async (): Promise<void> => {
			try {
				const body = await readBody(request);
				if (body === null) {
					send(response, 413, errorBody('Request body is too large.'));
					return;
				}
				const result = await options.handle(body);
				if (result === null) send(response, 202, null);
				else send(response, 200, result);
			} catch (error) {
				console.error('NoteShelf MCP: could not handle a request.', error);
				send(response, 500, errorBody('Internal error.'));
			}
		})();
	});
	server.requestTimeout = 30_000;
	server.headersTimeout = 10_000;

	await new Promise<void>((resolve, reject) => {
		const onError = (error: Error & { code?: string }): void => {
			reject(
				error.code === 'EADDRINUSE'
					? new Error(
							`Port ${options.port} is already in use. Choose another port in NoteShelf settings.`,
						)
					: error,
			);
		};
		server.once('error', onError);
		server.listen(options.port, MCP_HOST, () => resolve());
	});
	server.on('error', (error: Error) => console.error('NoteShelf MCP: server error.', error));

	const address = server.address();
	if (typeof address === 'object' && address !== null) boundPort = address.port;
	return {
		port: boundPort,
		close: () =>
			new Promise<void>((resolve) => {
				server.close(() => resolve());
				server.closeAllConnections();
			}),
	};
}
