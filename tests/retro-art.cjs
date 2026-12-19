const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { buildSync } = require('esbuild');

function load(entry) {
  const mod = {};
  new Function('module', 'require', buildSync({ entryPoints: [entry], bundle: true, platform: 'node',
    write: false, external: ['electron'] }).outputFiles[0].text)(mod, id => id === 'electron' ? {} : require(id));
  return mod.exports;
}
const { RetroArtStore, imageInfo, parseGameList, IMAGE_LIMIT } = load('src/main/retroArt.ts');
const { CatalogStore } = load('src/main/catalog.ts');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jMhkAAAAASUVORK5CYII=', 'base64');

test('artes: limites, cabeçalhos legíveis e GIF recusado', () => {
  assert.deepEqual(imageInfo(png), { kind: 'png', w: 1, h: 1 });
  const jpg = Buffer.from('ffd8ffc0000b080010002003011100ffd9', 'hex');
  assert.deepEqual(imageInfo(jpg), { kind: 'jpg', w: 32, h: 16 });
  const webp = Buffer.from('524946461600000057454250565038580a000000000000001f00000f0000', 'hex');
  assert.deepEqual(imageInfo(webp), { kind: 'webp', w: 32, h: 16 });
  assert.throws(() => imageInfo(png.subarray(0, 25)));
  assert.throws(() => imageInfo(Buffer.from('GIF89a')));
});

test('gamelist: entidades internas simples, DTD e aninhamento recusados', () => {
  const [entry] = parseGameList('<?xml version="1.0"?><gameList><game><path>./Jogo.sfc</path><name>A &amp; B</name><desc><![CDATA[A < B]]></desc></game></gameList>');
  assert.equal(entry.name, 'A & B');
  assert.equal(entry.desc, 'A < B');
  assert.throws(() => parseGameList('<!DOCTYPE gameList SYSTEM "externo"><gameList/>'));
  assert.throws(() => parseGameList('<gameList><game>' + '<x>'.repeat(50000)));
  assert.throws(() => parseGameList(' '.repeat(21 * 1024 ** 2)));
});

test('artes: ES-DE e XML por arquivo, travas, CORS, remoção e restauração', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'retro-art-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const rom = path.join(dir, 'Jogo.sfc'), id = 'r000000000001';
  const artDir = path.join(dir, 'ES');
  await fs.mkdir(path.join(artDir, 'covers'), { recursive: true });
  const automatic = path.join(artDir, 'covers', 'Jogo.png');
  const manual = path.join(dir, 'manual.png');
  await fs.writeFile(automatic, png);
  await fs.writeFile(rom, '');
  await fs.writeFile(manual, Buffer.concat([png, Buffer.from([0])]));
  await fs.writeFile(path.join(dir, 'gamelist.xml'), '<gameList><game><path>./Jogo.sfc</path><name>XML</name><rating>0.6</rating><image>../fora.png</image></game></gameList>');
  const db = new CatalogStore(dir);
  const config = { dirs: [dir], recursive: false, emulator: null, alt: null, artDir };
  const game = { id, system: 'snes', title: 'Jogo', tags: [], path: rom, files: [rom], size: 0, mtime: 1,
    added: 1, missing: false, kind: 'rom', emulator: null, hidden: false, cover: null };
  await db.saveRetroGames([game]);
  await db.saveRetroSystem('snes', config);
  const art = new RetroArtStore(db, path.join(dir, 'retroart'));
  await art.scan([game], config);
  assert.equal(db.retro.meta[id].rating, 3);
  assert.equal(db.retro.art[id].front.source, 'local');
  await art.choose(null, id, 'front', manual);
  await db.saveRetroMeta(id, { title: 'Escolhido', source: 'manual', locked: ['title'] });
  await fs.unlink(path.join(dir, 'gamelist.xml'));
  await fs.writeFile(path.join(artDir, 'gamelist.xml'), '<gameList><game><path>./Jogo.sfc</path><name>Novo</name><players>2</players></game></gameList>');
  await art.scan([game], config);
  assert.equal(db.retro.meta[id].title, 'Escolhido');
  assert.equal(db.retro.meta[id].players, '2');
  assert.equal(db.retro.art[id].front.locked, true);
  const response = await art.serve(new URL('gameimg://retroart/' + id + '/front'));
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), await fs.readFile(manual));
  const large = path.join(dir, 'big.png');
  await fs.writeFile(large, Buffer.alloc(IMAGE_LIMIT + 1));
  await assert.rejects(art.choose(null, id, 'front', large));
  await art.edit(id, 'front', false);
  await art.scan([game], config);
  assert.equal(db.retro.art[id].front, undefined);
  await art.edit(id, 'front', true);
  assert.equal(db.retro.art[id].front.locked, false);
  assert.deepEqual(await fs.readFile(automatic), png);
  assert.equal((await fs.stat(manual)).size, png.length + 1);
});

test('artes: abrir de novo não relê nem regrava imagens que não mudaram (seen.json)', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'retro-seen-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const rom = path.join(dir, 'Jogo.sfc'), id = 'r000000000002', artDir = path.join(dir, 'ES');
  await fs.mkdir(path.join(artDir, 'covers'), { recursive: true });
  const cover = path.join(artDir, 'covers', 'Jogo.png');
  await fs.writeFile(cover, png);
  await fs.writeFile(rom, '');
  const db = new CatalogStore(dir);
  const config = { dirs: [dir], recursive: false, emulator: null, alt: null, artDir };
  const game = { id, system: 'snes', title: 'Jogo', tags: [], path: rom, files: [rom], size: 0, mtime: 1,
    added: 1, missing: false, kind: 'rom', emulator: null, hidden: false, cover: null };
  await db.saveRetroGames([game]);
  await db.saveRetroSystem('snes', config);
  await new RetroArtStore(db, path.join(dir, 'retroart')).scan([game], config);
  const copy = path.join(dir, 'retroart', id, db.retro.art[id].front.file);
  const before = (await fs.stat(copy)).mtimeMs;
  // "Novo processo": outra instância lê seen.json e não toca na cópia.
  await new Promise(r => setTimeout(r, 30));
  await new RetroArtStore(db, path.join(dir, 'retroart')).scan([game], config);
  assert.equal((await fs.stat(copy)).mtimeMs, before);
  // Catálogo sem a arte (ex.: backup antigo): o carimbo muda e a cópia volta.
  await db.patchRetroArt(id, 'front', undefined, false);
  await new RetroArtStore(db, path.join(dir, 'retroart')).scan([game], config);
  assert.equal(db.retro.art[id].front.source, 'local');
});
