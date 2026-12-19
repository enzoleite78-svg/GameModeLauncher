const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const zlib = require('node:zlib');
const { buildSync } = require('esbuild');

const opened = [];
function load(entry) {
  const mod = {};
  new Function('module', 'require', buildSync({ entryPoints: [entry], bundle: true, platform: 'node',
    write: false, external: ['electron'] }).outputFiles[0].text)(mod, id => id === 'electron'
    ? { shell: { openPath: async file => { opened.push(file); return ''; } } } : require(id));
  return mod.exports;
}
const { zipIndex, zipPage, RetroManuals } = load('src/main/retroManual.ts');
const { Captures } = load('src/main/captures.ts');
const { recentRetroGames } = load('src/shared/retro.ts');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jMhkAAAAASUVORK5CYII=', 'base64');

// Arquivo mínimo com cabeçalhos locais e centrais. O leitor nunca extrai em disco.
function zip(entries) {
  const local = [], directory = [];
  let offset = 0;
  for (const { name, bytes = png, size = bytes.length, deflate = false } of entries) {
    const label = Buffer.from(name);
    const data = deflate ? zlib.deflateRawSync(bytes) : bytes;
    const head = Buffer.alloc(30), central = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50);
    head.writeUInt16LE(deflate ? 8 : 0, 8);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt32LE(size, 22);
    head.writeUInt16LE(label.length, 26);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(deflate ? 8 : 0, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(size, 24);
    central.writeUInt16LE(label.length, 28);
    central.writeUInt32LE(offset, 42);
    local.push(head, label, data);
    directory.push(central, label);
    offset += head.length + label.length + data.length;
  }
  const dir = Buffer.concat(directory), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, dir, end]);
}

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'retro-manual-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

test('manual CBZ: ordena páginas, aceita deflate e recusa caminhos e limites inválidos', async t => {
  const dir = await fixture(t);
  const file = path.join(dir, 'manual.cbz');
  async function withZip(entries, run) {
    await fs.writeFile(file, zip(entries));
    const fd = await fs.open(file);
    try { return await run(fd); } finally { await fd.close(); }
  }
  await withZip([{ name: 'p/10.png' }, { name: 'p/2.png', deflate: true }], async fd => {
    const pages = await zipIndex(fd);
    assert.deepEqual(pages.map(p => p.name), ['p/2.png', 'p/10.png']);
    assert.deepEqual(await zipPage(fd, pages[0]), png);
  });
  await withZip([{ name: '../fora.png' }], fd => assert.rejects(zipIndex(fd), /Nome/));
  await withZip([{ name: '1.png', size: 30 * 1024 ** 2 + 1 }], fd => assert.rejects(zipIndex(fd), /limite/));
  await withZip(Array.from({ length: 501 }, (_, i) => ({ name: i + '.png' })), fd => assert.rejects(zipIndex(fd), /500/));
  await withZip([{ name: '1.png', size: 1, bytes: Buffer.alloc(10000), deflate: true }], async fd => {
    const [page] = await zipIndex(fd);
    await assert.rejects(zipPage(fd, page));
  });
});

test('manual: PDF exige extensão e cabeçalho, pasta ES-DE serve páginas numeradas', async t => {
  const dir = await fixture(t), id = 'r000000000001';
  const game = { id, path: path.join(dir, 'Teste.sfc'), system: 'snes' };
  const db = { retro: { games: [game], manuals: {} }, retroSystem: () => ({ artDir: dir }) };
  const service = new RetroManuals(db);
  const pdf = path.join(dir, 'm.pdf'), exe = path.join(dir, 'm.exe');
  await fs.writeFile(pdf, '%PDF-1.4');
  await fs.copyFile(pdf, exe);
  db.retro.manuals[id] = exe;
  await assert.rejects(service.openPdf(id));
  db.retro.manuals[id] = pdf;
  await service.openPdf(id);
  assert.deepEqual(opened, [await fs.realpath(pdf)]);
  delete db.retro.manuals[id];
  const local = path.join(dir, 'manuals', 'Teste');
  await fs.mkdir(local, { recursive: true });
  await fs.writeFile(path.join(local, '01.png'), png);
  const info = await service.info(id);
  assert.equal(info.count, 1);
  const response = await service.serve(new URL('gameimg://manual/' + id + '/1'));
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);
  assert.equal((await service.serve(new URL('gameimg://manual/' + id + '/2'))).status, 404);
});

test('recém-adicionados e galeria retrô respeitam ids da leitura e a pasta do jogo', async t => {
  const dir = await fixture(t);
  const game = { id: 'r000000000001', title: 'Exemplo', hidden: false };
  const other = { id: 'r000000000002', title: 'Outro', hidden: false };
  const hidden = { id: 'r000000000003', hidden: true };
  assert.deepEqual(recentRetroGames([game, other, hidden], [other.id, hidden.id]), [other]);
  const service = new Captures({ capturesDir: dir, retro: { games: [game, other] } }, dir, () => '', async () => ({}));
  const folder = path.join(dir, 'Retrô', game.title), file = '2026-12-18_19-10-00.png';
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(path.join(folder, file), png);
  assert.deepEqual((await service.list(game.id)).map(item => item.file), [file]);
  assert.deepEqual(await service.list(other.id), []);
  const response = await service.serve(new URL('gameimg://capture/retro/' + game.id + '/' + file));
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);
});
