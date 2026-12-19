// Modo Retrô (v0.5): validação, argumentos e catálogo. Os testes do scanner e do lançamento
// (etapas 3, 4 e 7) também ficam neste arquivo, cada um com pastas temporárias próprias.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');

const load = (entry, external = []) => {
  const mod = {};
  new Function('module', 'require', buildSync({ entryPoints: [entry], bundle: true, platform: 'node', write: false, external })
    .outputFiles[0].text)(mod, id => id === 'electron' ? {} : require(id));
  return mod.exports;
};
const R = load('src/shared/retro.ts');
const { CatalogStore } = load('src/main/catalog.ts');
const tmp = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-retro-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

const emu = (over = {}) => ({ id: 'emu-abcd1234', preset: 'dolphin', name: 'Dolphin', exe: 'C:\\Emu\\Dolphin\\Dolphin.exe',
  args: ['-b', '-e', '{rom}'], workdir: null, systems: ['gc', 'wii'], ...over });
const game = (over = {}) => ({ id: 'r0123456789ab', system: 'gc', title: 'Jogo', tags: [], path: 'E:\\Jogos\\GC\\Jogo.iso',
  files: ['E:\\Jogos\\GC\\Jogo.iso'], size: 10, mtime: 1, added: 1, missing: false, kind: 'rom', emulator: null, hidden: false,
  cover: null, ...over });

test('retrô: sistemas e presets coerentes', () => {
  assert.equal(new Set(R.SYSTEMS.map(s => s.id)).size, R.SYSTEMS.length);
  assert.equal(R.SYSTEMS.at(-1).id, 'ports', 'Ports e Recomps é a última prateleira');
  for (const s of R.SYSTEMS) assert.ok(s.exts.every(e => /^\.[a-z0-9]+$/.test(e)), s.id);
  for (const p of R.EMULATOR_PRESETS) {
    assert.ok(R.validArgs(p.args, p.id), p.id);
    assert.ok(p.systems.every(R.validSystem), p.id);
  }
  for (const id of Object.keys(R.RETROARCH_CORES)) assert.ok(R.validSystem(id), id);
});

test('retrô: caminhos, argumentos e títulos', () => {
  for (const ok of ['C:\\Jogos\\a b.iso', 'e:/Roms/x.nes', '\\\\nas\\jogos\\x.iso']) assert.equal(R.absPath(ok), true, ok);
  for (const bad of ['jogos\\x.iso', 'C:\\a\\..\\b', 'C:\\a\nb', 'C:\\a|b', '', null, 'x'.repeat(2000)]) assert.equal(R.absPath(bad), false, String(bad));
  assert.equal(R.validArgs(['{rom}'], null), true);
  assert.equal(R.validArgs(['--file={rom}'], null), true);
  assert.equal(R.validArgs([], null), false, 'sem {rom}');
  assert.equal(R.validArgs(['{rom}', '{rom}'], null), false, '{rom} duplicado');
  assert.equal(R.validArgs(['-a\nb', '{rom}'], null), false, 'quebra de linha');
  assert.equal(R.validArgs(['-L', '{core}', '{rom}'], null), false, '{core} só no RetroArch');
  assert.equal(R.validArgs(['-L', '{core}', '{rom}'], 'retroarch'), true);
  assert.deepEqual(R.splitArgs('-b -e "{rom}"  --x "a b" ""'), ['-b', '-e', '{rom}', '--x', 'a b', '']);
  const rom = 'E:\\Meus Jogos\\Zelda "Ed".iso';
  assert.deepEqual(R.buildArgs(['-e', '{rom}'], rom), ['-e', rom], 'caminho chega inteiro, num só argumento');
  assert.deepEqual(R.buildArgs(['--file={rom}'], 'C:\\a b.n64'), ['--file=C:\\a b.n64']);
  assert.deepEqual(R.buildArgs(['-L', '{core}', '{rom}'], 'C:\\x.sfc', 'C:\\RA\\cores\\snes9x_libretro.dll'),
    ['-L', 'C:\\RA\\cores\\snes9x_libretro.dll', 'C:\\x.sfc']);
  assert.throws(() => R.buildArgs(['{core}', '{rom}'], 'C:\\x'));
  assert.equal(R.joinArgs(['-e', 'C:\\a b.iso']), '-e "C:\\a b.iso"');
  assert.deepEqual(R.parseTitle('Super Mario World (USA) (Rev 1) [!].sfc'), { title: 'Super Mario World', tags: ['USA', 'Rev 1', '!'] });
  assert.deepEqual(R.parseTitle('Metroid_Fusion.gba'), { title: 'Metroid Fusion', tags: [] });
  assert.equal(R.parseTitle('(Beta).nes').title, '(Beta)');
});

test('retrô: validação de emulador, jogo e dados completos', () => {
  assert.equal(R.validEmulator(emu()), true);
  for (const bad of [{ id: 'emu-X' }, { exe: 'C:\\x\\dolphin.bat' }, { exe: 'dolphin.exe' }, { systems: [] }, { systems: ['ps9'] },
    { systems: ['gc', 'gc'] }, { preset: 'nada' }, { args: ['-e'] }, { name: '' }])
    assert.equal(R.validEmulator(emu(bad)), false, JSON.stringify(bad));
  assert.equal(R.validRetroGame(game()), true);
  assert.equal(R.validRetroGame(game({ files: ['E:\\outro.iso'] })), false, 'files inclui path');
  assert.equal(R.validRetroGame(game({ kind: 'port' })), false, 'port precisa estar em ports');
  assert.equal(R.validRetroGame(game({ kind: 'port', system: 'ports', origin: 'n64', path: 'E:\\P\\x.exe', files: ['E:\\P\\x.exe'], args: [] })), true);
  assert.equal(R.validRetroGame(game({ kind: 'port', system: 'ports', origin: 'n64', path: 'E:\\P\\x.exe', files: ['E:\\P\\x.exe'], args: ['{rom}'] })), false);
  const data = { systems: { gc: { dirs: ['E:\\Jogos\\GC'], recursive: true, emulator: 'emu-abcd1234', alt: null } },
    emulators: [emu()], games: [game({ emulator: 'emu-abcd1234' })], play: { r0123456789ab: { favorite: true, sessions: [] } } };
  assert.equal(R.validRetro(data), true);
  assert.equal(R.validRetro({ ...data, emulators: [] }), false, 'referência a emulador inexistente');
  assert.equal(R.validRetro({ ...data, systems: { xx: data.systems.gc } }), false);
  assert.equal(R.validRetro({ ...data, systems: { gc: { ...data.systems.gc, dirs: ['E:\\a', 'e:\\A'] } } }), false, 'pasta repetida');
  assert.equal(R.validRetro({ ...data, games: [game(), game()] }), false, 'id repetido');
});

test('retrô: catálogo grava, remove emulador limpando referências e recusa dado inválido', async t => {
  const dir = tmp(t);
  const db = new CatalogStore(dir);
  await db.load();
  await db.saveEmulator(emu());
  await db.saveRetroSystem('gc', { dirs: ['E:\\Jogos\\GC'], recursive: false, emulator: 'emu-abcd1234', alt: 'emu-abcd1234' });
  await db.saveRetroGames([game({ emulator: 'emu-abcd1234' })]);
  await db.setRetroFavorite('r0123456789ab', true);
  await db.recordRetroSession('r0123456789ab', { start: 1000, end: 61000, durationMs: 60000 });
  await assert.rejects(db.saveRetroSystem('gc', { dirs: ['relativo'], recursive: true, emulator: null, alt: null }));
  await assert.rejects(db.saveRetroSystem('gc', { dirs: [], recursive: true, emulator: 'emu-zzzzzzzz', alt: null }), /inválida/);
  await assert.rejects(db.patchRetroGame('r000000000000', { hidden: true }));
  await db.patchRetroGame('r0123456789ab', { hidden: true });

  const again = new CatalogStore(dir);
  await again.load();
  const r = again.retro;
  assert.equal(r.games[0].hidden, true);
  assert.equal(r.play.r0123456789ab.favorite, true);
  assert.equal(r.play.r0123456789ab.sessions[0].durationMs, 60000);
  assert.equal(again.retroSystem('gc').recursive, false);
  assert.deepEqual(again.retroSystem('snes'), R.emptySystem());

  await again.removeEmulator('emu-abcd1234');
  assert.equal(again.retro.emulators.length, 0);
  assert.deepEqual([again.retroSystem('gc').emulator, again.retroSystem('gc').alt, again.retro.games[0].emulator], [null, null, null]);
  assert.deepEqual(again.retroSystem('gc').dirs, ['E:\\Jogos\\GC'], 'pastas continuam');

  // catálogo com retrô inválido abre em somente leitura (não sobrescreve o arquivo)
  const file = path.join(dir, 'catalog.json');
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  raw.retro.games[0].path = '..\\fora';
  fs.writeFileSync(file, JSON.stringify(raw));
  const broken = new CatalogStore(dir);
  await broken.load();
  assert.equal(broken.snapshot().readOnly, true);
  await assert.rejects(broken.setRetroFavorite('r0123456789ab', false), /somente leitura/);
});

module.exports = { load, tmp, emu, game };
