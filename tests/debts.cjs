const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');

function load(file, env = {}) {
  const mod = {};
  const js = buildSync({ entryPoints: ['src/' + file + '.ts'], bundle: true, platform: 'node',
    external: ['react'], write: false }).outputFiles[0].text;
  const react = { useSyncExternalStore: (_, snapshot) => snapshot() };
  new Function('module', 'require', ...Object.keys(env), js)(mod,
    id => id === 'react' ? react : require(id), ...Object.values(env));
  return mod.exports;
}
const { CatalogStore } = load('main/catalog');
async function fixture(t) {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'launcher-debt-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const db = new CatalogStore(dir);
  await db.load();
  const api = {
    getCatalog: async () => db.snapshot(),
    saveHomeMotion: (...args) => db.saveHomeMotion(...args),
    saveUser: data => db.saveUser(data),
  };
  const storage = new Map([['home-ken-burns', 'off']]);
  const store = load('renderer/lib/store', { window: { api }, localStorage: {
    getItem: k => storage.get(k) ?? null, removeItem: k => storage.delete(k),
  } });
  const errors = [];
  const init = () => store.loadCatalog(msg => errors.push(msg));
  return { dir, db, store, storage, errors, api, init };
}

test('Ken Burns migra uma vez, preserva o legado em falha e valida o booleano', async t => {
  const { dir, db, storage, errors, api, init } = await fixture(t);
  const save = api.saveHomeMotion;
  api.saveHomeMotion = async () => { throw Error(); };
  await init();
  assert.equal(errors.length, 1);
  assert.equal(storage.get('home-ken-burns'), 'off');
  api.saveHomeMotion = save;
  assert.equal((await init()).homeMotion, false);
  assert.equal(storage.size, 0);
  storage.set('home-ken-burns', 'on');
  assert.equal((await init()).homeMotion, false);
  assert.equal(await db.saveHomeMotion(true, true), false);
  await assert.rejects(db.saveHomeMotion('off'));
  await assert.rejects(db.saveHomeMotion(true, 1));
  const reopened = new CatalogStore(dir);
  await reopened.load();
  assert.equal(reopened.snapshot().homeMotion, false);
  await reopened.saveHomeMotion(true);
  assert.equal(reopened.snapshot().homeMotion, true);
});

test('#10 ações rápidas usam o último estado confirmado e não ressuscitam uma falha', async t => {
  const { db, store, init, api, errors } = await fixture(t);
  await init();
  const id = 'steam:42';
  let writes = 0;
  api.saveUser = async data => {
    if (++writes === 2) throw Error();
    await db.saveUser(data);
  };
  await Promise.all([store.toggleFavorite(id), store.setProgress(id, 'playing'), store.toggleFavorite('steam:7')]);
  assert.equal(errors.length, 1);
  assert.deepEqual(store.useUserData(), { favorites: [id, 'steam:7'], progress: {} });
  assert.deepEqual(store.useUserData(), db.snapshot().userData);
});

test('#10 catálogo incompatível não é sobrescrito, nem durante a migração', async t => {
  const { dir, db, store, init, storage } = await fixture(t);
  const file = path.join(dir, 'catalog.json');
  await db.saveHomeMotion(true);
  const broken = JSON.stringify({ ...JSON.parse(fs.readFileSync(file)), homeMotion: 'false' });
  fs.writeFileSync(file, broken);
  await db.load();
  assert.equal((await init()).readOnly, true);
  assert.equal(store.catalogReadOnly, true);
  assert.equal(await store.toggleFavorite('steam:10'), undefined);
  assert.equal(storage.size, 1);
  await assert.rejects(db.saveHomeMotion(false));
  assert.equal(fs.readFileSync(file, 'utf8'), broken);
});
