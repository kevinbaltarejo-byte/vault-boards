import esbuild from 'esbuild';
import { spawnSync } from 'node:child_process';
import { readdir, rm } from 'node:fs/promises';

await rm('tests-dist', { recursive: true, force: true });
await esbuild.build({
	entryPoints: [
		'tests/model.test.ts',
		'tests/paths.test.ts',
		'tests/templates.test.ts',
		'tests/touch.test.ts',
		'tests/hotkeys.test.ts',
	],
	bundle: true,
	platform: 'node',
	format: 'esm',
	outdir: 'tests-dist',
	sourcemap: 'inline',
	target: 'es2021',
});

const files = (await readdir('tests-dist'))
	.filter((name) => name.endsWith('.js'))
	.map((name) => `tests-dist/${name}`);
const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
process.exit(result.status ?? 1);
