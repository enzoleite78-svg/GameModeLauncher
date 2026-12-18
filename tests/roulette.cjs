const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');

const mod = {};
new Function('module', 'require', buildSync({
  entryPoints: ['src/renderer/lib/roulette.ts'], bundle: true, platform: 'node', write: false,
}).outputFiles[0].text)(mod, require);
const { candidates, draw } = mod.exports;

const games = [
  { id: 'a', installed: true, playtimeMin: 0, lastPlayed: 0 },
  { id: 'b', installed: false, playtimeMin: 0, lastPlayed: 0 },
  { id: 'c', installed: true, playtimeMin: 0, lastPlayed: 10 },
  { id: 'd', installed: false, playtimeMin: 1, lastPlayed: 0 },
];

test('filtros independentes e combinados usam minutos e última sessão', () => {
  const ids = (...args) => candidates(games, ...args).map(g => g.id);
  assert.deepEqual(ids(false, false), ['a','b','c','d']);
  assert.deepEqual(ids(true, false), ['a','c']);
  assert.deepEqual(ids(false, true), ['a','b']);
  assert.deepEqual(ids(true, true), ['a']);
  assert.deepEqual(candidates(games.slice(1), true, true), []);
});

test('sorteio inclui todo o conjunto, evita repetições e aceita zero ou um jogo', () => {
  assert.equal(draw([], -1), -1);
  assert.equal(draw([games[0]], 0), 0);
  for (const previous of [-1, 0, 1, 2, 3]) {
    const eligible = [0,1,2,3].filter(i => i !== previous);
    assert.deepEqual(eligible.map((_, i) => draw(games, previous, () => (i + .5) / eligible.length)), eligible);
  }
  assert.equal(draw(Array(1500), -1, () => .99999), 1499);
});
