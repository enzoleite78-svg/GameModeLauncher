// O aviso "A Steam precisa da sua atenção" costuma surgir enquanto o jogo abre. Nada é aberto de verdade:
// o pedido de abrir jogo, o da janela da Steam e os da nuvem são de mentira.
const assert = require('node:assert/strict');

const asked = { launch: [], show: 0, cloud: [], cover: 0, site: 0 };
let launch = async () => {}, conflicting = false;

require('./electron-ui.cjs')(__filename, async ({ js, wait, key, pad, press, before, insertText }) => {
  const web = require('electron').BrowserWindow.getAllWindows()[0].webContents;
  const warn = async () => { web.send('steam:attention', 'Conflito de nuvem'); await wait(250); };
  const has = sel => js(`!!document.querySelector(${JSON.stringify(sel)})`);
  const onTop = () => js("(() => { const d = document.querySelector('dialog.steam-attention'); return !!d && d.contains(document.elementFromPoint(innerWidth / 2, innerHeight / 2)) && d.contains(document.activeElement); })()");
  const click = id => js(`document.querySelector('[data-nav-key="${id}"]').click()`);
  const failed = [], check = async (name, run) => {
    try { await run(); console.log('ok  ' + name); }
    catch (err) { failed.push(name); console.error('FALHOU  ' + name + '\n   ' + err.message); }
  };
  const reset = async () => {
    for (let i = 0; i < 6 && await has('dialog[open]'); i++) { if (await has('.steam-attention')) await click('steam-dismiss'); else await press('Escape'); await wait(300); }
    state({ phase: 'stopped' }); await wait(500); launch = async () => {}; asked.launch.length = 0;
    await js("window.__debug.go('game')"); await wait(700);
    await js("document.querySelector('[data-nav-key=game-play]').focus()");
  };
  const starting = async () => { await pad(0); await wait(200); assert.ok(await has('.launch-overlay'), 'a tela Iniciando… abriu'); assert.equal(asked.launch.length, 1); state({ phase: 'launching' }); };
  const game = before.games.filter(g => g.installed && g.source === 'steam').sort((a, b) => b.lastPlayed - a.lastPlayed)[0];
  const state = s => web.send('game:state', { appId: game.appId, ...s });
  const mouse = async id => { const p = await js(`(() => { const r = document.querySelector('[data-nav-key="${id}"]').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`); for (const type of ['mouseDown', 'mouseUp']) web.sendInputEvent({ type, ...p, button: 'left', clickCount: 1 }); await wait(80); };
  const onPage = async () => { assert.ok(await has('.game-page'), 'continua na página do jogo'); assert.equal(await key(), 'game-play'); assert.equal(asked.launch.length, 1, 'não abriu o jogo de novo'); };

  for (const [name, leave] of [['B', () => pad(1)], ['Esc', () => press('Escape')], ['Fechar aviso', async () => { await pad(14); assert.equal(await key(), 'steam-dismiss'); await pad(0); }], ['Mostrar a Steam', () => pad(0)]])
    await check('Iniciando… com o aviso, saída por ' + name, async () => {
      await reset(); await starting(); const shown = asked.show;
      await warn(); assert.ok(await onTop(), 'o aviso fica na frente e com o foco'); assert.equal(await key(), 'steam-show'); assert.ok(!await has('.launch-overlay'));
      await leave(); await wait(250); assert.ok(!await has('.steam-attention')); await onPage(); assert.equal(asked.show, shown + (name === 'Mostrar a Steam' ? 1 : 0));
    });
  await check('a abertura falha com o aviso na tela', async () => {
    let fail; launch = () => new Promise((_, no) => { fail = no; });
    await reset(); launch = () => new Promise((_, no) => { fail = no; });
    await starting(); await warn(); fail(new Error('falhou')); state({ phase: 'stopped' }); await wait(300);
    assert.ok(await onTop(), 'o aviso continua com o foco'); await pad(1); await wait(250); await onPage();
  });
  await check('o jogo abre: o aviso some e o aperto que vinha não cai no que está embaixo', async () => {
    await reset(); await starting(); await warn(); state({ phase: 'running' }); await wait(60);
    assert.ok(!await has('.steam-attention'), 'o aviso não vale mais'); await pad(0); await pad(1); await mouse('game-play'); await onPage();
    await wait(600); await pad(0); await wait(150); assert.equal(asked.launch.length, 2, 'depois disso os botões voltam a valer');
    state({ phase: 'stopped' });
  });
  await check('o clique do mouse volta a valer: logo, se a pessoa fechou; depois da espera, se o aviso sumiu sozinho', async () => {
    await reset(); await warn(); await mouse('steam-dismiss'); assert.ok(!await has('.steam-attention')); await mouse('game-play'); assert.equal(asked.launch.length, 1);
    await reset(); await starting(); await warn(); state({ phase: 'running' }); await wait(600); await mouse('game-play'); assert.equal(asked.launch.length, 2); state({ phase: 'stopped' });
  });
  await check('o jogo anterior volta a ser acompanhado: o aviso do que estava abrindo fica', async () => {
    await reset(); await starting(); await warn(); state({ phase: 'stopped' }); state({ appId: game.appId + 1, phase: 'running' }); await wait(200); assert.ok(await onTop());
    state({ appId: game.appId + 1, phase: 'stopped' }); state({ phase: 'running' }); await wait(200); assert.ok(!await has('.steam-attention')); state({ phase: 'stopped' });
  });
  await check('jogo de outra loja abrindo não tira o aviso da Steam', async () => {
    await reset(); await warn(); state({ appId: 0, gameId: 'epic:teste', phase: 'running' }); await wait(150); assert.ok(await onTop());
    state({ appId: 0, gameId: 'epic:teste', phase: 'stopped' });
  });
  await check('acesso rápido embaixo: B fecha só o aviso, mesmo depois de a tela mudar por baixo', async () => {
    await reset(); await js("window.__debug.go('quick-panel')"); await wait(500); const was = await key();
    await warn(); state({ phase: 'launching' }); web.send('retro:saveError'); await wait(300);
    assert.ok(await onTop()); await pad(1); await wait(400);
    assert.ok(!await has('.steam-attention')); assert.ok(await has('.quick-drawer[open]'), 'o acesso rápido continua aberto'); assert.equal(await key(), was);
  });
  await check('teclado da tela embaixo: não escreve, não apaga e não fecha', async () => {
    await reset(); await js("window.__debug.go('library')"); await wait(500);
    await js("{ const i = document.querySelector('.search input'); i.focus(); i.click(); }"); await wait(300); assert.ok(await has('dialog[open] .wide-keys'));
    await press('a'); const text = await js("document.querySelector('.search input').value"); assert.equal(text, 'a');
    await warn(); assert.ok(await onTop()); await press('b'); await pad(2); await pad(3);
    assert.equal(await js("document.querySelector('.search input').value"), 'a', 'o texto fica igual'); assert.ok(await onTop());
    await pad(1); await wait(300); assert.ok(!await has('.steam-attention')); assert.ok(await has('dialog[open] .wide-keys'), 'o teclado continua aberto');
    await pad(1); await wait(300); await js("(() => { const i = document.querySelector('.search input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ''); i.dispatchEvent(new Event('input', { bubbles: true })); })()");
  });
  await check('escolha de save (nuvem) antes e depois do aviso: não responde, não fecha e o foco volta', async () => {
    for (const first of [true, false]) {
      await reset(); asked.cloud.length = 0; const conflict = async () => { conflicting = true; web.send('cloud:conflict', { id: game.id, key: 'k' }); await wait(500); conflicting = false; };
      if (first) { await conflict(); assert.equal(await key(), 'cloud-choose-cancel'); await warn(); } else { await warn(); await conflict(); }
      assert.ok(await onTop(), 'o aviso fica na frente'); await wait(600); assert.ok(await onTop(), 'sem disputa de foco');
      await pad(3); await pad(2); await pad(1); await wait(300);
      assert.ok(!await has('.steam-attention')); assert.ok(await has('.cloud-sides'), 'a escolha continua aberta'); assert.equal(await key(), 'cloud-choose-cancel'); assert.deepEqual(asked.cloud, []);
      await pad(1); await wait(400); assert.ok(!await has('.cloud-sides')); assert.equal(await key(), 'game-play', 'o foco volta para o jogo, não some'); assert.equal(asked.launch.length, 0);
    }
  });
  await check('aba Detalhes: o site sai da frente do aviso e B não sai da aba', async () => {
    await reset(); await js("window.__debug.settings({ detailsURL: 'https://exemplo.invalid/' })"); await js("window.__debug.go('details')"); await wait(600);
    const hidden = asked.cover; await warn(); assert.ok(asked.cover > hidden, 'o site foi escondido'); assert.ok(await onTop());
    const site = asked.site; await pad(1); await wait(300); assert.ok(!await has('.steam-attention')); assert.ok(await has('.screen.details'), 'continua em Detalhes'); assert.ok(asked.site > site, 'o site volta');
  });
  assert.deepEqual(failed, []);
}, () => {
  const { ipcMain } = require('electron'), real = ipcMain.handle.bind(ipcMain);
  const slot = { key: 'k', label: 'Save', owner: 'launcher', status: 'conflict', detail: 'Os dois mudaram.', busy: false, at: 0, name: 'Jogo', local: { files: 1, bytes: 10, at: 1 }, cloud: { files: 1, bytes: 10, at: 2, device: 'Outro PC' } };
  const fake = {
    'game:launch': (_, id) => { asked.launch.push(id); return launch(); },
    'steam:showAttention': () => { asked.show++; return true; },
    'cloud:sync': (_, ...a) => { asked.cloud.push(a); throw new Error('não era para responder'); }, 'cloud:skip': (_, ...a) => { asked.cloud.push(a); },
    'details:show': () => { asked.site++; return true; }, 'details:hide': () => { asked.cover++; },
  };
  ipcMain.handle = (channel, run) => real(channel, channel === 'cloud:view' ? async (...a) => conflicting ? { ...await run(...a), slots: [slot] } : run(...a) : fake[channel] ? async (...a) => fake[channel](...a) : run);
});
