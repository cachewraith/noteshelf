import { describe, expect, it } from 'vitest';
import { ActivityLog, ACTIVITY_LOG_LIMIT } from '../../src/ai/ActivityLog';
import { buildNoteBlock, formatStamp, requireString } from '../../src/ai/AiTaskService';
import { claudeCodeCommand, httpClientConfig, stdioBridgeConfig } from '../../src/mcp/clientConfig';
import { safeEqual, vetRequest } from '../../src/mcp/httpTransport';

describe('ActivityLog', () => {
	const move = (path: string) => ({
		tool: 'move_task',
		summary: 'Moved',
		project: 'P',
		state: 'applied' as const,
		undo: { kind: 'status' as const, path, previous: null, applied: 'Done' },
	});

	it('keeps the newest entries first and caps the log', () => {
		const log = new ActivityLog(() => 5);
		for (let i = 0; i < ACTIVITY_LOG_LIMIT + 5; i += 1) log.add(move(`P/${i}.md`));
		expect(log.list()).toHaveLength(ACTIVITY_LOG_LIMIT);
		expect(log.list()[0]?.undo?.path).toBe(`P/${ACTIVITY_LOG_LIMIT + 4}.md`);
		expect(log.list()[0]?.time).toBe(5);
	});

	it('follows renames of notes and project folders', () => {
		const log = new ActivityLog();
		const entry = log.add(move('P/a.md'));
		log.handleRename('P/a.md', 'P/b.md');
		expect(log.get(entry.id)?.undo?.path).toBe('P/b.md');
		log.handleRename('P', 'Q');
		expect(log.get(entry.id)).toMatchObject({ project: 'Q', undo: { path: 'Q/b.md' } });
	});

	it('drops undo information for deleted notes and notifies listeners', () => {
		const log = new ActivityLog();
		let changes = 0;
		log.onChange(() => (changes += 1));
		const entry = log.add(move('P/a.md'));
		log.handleDelete('P');
		expect(log.get(entry.id)).toMatchObject({ undo: null, detail: 'The note was deleted.' });
		log.clear();
		expect(log.list()).toEqual([]);
		expect(changes).toBe(3);
	});
});

describe('AI note helpers', () => {
	it('formats timestamps and separates the callout from existing text', () => {
		const stamp = formatStamp(new Date(2026, 0, 2, 3, 4));
		expect(stamp).toBe('2026-01-02 03:04');
		expect(buildNoteBlock('', 'Hi', stamp)).toBe(`> [!note] AI note · ${stamp}\n> Hi\n`);
		expect(buildNoteBlock('text\n', 'a\r\nb', stamp)).toBe(
			`\n> [!note] AI note · ${stamp}\n> a\n> b\n`,
		);
		expect(buildNoteBlock('text', 'a', stamp)).toBe(`\n\n> [!note] AI note · ${stamp}\n> a\n`);
	});

	it('validates string arguments', () => {
		expect(requireString('ok', 'x', 5)).toBe('ok');
		expect(() => requireString(1, 'x', 5)).toThrow('x must be a string.');
		expect(() => requireString(' ', 'x', 5)).toThrow('x is empty.');
		expect(requireString('', 'x', 5, true)).toBe('');
		expect(() => requireString('toolong', 'x', 5)).toThrow('too long');
	});
});

describe('request vetting', () => {
	const token = 't'.repeat(32);
	const ok = {
		method: 'POST',
		url: '/mcp',
		headers: {
			host: '127.0.0.1:27185',
			authorization: `Bearer ${token}`,
			'content-type': 'application/json',
		},
	};

	it('accepts JSON posts with the token on a loopback host', () => {
		expect(vetRequest(ok, 27185, token)).toBeNull();
		expect(
			vetRequest(
				{ ...ok, headers: { ...ok.headers, host: 'localhost:27185' } },
				27185,
				token,
			),
		).toBeNull();
		expect(vetRequest({ ...ok, url: '/mcp?x=1' }, 27185, token)).toBeNull();
	});

	it('rejects other hosts, web pages, paths, tokens, methods and content types', () => {
		const status = (
			patch: Partial<typeof ok>,
			headers: Record<string, string> = {},
			expected = token,
		) =>
			vetRequest({ ...ok, ...patch, headers: { ...ok.headers, ...headers } }, 27185, expected)
				?.status;
		expect(status({}, { host: '127.0.0.1:1' })).toBe(403);
		expect(status({}, { host: 'attacker.example:27185' })).toBe(403);
		expect(status({}, { origin: 'null' })).toBe(403);
		expect(status({ url: '/' })).toBe(404);
		expect(status({}, { authorization: 'Bearer nope' })).toBe(401);
		expect(status({}, { authorization: token })).toBe(401);
		expect(status({}, {}, '')).toBe(401);
		expect(status({ method: 'GET' })).toBe(405);
		expect(status({}, { 'content-type': 'text/plain' })).toBe(415);
	});

	it('compares tokens exactly', () => {
		expect(safeEqual('abc', 'abc')).toBe(true);
		expect(safeEqual('abc', 'abd')).toBe(false);
		expect(safeEqual('abc', 'abcd')).toBe(false);
		expect(safeEqual('', '')).toBe(true);
	});
});

describe('client configuration', () => {
	const endpoint = 'http://127.0.0.1:27185/mcp';
	it('includes the endpoint and the token', () => {
		expect(claudeCodeCommand(endpoint, 'T')).toBe(
			'claude mcp add --transport http noteshelf http://127.0.0.1:27185/mcp --header "Authorization: Bearer T"',
		);
		expect(JSON.parse(httpClientConfig(endpoint, 'T')).mcpServers.noteshelf).toEqual({
			type: 'http',
			url: endpoint,
			headers: { Authorization: 'Bearer T' },
		});
		const bridge = JSON.parse(stdioBridgeConfig(endpoint, 'T')).mcpServers.noteshelf;
		expect(bridge.args).toContain(endpoint);
		expect(bridge.env).toEqual({ NOTESHELF_AUTH: 'Bearer T' });
	});
});
