// Tamanho das caixas do Retrô: três tamanhos de verdade, sem nada por cima de nada, na fileira e na grade.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
process.env.RETRO_STABLE_MS ??= '50';
require('./electron-ui.cjs')(__filename, async ({ js, wait, click, capture, catalog }) => {
  const until = async (code, what) => { for (let i = 0; i < 60; i++) { if (await js(code)) return; await wait(100); } assert.fail('esperando: ' + what); };
  await until("window.api.retroState().then(s => s.data.games.length === 30)", 'ROMs');
  await js("window.__debug.go('retro')"); await until("!!document.querySelector('.rp-item[aria-current]')", 'seletor');
  const first = await js("window.api.retroState().then(s => s.data.games.find(g => g.title.startsWith('Jogo 01')).id)");
  await js(`window.api.retroGameMeta('${first}', 'desc', ${JSON.stringify('Uma descrição comprida como as que o launcher busca sozinho. '.repeat(8))})`); await wait(300);
  const problems = [];
  for (const layout of ['classic', 'vitrine']) {
    const tall = [], cols = [];
    for (const size of ['small', 'medium', 'large']) {
      await js(`window.__debug.settings({ retroBox: '${size}', retroLayout: '${layout}', retroTheme: 'light' })`); await wait(700);
      await js("document.querySelector('.rp-item[aria-current]').focus()"); await wait(650);
      const m = await js(`(() => {
        const r = s => { const b = document.querySelector(s)?.getBoundingClientRect(); return b && b.height ? { t: Math.round(b.top), b: Math.round(b.bottom) } : null; };
        return { box: r('.rp-item[aria-current] .is-front'), title: r('.rp-info h1'), facts: r('.rp-facts'), desc: r('.rp-desc'), bar: r('.rp-bar'), hints: r('.app > .hints'), top: r('.topbar .mode-switch') ?? r('.topbar') };
      })()`);
      assert.equal(!!m.desc, layout === 'classic', 'descrição na tela');
      console.log(layout, size, JSON.stringify(m));
      tall.push(m.box.b - m.box.t);
      for (const k of ['title', 'facts', 'desc', 'bar']) if (m[k] && m[k].b > m.box.t) problems.push(`${layout} ${size}: ${k} encosta na caixa (${m[k].b} > ${m.box.t})`);
      if (m.title.t < (m.top?.b ?? 0)) problems.push(`${layout} ${size}: título sob o topo (${m.title.t} < ${m.top.b})`);
      await capture(`caixa-${layout}-${size}`);
      // Com logo no lugar do título, que é mais alta.
      const logo = await js(`(() => {
        const h = document.querySelector('.rp-info h1'), old = [...h.childNodes], i = new Image(); i.width = 400; i.height = 300;
        i.src = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"/>'; h.replaceChildren(i);
        const last = document.querySelector('.rp-desc') ?? document.querySelector('.rp-facts');
        const r = { top: i.getBoundingClientRect().top, bottom: last.getBoundingClientRect().bottom, box: document.querySelector('.rp-item[aria-current] .is-front').getBoundingClientRect().top };
        h.replaceChildren(...old); return r;
      })()`);
      console.log(JSON.stringify(logo));
      if (logo.bottom > logo.box) problems.push(`${layout} ${size}: com logo encosta na caixa`);
      if (size === 'large' && logo.top < m.top.b) problems.push(`${layout} ${size}: logo sob o topo`);
      await click('rp-view'); await wait(250);
      cols.push(await js("+getComputedStyle(document.querySelector('.rp-view')).getPropertyValue('--cols')"));
      await click('rp-view'); await wait(150);
    }
    assert.ok(tall[0] * 1.2 < tall[1] && tall[1] * 1.12 < tall[2], layout + ' cresce: ' + tall);
    assert.ok(cols[0] > cols[1] && cols[1] > cols[2], layout + ' colunas na grade: ' + cols);
  }
  // Título e logo, duas linhas de etiquetas e descrição comprida, em toda combinação de tela, letra, desenho e tamanho.
  const debug = require('electron').BrowserWindow.getAllWindows()[0].webContents.debugger;
  const measure = logo => js(`(() => {
    const h = document.querySelector('.rp-info h1'), facts = document.querySelector('.rp-facts'), old = [...h.childNodes], added = [];
    for (const [text, cls] of [['Hack and slash, Ação-aventura', ''], ['Europe', ''], ['12,5 h jogadas', ''], ['A nuvem precisa de você', 'cloud-chip alert']]) { const s = document.createElement('span'); s.textContent = text; s.className = cls; facts.append(s); added.push(s); }
    if (${logo}) { const i = new Image(); i.width = 400; i.height = 300; i.src = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"/>'; h.replaceChildren(i); }
    const rect = e => e?.getClientRects().length ? e.getBoundingClientRect() : null, bad = [];
    const grid = !!document.querySelector('.is-grid'), classic = !!document.querySelector('.is-classic');
    const wall = grid ? rect(document.querySelector('.rp-view')).top : Math.min(...[...document.querySelectorAll('.rp-item[aria-current] .rp-face')].map(f => f.getBoundingClientRect().top));
    const roof = Math.max(document.querySelector('.topbar .mode-switch')?.getBoundingClientRect().bottom ?? 0, classic ? document.querySelector('.rp-bar').getBoundingClientRect().bottom : 0);
    const parts = { nome: rect(h.firstElementChild), etiquetas: rect(facts), descrição: rect(document.querySelector('.rp-desc')) };
    let above = roof;
    for (const [name, r] of Object.entries(parts)) {
      if (!r || !r.height) continue;
      if (r.bottom > wall + .5) bad.push(name + ' encosta na caixa: ' + Math.round(r.bottom) + ' > ' + Math.round(wall));
      if (r.top < above - 2) bad.push(name + ' por cima do que está antes: ' + Math.round(r.top) + ' < ' + Math.round(above));
      above = r.bottom;
    }
    const f = parts.etiquetas;
    if (f) for (const s of facts.children) { const r = s.getBoundingClientRect(); if (r.top < f.bottom - 1 && r.bottom > f.bottom + 1) bad.push('etiqueta cortada ao meio: ' + s.textContent); }
    // Com uma linha só, o aviso da nuvem é o que fica.
    if (f && classic) { const r = added[3].getBoundingClientRect(); if (r.bottom > f.bottom + 1) bad.push('aviso da nuvem escondido'); }
    h.replaceChildren(...old); added.forEach(s => s.remove());
    return { bad, name: !!parts.nome, desc: !!parts.descrição };
  })()`);
  for (const [width, height] of [[1280, 720], [1280, 800], [1920, 1080], [2560, 1080], [3840, 2160], [1080, 1920]]) {
    await debug.sendCommand('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    for (const textScale of [100, 115, 130]) for (const retroLayout of ['classic', 'vitrine']) for (const retroBox of ['small', 'medium', 'large']) {
      await js(`window.__debug.settings(${JSON.stringify({ textScale, retroLayout, retroBox })})`); await wait(750);
      for (const logo of [false, true]) for (const problem of (await measure(logo)).bad) problems.push(`${width}x${height} ${textScale}% ${retroLayout} ${retroBox}${logo ? ' logo' : ''}: ${problem}`);
      if (width === 1920 && textScale !== 115) await capture(`caixa-${retroLayout}-${retroBox}-${textScale}`);
      if (retroLayout === 'classic' && retroBox === 'large') {
        await click('rp-view'); await wait(200);
        for (const problem of (await measure(true)).bad) problems.push(`${width}x${height} ${textScale}% grade: ${problem}`);
        await click('rp-view'); await wait(200);
      }
    }
  }
  await debug.sendCommand('Emulation.clearDeviceMetricsOverride'); await js("window.__debug.settings({ textScale: 100, retroBox: 'large' })"); await wait(300);
  assert.deepEqual(problems, []);
  assert.equal((await catalog()).settings.retroBox, 'large');
}, dir => {
  const root = path.join(dir, 'ps2'); fs.mkdirSync(root);
  const games = Array.from({ length: 30 }, (_, i) => `Jogo ${String(i + 1).padStart(2, '0')}${i ? '' : ' - A Longa Aventura do Cavaleiro de Bronze Edição Completa'}`);
  for (const g of games) fs.writeFileSync(path.join(root, g + '.iso'), 'rom ' + g);
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ version: 1, library: null, migrated: true, onboardingDone: true, userData: { favorites: [], progress: {} },
    retro: { emulators: [], games: [], play: {}, systems: { ps2: { dirs: [root], recursive: true, emulator: null, alt: null } } } }));
});
