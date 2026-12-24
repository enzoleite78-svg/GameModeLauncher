// Robô de fundos do PC: nota da imagem, casamento, escolha da pessoa e jogos sem fundo. Sem rede.
const assert = require('node:assert/strict'), test = require('node:test');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { buildSync } = require('esbuild');
const mod = {};
new Function('module', 'require', buildSync({ stdin: { contents: "export * from './src/main/backdrops'; export * from './src/main/backdropScore';", resolveDir: path.join(__dirname, '..'), loader: 'ts' }, bundle: true, platform: 'node', write: false, external: ['electron'] }).outputFiles[0].text)(mod, id => id === 'electron' ? {} : require(id));
const { Backdrops, backdropScore, better } = mod.exports;

const W = 128, H = 72;
/** Pontos: desenho cheio em uma parte (0 a 1) da largura, o resto é um degradê escuro. */
function picture(full) {
  const p = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, on = x >= W * (1 - full); p[i] = on ? (x * 53 + y * 97) % 256 : 14; p[i + 1] = on ? (x * 31) % 256 : 12; p[i + 2] = on ? (y * 71) % 256 : 24; }
  return p;
}
test('nota: banner quase vazio perde para um desenho cheio', () => {
  const empty = backdropScore(picture(0), W, H), some = backdropScore(picture(.2), W, H), full = backdropScore(picture(1), W, H);
  assert.ok(empty < .25 && some > empty && full > .85, [empty, some, full].join());
  assert.ok(better(full, some)); assert.ok(!better(some, full)); assert.ok(better(some, null)); assert.ok(!better(.1, null));
});

const steam = (appId, name) => ({ id: 'steam:' + appId, source: 'steam', appId, name });
const local = (n, name, extra) => ({ id: 'local:' + n, source: 'local', appId: 0, name, ...extra });
const BASE = [
  { s: 10, t: 'Vale', n: ['vale'], i: ['vale-a.jpg', 'vale-b.jpg'] }, { s: 0, t: 'Rio', n: ['rio'], i: ['rio.jpg'] }, { s: 0, t: 'Dois', n: ['dois'], i: ['dois-1.jpg'] }, { s: 0, t: 'Dois', n: ['dois'], i: ['dois-2.jpg'] },
  { s: 20, t: 'Bonito', n: ['bonito'], i: ['simples.jpg'] }, { s: 0, t: 'Meu Jogo', n: ['meu jogo'], i: ['meu.jpg'], c: 'capa.jpg' }, { s: 30, t: 'Empate', n: ['empate'], i: ['empate.jpg'] },
];
// Cada "imagem" é um texto: parte cheia e altura.
const IMAGES = { 'vale-a.jpg': '0.3 1080', 'vale-b.jpg': '1 2160', 'rio.jpg': '1 1080', 'dois-1.jpg': '1 1080', 'dois-2.jpg': '1 1080', 'simples.jpg': '0.3 2160', 'meu.jpg': '1 1080', 'capa.jpg': '1 900', 'empate.jpg': '1 2160' };
const STEAM = { 10: '0.1 620', 20: '1 620', 30: '1 620' };
function setup(t, over = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fundos-')), calls = [], state = { offline: false, auto: true, changed: 0, base: BASE, chosen: [] };
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const read = b => { const [full, h] = b.toString().split(' ').map(Number); return Number.isFinite(h) ? { pixels: picture(full), w: W, h: H, height: h } : null; };
  const make = () => new Backdrops(dir, { base: async () => state.base, pause: 0, auto: () => state.auto, playing: () => false, changed: () => { state.changed++; }, chosen: g => state.chosen.includes(g.id), now: () => state.now ?? Date.now(),
    steam: async id => STEAM[id] ? Buffer.from(STEAM[id]) : null, sample: read, shrink: b => Buffer.concat([b, Buffer.from(' ')]),
    fetch: async url => { calls.push(url); if (state.offline) throw new Error('offline');
      if (url.startsWith('https://store.steampowered.com/')) return Response.json({ 40: { data: { screenshots: [['a', '0.2 338'], ['b', '1 338']].map(([n]) => ({ path_thumbnail: `https://shared.akamai.steamstatic.com/${n}-t.jpg`, path_full: `https://shared.akamai.steamstatic.com/${n}.jpg` })).concat([{ path_thumbnail: 'https://mau.example/x.jpg', path_full: 'https://mau.example/x.jpg' }]) } } });
      if (url.includes('steamstatic.com')) return new Response(url.includes('/a') ? '0.2 1080' : '1 1080');
      const body = IMAGES[url.split('/').pop()]; return body ? new Response(body) : new Response(null, { status: 404 }); }, ...over });
  return { dir, calls, state, robot: make(), make };
}
const file = (dir, g) => fs.readFileSync(path.join(dir, g.backdrop.split('/').pop()), 'utf8');

test('troca só o que melhora, casa pelo código ou por nome único e lembra depois', async t => {
  const { dir, calls, state, robot, make } = setup(t);
  const games = [steam(10, 'Outro Nome'), steam(20, 'Bonito'), steam(30, 'Empate'), local(1, 'Rio'), local(2, 'Dois'), local(3, 'Meu Jogo')];
  robot.auto(games); await robot.idle();
  await robot.attach(games);
  assert.equal(file(dir, games[0]).trim(), '1 2160', 'a melhor das duas');
  assert.equal(games[1].backdrop, undefined, 'a original é melhor');
  assert.equal(file(dir, games[2]).trim(), '1 2160', 'empate: vence a de mais definição');
  assert.ok(games[3].backdrop); assert.equal(games[4].backdrop, undefined, 'dois jogos com o mesmo nome: não adivinha');
  assert.ok(games[5].backdrop && games[5].cover?.startsWith('gameimg://fundo/'), 'jogo adicionado ganha fundo e capa');
  await new Promise(r => setTimeout(r, 20)); assert.ok(state.changed >= 1);
  const n = calls.length; robot.auto(games); await robot.idle(); assert.equal(calls.length, n, 'cada jogo é visto uma vez');
  const again = [steam(10, 'Outro Nome')]; await make().attach(again); assert.equal(again[0].backdrop, games[0].backdrop, 'vale depois de reabrir');
  assert.equal((await robot.serve(new URL(games[0].backdrop))).status, 200);
  assert.equal((await robot.serve(new URL('gameimg://fundo/..%2Ffundos.json'))).status, 404); assert.equal(await robot.serve(new URL('gameimg://steam/1/hero')), null);
});
test('a escolha da pessoa fica; original, automático e imagem própria', async t => {
  const { dir, state, robot } = setup(t), g = steam(10, 'Vale');
  const o = await robot.options(g);
  assert.deepEqual([o.items.length, o.current, o.locked, o.base], [2, 'original', false, true]); assert.ok(!JSON.stringify(o).includes('http'));
  assert.equal((await robot.serve(new URL('gameimg://fundo-opcao/' + o.items[0].token))).status, 200);
  await assert.rejects(robot.pick(steam(20, 'Bonito'), o.items[0].token), /lista mudou/); await assert.rejects(robot.pick(g, 'https://x'), /lista mudou/);
  await robot.pick(g, o.items[0].token); await robot.attach([g]); assert.equal(file(dir, g).trim(), '0.3 1080');
  robot.auto([g]); await robot.idle(); await robot.attach([g]); assert.equal(file(dir, g).trim(), '0.3 1080', 'o robô não troca');
  await robot.pick(g, null); await robot.attach([g]); assert.equal(g.backdrop, undefined);
  robot.auto([g]); await robot.idle(); await robot.attach([g]); assert.equal(g.backdrop, undefined, 'original também é escolha');
  assert.deepEqual(fs.readdirSync(dir), ['fundos.json'], 'imagem trocada não fica no disco');
  await robot.pick(g, 'auto'); await robot.attach([g]); assert.equal(file(dir, g).trim(), '1 2160');
  await robot.own(g, Buffer.from('0.5 700')); assert.equal((await robot.options(g)).current, 'manual');
  await assert.rejects(robot.own(g, Buffer.from('não é imagem')), /não pôde ser lida/);
  state.chosen = ['steam:20']; const other = steam(20, 'Bonito'); robot.auto([other]); await robot.idle(); assert.ok(!Object.hasOwn(JSON.parse(fs.readFileSync(path.join(dir, 'fundos.json'))), 'steam:20'), 'arte da SteamGridDB escolhida: nem olha');
  assert.equal((await robot.options(g, 'emp')).items.length, 1); const near = await robot.options(g, 'meu jogu'); assert.equal(near.similar, true); assert.equal(near.items[0].label, 'Meu Jogo');
});
test('sem fundo nenhum usa uma cena do jogo; sem rede tenta depois; sem base não insiste', async t => {
  const { dir, calls, state, robot } = setup(t), g = steam(40, 'Desconhecido');
  state.offline = true; robot.auto([g, steam(10, 'Vale')]); await robot.idle();
  assert.ok(!fs.existsSync(path.join(dir, 'fundos.json')), 'falha de rede não vira resposta');
  state.offline = false; robot.auto([g]); await robot.idle(); await robot.attach([g]);
  assert.equal(file(dir, g).trim(), '1 1080', 'a cena mais cheia'); assert.ok(!calls.some(u => u.includes('mau.example')));
  state.base = null; const n = calls.length; robot.auto([steam(10, 'Vale')]); await robot.idle(); assert.equal(calls.length, n);
  state.auto = false; state.base = BASE; robot.auto([steam(10, 'Vale')]); await robot.idle(); assert.equal(calls.length, n);
});
