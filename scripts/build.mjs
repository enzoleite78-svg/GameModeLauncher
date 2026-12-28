// Build de produção: main/preload com esbuild e renderer com Vite.
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { build as viteBuild } from 'vite';

// Chave de aplicativo do Google (v1.7): só entra no build quando a pessoa aponta o arquivo dela. Nunca vai para o Git.
// Só os dois campos usados no login vão para o programa. Os erros nunca mostram o conteúdo.
function readKey(file) {
  let k;
  try { k = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')).installed; } catch { /* abaixo */ }
  if (!/\.apps\.googleusercontent\.com$/.test(k?.client_id ?? '')) throw new Error('LAUNCHER_GOOGLE_KEY não aponta para uma chave do Google do tipo "App para computador".');
  return JSON.stringify({ installed: { client_id: k.client_id, client_secret: k.client_secret ?? '' } });
}
const googleKey = process.env.LAUNCHER_GOOGLE_KEY ? readKey(process.env.LAUNCHER_GOOGLE_KEY) : '';

const common = {
  define: { __GOOGLE_KEY__: JSON.stringify(googleKey) },
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['electron', 'koffi'],
  minify: true,
  logLevel: 'warning',
};

await build({ ...common, entryPoints: ['src/main/index.ts'], outfile: 'dist/main/index.cjs' });
await build({ ...common, entryPoints: ['src/main/fpsWorker.ts'], outfile: 'dist/main/fpsWorker.cjs' });
await build({ ...common, entryPoints: ['src/preload/index.ts'], outfile: 'dist/preload/index.cjs' });
await viteBuild({ configFile: 'vite.config.mts', logLevel: 'warn' });
console.log('build ok');
