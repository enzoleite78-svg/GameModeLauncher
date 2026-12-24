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
const { defaults, noFilters, organize, orderedGames, matches } = load('src/shared/organization.ts');
const { resolveFolders } = load('src/shared/collections.ts');
const games = [0, 119, 120, 600].map((playtimeMin, i) => ({
  id: 'steam:' + (i + 1), appId: i + 1, source: 'steam', name: 'Original ' + i,
  installed: i !== 2, playtimeMin, lastPlayed: 0, sizeBytes: 100,
}));
const franchise = { id: 'series:' + crypto.randomUUID(), name: 'História', gameIds: ['steam:3', 'steam:2', 'steam:1'] };
const filters = { progress: 'playing', installed: 'yes', favorite: 'yes', time: 'short' };
const data = { hidden: ['steam:2'], titles: { 'steam:2': 'Título manual' }, franchises: [franchise],
  layout: 'list', filters: { library: filters, [franchise.id]: { ...noFilters, time: 'played' } } };
const user = { favorites: ['steam:2'], progress: { 'steam:2': 'playing' } };

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'launcher-org-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return async () => {
    const store = new CatalogStore(dir);
    await store.load();
    return store;
  };
}

test('catálogo v1, título após rescan, restauração e ordem da franquia', async t => {
  const reload = fixture(t);
  const old = await reload();
  await old.saveLibrary({ games, profile: null });
  const store = await reload();
  assert.deepEqual(store.snapshot().organization, defaults);
  const updated = games.map(g => ({ ...g, name: g.name + ' novo' }));
  await Promise.all([store.saveOrganization(data), store.saveLibrary({ games: updated, profile: null }), store.saveUser(user)]);
  const next = await reload();
  const snapshot = next.snapshot();
  assert.deepEqual(snapshot.organization, data);
  assert.deepEqual(snapshot.library.games, updated);
  assert.deepEqual(snapshot.userData, user);
  const { hidden, visible } = organize(updated, snapshot.organization);
  assert.equal(hidden[0].name, 'Título manual');
  assert.equal(hidden[0].originalName, updated[1].name);
  assert.deepEqual(orderedGames(franchise, visible).map(g => g.id), ['steam:3', 'steam:1']);
  const folder = { id: 'folder:' + crypto.randomUUID(), gameIds: ['steam:2'], name: 'A', opacity: 80, color: '#123456' };
  const folders = resolveFolders({ folders: [folder], pinned: [] }, visible, user.favorites);
  assert.ok(folders.every(f => !f.games.some(g => g.id === 'steam:2')));
  const restored = { ...data, titles: {}, hidden: [], layout: 'horizontal' };
  await next.saveOrganization(restored);
  const saved = (await reload()).snapshot();
  assert.deepEqual(saved.organization, restored);
  const sequence = orderedGames(franchise, organize(saved.library.games, saved.organization).visible);
  assert.deepEqual(sequence, [updated[2], updated[1], updated[0]]);
});

test('validação rejeita dados inválidos e preserva a gravação anterior', async t => {
  const reload = fixture(t);
  const store = await reload();
  await store.saveOrganization(data);
  for (const invalid of [
    { layout: 'tiles' }, { hidden: ['steam:0'] }, { hidden: ['steam:1', 'steam:1'] },
    { titles: { 'steam:2': ' ' } }, { titles: { x: 'a' } }, { titles: { 'steam:1': 'a'.repeat(121) } },
    { franchises: [franchise, franchise] }, { franchises: [{ ...franchise, gameIds: ['steam:1', 'steam:1'] }] },
    { franchises: [{ ...franchise, id: 'x' }] }, { filters: { library: { ...filters, time: 'x' } } },
    { filters: { library: {} } }, { filters: { x: noFilters } }, { filters: null }, { extra: 1 },
  ]) assert.throws(() => store.saveOrganization({ ...data, ...invalid }));
  assert.deepEqual((await reload()).snapshot().organization, data);
});

test('família da Steam: filtro opcional, o catálogo antigo continua válido', async t => {
  const reload = fixture(t), store = await reload();
  for (const family of ['yes', 'no']) { await store.saveOrganization({ ...data, filters: { library: { ...noFilters, family } } }); assert.equal((await reload()).snapshot().organization.filters.library.family, family); }
  for (const family of ['x', undefined, 1]) assert.throws(() => store.saveOrganization({ ...data, filters: { library: { ...noFilters, family } } }));
  const list = [{ ...games[0], family: true }, games[1]], show = family => list.filter(g => matches(g, { ...noFilters, ...(family && { family }) }, user, false)).length;
  assert.deepEqual([show(), show('all'), show('yes'), show('no')], [2, 2, 1, 1]);
});

test('quatro filtros se combinam por interseção e respeitam limites de tempo', () => {
  const game = games[1];
  assert.ok(matches(game, filters, user, true));
  assert.ok(!matches(game, filters, user, false));
  assert.ok(!matches({ ...game, installed: false }, filters, user, true));
  assert.ok(!matches(game, filters, { ...user, progress: {} }, true));
  assert.ok(!matches({ ...game, playtimeMin: 120 }, filters, user, true));
  const result = time => games.filter(g => matches(g, { ...noFilters, time }, user, false)).map(g => g.playtimeMin);
  assert.deepEqual(result('never'), [0]);
  assert.deepEqual(result('played'), [119, 120, 600]);
  assert.deepEqual(result('short'), [0, 119]);
  assert.deepEqual(result('medium'), [120]);
  assert.deepEqual(result('long'), [600]);
});

