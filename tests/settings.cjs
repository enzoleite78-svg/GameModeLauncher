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
