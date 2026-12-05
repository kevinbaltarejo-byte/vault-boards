import { readFileSync } from 'node:fs';
import { cp, mkdir, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const id = 'vault-boards';
const js = readFileSync('main.js', 'utf8');
const banned = [
	'require("fs")',
	"require('fs')",
	'require("electron")',
	"require('electron')",
	'require("child_process")',
	'require("os")',
	'require("path")',
	'require("http")',
	'require("https")',
	'require("net")',
];
for (const token of banned) {
	if (js.includes(token)) throw new Error(`main.js contains ${token}, which will not run on mobile`);
}
if (!js.includes('require("obsidian")') && !js.includes("require('obsidian')")) {
	throw new Error('main.js does not reference the Obsidian API');
}

const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
if (manifest.id !== id) throw new Error(`manifest id must be ${id}`);
if (manifest.isDesktopOnly !== false) throw new Error('manifest must set isDesktopOnly to false');

await mkdir('release', { recursive: true });
await cp('main.js', 'release/main.js');
await cp('manifest.json', 'release/manifest.json');
await cp('styles.css', 'release/styles.css');

const stagingRoot = path.join('release', 'staging');
const staging = path.join(stagingRoot, id);
await rm(stagingRoot, { recursive: true, force: true });
await mkdir(staging, { recursive: true });
await cp('main.js', path.join(staging, 'main.js'));
await cp('manifest.json', path.join(staging, 'manifest.json'));
await cp('styles.css', path.join(staging, 'styles.css'));

const zipPath = path.resolve('release', `${id}.zip`);
await rm(zipPath, { force: true });
const py = spawnSync('python3', ['scripts/zip-release.py', staging, zipPath, id], { stdio: 'inherit' });
if (py.status !== 0) process.exit(py.status ?? 1);
await rm(stagingRoot, { recursive: true, force: true });
