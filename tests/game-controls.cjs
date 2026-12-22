const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');
function load(entry) {
  const mod = {};
  new Function('module', 'require', buildSync({ entryPoints: ['src/' + entry + '.ts'], bundle: true,
    platform: 'node', write: false }).outputFiles[0].text)(mod, require);
  return mod.exports;
}
const { defaultControllers: base, validControllers, sessionControls } = load('shared/controllers');

test('Catálogo reabre o ajuste salvo e preserva a última versão válida após conflito', async t => {
  const fs = require('node:fs/promises');
  const dir = await fs.mkdtemp(require('node:path').join(require('node:os').tmpdir(), 'game-controls-'));
  t.after(() => fs.rm(dir, { recursive:true, force:true }));
  const { CatalogStore } = load('main/catalog');
  const catalog = new CatalogStore(dir);
  await catalog.load();
  const config = {...base, games:{'steam:42':{pause:'rb', mouseOnPause:true}}};
  await catalog.saveControllers(config);
  await assert.rejects(catalog.saveControllers({...config, games:{'steam:42':{pause:'rb', quick:'rb'}}}));
  let reopened = new CatalogStore(dir);
  await reopened.load();
  assert.deepEqual(reopened.controllers, config);
  // Mudar o perfil global para o gesto que o jogo usa não é recusado.
  const global = {...config, shortcuts:{pause:'tap',quick:'rb',mouse:'stick'}};
  await catalog.saveControllers(global);
  reopened = new CatalogStore(dir);
  await reopened.load();
  assert.deepEqual(reopened.controllers, global);
});

test('Entrada nativa volta ao gesto global assim que a sessão termina', () => {
  const { NativeInput } = load('main/native/input');
  let session = 0;
  const config = {...base, games:{'steam:42':{pause:'rb', quick:'tap'}}};
  const actions = [];
  const pad = { player:0, x:0, y:0, buttons:0, guide:false };
  const input = new NativeInput(() => [pad], () => false, () => false,
    () => actions.push('pause'), () => {}, undefined, undefined, () => actions.push('quick'),
    () => sessionControls(config,session).config);
  for (const id of [0,42,0]) {
    session = id;
    pad.guide = true;
    input.tick(100);
    pad.guide = false;
    input.tick(200);
  }
  assert.deepEqual(actions,['pause','quick','pause']);
});

test('Perfis antigos e partidas encerradas herdam os controles globais', () => {
  assert.ok(validControllers(base));
  assert.equal(sessionControls(base, 42).config, base);
  for (const [session, id] of [[42, 'steam:42'], ['epic:abc','epic:abc'], ['gog:8','gog:8'],
    ['retro:rabcdef123456','rabcdef123456']]) {
    const config = { ...base, games: { [id]: { pause:'stick', quick:'x', haptics:false, mouseOnPause:true } } };
    assert.ok(validControllers(config));
    const active = sessionControls(config, session);
    assert.deepEqual(active.config.shortcuts, {pause:'stick', quick:'x', mouse:'tap'});
    assert.equal(active.haptics, false);
    assert.equal(active.mouseOnPause, true);
    assert.equal(sessionControls(config, 0).config, config);
    assert.equal(sessionControls(config, 0).haptics, undefined);
    assert.equal(sessionControls(config, 0).mouseOnPause, false);
  }
});

test('Gesto igual ao global herdado vira troca, e mudar o perfil global nunca é recusado', () => {
  for (const [game, expected] of [[{quick:'tap'}, {pause:'y', quick:'tap', mouse:'stick'}], [{pause:'y'}, {pause:'y', quick:'tap', mouse:'stick'}],
    [{pause:'stick'}, {pause:'stick', quick:'y', mouse:'tap'}]]) {
    const config = {...base, games:{'steam:42':game}};
    assert.ok(validControllers(config), JSON.stringify(game));
    assert.deepEqual(sessionControls(config, 42).config.shortcuts, expected);
  }
  const later = {...base, shortcuts:{pause:'x', quick:'y', mouse:'tap'}, games:{'steam:42':{quick:'x'}}};
  assert.ok(validControllers(later));
  assert.deepEqual(sessionControls(later, 42).config.shortcuts, {pause:'y', quick:'x', mouse:'tap'});
});

test('Catálogo recusa IDs, campos, gestos duplicados e mais de 2.000 jogos', () => {
  for (const value of [{pause:'x',quick:'x'}, {pause:'xyz'},
    {haptics:0}, {mouseOnPause:'sim'}, {unknown:true}, null]) {
    assert.equal(validControllers({...base,games:{'steam:42':value}}), false);
  }
  assert.equal(validControllers({...base, games:{'steam:0':{}}}), false);
  assert.equal(validControllers({...base, other:{}}), false);
  const games = Object.fromEntries(Array.from({length:2000}, (_,i)=>['gog:'+(i+1),{haptics:true}]));
  assert.ok(validControllers({...base,games}));
  assert.equal(validControllers({...base,games:{...games,'steam:42':{}}}), false);
});
