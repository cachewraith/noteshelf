// Validates release metadata against the Obsidian Community directory rules.
// Usage: node scripts/validate-release.mjs          (metadata only)
//        RELEASE_TAG=1.2.3 node scripts/validate-release.mjs   (also checks the tag)
import { existsSync, readFileSync } from 'node:fs';

const SEMVER = /^\d+\.\d+\.\d+$/;
const errors = [];
const check = (condition, message) => {
	if (!condition) errors.push(message);
};
const readJson = (path) => {
	try {
		return JSON.parse(readFileSync(path, 'utf8'));
	} catch (error) {
		errors.push(`${path} is missing or not valid JSON (${error.message}).`);
		return {};
	}
};

const manifest = readJson('manifest.json');
const pkg = readJson('package.json');
const versions = readJson('versions.json');

// manifest.json: https://docs.obsidian.md/Reference/Manifest
for (const key of ['id', 'name', 'version', 'minAppVersion', 'description', 'author']) {
	check(
		typeof manifest[key] === 'string' && manifest[key].trim() !== '',
		`manifest.${key} is required.`,
	);
}
check(typeof manifest.isDesktopOnly === 'boolean', 'manifest.isDesktopOnly must be a boolean.');

const id = manifest.id ?? '';
check(
	/^[a-z][a-z0-9-]*$/.test(id),
	'manifest.id may only contain lowercase letters, digits and hyphens.',
);
check(!id.includes('obsidian'), 'manifest.id must not contain "obsidian".');
check(!id.endsWith('plugin'), 'manifest.id must not end with "plugin".');

const name = manifest.name ?? '';
check(!/obsi|sidian/i.test(name), 'manifest.name must not contain "Obsidian" or variations.');
check(!/plugin/i.test(name), 'manifest.name must not contain "Plugin".');
check(
	/^[A-Za-z0-9 +()-]+$/.test(name),
	'manifest.name may only use Basic Latin letters, digits, spaces, + - ( ).',
);

const description = manifest.description ?? '';
check(
	description.length <= 250,
	`manifest.description is ${description.length} characters; the limit is 250.`,
);
check(description.endsWith('.'), 'manifest.description must end with a period.');
check(
	!/^this (is a )?plugin/i.test(description),
	'manifest.description must not start with "This plugin".',
);
check(
	/^[\x20-\x7E]*$/.test(description),
	'manifest.description must not contain emoji or special characters.',
);

check(SEMVER.test(manifest.version ?? ''), 'manifest.version must use the x.y.z format.');
check(
	SEMVER.test(manifest.minAppVersion ?? ''),
	'manifest.minAppVersion must use the x.y.z format.',
);
if ('fundingUrl' in manifest) {
	check(
		typeof manifest.fundingUrl === 'string' || typeof manifest.fundingUrl === 'object',
		'manifest.fundingUrl must be a URL or an object of URLs.',
	);
}

// Version consistency.
check(
	pkg.version === manifest.version,
	`package.json version ${pkg.version} differs from manifest ${manifest.version}.`,
);
check(
	versions[manifest.version] === manifest.minAppVersion,
	`versions.json must map ${manifest.version} to ${manifest.minAppVersion}.`,
);
for (const [version, minApp] of Object.entries(versions)) {
	check(
		SEMVER.test(version) && SEMVER.test(String(minApp)),
		`versions.json entry ${version}: ${minApp} is invalid.`,
	);
}

const tag = process.env.RELEASE_TAG;
if (tag !== undefined) {
	check(!tag.startsWith('v'), `Release tag "${tag}" must not start with "v".`);
	check(
		tag === manifest.version,
		`Release tag "${tag}" must equal manifest version "${manifest.version}".`,
	);
}

for (const file of ['README.md', 'LICENSE', 'styles.css']) {
	check(existsSync(file), `${file} must exist at the repository root.`);
}

if (errors.length > 0) {
	console.error('Release metadata is invalid:\n' + errors.map((e) => `  - ${e}`).join('\n'));
	process.exit(1);
}
console.log(
	`Release metadata OK: ${manifest.id} ${manifest.version} (Obsidian ${manifest.minAppVersion}+).`,
);
