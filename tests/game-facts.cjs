// Informações dos jogos retrô: console certo, campos da pessoa intocados, pausa pedida pelo site. Sem rede.
const assert = require('node:assert/strict'), test = require('node:test');
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const { buildSync } = require('esbuild');
const load = entry => { const mod = {}; new Function('module', 'require', buildSync({ entryPoints: [entry], bundle: true, platform: 'node', write: false, external: ['electron'] }).outputFiles[0].text)(mod, id => id === 'electron' ? {} : require(id)); return mod.exports; };
const { GameFacts } = load('src/main/gameFacts.ts'), { CatalogStore } = load('src/main/catalog.ts');

const ref = (...ids) => ids.map(id => ({ mainsnak: { datavalue: { value: { id } } } }));
const day = time => ({ mainsnak: { datavalue: { value: { time } } } });
const entity = (id, name, platform, extra = {}, sitelinks = {}) => [id, { id, labels: { en: { value: name } }, aliases: {}, sitelinks, claims: { P400: ref(platform), ...extra } }];
const known = Object.fromEntries([
  entity('Q1', 'Castelo Azul: A Volta', 'Q10680', { P577: [day('+2005-02-01T00:00:00Z'), day('+2004-09-07T00:00:00Z')], P178: ref('Q50'), P123: ref('Q51'), P136: ref('Q52'), P1873: [{ mainsnak: { datavalue: { value: { amount: '+4' } } } }] }, { ptwiki: { title: 'Castelo Azul' } }),
  entity('Q2', 'Castelo Azul: A Volta', 'Q132020', { P577: [day('+1999-01-01T00:00:00Z')] }),
  entity('Q3', 'Castelo Azul 2', 'Q10680'),
  ['Q50', { id: 'Q50', labels: { mul: { value: 'Estúdio Um' } } }], ['Q51', { id: 'Q51', labels: { en: { value: 'Casa Dois' } } }], ['Q52', { id: 'Q52', labels: { pt: { value: 'jogo eletrônico de corrida' } } }],
]);
async function setup(t, titles) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'facts-')); t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const db = new CatalogStore(dir), calls = [], state = { status: 200, auto: true, playing: false };
  const games = titles.map((title, i) => ({ id: 'r' + String(i + 1).padStart(12, '0'), system: 'ps2', title, tags: [], path: path.join(dir, title.replace(/[:?]/g, '') + ' (USA).iso'), files: [path.join(dir, title.replace(/[:?]/g, '') + ' (USA).iso')], size: 0, mtime: 1, added: 1, missing: false, kind: 'rom', emulator: null, hidden: false, cover: null }));
  await db.saveRetroGames(games);
  const service = new GameFacts(path.join(dir, 'x', 'informacoes.json'), { catalog: db, playing: () => state.playing, changed() {}, auto: () => state.auto, gap: 0, fetch: async href => {
    const u = new URL(href), p = u.searchParams; calls.push(p.get('srsearch') ?? p.get('titles') ?? p.get('ids'));
    if (state.status !== 200) { const s = state.status; if (state.once) state.status = 200; return new Response('calma', { status: s, headers: { 'retry-after': '1' } }); }
    if (u.hostname === 'pt.wikipedia.org') return Response.json({ query: { pages: [{ extract: 'Castelo Azul é um jogo de corrida.\n\nSegundo parágrafo.' }] } });
    assert.equal(u.hostname, 'www.wikidata.org');
    if (p.get('list')) return Response.json({ query: { search: /Nada/.test(p.get('srsearch')) ? [] : [{ title: 'Q3' }, { title: 'Q2' }, { title: 'Q1' }] } });
    return Response.json({ entities: Object.fromEntries(p.get('ids').split('|').map(id => [id, known[id]])) });
  } });
  return { db, service, calls, games, state, dir };
}

test('informações: nome igual e console certo, em português', async t => {
  const { db, service, games, calls } = await setup(t, ['Castelo Azul - A Volta']);
  assert.equal(await service.one(games[0].id), 'filled');
  assert.deepEqual({ ...db.retro.meta[games[0].id] }, { source: 'auto', locked: [], year: 2004, dev: 'Estúdio Um', pub: 'Casa Dois', genre: 'Corrida', players: '1 a 4', desc: 'Castelo Azul é um jogo de corrida.\nSegundo parágrafo.' });
  assert.match(calls[0], /haswbstatement:P400=Q10680/);
  const n = calls.length;
  assert.equal(await service.one(games[0].id), 'complete');
  assert.equal(calls.length, n, 'tudo preenchido: nenhuma consulta');
  await assert.rejects(service.one('x'), /inválido/);
});
test('informações: o que a pessoa escreveu ou apagou não muda', async t => {
  const { db, service, games } = await setup(t, ['Castelo Azul - A Volta']), id = games[0].id;
  await db.saveRetroMeta(id, { source: 'manual', dev: 'Meu estúdio', locked: ['dev', 'desc'] });
  await service.one(id);
  const meta = db.retro.meta[id];
  assert.equal(meta.dev, 'Meu estúdio'); assert.equal(meta.desc, undefined); assert.equal(meta.year, 2004);
  assert.equal(meta.source, 'manual'); assert.deepEqual(meta.locked, ['dev', 'desc']);
});
test('informações: automático uma vez por jogo, com pausa e sem insistir', async t => {
  const { db, service, games, calls, state } = await setup(t, ['Castelo Azul - A Volta', 'Nada Parecido']);
  state.auto = false; service.auto(games); await service.idle(); assert.equal(calls.length, 0);
  state.auto = true; state.status = 429; state.once = true;
  service.auto(games); await service.idle();
  assert.equal(db.retro.meta[games[0].id].year, 2004, 'esperou e tentou de novo');
  assert.equal(db.retro.meta[games[1].id], undefined, 'não adivinha');
  const n = calls.length;
  service.auto(games); await service.idle(); assert.equal(calls.length, n, 'não consulta de novo');
  assert.equal(await service.one(games[1].id), 'none'); assert.ok(calls.length > n, 'a pedido, consulta');
  state.once = false; state.status = 503;
  await assert.rejects(service.one(games[1].id), /minuto/);
});
