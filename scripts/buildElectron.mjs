import { build } from 'esbuild';
import { mkdir } from 'node:fs/promises';

await mkdir('out-electron', { recursive: true });
await Promise.all(['main', 'preload'].map((name) => build({
  entryPoints: [`electron/${name}.ts`],
  outfile: `out-electron/${name}.cjs`,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron', 'systeminformation'],
  sourcemap: false,
})));
