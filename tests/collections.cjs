const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');

function load(entry) {
  const mod = {};
  const bundle = buildSync({ entryPoints: [entry], platform: 'node', bundle: true, write: false });
  new Function('module', 'require', bundle.outputFiles[0].text)(mod, require);
  return mod.exports;
}
const { CatalogStore } = load('src/main/catalog.ts');
const { resolveFolders, withoutFolder } = load('src/shared/collections.ts');
const games = [0, 119, 120].map((playtimeMin, i) => ({
  id: 'steam:' + (i + 1), appId: i + 1, source: 'steam', name: 'Jogo ' + i,
  installed: i !== 2, playtimeMin, lastPlayed: 0, sizeBytes: 100,
}));
const folder = { id: 'folder:' + crypto.randomUUID(), name: 'Férias', color: '#fe6655', opacity: 45,
  gameIds: ['steam:2', 'steam:1'] };
const data = { folders: [folder], pinned: [folder.id, 'smart:installed'] };

async function fixture(t) {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'launcher-folders-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const reload = async () => {
    const store = new CatalogStore(dir);
    await store.load();
    return store;
  };
  const old = await reload();
  await old.saveLibrary({ games, profile: null });
  await old.saveUser({ favorites: ['steam:1'], progress: { 'steam:2': 'playing' } });
  return reload;
}

test('catálogo v1 anterior, criação, persistência e renomeação com ID estável', async t => {
  const reload = await fixture(t);
  const store = await reload();
  assert.deepEqual(store.snapshot().collections, { folders: [], pinned: [] });
  await Promise.all([store.saveCollections(data), store.saveFullscreen(true)]);
  const next = await reload();
  assert.deepEqual(next.snapshot().collections, data);
  assert.equal(next.fullscreen, true);
  const renamed = { ...data, folders: [{ ...folder, name: 'Cooperativos' }] };
  await next.saveCollections(renamed);
  assert.deepEqual((await reload()).snapshot().collections, renamed);
});

test('remover jogo e excluir pasta preserva biblioteca, favoritos, progresso e outras pastas', async t => {
  const reload = await fixture(t);
  const store = await reload();
  const before = store.snapshot();
  const other = { ...folder, id: 'folder:' + crypto.randomUUID(), name: 'Outros' };
  await store.saveCollections({ ...data, folders: [folder, other] });
  const changed = { ...data, folders: [{ ...folder, gameIds: ['steam:1'] }, other] };
  await store.saveCollections(changed);
  const next = await reload();
  assert.deepEqual(next.snapshot().collections, changed);
  await next.saveCollections(withoutFolder(changed, folder.id));
  const saved = (await reload()).snapshot();
  assert.deepEqual(saved.collections, { folders: [other], pinned: ['smart:installed'] });
  assert.deepEqual(saved.library, before.library);
  assert.deepEqual(saved.userData, before.userData);
});

test('rejeita dados inválidos sem sobrescrever coleções', async t => {
  const reload = await fixture(t);
  const store = await reload();
  await store.saveCollections(data);
  for (const invalid of [{ folders: [folder, folder] }, { pinned: ['ausente'] },
    ...[{ name: ' ' }, { gameIds: ['x'] }, { opacity: 110 }, { color: 'abc' }].map(f => ({ folders: [{ ...folder, ...f }] }))])
    assert.throws(() => store.saveCollections({ ...data, ...invalid }));
  assert.deepEqual((await reload()).snapshot().collections, data);
});

test('automáticas são recalculadas, prévia manual segue a ordem de inclusão', () => {
  const ids = (list) => resolveFolders(data, list, ['steam:3']).map(f => f.games.map(g => g.appId));
  assert.deepEqual(ids(games), [[1, 2], [1], [1, 2], [3], [2, 1]]);
  assert.deepEqual(ids([{ ...games[0], lastPlayed: 10 }]), [[1], [], [1], [], [1]]);
});

