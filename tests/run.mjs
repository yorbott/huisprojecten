// Draait de tests: bundelt elk *.spec.ts-bestand met esbuild en voert het uit met de testrunner van Node.
import * as esbuild from 'esbuild';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

if (!existsSync('src/icons.ts')) execFileSync(process.execPath, ['scripts/gen-icons.mjs']);

const out = await mkdtemp(join(tmpdir(), 'huisprojecten-test-'));
const specs = (await readdir('tests')).filter((f) => f.endsWith('.spec.ts'));
await esbuild.build({
  entryPoints: specs.map((f) => `tests/${f}`),
  bundle: true, platform: 'node', format: 'cjs', outdir: out, outExtension: { '.js': '.cjs' }, jsx: 'automatic', logLevel: 'warning',
  banner: { js: 'globalThis.window ??= globalThis;' }, // de opslag gebruikt window.setTimeout
});
const run = spawnSync(process.execPath, ['--test', '--test-force-exit', ...specs.map((f) => join(out, f.replace(/\.ts$/, '.cjs')))], { stdio: 'inherit' });
await rm(out, { recursive: true, force: true });
process.exit(run.status ?? 1);
