const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');

function load(file) {
  const mod = {};
  const bundle = buildSync({ entryPoints: ['src/main/' + file + '.ts'], platform: 'node',
    external: ['electron'], bundle: true, write: false });
  new Function('module', 'require', bundle.outputFiles[0].text)(mod, id => id === 'electron' ? {} : require(id));
  return mod.exports;
}

const { GridArt } = load('gridArt');
const { CatalogStore } = load('catalog');
const { ImageCache } = load('imageCache');
const { saveSteamKey, steamKeySuffix } = load('steamKey');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const candidate = { id: 71, width: 600, height: 900,
  url: 'https://cdn2.steamgriddb.com/grid/full.png', thumb: 'https://cdn2.steamgriddb.com/grid/thumb/small.png' };

async function fixture(t) {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'launcher-grid-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cache = new ImageCache(path.join(dir, 'imgcache'));
  await cache.size();
  const store = new CatalogStore(dir);
  await store.load();
  const downloads = [];
  const api = {
    search: async () => [candidate],
    image: async url => { downloads.push(url); return new Response(png); },
  };
  return { dir, store, cache, api, downloads, grid: new GridArt(store, cache, api) };
}

test('sem credencial não consulta o serviço nem inclui segredos no snapshot', async t => {
  const { store, cache } = await fixture(t);
  assert.equal(await steamKeySuffix(store, 'grid'), null);
  assert.equal((await new GridArt(store, cache).list(42, 'hero')).status, 'no-key');
  await assert.rejects(saveSteamKey(store, '', 'grid'), /Não foi possível/);
  assert.ok(!('encryptedGridKey' in store.snapshot()));
  assert.ok(!('encryptedSteamKey' in store.snapshot()));
});

test('opções opacas, prévia isolada e seleção restrita ao jogo e categoria', async t => {
  const { grid, api, downloads } = await fixture(t);
  api.search = async () => [
    null, { ...candidate, nsfw: true }, { ...candidate, url: 'https://example.org/image.png' },
    { ...candidate, width: 1000 }, candidate,
  ];
  const result = await grid.list(42, 'capsule');
  assert.equal(result.items.length, 1);
  const [item] = result.items;
  assert.deepEqual(Object.keys(item).sort(), ['height', 'token', 'width']);
  const preview = await grid.handle(new Request('gameimg://grid/' + item.token));
  assert.equal(preview.headers.get('content-type'), 'image/png');
  assert.deepEqual(downloads, [candidate.thumb]);
  await assert.rejects(grid.choose(43, 'capsule', item.token));
  await assert.rejects(grid.choose(42, 'hero', item.token));
  await assert.rejects(grid.choose(42, 'capsule', candidate.url));
  assert.deepEqual(await grid.choose(42, 'capsule', item.token), { capsule: 71 });
  assert.deepEqual(downloads, [candidate.thumb, candidate.url]);
});

test('prioridade no protocolo, recarga offline, restauração por tipo e limpeza do cache', async t => {
  const { dir, grid, store, cache, api, downloads } = await fixture(t);
  for (const [i, kind] of ['capsule', 'hero', 'logo'].entries()) {
    api.search = async () => [{ ...candidate, id: 20 + i, url: candidate.url.replace('full', kind) }];
    const [item] = (await grid.list(42, kind)).items;
    await grid.choose(42, kind, item.token);
  }
  assert.deepEqual(store.snapshot().artwork[42], { capsule: 20, hero: 21, logo: 22 });
  const reopened = new CatalogStore(dir);
  await reopened.load();
  const offline = new GridArt(reopened, cache, { search: async () => 'error', image: async () => { throw Error(); } });
  const request = kind => new Request('gameimg://steam/42/' + kind);
  for (const kind of ['capsule', 'hero', 'logo']) {
    const response = await offline.handle(request(kind));
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);
  }
  assert.equal(await offline.handle(request('header')), null);
  assert.deepEqual(await offline.choose(42, 'hero', null), { capsule: 20, logo: 22 });
  assert.equal(await offline.handle(request('hero')), null);
  const again = new CatalogStore(dir);
  await again.load();
  assert.deepEqual(again.artwork(42), { capsule: 20, logo: 22 });
  await cache.clear();
  assert.equal(await offline.handle(request('capsule')), null);
  assert.equal((await new GridArt(again, cache, api).handle(request('capsule'))).status, 200);
  assert.equal(downloads.length, 4);
});

test('erros simulados não substituem seleção nem propagam a resposta remota', async t => {
  const { grid, api, store } = await fixture(t);
  for (const status of ['invalid', 'limit', 'empty', 'error']) {
    api.search = async () => status;
    assert.deepEqual(await grid.list(42, 'logo'), { status });
  }
  api.search = async () => { throw Error('erro remoto'); };
  assert.deepEqual(await grid.list(42, 'hero'), { status: 'error' });
  api.search = async () => [candidate];
  const [item] = (await grid.list(42, 'logo')).items;
  api.image = async () => new Response('conteúdo inválido');
  await assert.rejects(grid.choose(42, 'logo', item.token), { message: 'Não foi possível salvar a arte.' });
  assert.deepEqual(store.artwork(42), {});
  assert.throws(() => store.saveArt(42, 'logo', { id: 5, url: 'https://example.org/img.png' }));
  assert.throws(() => store.saveArt(-1, 'hero', null));
});

