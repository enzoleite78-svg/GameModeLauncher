const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');

const mod = {};
new Function('module', 'require', buildSync({
  entryPoints: ['src/main/catalog.ts'], bundle: true, platform: 'node', write: false,
}).outputFiles[0].text)(mod, require);
const { CatalogStore } = mod.exports;

const journal = { rating: 5, checkpoint: 'Na torre\nPiso 2', objectives: 'Voltar à vila',
  guides: [{ title: ' Guia ', url: 'https://example.org/guia?q=1#mapa' }] };
const session = { start: 100, end: 200, durationMs: 100 };

async function fixture(t) {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'launcher-backlog-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const db = new CatalogStore(dir);
  await db.load();
  await db.saveFullscreen(false);
  return { db, dir, file: path.join(dir, 'catalog.json') };
}

test('catálogo anterior, edição simultânea, ordem de sessões e separação por jogo', async t => {
  const { db, dir, file } = await fixture(t);
  assert.equal(JSON.parse(fs.readFileSync(file)).backlogs, undefined);
  const older = new CatalogStore(dir);
  await older.load();
  assert.deepEqual(older.backlog(1).sessions, []);
  const next = { start: 500, end: 750, durationMs: 250, partial: true };
  await Promise.all([db.recordSession(1, session), db.saveJournal(1, { ...journal, sessions: [] }),
    db.recordSession(1, next), db.saveJournal(2, { ...journal, rating: 1, guides: [] })]);
  const reopened = new CatalogStore(dir);
  await reopened.load();
  assert.deepEqual(reopened.backlog(1), { ...journal, guides: [{ ...journal.guides[0], title: 'Guia' }], sessions: [next, session] });
  assert.equal(reopened.backlog(2).rating, 1);
  assert.deepEqual(reopened.backlog(2).sessions, []);
  await reopened.saveJournal(1, { ...journal, rating: null, guides: [] });
  assert.equal(reopened.backlog(1).rating, null);
  assert.throws(() => reopened.guide(1, 0));
  assert.equal(reopened.backlog(1).sessions.length, 2);
});

test('valida notas, estrelas, IDs e duração antes de gravar', async t => {
  const { db, file } = await fixture(t);
  const original = fs.readFileSync(file);
  for (const rating of [0, 6, 2.5, NaN, '4', undefined]) assert.throws(() => db.saveJournal(2, { ...journal, rating }));
  for (const id of [0, -1, 1.5, '1', 4294967296]) assert.throws(() => db.saveJournal(id, journal));
  for (const patch of [{ objectives: null }, { checkpoint: 'a'.repeat(2001) }, { guides: [null] },
    { guides: new Array(2) }, { guides: [{ title: ' ', url: 'https://example.org' }] }])
    assert.throws(() => db.saveJournal(1, { ...journal, ...patch }));
  for (const patch of [{ end: 90 }, { durationMs: 0 }, { start: Infinity }, { partial: 1 }])
    assert.throws(() => db.recordSession(1, { ...session, ...patch }));
  assert.deepEqual(fs.readFileSync(file), original);
});

test('aceita HTTP e HTTPS, rejeita esquemas externos, credenciais e endereços malformados', async t => {
  const { db, file, dir } = await fixture(t);
  for (const url of ['file:///C:/temp', 'steam://run/1', 'javascript:alert(1)', 'data:,abc', 'https://',
    'https://user:senha@example.org', 'https://example.org\n', '//example.org', 'https:///exemplo',
    'http://example.org\\x', 'https://example.org:99999', 1234]) {
    assert.throws(() => db.saveJournal(1, { ...journal, guides: [{ title: 'x', url }] }));
  }
  await db.saveJournal(1, { ...journal, guides: [...journal.guides, { title: 'Mapa', url: 'HTTP://EXAMPLE.ORG' }] });
  assert.equal(db.guide(1, 0), journal.guides[0].url);
  assert.equal(db.guide(1, 1), 'http://example.org/');
  assert.throws(() => db.guide(1, '0'));
  const data = JSON.parse(fs.readFileSync(file));
  data.backlogs['steam:1'].guides[0].url = 'file:///tmp';
  fs.writeFileSync(file, JSON.stringify(data));
  const reopened = new CatalogStore(dir);
  await reopened.load();
  assert.ok(reopened.snapshot().readOnly);
  assert.throws(() => reopened.guide(1, 0));
});
