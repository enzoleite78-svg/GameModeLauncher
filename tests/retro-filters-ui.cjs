// Barra de cima do Retrô com muitos consoles: para a direita e para a esquerda, o foco passa por todos os filtros e botões, na ordem,
// e o escolhido fica sempre inteiro à vista. Vale para o controle, as setas e o mouse, em qualquer tela e tamanho de letra.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
process.env.RETRO_STABLE_MS ??= '50';
const consoles = { nes: '.nes', snes: '.sfc', n64: '.z64', gc: '.gcm', wii: '.wbfs', gb: '.gb', gbc: '.gbc', gba: '.gba', nds: '.nds', n3ds: '.3ds', ps1: '.chd', ps2: '.iso', psp: '.cso', xbox: '.xiso', sms: '.sms', md: '.md', saturn: '.chd', dc: '.gdi', pce: '.pce' };
require('./electron-ui.cjs')(__filename, async ({ js, wait, click, key, pad, capture }) => {
  const until = async (code, what) => { for (let i = 0; i < 100; i++) { if (await js(code)) return; await wait(100); } assert.fail('esperando: ' + what); };
  const total = Object.keys(consoles).length;
  await until(`window.api.retroState().then(s => s.data.games.length === ${total})`, 'leitura das ROMs');
  // Um jogo no Google Drive faz aparecer o botão "Mostrar". Nada de rede: só a lista que a tela recebe.
  const { ipcMain, BrowserWindow } = require('electron'), win = BrowserWindow.getAllWindows()[0];
  const view = await js('window.api.driveRoms()');
  ipcMain.removeHandler('driveRoms:view');
  ipcMain.handle('driveRoms:view', () => ({ ...view, version: 99, roms: [{ id: 'a'.repeat(16), title: 'Jogo do Drive', tags: [], system: 'vita', options: ['vita'], size: 5e6, files: 1, status: 'new', folders: [], cover: '' }] }));
  win.webContents.send('driveRoms:changed');
  await js("window.__debug.go('retro')");
  await until("!!document.querySelector('[data-nav-key=rp-show]') && document.activeElement?.dataset.navKey?.startsWith('rp-')", 'Retrô com o botão Mostrar');
  const debug = win.webContents.debugger, problems = [];
  const all = () => js("[...document.querySelectorAll('.rp-bar [data-nav]')].map(b => b.dataset.navKey)");
  // Inteiro na tela, dentro da fila e sem nada por cima.
  const seen = () => js(`(async () => {
    const e = document.activeElement; let last = -1;
    for (let i = 0; i < 40; i++) { const x = e.getBoundingClientRect().left; if (x === last) break; last = x; await new Promise(r => setTimeout(r, 60)); }
    const b = e.getBoundingClientRect(), s = e.closest('.rp-strip')?.getBoundingClientRect(), bad = [];
    if (b.left < 0 || b.right > innerWidth || b.top < 0 || b.bottom > innerHeight) bad.push('fora da tela');
    if (s && (b.left < s.left - 1 || b.right > s.right + 1)) bad.push('cortado pela fila');
    for (const x of [b.left + 6, b.right - 6]) if (!e.contains(document.elementFromPoint(x, b.top + b.height / 2))) bad.push('coberto');
    return bad.join(', ');
  })()`);
  const walk = async (where, order, step) => {
    await js(`document.querySelector('[data-nav-key="${order[0]}"]').focus()`);
    for (const [name, code, list] of [['direita', 'right', order.slice(1)], ['esquerda', 'left', order.slice(0, -1).reverse()]]) for (const want of list) {
      await step(code);
      const at = await key(), bad = at === want ? await seen() : '';
      if (bad) problems.push(`${where}: ${want} ${bad}`);
      if (at !== want) { problems.push(`${where}: para a ${name}, esperava ${want} e foi para ${at}`); return; }
    }
  };
  const arrows = async d => { await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '${d === 'right' ? 'ArrowRight' : 'ArrowLeft'}' }))`); await wait(20); };
  const stick = d => pad(d === 'right' ? 15 : 14);
  for (const [width, height, textScale] of [[1280, 720, 100], [1280, 720, 130], [1920, 1080, 100], [1920, 1080, 130], [3840, 2160, 100], [1080, 1920, 130]]) {
    await debug.sendCommand('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    for (const [retroLayout, menuPlace] of [['classic', 'top'], ['vitrine', 'top'], ['vitrine', 'side']]) {
      await js(`window.__debug.settings(${JSON.stringify({ textScale, retroLayout, menuPlace })})`); await wait(500);
      const order = await all(), where = `${width}x${height} ${textScale}% ${retroLayout} ${menuPlace}`;
      assert.ok(order.length >= total + 5 && order.indexOf('rp-view') > total && order.includes('rp-drive'), where + ': ' + order);
      await walk(where, order, width === 1920 ? stick : arrows);
      const mid = order[Math.floor(total / 2)];
      await js(`document.querySelector('[data-nav-key="${order[0]}"]').focus()`);
      for (let i = 0; i < Math.floor(total / 2); i++) await arrows('right');
      await wait(500); await capture(`retro-fila-${width}-${textScale}-${retroLayout}-${menuPlace}`);
      if (await key() !== mid) problems.push(where + ': meio da fila');
    }
  }
  console.log(problems.join('\n'));
  assert.deepEqual(problems, []);

  await debug.sendCommand('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await js("window.__debug.settings({ textScale: 100, retroLayout: 'classic', menuPlace: 'top' })"); await wait(500);
  // Segurar a direita, com vários passos antes de a rolagem terminar, também não pula ninguém.
  const order = await all();
  await js(`document.querySelector('[data-nav-key="${order[0]}"]').focus()`);
  const quick = await js(`(async () => { const keys = []; for (let i = 1; i < ${order.length}; i++) { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' })); keys.push(document.activeElement.dataset.navKey); await new Promise(r => setTimeout(r, 30)); } return keys; })()`);
  assert.deepEqual(quick, order.slice(1), 'passo rápido');
  // Descer para os jogos e voltar cai na barra; chegar em "Grade" por baixo não muda a ordem.
  await click('rp-view'); await wait(200); await click('rp-view'); await wait(200);
  await js(`document.querySelector('[data-nav-key="${order[2]}"]').focus(); document.querySelector('[data-nav-key=rp-view]').focus()`);
  await arrows('left'); assert.equal(await key(), order[order.indexOf('rp-view') - 1], 'à esquerda de Grade está o último filtro');
  // A roda do mouse anda pela fila, e o clique escolhe o console.
  await js("document.querySelector('.rp-filters').scrollLeft = 0"); await wait(100);
  await js("document.querySelector('.rp-filters').dispatchEvent(new WheelEvent('wheel', { deltaY: 600, bubbles: true, cancelable: true }))"); await wait(500);
  assert.ok(await js("document.querySelector('.rp-filters').scrollLeft > 200"), 'a roda do mouse move a fila');
  await click('rp-filter-dc'); await until("document.querySelector('.rp-filters [aria-current]').dataset.navKey === 'rp-filter-dc'", 'clique escolhe');
  // A regra vale para qualquer lista que rola com botões ao lado: só se sai dela depois do último item, e entra-se pelo que está à vista.
  for (const across of [false, true]) {
    await js(`{ const layer = document.createElement('div'); layer.id = 'lista'; layer.dataset.navLayer = ''; layer.style.cssText = 'position:fixed;inset:0;z-index:99;background:#222;display:flex;gap:4px;flex-direction:${across ? 'row' : 'column'};align-items:flex-start';
      const list = document.createElement('div'); list.style.cssText = 'box-sizing:border-box;display:flex;gap:4px;padding:4px;overflow:auto;flex:none;flex-direction:${across ? 'row;width:312px' : 'column;height:130px'}';
      const button = (key, where) => { const b = document.createElement('button'); b.dataset.nav = ''; b.dataset.navKey = key; b.textContent = key; b.style.cssText = 'flex:none;width:100px;height:40px'; where.append(b); };
      for (let i = 0; i < 12; i++) button('item-' + i, list); layer.append(list); button('ao-lado', layer); document.body.append(layer); document.querySelector('[data-nav-key=item-0]').focus(); }`);
    const [go, back] = across ? ['ArrowRight', 'ArrowLeft'] : ['ArrowDown', 'ArrowUp'], step = async k => { await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}' }))`); await wait(350); return key(); };
    const walked = []; for (let i = 0; i < 12; i++) walked.push(await step(go));
    assert.deepEqual(walked, [...Array.from({ length: 11 }, (_, i) => 'item-' + (i + 1)), 'ao-lado'], 'ida ' + go);
    assert.equal(await step(back), 'item-11', 'volta ' + back);
    await js("document.querySelector('[data-nav-key=item-0]').focus(); document.querySelector('#lista > div').scrollTo(0, 0); document.querySelector('[data-nav-key=ao-lado]').focus()"); await wait(200);
    assert.equal(await step(back), 'item-2', 'entra pelo que está à vista');
    await js("document.getElementById('lista').remove()");
  }
  await debug.sendCommand('Emulation.clearDeviceMetricsOverride');
  console.log('Barra do Retrô OK');
}, dir => {
  const systems = {};
  for (const [id, ext] of Object.entries(consoles)) {
    const root = path.join(dir, id); fs.mkdirSync(root);
    fs.writeFileSync(path.join(root, 'Jogo ' + id + ext), 'rom ' + id);
    systems[id] = { dirs: [root], recursive: true, emulator: null, alt: null };
  }
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ version: 1, library: null, migrated: true, onboardingDone: true,
    userData: { favorites: [], progress: {} }, retro: { emulators: [], games: [], play: {}, systems } }));
});
