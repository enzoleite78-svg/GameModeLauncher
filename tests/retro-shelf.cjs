// Filtros da tela inicial do Retrô e o som de passar de um item para outro. Sem janela.
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');

function load(entry, globals = {}) {
  const mod = {};
  new Function('module', 'require', ...Object.keys(globals), buildSync({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false }).outputFiles[0].text)(mod, require, ...Object.values(globals));
  return mod.exports;
}
const { lastSession, lastSessions, shelfFilters } = load('src/renderer/lib/retroShelf.ts');

const items = [['a', 'Zelda', 'snes'], ['b', 'Aurora 10', 'ps2'], ['c', 'Aurora 2', 'ps2'], ['d', 'Corrida', 'gba']].map(([id, title, system]) => ({ id, title, system }));
const build = (played = {}, fav = [], extra = {}) => shelfFilters({ items, shelf: i => i.system, favorite: i => fav.includes(i.id), played: i => played[i.id] ?? 0, ...extra });
const ids = list => list.map(i => i.id);

test('Últimos jogados vem primeiro, do mais recente para o mais antigo, só com o que foi jogado', () => {
  const s = build({ a: 100, c: 300, d: 200 });
  assert.deepEqual(s.filters[0], { id: 'recent', name: 'Últimos jogados', count: 3 });
  assert.equal(s.start, 'recent');
  assert.deepEqual(ids(s.select('recent')), ['c', 'd', 'a']);
  assert.deepEqual(ids(s.select('ps2')), ['c', 'b'], 'nos consoles a ordem é pelo nome');
  assert.ok(!s.filters.some(f => f.name === 'Todos'));
});

test('quem nunca jogou começa no primeiro console, mesmo com favoritos', () => {
  assert.equal(build().start, 'snes'); assert.equal(build().filters[0].id, 'snes');
  const s = build({}, ['d']);
  assert.deepEqual(s.filters.map(f => f.id), ['fav', 'snes', 'gba', 'ps2']);
  assert.equal(s.start, 'snes');
});

test('toda caixa continua ao alcance em algum console', () => {
  const s = build({ a: 1 });
  assert.deepEqual(s.filters.filter(f => !['recent', 'fav'].includes(f.id)).flatMap(f => ids(s.select(f.id))).sort(), ['a', 'b', 'c', 'd']);
});

test('recém-adicionados ficam juntos, sem depender de já terem sido jogados', () => {
  const s = build({ a: 1 }, [], { fresh: true });
  assert.deepEqual(s.filters[0], { id: 'new', name: 'Novos', count: 4 });
  assert.equal(s.start, 'new'); assert.deepEqual(ids(s.select('new')), ['c', 'b', 'd', 'a']);
});

test('estante vazia não quebra', () => {
  const s = shelfFilters({ items: [], shelf: () => '', favorite: () => false, played: () => 0 });
  assert.deepEqual([s.filters, s.start, s.select('recent')], [[], undefined, []]);
});

test('jogar outra versão do mesmo jogo conta para a caixa dele', () => {
  const at = end => ({ start: end - 1, end, durationMs: 1 });
  const play = { usa: { favorite: false, sessions: [at(50)] }, eur: { favorite: false, sessions: [at(40), at(90)] }, fav: { favorite: true, sessions: [] } };
  assert.equal(lastSession(play, 'eur'), 90); assert.equal(lastSession(play, 'fav'), 0); assert.equal(lastSession(play), 0);
  const groups = [{ key: 'x', primary: { id: 'usa' }, games: [{ id: 'usa' }, { id: 'eur' }] }, { key: 'y', primary: { id: 'fav' }, games: [{ id: 'fav' }] }];
  assert.deepEqual([...lastSessions(play, groups)], [['usa', 90], ['fav', 0]]);
});

test('o som de passar é grave, curto e não se acumula ao segurar o direcional', () => {
  const notes = [];
  const param = () => ({ value: 0, setValueAtTime(v) { this.from = v; }, linearRampToValueAtTime() {}, exponentialRampToValueAtTime(v, t) { this.to = v; this.end = t; } });
  const node = more => ({ connect: next => next, disconnect() {}, ...more });
  class AudioContext {
    currentTime = 0; state = 'running'; destination = node();
    createGain() { return node({ gain: param() }); }
    createOscillator() { const o = node({ frequency: param(), start(t) { this.at = t; }, stop(t) { this.until = t; } }); notes.push(o); return o; }
  }
  const window = { api: { safeMode: false }, addEventListener() {} };
  const document = { documentElement: { dataset: {} }, hasFocus: () => false }, navigator = { getGamepads: () => [] };
  const performance = { t: 1000, now() { return this.t; } };
  const { sfx } = load('src/renderer/lib/sound.ts', { AudioContext, window, document, navigator, performance, AudioBuffer: class {} });
  sfx.move();
  assert.equal(notes.length, 1);
  assert.ok(notes[0].frequency.from < 500 && notes[0].frequency.to >= 200, 'grave, mas ainda audível na TV');
  assert.equal(notes[0].at, 0, 'toca na hora');
  assert.ok(notes[0].frequency.end <= .055, 'acaba antes da repetição mais rápida');
  performance.t += 20; sfx.move(); assert.equal(notes.length, 1);
  performance.t += 55; sfx.move(); assert.equal(notes.length, 2);
});
