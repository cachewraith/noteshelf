// Checks the production build before it is released.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';

const errors = [];
const assets = ['main.js', 'manifest.json', 'styles.css'];

for (const file of assets) {
	if (!existsSync(file) || statSync(file).size === 0) errors.push(`${file} is missing or empty.`);
}

if (existsSync('main.js')) {
	const bundle = readFileSync('main.js', 'utf8');
	const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
	// The plugin is not desktop-only, so the bundle must not load Node.js or Electron modules.
	const forbiddenModules =
		/require\((["'])(fs|path|os|child_process|crypto|electron|node:[a-z_]+)\1\)/;
	if (!manifest.isDesktopOnly && forbiddenModules.test(bundle)) {
		errors.push(
			'main.js requires a Node.js or Electron module but manifest.isDesktopOnly is false.',
		);
	}
	// The desktop-only MCP server may load node:http, but only through the
	// optional `window.require?.()` that exists only in the desktop app.
	const allowedLazyModules = new Set(['node:http']);
	for (const match of bundle.matchAll(/require\?\.\((["'])([^"']+)\1\)/g)) {
		if (!allowedLazyModules.has(match[2])) {
			errors.push(`main.js lazily requires ${match[2]}, which is not on the allowlist.`);
		}
	}
	for (const match of bundle.matchAll(/(\w+)\.require\?\.\(/g)) {
		if (match[1] !== 'window')
			errors.push(`main.js calls ${match[1]}.require?.(); use window.`);
	}
	// No outgoing network access and no dynamic code execution. (The opt-in MCP
	// server only listens on 127.0.0.1; see README → AI access over MCP.)
	for (const [pattern, label] of [
		[/\bfetch\(/, 'fetch()'],
		[/XMLHttpRequest/, 'XMLHttpRequest'],
		[/new WebSocket\(/, 'WebSocket'],
		[/\beval\(/, 'eval()'],
		[/new Function\(/, 'new Function()'],
		[/\bimport\(/, 'dynamic import()'],
		[/\.innerHTML\s*=/, 'innerHTML assignment'],
		[/\.outerHTML\s*=/, 'outerHTML assignment'],
		[/insertAdjacentHTML/, 'insertAdjacentHTML'],
	]) {
		if (pattern.test(bundle)) errors.push(`main.js contains ${label}.`);
	}
	if (/sourceMappingURL=data:/.test(bundle))
		errors.push('main.js contains an inline source map; build with "production".');
	if (!bundle.includes('noteshelf-sidebar'))
		errors.push('main.js does not look like the NoteShelf bundle.');
}

if (errors.length > 0) {
	console.error('Build verification failed:\n' + errors.map((e) => `  - ${e}`).join('\n'));
	process.exit(1);
}

for (const file of assets) {
	const content = readFileSync(file);
	const hash = createHash('sha256').update(content).digest('hex');
	console.log(`${file.padEnd(14)} ${String(content.length).padStart(7)} bytes  sha256 ${hash}`);
}
console.log('Build verification OK.');
