// Medidor por cima do jogo, com janela, sensores e contador de mentira.
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');
function load(entry) {
  const module = { exports: {} };
  const { text } = buildSync({ entryPoints: ['src/' + entry + '.ts'], bundle: true, platform: 'node', write: false, external: ['koffi', 'electron'] }).outputFiles[0];
  new Function('module', 'exports', 'require', text)(module, module.exports, name => name === 'electron' ? {} : require(name));
  return module.exports;
}
const { shownItems, meterRows, meterBounds, meterSize, graphPath, defaultMeter } = load('shared/meter');
const { normalizeSettings, validSettingsPatch, defaultSettings } = load('shared/settings');
const { Hud, meterCommand, gameWindow, demoMeter } = load('main/hud');
const { frameGraph } = load('main/fpsWorker');
const { QuickPanelService } = load('main/quickPanel');
const settle = () => new Promise(resolve => setImmediate(resolve));
const SCREEN = { x: 0, y: 0, width: 2560, height: 1440 };

test('níveis crescem, e o personalizado segue a ordem da lista', () => {
  const of = (meterLevel, meterItems = []) => shownItems({ ...defaultMeter, meterLevel, meterItems });
  assert.deepEqual([of('off'), of('fps')], [[], ['fps']]);
  assert.deepEqual(of('basic'), ['fps', 'cpu', 'gpu', 'ram']);
  assert.deepEqual(of('full').filter(id => !of('basic').includes(id)), ['graph', 'gpuTemp', 'vram']);
  assert.ok(of('all').length === 13 && of('full').every(id => of('all').includes(id)));
  assert.deepEqual(of('custom', ['ram', 'fps']), ['fps', 'ram']);
});
test('desligado de fábrica; valores inválidos não entram e a ordem antiga do painel é mantida', () => {
  assert.equal(defaultSettings.meterLevel, 'off');
  assert.ok(validSettingsPatch({ meterLevel: 'custom', meterItems: ['ram'], meterCorner: 'bottom-left', meterSize: 'large' }));
  for (const bad of [{ meterLevel: 'toString' }, { meterItems: ['ram', 'ram'] }, { meterItems: ['pasta'] }, { meterItems: 'ram' }, { meterCorner: 'meio' }, { meterSize: 3 }]) assert.ok(!validSettingsPatch(bad), JSON.stringify(bad));
  const old = normalizeSettings({ meterLevel: 'x', quickLayout: { order: ['actions', 'system', 'summary', 'pads', 'battery', 'network', 'storage'], hidden: ['pads'] } });
  assert.equal(old.meterLevel, 'off');
  assert.deepEqual(old.quickLayout.order.slice(0, 4), ['actions', 'meter', 'system', 'summary']);
  assert.deepEqual(old.quickLayout.hidden, ['pads']);
});
test('item sem leitura some, zero de uso aparece e carregando mostra um traço', () => {
  const all = shownItems({ ...defaultMeter, meterLevel: 'all' }), now = new Date(2026, 0, 1, 21, 5);
  assert.deepEqual(meterRows(all, { ram: 40, cpu: 0, performance: { gpu: 0 }, now }).map(r => r.name + ' ' + r.value), ['CPU 0%', 'GPU 0%', 'RAM 40%', 'Hora 21:05']);
  assert.equal(meterRows(['fps'], { fps: { state: 'measuring' }, now })[0].value, '—');
  for (const state of ['off', 'unavailable']) assert.deepEqual(meterRows(['fps'], { fps: { state }, now }), []);
  assert.equal(meterRows(all, { ...demoMeter, now }).length, 12);
});
test('fica no canto da tela do jogo, inclusive numa segunda tela à esquerda, e nunca passa da borda', () => {
  const frame = { rows: meterRows(['fps', 'ram'], { ...demoMeter, now: new Date() }), size: 'large' }, area = { x: -1920, y: 100, width: 1920, height: 1080 };
  const size = meterSize(frame);
  assert.deepEqual(meterBounds({ ...frame, corner: 'top-left' }, area), { ...size, x: -1908, y: 112 });
  assert.deepEqual(meterBounds({ ...frame, corner: 'bottom-right' }, area), { ...size, x: -12 - size.width, y: 1168 - size.height });
  assert.deepEqual(meterBounds({ ...frame, corner: 'bottom-right' }, { x: 0, y: 0, width: 100, height: 30 }), { x: 0, y: 0, width: 100, height: 30 });
});
test('gráfico: um tranco aparece inteiro e o traço não sai da caixa', () => {
  const steady = Array.from({ length: 61 }, (_, i) => i * 1000 / 60);
  const smooth = frameGraph(steady);
  assert.ok(smooth.length === 30 && smooth.every(t => t === 16.7));
  const stutter = frameGraph(steady.filter(t => t < 400 || t > 600));
  assert.ok(stutter.filter(t => t > 200).length >= 6);
  assert.deepEqual([frameGraph([]), frameGraph([5])], [[], []]);
  const points = graphPath([8, 500, 8], 200, 50).slice(1).split('L').map(p => p.split(' ').map(Number));
  assert.ok(points.length === 3 && points.at(-1)[0] === 200 && points.every(([x, y]) => x >= 0 && x <= 200 && y >= 0 && y <= 50));
});

function stage(t, over = {}) {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1e12 });
  const s = { game: { start: 1, dir: 'C:/Jogos/Aurora' }, settings: { ...defaultMeter, meterLevel: 'full' }, hidden: false, access: 'ready', reading: { state: 'off' }, windows: [], log: [], detail: [], ...over };
  s.hud = new Hud({
    settings: () => s.settings, game: () => s.game, hidden: () => s.hidden, access: () => s.access,
    pids: async () => { s.log.push('busca'); return [77]; },
    sensors: { meter: detail => { s.detail.push(detail); return { cpu: 20, ram: 50, performance: { gpu: 60 } }; }, closeMeter: () => s.log.push('sensores soltos') },
    fps: { start: () => { s.reading = { state: 'measuring' }; s.log.push('fps'); }, stop: () => { if (s.reading.state !== 'off') s.log.push('fps parou'); s.reading = { state: 'off' }; }, read: () => s.reading },
    window: (closed, ready) => { const w = { frames: [], shown: [], places: [], closed, ready, contents: {}, send: f => w.frames.push(f), place: a => w.places.push(a), show: on => w.shown.push(on), close: () => { w.gone = true; closed(); } }; s.windows.push(w); return w; },
    area: () => SCREEN,
  });
  s.second = async (n = 1) => { for (let i = 0; i < n; i++) { t.mock.timers.tick(1000); await settle(); } };
  t.after(() => s.hud.close());
  return s;
}
test('desligado ou sem jogo não abre janela, sensor nem contador', async t => {
  const s = stage(t, { settings: defaultMeter });
  s.hud.sync(); await s.second(3);
  s.settings = { ...defaultMeter, meterLevel: 'all' }; s.game = undefined;
  s.hud.sync(); await s.second(3);
  assert.deepEqual([s.windows.length, s.log, s.detail], [0, [], []]);
});
test('abre com o jogo, atualiza uma vez por segundo e fecha tudo com ele', async t => {
  const s = stage(t);
  s.hud.sync(); await settle();
  assert.deepEqual(s.log, ['busca', 'fps']);
  const [w] = s.windows; w.ready();
  assert.equal(w.shown.at(-1), true);
  const before = w.frames.length; await s.second(4);
  assert.equal(w.frames.length, before + 4);
  assert.deepEqual(s.hud.pids, [77]);
  // O que vai para a tela não leva pasta nem processo.
  assert.deepEqual(Object.keys(w.frames.at(-1)).sort(), ['corner', 'rows', 'size']);
  assert.ok(!JSON.stringify(w.frames).includes('Jogos'));
  s.game = undefined; await s.second();
  assert.ok(w.gone); assert.deepEqual(s.log.slice(-2), ['fps parou', 'sensores soltos']);
  const reads = s.detail.length; await s.second(5);
  assert.deepEqual([s.detail.length, s.hud.contents, s.hud.pids], [reads, undefined, []]);
});
test('some com o menu de pausa e volta depois', async t => {
  const s = stage(t); s.hud.sync(); await settle(); s.windows[0].ready();
  s.hidden = true; s.hud.sync(); assert.equal(s.windows[0].shown.at(-1), false);
  s.hidden = false; s.hud.sync(); assert.equal(s.windows[0].shown.at(-1), true);
  assert.equal(s.windows.length, 1);
});
test('sem a permissão os outros itens funcionam; ao ativar, o FPS começa', async t => {
  const s = stage(t, { access: 'off' }); s.hud.sync(); await settle(); s.windows[0].ready();
  assert.ok(!s.log.includes('fps'));
  assert.deepEqual(s.windows[0].frames.at(-1).rows.map(r => r.id), ['cpu', 'gpu', 'ram']);
  s.access = 'ready'; s.hud.accessChanged(); assert.ok(s.log.includes('fps'));
  s.access = 'off'; s.hud.accessChanged(); assert.ok(s.log.includes('fps parou'));
});
test('só liga o que o nível mostra, e contador que falhou espera o próximo jogo', async t => {
  const s = stage(t, { settings: { ...defaultMeter, meterLevel: 'custom', meterItems: ['ram', 'clock'] } });
  s.hud.sync(); await settle(); await s.second(2);
  assert.ok(!s.log.includes('fps') && s.detail.every(d => d === false));
  s.settings = { ...s.settings, meterLevel: 'fps' }; s.hud.sync();
  s.reading = { state: 'unavailable' }; await s.second(12); s.hud.sync();
  assert.equal(s.log.filter(x => x === 'fps').length, 1);
  s.game = { start: 2 }; s.hud.sync(); await settle();
  assert.equal(s.log.filter(x => x === 'fps').length, 2);
});
test('o gráfico junta segundos seguidos, não repete a mesma leitura e tem limite', async t => {
  const s = stage(t); s.hud.sync(); await settle(); s.windows[0].ready();
  const last = () => s.windows[0].frames.at(-1).graph;
  s.reading = { state: 'ready', fps: 60, ms: 16.7, graph: Array(30).fill(16.7) };
  await s.second(3); assert.equal(last().length, 30);
  for (let i = 0; i < 6; i++) { s.reading = { ...s.reading }; await s.second(); }
  assert.equal(last().length, 120);
  s.reading = { state: 'measuring' }; await s.second(); assert.equal(last(), undefined);
});
test('janela que caiu não reabre em laço no mesmo jogo', async t => {
  const s = stage(t); s.hud.sync(); await settle();
  s.windows[0].closed(); s.hud.sync(); s.hud.sync(); assert.equal(s.windows.length, 1);
  s.game = { start: 2 }; s.hud.sync(); assert.equal(s.windows.length, 2);
});
test('a maior janela decide a tela; com duas iguais, fica onde estava', () => {
  const w = (hwnd, x, width) => ({ hwnd, x, y: 0, width, height: 1000 }), areaOf = v => ({ x: v.x < 0 ? -1920 : 0, y: 0 });
  assert.equal(gameWindow([w(1, 0, 200), w(2, -1900, 1900)], areaOf).hwnd, 2);
  assert.equal(gameWindow([w(1, 0, 1900), w(2, -1900, 1900)], areaOf, { x: -1920, y: 0 }).hwnd, 2);
  assert.equal(gameWindow([{ hwnd: 1, width: 0, height: 0 }], areaOf), undefined);
});
test('pedidos da aba: só ajustes do medidor e a permissão', async () => {
  const calls = [], o = { save: async patch => { calls.push(patch); return { meterLevel: patch.meterLevel }; }, hud: { sync: () => calls.push('sync'), accessChanged: () => calls.push('acesso') },
    access: { state: () => ({ state: 'off', ours: false }), enable: async () => ({ state: 'relogin', ours: true }), disable: async () => ({ state: 'ready', ours: true, error: 'x' }) } };
  assert.deepEqual(await meterCommand({ meter: { meterLevel: 'fps' } }, o), { settings: { meterLevel: 'fps' } });
  for (const bad of [{ meter: {} }, { meter: null }, { meter: { sound: false } }, { meter: { meterLevel: 'fps', shutdownOnMenuExit: true } }, { meter: { meterSize: 'x' } }]) assert.ok((await meterCommand(bad, o)).error);
  assert.deepEqual(calls, [{ meterLevel: 'fps' }, 'sync']);
  assert.deepEqual((await meterCommand({ fps: 'state' }, o)).fpsAccess, { state: 'off', ours: false });
  assert.equal(calls.length, 2);
  assert.deepEqual((await meterCommand({ fps: 'enable' }, o)).fpsAccess, { state: 'relogin', ours: true });
  assert.equal((await meterCommand({ fps: 'disable' }, o)).error, 'x');
  assert.deepEqual(await meterCommand({ fps: 'constructor' }, o), {});
  assert.deepEqual(calls.slice(2), ['acesso', 'acesso']);
});
test('painel e medidor dividem os sensores: um não desliga o do outro, e o painel não recebe pasta nem processo', () => {
  let stops = 0;
  const make = () => new QuickPanelService({ game: () => ({ title: 'Aurora', start: 5, pid: 9, dir: 'C:/x', target: 1 }), battery: () => undefined, pads: () => [],
    storage: () => ({ roots: [], captures: '-', saves: '-' }), probe: async () => true, performance: { read: () => ({ gpu: 1 }), stop: () => { stops++; } }, fps: () => ({ state: 'ready', fps: 60, graph: [1] }) });
  const s = make();
  s.open(); s.meter(true); s.close(); assert.equal(stops, 0);
  s.closeMeter(); assert.equal(stops, 1);
  s.meter(true); s.open(); s.closeMeter(); assert.equal(stops, 1);
  const seen = s.snapshot(0);
  assert.deepEqual([seen.game, seen.fps], [{ title: 'Aurora', start: 5 }, { state: 'ready', fps: 60 }]);
  s.close(); assert.equal(stops, 2);
  assert.equal(s.meter(false).performance, undefined); s.closeMeter(); assert.equal(stops, 2);
});
