// Build de produção: main/preload com esbuild e renderer com Vite.
import { build } from 'esbuild';
import { build as viteBuild } from 'vite';

const common = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['electron', 'koffi', 'electron-updater'],
  minify: true,
  logLevel: 'warning',
};

await build({ ...common, entryPoints: ['src/main/index.ts'], outfile: 'dist/main/index.cjs' });
await build({ ...common, entryPoints: ['src/preload/index.ts'], outfile: 'dist/preload/index.cjs' });
await viteBuild({ configFile: 'vite.config.mts', logLevel: 'warn' });
console.log('build ok');
