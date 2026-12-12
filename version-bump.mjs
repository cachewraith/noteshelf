import { readFileSync, writeFileSync } from 'node:fs';

// Invoked by `npm version <x.y.z>`: copies the new package version into
// manifest.json and records its minAppVersion in versions.json.
const targetVersion = process.env.npm_package_version;
if (!targetVersion || !/^\d+\.\d+\.\d+$/.test(targetVersion)) {
	throw new Error(`Expected an x.y.z version, got "${targetVersion ?? ''}".`);
}

const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
manifest.version = targetVersion;
writeFileSync('manifest.json', JSON.stringify(manifest, null, '\t') + '\n');

const versions = JSON.parse(readFileSync('versions.json', 'utf8'));
if (!(targetVersion in versions)) {
	versions[targetVersion] = manifest.minAppVersion;
	writeFileSync('versions.json', JSON.stringify(versions, null, '\t') + '\n');
}
