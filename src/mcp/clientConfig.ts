/** Ready-to-paste setup for common MCP clients. All of it contains the token. */

export const MCP_SERVER_NAME = 'noteshelf';

/** Claude Code connects to Streamable HTTP servers directly. */
export function claudeCodeCommand(endpoint: string, token: string): string {
	return `claude mcp add --transport http ${MCP_SERVER_NAME} ${endpoint} --header "Authorization: Bearer ${token}"`;
}

/**
 * Clients that only start local (stdio) servers, such as Claude Desktop, can
 * reach the HTTP endpoint through the mcp-remote bridge.
 */
export function stdioBridgeConfig(endpoint: string, token: string): string {
	return JSON.stringify(
		{
			mcpServers: {
				[MCP_SERVER_NAME]: {
					command: 'npx',
					args: [
						'-y',
						'mcp-remote',
						endpoint,
						'--header',
						'Authorization:${NOTESHELF_AUTH}',
					],
					env: { NOTESHELF_AUTH: `Bearer ${token}` },
				},
			},
		},
		null,
		2,
	);
}

/** Clients that accept a URL and headers in JSON. */
export function httpClientConfig(endpoint: string, token: string): string {
	return JSON.stringify(
		{
			mcpServers: {
				[MCP_SERVER_NAME]: {
					type: 'http',
					url: endpoint,
					headers: { Authorization: `Bearer ${token}` },
				},
			},
		},
		null,
		2,
	);
}
