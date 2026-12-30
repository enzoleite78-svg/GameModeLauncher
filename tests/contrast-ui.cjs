// Depois de npm run build: mede o contraste de verdade em cada tela, no claro e no escuro.
// O fundo vem dos pixels da janela com as letras apagadas; a cor da letra, do estilo calculado. Mínimo 4,5:1, ou 3:1 em texto grande.
// CONTRAST_ONLY=controles,perfil roda só essas telas (pagina, estante e drive são as do Retrô com dados inventados). Itens desligados ficam de fora.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
process.env.RETRO_STABLE_MS ??= '50'; process.env.EMULATOR_FOLDERS_DEMO = '1'; process.env.BOXART_NAMES = 'Jogo 1 (USA)|Jogo 1 (Japan)|Castelo Azul (USA)|Rio Verde (USA)';
const kit = require('./drive-kit.cjs');

// Nome · passo do __debug · teclas a apertar em seguida (cada uma abre a próxima janela).
const SCREENS = [
  ['controles-perfis', 'controllers'], ['controles-testador', 'controllers-tester'], ['controles-remapear', 'controllers-remap'],
  ['controles-extras', 'controllers', 'control-tab-extras'], ['controles-emuladores', 'controllers', 'control-tab-emulators'], ['controles-emulador', 'controllers', 'control-tab-emulators', 'pads-emu-emu-dolphin1'],
  ['inicio', 'home'], ['roleta', 'home', 'home-wheel'], ['biblioteca', 'library'], ['biblioteca-fundo', 'library', 'library-bg'], ['biblioteca-filtros', 'library', 'filters'], ['colecoes', 'folders'], ['colecao-nova', 'folders', 'folder-new'],
  ['aviso-steam', 'library', 'STEAM'],
  ['jogo', 'game'], ['jogo-notas', 'game', 'game-notes'], ['jogo-guias', 'game', 'game-guides'], ['jogo-sessoes', 'game', 'game-history'], ['jogo-artes', 'game', 'game-art'], ['jogo-organizar', 'game', 'game-organize'],
  ['perfil', 'profile'], ['conquistas', 'profile', 'profile-shelf'], ['conquistas-jogo', 'profile', 'profile-shelf', 'award-game-1'], ['amigos', 'social-friends'], ['novidades', 'social-news'], ['estatisticas', 'statistics'],
  ...['perfil', 'contas', 'nuvem', 'aparencia', 'inicio', 'som', 'controles', 'social', 'rapido', 'rede', 'retro', 'segundatela', 'sistema', 'backup'].map(c => ['ajustes-' + c, 'settings-' + c, 'cat-' + c]),
  ['modo-console', 'console-mode'], ['ajuda-steam', 'steam-popup-help'], ['contas', 'accounts'], ['avatar', 'avatar'], ['sistema', 'system-main'], ['rede', 'wireless-main'], ['armazenamento', 'storage-main'], ['armazenamento-jogos', 'storage-main', 'storage-steam'], ['manutencao', 'maintenance-main'],
  ...['inicio', 'controles', 'desempenho', 'tela', 'nuvem', 'rede', 'sistema'].map(t => ['rapido-' + t, 'quick-tab-' + t]),
  ['teclado', 'keyboard'], ['teclado-neon', 'keyboard-neon'],
  ['retro-consoles', 'retro-setup-snes'], ['retro-emuladores', 'retro-emus'], ['retro-controle', 'retro-emus', 'rs-pads-emu-dolphin1'], ['retro-fontes', 'retro-sources'],
  // Pastas de saves e Baixar emulador, com os dados de mentira do processo principal: nada é baixado nem lido.
  ['pastas-saves', 'retro-emus', 'rs-folders-open'], ['pastas-mudou', 'retro-emus', 'rs-folders-open', 'ef-emu-emu-demo0002'], ['pastas-religar', 'retro-emus', 'rs-folders-open', 'ef-emu-emu-demo0002', 'ef-relink-emu-demo0002-wii'],
  ['pastas-perdida', 'retro-emus', 'rs-folders-open', 'ef-emu-emu-demo0005'], ['pastas-escolher', 'retro-emus', 'rs-folders-open', 'ef-emu-emu-demo0005', 'ef-choose-emu-demo0005-saves'], ['pastas-ajustes', 'settings-nuvem', 'set-emulator-folders'],
  ['baixar-lista', 'retro-setup-snes', 'rs-store', 'es-sys-psp'], ['baixar-pergunta', 'retro-setup-snes', 'rs-store', 'es-sys-psp', 'es-get-ppsspp'], ['baixar-outros', 'retro-setup-snes', 'rs-store', 'es-sys-psp', 'es-get-ppsspp', 'es-others'],
  ['baixar-explica', 'retro-setup-snes', 'rs-store', 'es-sys-switch', 'es-get-ryujinx'], ['vitrine-baixando', 'retro', 'DOWNLOADS', 'rp-drive'],
  ['vitrine-inicio', 'home'], ['vitrine-retro', 'retro'], ['vitrine-ficha', 'retro', 'JOGO'], ['vitrine-pagina', 'retro', 'JOGO', 'sheet-details'],
];
const job = (id, phase, extra) => ({ id, preset: 'dolphin', name: 'Dolphin', system: 'gc', kind: 'download', version: '1.2.3', phase, received: 20e6, total: 50e6, speed: 8e6, notes: [], links: [], ...extra });
const JOBS = [job('a', 'downloading'), job('b', 'error', { message: 'O site oficial está ocupado.' }), job('c', 'done', { notes: ['Falta a BIOS.'] })];
// Telas com a arte do jogo atrás: medidas de novo com a arte toda branca e toda preta, para não depender da arte do momento. O véu da tela continua.
// O nome do jogo na Vitrine fica de fora: é letra branca grande com sombra escura, e a sombra não entra na conta.
const WORST = ['inicio', 'jogo', 'vitrine-inicio', 'vitrine-retro', 'vitrine-ficha', 'vitrine-pagina'];
const ONLY = process.env.CONTRAST_ONLY?.split(',');
// Dados inventados da página do jogo: qual jogo veio do Drive, se há conta de conquistas e o Drive de mentira.
let installed = null, account = true, drive;

/** Roda na página: guarda onde está cada texto à vista, com cor, opacidade e tamanho. */
const collect = `(scope => {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1; const ctx = canvas.getContext('2d', { willReadFrequently: true }), seen = new Map();
  const rgba = c => { if (!seen.has(c)) { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); seen.set(c, [...ctx.getImageData(0, 0, 1, 1).data]); } return seen.get(c); };
  const out = [], walk = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT), found = [];
  while (walk.nextNode()) if (walk.currentNode.data.trim()) found.push([walk.currentNode.parentElement, walk.currentNode]);
  for (const e of scope.querySelectorAll('input:not([type=range],[type=checkbox])')) found.push([e, null]);
  // Sino e engrenagem: o desenho conta como texto grande.
  for (const e of scope.querySelectorAll('.settings-link')) found.push([e, null]);
  for (const [el, node] of found) {
    const icon = el.matches('.settings-link');
    if (el.closest('svg, script, style, noscript, option, :disabled, [aria-disabled=true], [inert]')) continue;
    const s = getComputedStyle(el, node || el.value || icon ? null : '::placeholder'); if (s.visibility !== 'visible') continue;
    const [r, g, b, a] = rgba(s.color); let alpha = a / 255; for (let e = el; e; e = e.parentElement) alpha *= Number(getComputedStyle(e).opacity);
    if (alpha < .06) continue;
    let rects; if (node) { const range = document.createRange(); range.selectNodeContents(node); rects = [...range.getClientRects()];
      // Com reticências, o resto do texto não aparece: não conta o que está atrás dele.
      if (s.textOverflow === 'ellipsis' && s.overflowX !== 'visible') { const o = el.getBoundingClientRect(); rects = rects.map(q => ({ left: Math.max(q.left, o.left), top: q.top, right: Math.min(q.right, o.right), bottom: q.bottom })); } } else rects = [(icon ? el.firstElementChild : el).getBoundingClientRect()];
    // Só o que está à vista: dentro da janela e sem nada por cima.
    const box = rects.map(q => ({ x: Math.max(0, q.left), y: Math.max(0, q.top), r: Math.min(innerWidth, q.right), b: Math.min(innerHeight, q.bottom) })).find(q => {
      if (q.r - q.x < 4 || q.b - q.y < 6) return false;
      const hit = document.elementFromPoint((q.x + q.r) / 2, (q.y + q.b) / 2); return hit && (hit === el || el.contains(hit)); });
    if (!box) continue;
    // Tamanho como numa TV de 1920: a interface cresce com a largura da janela.
    const px = parseFloat(s.fontSize) * 1920 / innerWidth, big = icon || px >= 24 || px >= 18.66 && Number(s.fontWeight) >= 700;
    const name = e => e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\\s+/).join('.') : '');
    out.push({ rgb: [r, g, b], alpha, box, big, text: (node ? node.data : icon ? 'ícone' : el.value || el.placeholder).trim().slice(0, 40), where: (el.parentElement ? name(el.parentElement) + ' > ' : '') + name(el), key: el.closest('[data-nav-key]')?.dataset.navKey ?? '' });
  }
  return { list: out, width: innerWidth };
})`;
const ROOT = "(() => { const all = document.querySelectorAll('dialog[open], [data-nav-layer]'); return all[all.length - 1] ?? document.body; })()";
const lum = c => { const [r, g, b] = c.map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };

require('./electron-ui.cjs')(__filename, async ({ js, wait, press, click, capture }) => {
  const win = require('electron').BrowserWindow.getAllWindows()[0], frame = () => js('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))');
  await js(`{ const s = document.createElement('style'); s.textContent = '*,*::before,*::after{transition:none!important} :not(.topbar),:not(.topbar)::before,:not(.topbar)::after{animation:none!important} *{pointer-events:auto!important} html[data-art] :is(.backdrop,.rp-backdrop) img{display:none!important} html[data-art] .rp-backdrop,html[data-art] .backdrop::before{background:var(--art)!important} html[data-art] .backdrop::before{content:"";position:absolute;inset:0} html[data-measure] .settings-link svg{visibility:hidden!important} html[data-measure] *{-webkit-text-fill-color:transparent!important;text-shadow:none!important;text-decoration-color:transparent!important}'; document.head.append(s); }`);
  const until = async (code, label) => { for (let i = 0; i < 50; i++) { if (await js(code)) return; await wait(100); } assert.fail('esperando ' + label); };
  const clear = async () => { for (let i = 0; i < 8 && await js("!!document.querySelector('dialog[open], [data-nav-layer]')"); i++) { await press('Escape'); await wait(120); } };

  /** Mede os textos de um pedaço da página e devolve os que não alcançam o mínimo. Reprovou: mede de novo, porque a tela pode estar mudando. */
  async function measure(scope) {
    let r = await once(scope);
    for (let i = 0; i < 3 && r.bad.length; i++) { await wait(120); const again = await once(scope), still = new Set(again.bad.map(b => b.where + b.text)); r = { n: Math.max(r.n, again.n), bad: r.bad.filter(b => still.has(b.where + b.text)) }; }
    return r;
  }
  /** Fotografa sem as letras. O quadrinho no canto troca de cor a cada medida: enquanto ele não aparece, a captura ainda é a de antes, com as letras. */
  let turn = 0;
  async function photo() {
    const mark = ++turn % 2 ? [255, 0, 255] : [0, 255, 0];
    await js(`{ const m = document.createElement('div'); m.id = 'marca'; m.popover = 'manual'; m.style.cssText = 'all:initial;position:fixed;left:0;top:0;width:8px;height:8px;background:rgb(${mark})'; document.body.append(m); m.showPopover(); document.documentElement.dataset.measure = ''; }`);
    try {
      for (let i = 0; i < 40; i++) {
        await frame(); const image = await win.webContents.capturePage(), px = image.toBitmap(), w = Math.round(Math.sqrt(px.length / 4 * image.getAspectRatio())), at = (w * 2 + 2) * 4;
        if (mark.every((v, j) => Math.abs(px[at + 2 - j] - v) < 12)) return { px, w };
        await wait(50);
      }
      assert.fail('a captura não acompanhou a tela');
    } finally { await js("document.querySelector('#marca')?.remove(); delete document.documentElement.dataset.measure; void 0"); }
  }
  async function once(scope) {
    const { list: all, width } = await js(`${collect}(${scope})`), list = await js('!!document.documentElement.dataset.art') ? all.filter(t => !t.where.includes('rp-name')) : all; if (!list.length) return { n: 0, bad: [] };
    const { px, w } = await photo(), k = w / width, bad = [];
    for (const t of list) {
      const all = []; const x0 = Math.ceil(t.box.x * k), x1 = Math.min(w, Math.floor(t.box.r * k)), y0 = Math.ceil(t.box.y * k), y1 = Math.floor(t.box.b * k), sx = Math.max(1, (x1 - x0) >> 5), sy = Math.max(1, (y1 - y0) >> 3);
      for (let y = y0; y < y1; y += sy) for (let x = x0; x < x1; x += sx) { const i = (y * w + x) * 4; if (i + 2 >= px.length) continue; const back = [px[i + 2], px[i + 1], px[i]]; all.push([ratio(t.rgb.map((v, j) => v * t.alpha + back[j] * (1 - t.alpha)), back), back]); }
      if (!all.length) continue;
      // Sobre imagem ou degradê vale a parte ruim, não o melhor canto.
      const [value, back] = all.sort((a, b) => a[0] - b[0])[Math.floor(all.length * .15)], need = t.big ? 3 : 4.5;
      if (value < need - .02) bad.push({ ...t, value: +value.toFixed(2), back });
    }
    return { n: list.length, bad };
  }

  const failures = new Map(), switches = new Set(); let texts = 0, focused = 0;
  const note = (where, r) => { texts += r.n; for (const b of r.bad) { const id = where + ' | ' + b.where; if (!failures.has(id) || failures.get(id).value > b.value) failures.set(id, b); } };
  async function check(label) {
    // A tela inteira, rolando até o fim.
    const scroller = `(() => { const all = [...${ROOT}.querySelectorAll('*'), ${ROOT}].filter(e => e.scrollHeight > e.clientHeight + 30 && /auto|scroll/.test(getComputedStyle(e).overflowY) && e.clientHeight > 80); return all.sort((a, b) => b.clientHeight * b.clientWidth - a.clientHeight * a.clientWidth)[0]; })()`;
    await js(`window.__scroller = ${scroller}; if (window.__scroller) window.__scroller.scrollTop = 0; void 0`); await frame();
    let count = 0;
    for (let i = 0; i < 14; i++) {
      const r = await measure(ROOT); count += r.n; note(label, r);
      if (!await js("(() => { const s = window.__scroller; if (!s?.isConnected) return false; const y = s.scrollTop; s.scrollTop += s.clientHeight * .8; return s.scrollTop > y + 2; })()")) break;
      await frame();
    }
    for (const key of await js(`[...${ROOT}.querySelectorAll('[role=switch] > i')].filter(i => i.closest('button').getClientRects().length && i.getBoundingClientRect().width < 20).map(i => i.closest('button').dataset.navKey)`)) switches.add(label + ': ' + key);
    // Cada tipo de botão, com o foco do controle em cima.
    const n = await js(`(() => { const kinds = new Set(); window.__focus = [...${ROOT}.querySelectorAll('[data-nav]:not(:disabled)')].filter(e => {
      if (!e.getClientRects().length || e.getAttribute('data-nav-key')?.startsWith('cat-') && !e.hasAttribute('aria-current')) return false;
      const id = [e.tagName, e.className, e.parentElement.className, e.getAttribute('aria-pressed'), e.getAttribute('aria-current'), e.getAttribute('aria-checked'), e.getAttribute('aria-selected')].join('|'); return !kinds.has(id) && kinds.add(id); }).slice(0, 40); return window.__focus.length; })()`);
    for (let i = 0; i < n; i++) {
      if (!await js(`(() => { const e = window.__focus[${i}]; if (!e.isConnected) return false; e.focus({ preventScroll: true }); e.scrollIntoView({ block: 'center', behavior: 'instant' }); return document.activeElement === e; })()`)) continue;
      await frame(); focused++; note(label + ' [foco]', await measure(`window.__focus[${i}]`));
    }
    return count;
  }

  for (let i = 0; i < 60 && (await js('window.api.retroState()')).data.games.length < 3; i++) await wait(100);
  const empty = [], shots = { 'controles-perfis': 1, 'controles-emuladores': 1, conquistas: 1, 'ajustes-aparencia': 1, jogo: 1, 'rapido-inicio': 1, armazenamento: 1, 'vitrine-retro': 1 };
  const open = async ([name, go, ...keys]) => {
    await clear(); await js("window.__debug.go('home')"); await wait(150);
    await js(`window.__debug.go('${go}')`); await wait(450);
    for (const key of keys) {
      if (key === 'STEAM') {
        win.webContents.send('steam:attention', 'Conflito de nuvem'); await until("!!document.querySelector('.steam-attention')", 'aviso da Steam');
        assert.ok(await js("document.querySelector('.steam-attention').matches('dialog:modal')"), 'o aviso da Steam é uma janela à frente das outras'); continue;
      }
      if (key === 'DOWNLOADS') { win.webContents.send('emulators:changed', JOBS); await wait(200); continue; }
      const find = key === 'JOGO' ? "document.querySelector('.rp-item[aria-current]')" : `document.querySelector('[data-nav-key="${key}"]')`;
      await until(`!!${find}`, name + ': ' + key); await js(`{ const e = ${find}; e.focus(); e.click(); }`); await wait(400);
    }
    if (name === 'conquistas') { await js("document.querySelector('[data-nav-key=award-ra]').click()"); await wait(150); await js("document.querySelector('[data-nav-key=award-ra]').focus()"); }
  };
  for (const theme of ['light', 'dark']) {
    for (const screen of SCREENS) {
      const [name] = screen; if (ONLY && !ONLY.some(o => name.startsWith(o))) continue;
      const layout = name.startsWith('vitrine') ? 'vitrine' : 'classic';
      await js(`window.__debug.settings({ pcTheme: '${theme}', retroTheme: '${theme}', pcLayout: '${layout}', retroLayout: '${layout}' })`);
      try { await open(screen); } catch (e) { empty.push(theme + ' ' + name + ': ' + e.message.slice(0, 120)); continue; }
      if (shots[name]) await capture(`contraste-${name}-${theme}`);
      if (!await check(theme + ' ' + name)) empty.push(theme + ' ' + name + ': sem textos');
      if (WORST.includes(name)) for (const [art, color] of [['branca', '#fff'], ['preta', '#000']]) {
        try { await open(screen); } catch (e) { empty.push(theme + ' ' + name + ' arte ' + art + ': ' + e.message.slice(0, 120)); continue; }
        await js(`{ const d = document.documentElement; d.dataset.art = '${art}'; d.style.setProperty('--art', '${color}'); }`); await frame();
        assert.ok(await js("!!document.querySelector('.backdrop, .rp-backdrop')") || name === 'vitrine-pagina', name + ' tem arte atrás');
        if (name === 'jogo') await capture(`contraste-jogo-arte-${art}-${theme}`);
        await check(theme + ' ' + name + ' arte ' + art);
        await js("{ const d = document.documentElement; delete d.dataset.art; d.style.removeProperty('--art'); }");
      }
    }
    // Menu de pausa e medidor vivem em outra janela, sempre escura: aqui entra o mesmo HTML com o mesmo estilo.
    if (!ONLY || ONLY.includes('pausa')) {
      await clear(); await js("window.__debug.go('home')"); await wait(200);
      await js(`{ const d = document.createElement('div'); d.id = 'amostra'; d.setAttribute('data-nav-layer', ''); d.className = 'overlay'; document.documentElement.dataset.theme = 'dark';
        d.innerHTML = '<main class="pause" style="background:#777"><section><header><div class="pause-art">II</div><div><small>Steam</small><h1>Jogo</h1><span>Sessão</span></div><time>10:00</time></header><div class="pause-grid"><button data-nav>Continuar</button><button data-nav data-nav-key="pause-close">Fechar jogo</button></div><footer>Voltar</footer></section></main>'; document.body.append(d); }`);
      await check('pausa');
      await js(`{ const d = document.querySelector('#amostra'); d.innerHTML = '<div class="meter" style="font-size:20px"><div data-item="fps"><span>FPS</span><b>60</b></div><div><span>CPU</span><b>40%</b></div></div>'; }`);
      note('medidor', await measure("document.querySelector('#amostra')"));
      await js(`document.querySelector('#amostra').remove(); document.documentElement.dataset.theme = '${theme}'; void 0`);
    }
  }
  // Página do jogo do Retrô, com e sem a estante 3D aberta. Com ela a página fica escura e as janelas seguem o tema, então as cores se misturam.
  const has = k => `!!document.querySelector('[data-nav-key="${k}"]')`, starts = k => `[data-nav-key^="${k}"]`, dialogs = "document.querySelectorAll('dialog[open]').length";
  const wants = s => !ONLY || ONLY.some(o => s.startsWith(o)), see = until;
  const games = (await js('window.api.retroState()')).data.games, one = games.find(g => g.title === 'Jogo 1'), disc = games.find(g => g.system === 'ps1');
  let place = '', shelf = false;
  /** A tela de agora, nos dois temas. */
  const look = async (name, shot) => {
    for (const theme of ['light', 'dark']) {
      await js(`window.__debug.settings({ pcTheme: '${theme}', retroTheme: '${theme}' })`); await wait(250);
      assert.equal(await js("document.documentElement.dataset.theme + ('shelf' in document.documentElement.dataset ? ' com estante' : '')"), theme + (shelf ? ' com estante' : ''), name);
      if (shot) await capture(`contraste-${place}-${name}-${theme}`);
      if (!await check(`${theme} ${place} ${name}`)) empty.push(`${theme} ${place} ${name}: sem textos`);
    }
  };
  const shut = async () => { for (let i = 0; i < 6 && await js(dialogs); i++) { await press('Escape'); await wait(250); } };
  const first = async (selector, what) => { await see(`!!document.querySelector('${selector}')`, what); await js(`document.querySelector('${selector}').click()`); await wait(400); };
  /** Abre com um clique, mede e fecha. */
  const pop = async (key, ready, name, more) => { await see(has(key), key); await click(key); await see(ready, name); await wait(400); await look(name); await more?.(); await shut(); };

  // Na estante, o caminho é sempre pela visão geral: dali dá para saber em que prateleira se está.
  const send = key => js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}' }))`);
  const wide = async () => {
    await js("document.querySelector('[data-nav-key=shelf]').focus()");
    for (let i = 0; i < 6 && !await js('window.Museum.isWide()'); i++) { await send('Escape'); await wait(500); }
    assert.ok(await js('window.Museum.isWide()'), 'visão geral da estante'); await wait(500);
  };
  const reach = async game => {
    await wide(); await js(`{ const M = window.Museum; for (let i = 0; i < 9; i++) M.move(-1, 0); for (let i = 0; i < 9; i++) M.move(0, -1); }`);
    const rows = await js("window.api.retroState().then(s => new Set(s.data.games.map(g => g.system)).size)");
    for (let i = 0; i < rows; i++) {
      await send('Enter'); await see('!window.Museum.isWide()', 'entrar na prateleira'); await wait(900);
      if (await js('window.Museum.current()?.row?.id') === game.system) break;
      await wide(); await send('ArrowDown'); await wait(300);
    }
    for (const key of ['ArrowLeft', 'ArrowRight']) for (let i = 0; i < 6; i++) { if (await js('window.Museum.current()?.game?.id') === game.id) return; await send(key); await wait(300); }
    assert.fail('jogo fora da estante: ' + JSON.stringify(await js('({ row: window.Museum.current()?.row?.id, game: window.Museum.current()?.game?.title })')));
  };
  const sheet = async game => {
    await clear();
    if (shelf) { await reach(game); await send('x'); }
    else {
      for (const f of ['', ...await js("[...document.querySelectorAll('.rp-filters button')].map(b => b.dataset.navKey)")]) { if (f) await click(f); await wait(300); if (await js(has('rp-' + game.id))) break; }
      await js(`document.querySelector('[data-nav-key="rp-${game.id}"]').focus()`); await press('Enter');
    }
    await see("!!document.querySelector('.retro-sheet')", 'ficha'); assert.ok(await js(`document.querySelector('.retro-sheet').closest('dialog, [data-nav-layer]').textContent.includes('${game.title}')`), 'ficha de ' + game.title); await wait(300);
  };
  const tab = async n => { await shut(); await click('rg-tab-' + n); await wait(400); };
  async function pages() {
    const type = has('key-0'), cloud = "document.querySelector('.retro-game-page .cloud-panel')";
    await sheet(one); await see(has('sheet-uninstall'), 'desinstalar na ficha'); await look('ficha');
    await click('sheet-uninstall'); await see(has('du-yes'), 'desinstalar'); await look('ficha-desinstalar'); await press('Escape'); await wait(300);
    await click('sheet-details'); await see("!!document.querySelector('.retro-game-page')", 'página'); await wait(500); await look('detalhes', true);
    await pop('sheet-uninstall', has('du-yes'), 'desinstalar');
    await pop('rg-edit-title', has('rg-input'), 'nome', async () => { await click('rg-keyboard'); await see(type, 'teclado'); await look('nome-teclado'); });
    await pop('rg-screen', has('ss-choice-1'), 'buscar-dados');
    await first(starts('rv-join-'), 'juntar versões'); await look('versoes');
    await tab(0); await see(has('art-view-front'), 'artes'); await look('midias', true);
    await pop('art-find-front', has('found-0'), 'procurar-arte');
    await click('rg-media-manual'); await wait(500); await look('manual'); await pop('retro-manual-open', "!!document.querySelector('.retro-reader')", 'manual-aberto');
    await click('rg-media-captures'); await see(has('capture-0'), 'captura'); await wait(300); await look('capturas'); await pop('capture-0', dialogs + ' > 0', 'captura-aberta');
    await tab(2); await see("!!document.querySelector('.achievements li')", 'conquistas'); await look('conquistas');
    account = false; await tab(1); await tab(2); await see(has('ra-game-edit'), 'conquistas sem conta'); await look('conquistas-sem-conta'); await pop('ra-game-edit', dialogs + ' > 0', 'conquistas-conta'); account = true;
    // Saves: primeiro sem conta, depois ligada. A nuvem é uma pasta do teste.
    await tab(3); await see("document.querySelector('[data-nav-key=save-create]')?.disabled === false", 'saves'); await click('save-create'); await see(`!!document.querySelector('${starts('save-restore-')}')`, 'cópia'); await see(has('cloud-login'), 'entrar no Google'); await look('saves', true);
    for (const [k, name] of [['save-restore-', 'saves-restaurar'], ['save-delete-', 'saves-excluir']]) { await first(starts(k), name); await see(has('save-back'), name); await look(name); await shut(); }
    await click('cloud-login'); await see(`!!document.querySelector('${starts('cloud-connect-')}')`, 'conectar'); await look('nuvem-oferta');
    await first(starts('cloud-connect-'), 'conectar'); await see(has('cloud-ok'), 'conectar'); await wait(400); await look('nuvem-conectar'); await click('cloud-ok');
    // Na segunda passada a pasta já existe na nuvem, e o launcher pergunta se é o mesmo jogo.
    await see(`${has('cloud-join-ok')} || /Em dia/.test(${cloud}?.innerText)`, 'nuvem ligada'); if (await js(has('cloud-join-ok'))) { await first(starts('cloud-game-'), 'juntar'); await look('nuvem-juntar'); await click('cloud-join-ok'); }
    await see(`/Em dia/.test(${cloud}?.innerText)`, 'em dia'); await wait(400); await look('nuvem-em-dia');
    for (const k of ['swap', 'versions', 'off']) { await first(starts(`cloud-${k}-`), k); await see(dialogs + ' > 0', k); await wait(400); await look('nuvem-' + k); await shut(); }
    await first(starts('cloud-off-'), 'tirar da nuvem'); await click('cloud-leave-ok'); await see(`!!document.querySelector('${starts('cloud-connect-')}')`, 'fora da nuvem'); await js('window.api.cloudLeave()');
    await tab(4); await look('opcoes'); await pop('rg-edit-args', has('rg-input'), 'argumentos');
    for (let i = 0; i < 4 && !await js(has('rg-shader')); i++) { await click('rg-emulator'); await wait(500); }
    await pop('rg-shader', dialogs + ' > 0', 'filtro'); for (let i = 0; i < 4 && await js(has('rg-shader')); i++) { await click('rg-emulator'); await wait(500); }
    await sheet(disc); await click('sheet-play'); await see(has('es-yes'), 'baixar emulador'); await wait(300); await look('baixar-emulador'); await clear();
  }
  installed = one.id; win.webContents.send('driveRoms:changed');
  await js("window.__debug.settings({ retroLayout: 'classic' })");
  if (wants('pagina')) { place = 'pagina'; await clear(); await js("window.__debug.go('retro')"); await see("!!document.querySelector('.rp-item')", 'Vitrine'); await pages(); }
  if (wants('estante')) {
    place = 'estante'; shelf = true; await clear(); await js("window.__debug.go('museum')"); await see('window.Museum?.isActive() && !window.Museum.isFilling() && !window.Museum.isWide()', 'estante'); await wait(1500);
    await look('aberta', true); await wide(); await look('visao-geral'); await pages();
    // Canto de revistas e guias: na visão geral, à direita das prateleiras.
    await wide(); await js('for (let i = 0; i < 9; i++) window.Museum.move(-1, 0)'); for (let i = 0; i < 4 && !await js('window.Museum.current()?.wide?.rack'); i++) { await send('ArrowRight'); await wait(300); }
    assert.ok(await js('window.Museum.current()?.wide?.rack'), 'canto de leitura'); await wait(600); await look('canto-de-leitura'); await send('Enter'); await see("!!document.querySelector('.reading-room')", 'revistas'); await wait(300); await look('revistas');
    await click('read-tab-guide'); await wait(300); await look('guias'); await click('read-search'); await see(has('key-0'), 'teclado'); await look('revistas-teclado'); await clear(); shelf = false;
  }
  // Google Drive, que só abre pela Vitrine: conta, pastas, perguntas, jogo para instalar, disco e downloads. O Drive é de mentira.
  installed = null; win.webContents.send('driveRoms:changed');
  if (wants('drive')) {
    // Os downloads de mentira das telas de antes mudariam a primeira aba.
    win.webContents.send('emulators:changed', []); place = 'drive'; await clear(); await js("window.__debug.settings({ retroLayout: 'vitrine' }); window.__debug.go('home')"); await wait(200); await js("window.__debug.go('retro')"); await see(has('rp-drive'), 'Google Drive'); await click('rp-drive');
    await see(has('drive-key'), 'conta'); await look('sem-chave'); await click('drive-help'); await see(dialogs + ' > 0', 'ajuda'); await look('ajuda'); await shut();
    await click('drive-key'); await see(has('drive-enter'), 'entrar'); await wait(300); await look('entrar'); await click('drive-enter'); await see(has('drive-login-go'), 'login'); await look('login'); await click('drive-login-go');
    await see(has('drive-add') + ' && ' + has('db-0'), 'pastas'); await look('pastas'); await click('db-0'); const folder = "[...document.querySelectorAll('.drive-folders button')].find(b => b.querySelector('b')?.textContent === 'Minhas ROMs')"; await see('!!' + folder, 'Minhas ROMs'); await js(folder + '.click()');
    await see(has('db-choose') + " && document.querySelector('.drive-folders').getAttribute('aria-busy') === 'false'", 'usar a pasta'); await click('db-choose'); await see("window.api.driveRoms().then(v => v.roms.length === 3 && !v.scan.running)", 'jogos do Drive'); await wait(400); await look('conta');
    await click('drive-tab-console'); await wait(300); await look('perguntas'); await first('.drive-asks button', 'qual console'); await see(has('dc-snes'), 'consoles'); await look('console'); await shut();
    if (await js(has('drive-tab-notes'))) { await click('drive-tab-notes'); await wait(300); await look('avisos'); }
    await press('Escape'); await see("!document.querySelector('.drive-hub')", 'fechar'); const blue = (await js('window.api.driveRoms()')).roms.find(r => r.title === 'Castelo Azul').id; await sheet({ id: blue, title: 'Castelo Azul' }).catch(() => {});
    await see(has('dg-main'), 'jogo para instalar'); await wait(300); await look('jogo'); await click('dg-main'); await see(has('dd-T:'), 'disco'); await wait(300); await look('disco');
    drive.state.slow = 400; await click('dd-T:'); await see(has('es-only'), 'emulador junto'); await wait(300); await look('emulador-junto'); await click('es-only'); await see('!' + dialogs, 'na fila'); await look('vitrine-baixando');
    await click('rp-drive'); await see("!!document.querySelector('.drive-job')", 'downloads'); await look('downloads'); await first(starts('dj-cancel-'), 'cancelar'); await see(has('dj-keep'), 'cancelar'); await look('cancelar'); await click('dj-drop'); await wait(400); await clear();
  }
  drive?.end();
  // Prova de que o medidor enxerga o defeito da 1.8.9: Controles com o fundo escuro fixo no tema claro.
  await js("window.__debug.settings({ pcTheme: 'light', pcLayout: 'classic' })"); await open(['prova', 'controllers']);
  await js("{ const s = document.createElement('style'); s.id = 'antigo'; s.textContent = '.controller-screen{background:radial-gradient(ellipse at 0 0,#173444 0,transparent 55%),#080c14!important}.controller-screen button{background:#172232!important}.control-card{background:#101927!important}'; document.head.append(s); }"); await frame();
  const old = await measure(ROOT); await js("document.querySelector('#antigo').remove()");
  assert.ok(old.bad.length > 10 && old.bad.some(b => b.text === 'Controles'), 'a tela antiga tem de reprovar: ' + old.bad.length);

  const rows = [...failures].map(([id, b]) => `${b.value}:1 (mín. ${b.big ? 3 : 4.5}) ${id} "${b.text}" rgb(${b.rgb})${b.alpha < .99 ? ' a' + b.alpha.toFixed(2) : ''} em rgb(${b.back})`);
  console.log(`Contraste: ${texts} textos e ${focused} botões com foco medidos; a tela antiga reprovou em ${old.bad.length} textos.`);
  if (rows.length) console.log(rows.join('\n')); if (empty.length) console.log('Não abriram:\n' + empty.join('\n'));
  assert.deepEqual([...switches], [], 'interruptores que não aparecem');
  assert.equal(empty.length, 0, 'telas que não abriram'); assert.equal(rows.length, 0, 'textos sem contraste');
}, dir => {
  const put = (f, t = '') => { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); return p; };
  for (let i = 1; i < 5; i++) put(`snes/Jogo ${i}.sfc`, 'rom ' + i);
  // Um jogo com capa, manual, captura e save, e outro sem emulador: servem à página do jogo e à estante.
  const w = 460, h = 640, dots = Buffer.alloc(w * h * 4), saves = path.dirname(put('emu/Saves/Jogo 1.srm', 'save'));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) dots.set([200 - y / 5, 90 + 80 * Math.sin(x / 50), 60 + y / 4, 255], (y * w + x) * 4);
  const image = require('electron').nativeImage.createFromBitmap(dots, { width: w, height: h }).toPNG();
  process.env.BOXART_FIXTURE = put('capa.png', image); put('ES/manuals/Jogo 1/01.png', image); put('ES/manuals/Jogo 1/02.png', image); put('Imagens/Retrô/Jogo 1/2026-12-18_19-10-00.png', image); put('ps1/Disco Um.chd', 'disco');
  process.env.DRIVE_ROMS_KEY = put('chave-teste.json', JSON.stringify(kit.KEY));
  void kit.drive().then(d => {
    drive = d; const top = d.folder('Minhas ROMs'), gba = d.folder('GBA', top), mix = d.folder('Coleção', top), bios = d.folder('BIOS', top);
    d.file(gba, 'Castelo Azul.gba', Buffer.alloc(9_000_000, 1)); d.file(gba, 'Rio Verde.gba', Buffer.alloc(200_000, 2)); d.file(mix, 'Nave Prata.zip', Buffer.alloc(200_000, 3)); d.file(bios, 'scph39001.bin', Buffer.alloc(1000, 4)); process.env.DRIVE_ROMS_FIXTURE = d.base;
  });
  const emu = (id, preset, name, systems) => ({ id, preset, name, exe: put(`emu/${id}.exe`), args: ['{rom}'], workdir: null, systems });
  const emulators = [emu('emu-dolphin1', 'dolphin', 'Dolphin', ['gc', 'wii']), emu('emu-pcsx2aaa', 'pcsx2', 'PCSX2', ['ps2']), emu('emu-snes9xaa', 'snes9x', 'Snes9x', ['snes']), { ...emu('emu-retroarc', 'retroarch', 'RetroArch', ['snes']), args: ['-L', '{core}', '{rom}'] }];
  put('catalog.json', JSON.stringify({ version: 1, library: null, migrated: true, onboardingDone: true, userData: { favorites: [], progress: {} }, capturesDir: path.join(dir, 'Imagens'),
    retro: { emulators, games: [], play: {}, systems: { snes: { dirs: [path.join(dir, 'snes')], artDir: path.join(dir, 'ES'), recursive: true, emulator: 'emu-snes9xaa', alt: null, saves }, ps1: { dirs: [path.join(dir, 'ps1')], recursive: true, emulator: null, alt: null } } } }));
  // Conquistas inventadas, no lugar das contas de quem roda o teste.
  const { ipcMain } = require('electron'), handle = ipcMain.handle.bind(ipcMain);
  const games = Array.from({ length: 30 }, (_, i) => ({ source: i % 3 ? 'ra' : 'rpcs3', key: String(i), title: 'Jogo ' + i, cover: null, total: 20, unlocked: i % 21, complete: i % 21 === 20, lastUnlock: 30 - i, recent: [] }));
  ipcMain.handle = (channel, fn) => handle(channel, channel === 'achievements:shelf' ? () => ({ games, totals: { unlocked: 90, achievements: 600, complete: 1, platinums: 1, raPoints: 10 }, sources: { steam: 'no-key', ra: 'ok', rpcs3: 'ok' } })
    : channel === 'achievements:shelfGame' ? () => [{ name: 'Início', description: 'Primeira partida', unlocked: true, date: Date.UTC(2025, 4, 4), icon: null }, { name: 'Fim', description: 'Termine o jogo', unlocked: false, date: null, icon: null }]
    : channel === 'emulatorFolders:choose' ? () => ({ status: 'pick', options: [1, 2].map(n => ({ token: 'op' + n, name: 'Pasta ' + n + ' › saves', saves: n, newest: Date.UTC(2026, 11, 20) })) })
    : channel === 'driveRoms:view' ? async (...a) => { const v = await fn(...a); return installed ? { ...v, installed: [{ game: installed, rom: 'rom-teste', again: true }] } : v; }
    : channel === 'driveRoms:review' ? (...a) => installed ? { token: 'teste', title: 'Jogo 1', files: 2, bytes: 3e6, kept: 1 } : fn(...a)
    : channel === 'screen:info' || channel === 'screen:search' ? () => ({ state: 'confirm', candidates: [1, 2].map(n => ({ id: String(n), title: 'Jogo ' + n, year: '199' + n })) })
    : channel === 'ra:progress' ? () => account ? { status: 'ok', hardcore: false, stale: false, items: [{ name: 'Início', description: 'Primeira partida', unlocked: true, date: Date.UTC(2025, 4, 4), icon: null }, { name: 'Fim', description: 'Termine o jogo', unlocked: false, date: null, icon: null }] } : { status: 'no-key' }
    : channel === 'achievements:refresh' ? () => ({ status: 'ok', changed: false, more: false }) : fn);
});
