// Apoio dos testes da nuvem: carrega os módulos e monta aparelhos de mentira.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { buildSync } = require('esbuild');
exports.load = entry => {
  const mod = {};
  const source = buildSync({ stdin: { contents: entry.map(e => `export * from './src/main/${e}';`).join('\n'), resolveDir: path.join(__dirname, '..'), loader: 'ts' }, bundle: true, platform: 'node', external: ['koffi', 'electron'], write: false }).outputFiles[0].text;
  new Function('module', 'exports', 'require', source)(mod, {}, require);
  return mod.exports;
};
exports.world = () => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'nuvem-')));
  const at = (...p) => path.join(dir, ...p);
  return { dir, at, end: () => fs.rmSync(dir, { recursive: true, force: true }),
    put: (file, data) => { fs.mkdirSync(path.dirname(at(file)), { recursive: true }); fs.writeFileSync(at(file), data); },
    read: file => fs.readFileSync(at(file), 'utf8'), has: file => fs.existsSync(at(file)) };
};
