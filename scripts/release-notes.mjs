// Prints the CHANGELOG.md section for a version, used as the GitHub release notes.
// Usage: node scripts/release-notes.mjs 1.0.0
import { readFileSync } from 'node:fs';

const version = process.argv[2];
if (!version)
	throw new Error('Pass the version, for example: node scripts/release-notes.mjs 1.0.0');
const changelog = readFileSync('CHANGELOG.md', 'utf8');
const escaped = version.replace(/\./g, '\\.');
const match = changelog.match(
	new RegExp(`^## \\[${escaped}\\][^\\n]*\\n([\\s\\S]*?)(?=^## \\[|(?![\\s\\S]))`, 'm'),
);
if (!match) {
	console.error(`CHANGELOG.md has no section for ${version}.`);
	process.exit(1);
}
console.log(match[1].trim());
