// Robô das franquias na tela, pelo controle: aviso com Ver e Desfazer, interruptor, sugestões e os jogos que não estão neste PC.
// A Steam e os jogos são inventados (FRANCHISES_FIXTURE), num perfil temporário.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
let at;
const GAMES = [[900001, 'Vale Azul', 'Vale', 'Casa A', 100], [900002, 'Vale Azul 2', 'Vale', 'Casa A', 200], [900004, 'Rio Bravo', 'Rio', 'Casa B', 100], [900005, 'Rio Bravo 2', 'Rio', 'Casa B', 200], [900006, 'Farol', null, 'Casa C', 100], [900007, 'Farol 2', null, 'Casa C', 200], [900003, 'Vale Azul 3', 'Vale', 'Casa A', 300]];
const put = n => fs.writeFileSync(at('fixture/jogos.json'), JSON.stringify(GAMES.slice(0, n).map(([id, name]) => ({ id: 'steam:' + id, name }))));
require('./electron-ui.cjs')(__filename, async ({ js, key, catalog, click, press, pad, capture, wait }) => {
  const until = async (code, what) => { for (let i = 0; i < 120; i++) { if (await js(code)) return; await wait(100); } await capture('franquias-falha'); assert.fail('não aconteceu: ' + what + ' · foco em ' + await key()); };
  const has = k => `!!document.querySelector('[data-nav-key="${k}"]')`, on = k => `document.activeElement.dataset.navKey === '${k}'`, text = s => js(`document.querySelector(${JSON.stringify(s)})?.innerText ?? ''`), look = patch => js(`window.__debug.settings(${JSON.stringify(patch)})`);
  const series = async () => Object.fromEntries((await catalog()).organization.franchises.map(f => [f.name, f.gameIds.map(id => Number(id.slice(-1)))]));
  const cut = when => js(`(() => { const layers = document.querySelectorAll('[data-nav-layer]'), root = layers[layers.length - 1] ?? document.querySelector('.app'); return [...root.querySelectorAll('[data-nav]')].filter(e => e.getClientRects().length && !e.closest('.grid, .home, .hero') && (e.closest('dialog, .series-notice, .lib-head')) && (e.scrollWidth > e.clientWidth + 2 || e.scrollHeight > e.clientHeight + 4 || e.getBoundingClientRect().right > innerWidth + 1)).map(e => e.dataset.navKey); })()`).then(list => assert.deepEqual(list, [], when + ': cortado'));
  const shots = async name => {
    for (const [theme, scale] of [['dark', 100], ['dark', 130], ['light', 100], ['light', 130]]) { await look({ pcTheme: theme, textScale: scale }); await wait(400); await cut(name + ' ' + theme + scale); await capture(`franquias-${name}-${theme === 'dark' ? 'escuro' : 'claro'}-${scale}`); }
    await look({ pcTheme: 'dark', textScale: 100 }); await wait(250);
  };
  const again = () => js('window.api.ownedGames(false).then(() => 0)');

  // O aviso aparece sozinho. Start chega nele, e "Ver" abre as franquias, porque foram duas.
  await until(has('series-notice'), 'aviso'); assert.equal(await text('.series-notice span'), 'Criei 2 franquias com 4 jogos.'); assert.deepEqual(await series(), { Rio: [4, 5], Vale: [1, 2] });
  await shots('aviso'); await press('Tab'); await until(on('series-notice'), 'Start no aviso'); await press('Right'); assert.equal(await key(), 'series-undo'); await press('Left');
  await pad(0); await until(has('set-autoFranchises') + ' && ' + on('series-0'), 'lista das franquias'); await until(has('series-tip-0'), 'sugestão');
  assert.match(await text('.membership'), /Rio[^]*2 ›[^]*Vale[^]*2 ›/); assert.match(await text('.series-robot'), /Organizar sozinho[^]*Criei 2 franquias[^]*Desfazer[^]*Criar Farol[^]*Farol, Farol 2/); await shots('lista');

  // Pelo direcional se chega a tudo.
  const seen = [await key()]; for (let i = 0; i < 8 && !seen.includes('series-new') && !seen.includes('cancel'); i++) { await press('Down'); seen.push(await key()); }
  for (const k of ['series-1', 'set-autoFranchises', 'series-robot-undo', 'series-tip-0']) assert.ok(seen.includes(k), k + ' · ' + seen);

  // Sugestão: abre, mostra os jogos e cria.
  await click('series-tip-0'); await until(on('tip-yes'), 'pergunta'); assert.match(await text('dialog[open]'), /não tem certeza[^]*Farol[^]*Farol 2/); await shots('sugestao');
  await press('Escape'); await until(has('series-tip-0'), 'voltou'); await click('series-tip-0'); await pad(0); await until(`!${has('series-tip-0')} && ${has('series-2')}`, 'criada'); assert.deepEqual((await series()).Farol, [6, 7]); assert.notEqual(await js('document.activeElement === document.body'), true, 'foco');

  // A página da franquia mostra o que não está neste PC, e o editor também.
  const i = (await catalog()).organization.franchises.findIndex(f => f.name === 'Vale'); await click('series-' + i); await until(has('lib-steam:900001'), 'página'); assert.match(await text('.lib-head'), /Vale[^]*2 jogos[^]*0 instalados/);
  await shots('pagina'); await click('series-edit'); await until("document.querySelectorAll('.series-order > div').length === 2", 'jogos no editor');

  // Com o editor aberto entra um jogo novo: salvar o nome não pode tirá-lo.
  put(7); await again(); await until("window.api.getCatalog().then(c => c.organization.franchises.some(f => f.gameIds.includes('steam:900003')))", 'jogo novo'); await wait(400);
  await click('save'); await wait(300); assert.deepEqual((await series()).Vale, [1, 2, 3]); await until(has('series-undo'), 'segundo aviso'); assert.equal(await text('.series-notice span'), 'Coloquei 1 jogo novo em Vale.');
  await click('series-undo'); await until("window.api.getCatalog().then(c => !c.organization.franchises.some(f => f.gameIds.includes('steam:900003')))", 'desfeito'); assert.deepEqual((await series()).Vale, [1, 2]); assert.equal(await js(has('series-notice')), false); await until("[...document.querySelectorAll('.toast')].some(e => e.textContent.startsWith('Desfeito.'))", 'resposta do desfazer');

  // Desligar vale na hora, e fica gravado. Apagada, a franquia não volta.
  await click('folder-back'); await until(has('series-menu'), 'Biblioteca'); await click('series-menu'); await click('set-autoFranchises'); await until("document.querySelector('[data-nav-key=set-autoFranchises]').getAttribute('aria-checked') === 'false'", 'desligado'); assert.equal((await catalog()).settings.autoFranchises, false);
  await click('series-' + (await catalog()).organization.franchises.findIndex(f => f.name === 'Rio')); await click('series-edit'); await click('delete'); await click('confirm-delete'); await until(has('series-menu'), 'de volta'); assert.equal((await series()).Rio, undefined);
  fs.rmSync(at('franquias.json')); await click('series-menu'); await click('set-autoFranchises'); await again(); await wait(4000); assert.equal((await series()).Rio, undefined); assert.deepEqual((await series()).Vale, [1, 2]);
  await assert.rejects(js("window.api.undoFranchises('x')"), /desfeito/); await assert.rejects(js("window.api.answerFranchise('x', true)"), /não vale mais/);
  // Com 0, 3 ou 24 franquias (e coleções), em telas pequenas e com letra grande, só a lista rola: título e botões ficam inteiros.
  const dbg = require('electron').BrowserWindow.getAllWindows()[0].webContents.debugger, uuid = i => String(i).padStart(8, '0') + '-0000-4000-8000-000000000000';
  const whole = async where => assert.deepEqual(await js(`(() => { const d = document.querySelector('dialog[open]'), box = d.getBoundingClientRect(), list = d.querySelector('.list-body').getBoundingClientRect(), foot = d.querySelector('footer').getBoundingClientRect(), bad = [];
    for (const e of [d.querySelector('h2'), ...d.querySelectorAll('footer button')]) { const r = e.getBoundingClientRect(); if (r.top < box.top || r.bottom > box.bottom - 8 || r.left < box.left || r.right > box.right) bad.push(e.innerText); }
    if (list.bottom > foot.top) bad.push('lista sobre os botões'); if (d.scrollHeight > d.clientHeight + 1) bad.push('janela rola'); if (box.top < 0 || box.bottom > innerHeight) bad.push('fora da tela');
    const f = document.activeElement.getBoundingClientRect(); if (document.activeElement.closest('.list-body') && (f.top < list.top - 1 || f.bottom > list.bottom + 1)) bad.push('foco cortado'); return bad; })()`), [], where);
  const walk = async (dir, stop) => { for (let i = 0; i < 45 && !stop(await key()); i++) await press(dir); await wait(250); return key(); };
  // No claro, com duas sugestões do robô; no escuro, sem nenhuma.
  const { ipcMain } = require('electron'); let tips = []; ipcMain.removeHandler('franchises:state'); ipcMain.handle('franchises:state', () => ({ suggestions: tips, last: null }));
  for (const count of [0, 3, 24]) {
    const now = (await catalog()).organization, next = { ...now, franchises: Array.from({ length: count }, (_, i) => ({ id: 'series:' + uuid(i), name: 'Franquia ' + (i + 1), gameIds: ['steam:900001'] })) };
    await js(`window.api.saveOrganization(${JSON.stringify(next)}, ${JSON.stringify(now)})`);
    await js(`window.api.saveCollections(${JSON.stringify({ folders: Array.from({ length: count }, (_, i) => ({ id: 'folder:' + uuid(i), name: 'Coleção ' + (i + 1), color: '#167d87', opacity: 100, gameIds: [] })), pinned: [] })})`);
    await js('location.reload()'); await wait(2500); await until("!!window.__debug && !!document.querySelector('.app')", 'recarregado');
    for (const [width, height] of [[1280, 720], [1280, 800]]) for (const textScale of [100, 130]) for (const pcTheme of ['dark', 'light']) {
      await dbg.sendCommand('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }); await look({ textScale, pcTheme });
      const where = [count, width + 'x' + height, textScale, pcTheme].join('-'); tips = pcTheme === 'light' ? [1, 2].map(n => ({ id: 'tip' + n, name: 'Farol ' + n, gameIds: ['steam:900006', 'steam:900001'] })) : [];
      await js("window.__debug.go('library')"); await until(has('series-menu'), 'Biblioteca ' + where); await click('series-menu'); await until(has('set-autoFranchises') + (tips.length ? ' && ' + has('series-tip-1') : ''), 'janela ' + where); await wait(200); await whole('abre ' + where);
      const first = await key(); assert.equal(first, count ? 'series-0' : 'series-new'); await capture('franquias-lista-' + where);
      if (count) { assert.ok(['series-new', 'cancel'].includes(await walk('Down', k => k === 'series-new' || k === 'cancel')), 'descer até os botões ' + where); await whole('botões ' + where); await capture('franquias-botoes-' + where); }
      assert.equal(await walk('Up', k => k === (count ? 'series-0' : 'set-autoFranchises')), count ? 'series-0' : 'set-autoFranchises', 'voltar à lista ' + where); await whole('volta ' + where);
      await press('Escape'); await wait(200); await js("window.__debug.go('game')"); await until(has('game-folders'), 'jogo ' + where); await click('game-folders'); await until(has('member-done'), 'coleções ' + where); await wait(200); await whole('coleções ' + where); await capture('colecoes-lista-' + where);
      if (count) { assert.ok(['member-new', 'member-done'].includes(await walk('Down', k => k === 'member-new' || k === 'member-done')), 'coleções até os botões ' + where); await whole('coleções botões ' + where); assert.equal(await walk('Up', k => k === 'member-0'), 'member-0'); }
      await press('Escape'); await wait(200);
    }
  }
  await dbg.sendCommand('Emulation.clearDeviceMetricsOverride');
  console.log('Franquias OK');
}, dir => {
  at = p => path.join(dir, ...p.split('/')); fs.mkdirSync(at('fixture/steam/appcache'), { recursive: true }); process.env.FRANCHISES_FIXTURE = at('fixture'); put(6);
  fs.writeFileSync(at('fixture/steam/appcache/appinfo.vdf'), require('./franchises-kit.cjs').appinfo(GAMES));
  fs.writeFileSync(at('catalog.json'), JSON.stringify({ version: 1, library: null, migrated: true, onboardingDone: true, userData: { favorites: [], progress: {} } }));
});
