const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { buildSync } = require('esbuild');

function load(entry) {
  const mod = {};
  new Function('module', 'require', buildSync({ entryPoints: [entry], bundle: true, platform: 'node',
    write: false, external: ['electron'] }).outputFiles[0].text)(mod, id => id === 'electron' ? {} : require(id));
  return mod.exports;
}
const { RetroLauncher } = load('src/main/retroLaunch.ts');
const { checkBios, listShaders, resolveShader } = load('src/main/retroRuntime.ts');
const { RetroSaves } = load('src/main/retroSaves.ts');
const { CatalogStore } = load('src/main/catalog.ts');

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'retro-etapa4-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const app = path.join(root, 'perfil'), saves = path.join(root, 'Saves'), states = path.join(root, 'Estados');
  await Promise.all([app, saves, states].map(dir => fs.mkdir(dir)));
  const db = new CatalogStore(app);
  const rom = path.join(root, 'Jogo (Brasil).sfc');
  await fs.writeFile(rom, 'ROM fictícia');
  const game = { id: 'r000000000001', kind: 'rom', path: rom, title: 'Jogo', tags: ['Brazil'], files: [rom],
    system: 'snes', added: 1, size: 1, mtime: 1, missing: false, hidden: false, cover: null, emulator: null };
  await db.saveRetroGames([game]);
  const config = { dirs: [root], recursive: false, emulator: null, alt: null, saves, states };
  await db.saveRetroSystem('snes', config);
  return { db, root, game, config, saves, states, copies: path.join(app, 'retro-saves') };
}

test('shader: herança por console e jogo, validação de caminhos e ausência em outro emulador', async t => {
  const { db, root, game, config } = await fixture(t);
  const emu = { id: 'emu-retroarc', name: 'RetroArch', preset: 'retroarch', exe: path.join(root, 'retroarch.exe'),
    args: ['--verbose', '{rom}'], workdir: null, systems: ['snes'] };
  const other = { ...emu, id: 'emu-000snes9', preset: 'snes9x', exe: path.join(root, 'snes9x.exe') };
  const dir = path.join(root, 'shaders', 'grupo');
  await fs.mkdir(dir, { recursive: true });
  const systemShader = path.join(dir, 'CRT e scanlines.slangp');
  const own = path.join(dir, 'CRT {core}.glslp');
  const outside = path.join(root, 'externo.glslp');
  await Promise.all([emu.exe, other.exe, systemShader, own, outside, path.join(dir, 'ignorar.txt')].map(file => fs.writeFile(file, '')));
  const entries = await listShaders(emu);
  assert.equal(entries.length, 2);
  assert.equal(await resolveShader(emu, outside), null);
  assert.equal(await resolveShader(other, own), null);
  await db.saveEmulator(emu);
  await db.saveEmulator(other);
  await db.saveRetroSystem('snes', { ...config, emulator: emu.id, shader: systemShader });
  const launcher = new RetroLauncher(db, {});
  assert.deepEqual((await launcher.command(game.id)).args, ['--set-shader', await fs.realpath(systemShader), '--verbose', game.path]);
  await db.saveRetroProfile(game.id, { shader: own });
  assert.deepEqual((await launcher.command(game.id)).args, ['--set-shader', await fs.realpath(own), '--verbose', game.path]);
  assert.deepEqual((await launcher.command(game.id, other.id)).args, ['--verbose', game.path]);
  await db.saveRetroProfile(game.id, { shader: null });
  assert.equal((await launcher.command(game.id)).args[1], await fs.realpath(systemShader));
  await db.saveRetroProfile(game.id, { args: ['--set-shader=manual.glslp', '{rom}'] });
  await assert.rejects(launcher.command(game.id), /Remova --set-shader/);
});

test('BIOS: MD5 igual, diferente e arquivo ausente; encontra a BIOS em subpasta documentada', async t => {
  const { root } = await fixture(t);
  const content = Buffer.from('Arquivo fictício de teste');
  const digest = createHash('md5').update(content).digest('hex');
  const alt = path.join(root, 'system');
  await fs.mkdir(path.join(alt, 'dc'), { recursive: true });
  await fs.writeFile(path.join(alt, 'dc', 'ok.bin'), content);
  await fs.writeFile(path.join(root, 'errado.bin'), 'Outro conteúdo');
  const specs = ['dc/ok.bin', 'errado.bin', 'falta.bin'].map(file => ({ file, label: file, md5: [digest], required: false }));
  assert.deepEqual((await checkBios(specs, [root, alt])).map(r => r.state), ['ok', 'different', 'missing']);
});

test('saves: nomes de ROM e subpastas, manifesto SHA1 e backup anterior antes de restaurar', async t => {
  const { db, game, saves, states, copies } = await fixture(t);
  const battery = path.join(saves, 'Jogo (Brasil).srm');
  const unrelated = path.join(saves, 'Jogo (Japão).srm');
  const core = path.join(states, 'Snes9x'), byGame = path.join(saves, 'Jogo (Brasil)');
  await fs.mkdir(core); await fs.mkdir(byGame);
  const state = path.join(core, 'Jogo (Brasil).state2'), card = path.join(byGame, 'card.mcd');
  await fs.writeFile(battery, 'primeira versão');
  await fs.writeFile(unrelated, 'outro jogo');
  await fs.writeFile(state, 'estado 2');
  await fs.writeFile(card, 'cartão');
  let playing = false, external = false;
  const service = new RetroSaves(copies, db, () => playing, async () => external);
  let view = await service.backup(game.id);
  assert.deepEqual(view.files.map(f => f.name), ['Jogo (Brasil).srm', 'Jogo (Brasil)/card.mcd', 'Snes9x/Jogo (Brasil).state2']);
  const backup = view.backups[0];
  const dir = path.join(copies, game.id, backup.id);
  const manifest = JSON.parse(await fs.readFile(path.join(dir, 'manifest.json'), 'utf8'));
  for (const [i, f] of manifest.files.entries()) {
    const bytes = await fs.readFile(path.join(dir, String(i)));
    assert.equal(bytes.length, f.size);
    assert.equal(createHash('sha1').update(bytes).digest('hex'), f.sha1);
  }
  await fs.writeFile(battery, 'versão atual');
  await fs.unlink(state); // simula um arquivo que já estava ausente quando o usuário pediu a restauração.
  const checkpoint = path.join(states, 'Jogo (Brasil).state9');
  await fs.writeFile(checkpoint, 'novo estado que deve ficar');
  let preview = await service.preview(game.id, backup.id);
  assert.equal(preview.changes.find(f => f.name.endsWith('.state2')).replace, false);
  playing = true;
  await assert.rejects(service.restore(game.id, preview.token), /Feche o jogo/);
  playing = false;
  external = true;
  await assert.rejects(service.preview(game.id, backup.id), /Feche o emulador/);
  external = false;
  preview = await service.preview(game.id, backup.id);
  view = await service.restore(game.id, preview.token);
  assert.equal(await fs.readFile(battery, 'utf8'), 'primeira versão');
  assert.equal(await fs.readFile(state, 'utf8'), 'estado 2');
  assert.equal(await fs.readFile(checkpoint, 'utf8'), 'novo estado que deve ficar');
  assert.equal(await fs.readFile(unrelated, 'utf8'), 'outro jogo');
  const safety = view.backups.find(b => b.reason === 'before-restore');
  const safeDir = path.join(copies, game.id, safety.id);
  const safeManifest = JSON.parse(await fs.readFile(path.join(safeDir, 'manifest.json'), 'utf8'));
  assert.equal(await fs.readFile(path.join(safeDir, String(safeManifest.files.findIndex(f => f.name.endsWith('.srm')))), 'utf8'), 'versão atual');
  const tree = async () => (await Promise.all([fs.readdir(saves, { recursive: true }), fs.readdir(states, { recursive: true })])).map(a => a.sort());
  const beforeDelete = await tree();
  await service.delete(game.id, safety.id);
  assert.deepEqual(await tree(), beforeDelete);
});

test('saves: recusa alteração após confirmação e cópia corrompida sem substituir o original', async t => {
  const { db, game, saves, copies } = await fixture(t);
  const live = path.join(saves, 'Jogo (Brasil).sav');
  await fs.writeFile(live, 'arquivo antigo');
  const service = new RetroSaves(copies, db, () => false);
  const { backups: [backup] } = await service.backup(game.id);
  let preview = await service.preview(game.id, backup.id);
  await fs.writeFile(live, 'arquivo recente');
  await assert.rejects(service.restore(game.id, preview.token), /mudaram/);
  const blob = path.join(copies, game.id, backup.id, '0');
  const original = await fs.readFile(blob);
  const changed = Buffer.alloc(original.length, 1);
  await fs.writeFile(blob, changed);
  preview = await service.preview(game.id, backup.id);
  await assert.rejects(service.restore(game.id, preview.token), /SHA1/);
  assert.equal(await fs.readFile(live, 'utf8'), 'arquivo recente');
  assert.equal((await service.view(game.id)).backups.length, 1);
});

test('saves: automático só faz cópia quando o conteúdo muda e segue o limite configurado', async t => {
  const { db, game, saves, copies, config } = await fixture(t);
  const file = path.join(saves, 'Jogo (Brasil).sav');
  const service = new RetroSaves(copies, db, () => false);
  await fs.writeFile(file, 'A');
  await service.begin(game);
  await fs.writeFile(file, 'B');
  await service.end(game);
  assert.equal((await service.view(game.id)).backups.length, 0);
  await db.saveRetroSystem('snes', { ...config, saveAuto: true, saveKeep: 1 });
  await service.begin(game);
  await fs.writeFile(file, 'B');
  await service.end(game);
  assert.equal((await service.view(game.id)).backups.length, 0);
  await service.backup(game.id);
  await service.begin(game);
  await fs.writeFile(file, 'C');
  await service.end(game);
  // O limite (1) vale só para as cópias automáticas: o backup manual continua.
  let { backups } = await service.view(game.id);
  assert.deepEqual(backups.map(b => b.reason), ['automatic', 'manual']);
  await service.begin(game);
  await fs.writeFile(file, 'D');
  await service.end(game);
  ({ backups } = await service.view(game.id));
  assert.deepEqual(backups.map(b => b.reason), ['automatic', 'manual']);
  assert.equal(await fs.readFile(file, 'utf8'), 'D');
});
