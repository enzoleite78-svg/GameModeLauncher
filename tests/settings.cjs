const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');

const load = entry => {
  const mod = {};
  new Function('module', 'require', buildSync({ entryPoints: [entry], bundle: true, platform: 'node', write: false })
    .outputFiles[0].text)(mod, require);
  return mod.exports;
};
const S = load('src/shared/settings.ts');
const { CatalogStore } = load('src/main/catalog.ts');

test('preferências: validação de cada campo e normalização', () => {
  assert.equal(S.validSettingsPatch({ textScale: 115, contrast: true, repeat: 'fast', volume: 40, soundPack: 'arcade' }), true);
  for (const bad of [{ textScale: 120 }, { volume: 45 }, { contrast: 'sim' }, { soundPack: '../x' }, { extra: 1 },
    { detailsURL: 'http://example.org' }, { detailsURL: 'https://u:p@example.org' }, null, [], 'x'])
    assert.equal(S.validSettingsPatch(bad), false, JSON.stringify(bad));
  assert.equal(S.validSettingsPatch({ detailsURL: 'https://example.org/' }), true);
  assert.equal(S.validSettingsPatch({ detailsURL: 'https://example.org' }), false, 'precisa vir normalizado');
  assert.equal(S.detailsURL(' https://Example.org/a?b=1 '), 'https://example.org/a?b=1');
  assert.equal(S.detailsURL('javascript:alert(1)'), null);
  const n = S.normalizeSettings({ textScale: 999, contrast: true, junk: 1 });
  assert.equal(n.textScale, 100);
  assert.equal(n.contrast, true);
  assert.equal('junk' in n, false);
});

test('capturas: nomes de pasta e de arquivo seguros', () => {
  assert.equal(S.folderName('Tomb Raider: GOTY™ Edition.', 1), 'Tomb Raider GOTY Edition');
  assert.equal(S.folderName('CON', 7), 'Jogo 7');
  assert.equal(S.folderName('...', 8), 'Jogo 8');
  assert.equal(S.folderName('a/b\\c|d?e*', 9), 'abcde');
  assert.equal(S.captureFile('2026-12-18_20-10-00.png'), true);
  assert.equal(S.captureFile('2026-12-18_20-10-00 (2).png'), true);
  for (const bad of ['../x.png', 'a/b.png', 'x.exe', '.png', 'a\\b.png', 1]) assert.equal(S.captureFile(bad), false, String(bad));
  assert.equal(S.captureName(new Date(2026, 0, 2, 3, 4, 5)), '2026-01-02_03-04-05');
});

test('catálogo: grava preferências parciais, migra uma vez e rejeita inválidas', async t => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'launcher-settings-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const db = new CatalogStore(dir);
  await db.load();
  assert.equal(db.snapshot().settings.textScale, 100);
  await db.saveSettings({ textScale: 130 });
  await db.saveSettings({ contrast: true });
  assert.deepEqual([db.settings.textScale, db.settings.contrast], [130, true]);
  assert.equal((await db.saveSettings({ sound: false }, true)).sound, false);
  assert.equal((await db.saveSettings({ sound: true }, true)).sound, false, 'migração só uma vez');
  await assert.rejects(db.saveSettings({ textScale: 101 }));
  await assert.rejects(db.saveCapturesDir('relativo'));
  await db.saveCapturesDir(dir);
  assert.equal(db.snapshot().capturesDir, dir);
  await db.saveCapturesDir(null);
  assert.equal(db.snapshot().capturesDir, null);
  await assert.rejects(db.saveAvatar('custom'), 'sem imagem própria');
  const again = new CatalogStore(dir);
  await again.load();
  assert.equal(again.settings.textScale, 130);
  assert.equal(again.snapshot().readOnly, false);
  const raw = JSON.parse(fs.readFileSync(path.join(dir, 'catalog.json')));
  raw.settings.textScale = 3;
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify(raw));
  const broken = new CatalogStore(dir);
  await broken.load();
  assert.equal(broken.snapshot().readOnly, true);
});

test('avatar próprio: bytes mágicos, limite, troca do arquivo e histórico por conta', async t => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'launcher-avatar-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mod = {};
  new Function('module', 'require', buildSync({ entryPoints: ['src/main/avatar.ts'], bundle: true, platform: 'node', write: false,
    external: ['electron'] }).outputFiles[0].text)(mod, id => id === 'electron' ? {} : require(id));
  const { imageKind, AvatarStore } = mod.exports;
  const png = Buffer.from('89504e470d0a1a0a0000', 'hex');
  assert.equal(imageKind(png), 'png');
  assert.equal(imageKind(Buffer.from('ffd8ffe0', 'hex')), 'jpg');
  assert.equal(imageKind(Buffer.from('GIF89a....')), 'gif');
  assert.equal(imageKind(Buffer.from('RIFF\0\0\0\0WEBPVP8 ')), 'webp');
  assert.equal(imageKind(Buffer.from('<svg onload=1>')), null);
  assert.equal(imageKind(Buffer.from('MZ\x90\0')), null);
  const db = new CatalogStore(dir);
  await db.load();
  const store = new AvatarStore(db, path.join(dir, 'avatar'));
  await assert.rejects(store.save(Buffer.from('não é imagem')));
  await assert.rejects(store.save(Buffer.concat([png, Buffer.alloc(8 * 1024 ** 2)])));
  const first = await store.save(png);
  assert.equal(db.snapshot().avatar, 'custom');
  const second = await store.save(Buffer.from('GIF89a....'));
  assert.notEqual(first, second);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'avatar')), [second], 'o arquivo antigo some');
  await db.saveAvatar('bolt');
  assert.equal(db.snapshot().avatar, 'bolt');
  const a = '76561197960265729', b = '76561197960265730';
  await db.recordSession(10, { steamId64: a, start: 1, end: 100, durationMs: 99 });
  await db.recordSession(20, { steamId64: a, start: 200, end: 300, durationMs: 100 });
  await db.recordSession(10, { steamId64: b, start: 400, end: 900, durationMs: 500 });
  assert.deepEqual(db.recentSessions(a).map(r => r.appId), [20, 10]);
  assert.deepEqual(db.recentSessions(b).map(r => [r.appId, r.totalMs]), [[10, 500]]);
  assert.deepEqual(db.recentSessions(null), []);
});

test('sound packs: nomes fixos, bytes mágicos, limite e remoção volta ao Padrão', async t => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'launcher-sounds-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mod = {};
  new Function('module', 'require', buildSync({ entryPoints: ['src/main/soundPacks.ts'], bundle: true, platform: 'node', write: false,
    external: ['electron'] }).outputFiles[0].text)(mod, id => id === 'electron' ? {} : require(id));
  const { soundKind, SoundPacks } = mod.exports;
  const { wav } = require('./sound-ui.cjs');
  assert.equal(soundKind(wav()), 'wav');
  assert.equal(soundKind(Buffer.from('OggS\0\x02')), 'ogg');
  assert.equal(soundKind(Buffer.from('ID3\x03')), null);
  const db = new CatalogStore(dir);
  await db.load();
  const packs = new SoundPacks(db, path.join(dir, 'sounds'));
  const src = path.join(dir, 'src');
  fs.mkdirSync(src);
  await assert.rejects(packs.add(src, 'Vazio'), /Nenhum som/);
  fs.writeFileSync(path.join(src, 'MOVE.wav'), wav());
  fs.writeFileSync(path.join(src, 'launch.ogg'), Buffer.from('OggS\0\x02 resto'));
  fs.writeFileSync(path.join(src, 'leia-me.txt'), 'ignorado');
  const pack = await packs.add(src, 'Meu pack\n');
  assert.deepEqual([pack.name, pack.sounds], ['Meu pack', ['move', 'launch']]);
  assert.equal((await packs.file(pack.id, 'move')).type, 'audio/wav');
  assert.equal(await packs.file(pack.id, 'select'), null);
  assert.equal(await packs.file(pack.id, '../catalog'), null);
  fs.writeFileSync(path.join(src, 'back.wav'), 'falso');
  await assert.rejects(packs.add(src, 'x'), /não é um/);
  fs.rmSync(path.join(src, 'back.wav'));
  fs.writeFileSync(path.join(src, 'mode.wav'), Buffer.concat([wav(), Buffer.alloc(1024 ** 2)]));
  await assert.rejects(packs.add(src, 'x'), /1 MB/);
  assert.equal(fs.readdirSync(path.join(dir, 'sounds')).length, 1, 'pack recusado não deixa arquivos');
  await db.saveSettings({ soundPack: pack.id });
  const after = await packs.remove(pack.id);
  assert.equal(after.soundPack, 'default');
  assert.equal(fs.existsSync(path.join(dir, 'sounds', pack.id)), false);
  await assert.rejects(packs.remove('../x'));
});
