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
  assert.deepEqual(problems, []);
  assert.equal((await catalog()).settings.retroBox, 'large');
}, dir => {
  const root = path.join(dir, 'ps2'); fs.mkdirSync(root);
  const games = Array.from({ length: 30 }, (_, i) => `Jogo ${String(i + 1).padStart(2, '0')}${i ? '' : ' - A Longa Aventura do Cavaleiro de Bronze Edição Completa'}`);
  for (const g of games) fs.writeFileSync(path.join(root, g + '.iso'), 'rom ' + g);
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ version: 1, library: null, migrated: true, onboardingDone: true, userData: { favorites: [], progress: {} },
    retro: { emulators: [], games: [], play: {}, systems: { ps2: { dirs: [root], recursive: true, emulator: null, alt: null } } } }));
});
