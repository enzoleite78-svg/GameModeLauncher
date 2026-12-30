// Depois de npm run build: baixar o emulador que falta (v1.9), pela pergunta antes do jogo, pela lista das Configurações e na página de
// downloads. O processo principal usa DemoStore: nada vem da internet, e o jogo nunca abre um programa de verdade.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
process.env.RETRO_STABLE_MS ??= '50';
require('./electron-ui.cjs')(__filename, async ({ js, key, pad, press, click, wait }) => {
  const { ipcMain, BrowserWindow } = require('electron'), win = BrowserWindow.getAllWindows()[0], cdp = win.webContents.debugger;
  const TOP = "[...document.querySelectorAll('.folder-dialog')].at(-1)", says = () => js(`${TOP}?.innerText ?? ''`);
  const until = async (code, label) => { for (let i = 0; i < 80; i++) { if (typeof code === 'function' ? code() : await js(code)) return; await wait(100); } assert.fail(label + ' · foco: ' + await key() + ' · ' + (await says()).slice(0, 500)); };
  const at = k => until(`document.activeElement?.dataset.navKey === ${JSON.stringify(k)}`, 'foco em ' + k), gone = () => until("!document.querySelector('.es-dialog')", 'pergunta fechada');
  const shot = async name => { const { data } = await cdp.sendCommand('Page.captureScreenshot', { format: 'png' }); fs.mkdirSync(path.join(__dirname, '../.captures'), { recursive: true }); fs.writeFileSync(path.join(__dirname, '../.captures', name + '.png'), Buffer.from(data, 'base64')); };
  const size = async (width, height) => { await cdp.sendCommand('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }); await wait(300); };
  const look = async patch => { await js(`window.__debug.settings(${JSON.stringify(patch)})`); await wait(350); };
  const tidy = async (label, root = TOP) => assert.deepEqual(await js(`(() => { const root = ${root}, bad = [], r = root.getBoundingClientRect();
    if (r.left < -1 || r.right > innerWidth + 1 || root.matches('dialog') && (r.top < -1 || r.bottom > innerHeight + 1)) bad.push('fora da janela');
    const list = [...root.querySelectorAll('button, h2, h3, p, dd, li')].filter(e => e.getClientRects().length);
    for (const e of list) if (e.scrollWidth > e.clientWidth + 3 && getComputedStyle(e).display !== 'inline') bad.push('cortado: ' + e.innerText.slice(0, 40));
    const b = list.filter(e => e.tagName === 'BUTTON').map(e => [e, e.getBoundingClientRect(), !!e.closest('.list-body')]);
    b.forEach(([x, p, m], i) => b.slice(i + 1).forEach(([y, q, n]) => { if (m === n && Math.min(p.right, q.right) - Math.max(p.left, q.left) > 2 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 2) bad.push(x.innerText + ' sobre ' + y.innerText); }));
    return bad; })()`), [], label);
  const looks = async (name, root) => {
    await size(1280, 800); await tidy(name + ' 1280x800', root); await shot(name); await look({ retroTheme: 'light', pcTheme: 'light' }); await shot(name + '-claro'); await look({ textScale: 130 }); await tidy(name + ' texto grande', root); await shot(name + '-grande');
    await look({ retroTheme: 'dark', pcTheme: 'dark', textScale: 100 }); await size(800, 1280); await tidy(name + ' em pé', root); await shot(name + '-retrato'); await size(1920, 1080);
  };
  // Só conta as aberturas: nenhum programa roda. As outras respostas podem ser trocadas e devolvidas.
  const launched = [], real = {}, answer = (channel, fn) => { real[channel] ??= ipcMain._invokeHandlers.get(channel); ipcMain.removeHandler(channel); ipcMain.handle(channel, fn); }, restore = channel => { ipcMain.removeHandler(channel); ipcMain._invokeHandlers.set(channel, real[channel]); };
  answer('retro:launch', (_, id) => { launched.push(id); });
  await until('window.api.retroState().then(s => s.data.games.length === 5)', 'ROMs');
  const games = Object.fromEntries((await js('window.api.retroState()')).data.games.map(g => [g.system, g.id])), jobs = async () => (await js('window.api.emulatorStore()')).jobs, clear = async () => { for (const j of await jobs()) await js(`window.api.emulatorStoreJob('${j.id}', 'dismiss')`); };
  const sheet = async system => { for (let i = 0; i < 3 && await js("!!document.querySelector('dialog[open]')"); i++) await press('Escape'); await js("window.__debug.go('retro')"); await until("!!document.querySelector('.rp-filters')", 'estante'); for (const f of ['', ...await js("[...document.querySelectorAll('.rp-filters button')].map(b => b.dataset.navKey)")]) { if (f) await click(f); if (await js(`!!document.querySelector('[data-nav-key="rp-${games[system]}"]')`)) break; }
    await js(`document.querySelector('[data-nav-key="rp-${games[system]}"]').focus()`); await press('Enter'); await at('sheet-play'); };

  // ---------- Falta o emulador ----------
  await sheet('ps1'); await pad(0); await at('es-yes');
  assert.match(await says(), /Para jogar “Jogo Um” falta o emulador DuckStation[\s\S]*1\.2\.3 · 01\/12\/2026[\s\S]*Baixa[\s\S]*MB[\s\S]*github\.com\/stenzek\/duckstation[\s\S]*GameModeLauncher\\Emuladores\\DuckStation[\s\S]*BIOS/); assert.equal((await jobs()).length, 0, 'nada baixa sem o sim');
  await looks('emulador-falta'); await pad(1); await gone(); await at('sheet-play'); assert.deepEqual(launched, [], 'desistiu: o jogo não abre');
  // Outro emulador do mesmo console.
  await pad(0); await at('es-yes'); await click('es-others'); await at('es-other-0'); await pad(0); await at('es-yes'); assert.match(await says(), /falta o emulador RetroArch[\s\S]*núcleo de teste/); await click('es-no'); await gone();
  // Com coisas a conferir, o jogo espera o botão Jogar.
  await at('sheet-play'); await pad(0); await at('es-yes'); await pad(0); await at('es-hide'); await looks('emulador-baixando'); await at('es-play'); assert.match(await says(), /DuckStation pronto[\s\S]*BIOS[\s\S]*Jogar/); assert.deepEqual(launched, []); await looks('emulador-pronto');
  await pad(0); await until(() => launched.length === 1, 'abriu pelo botão'); assert.equal(launched[0], games.ps1); assert.equal((await jobs()).length, 0, 'saiu da lista');
  // Sem nada a conferir e com a pessoa na tela, abre sozinho.
  await sheet('gba'); await pad(0); await at('es-yes'); await pad(0); await at('es-hide'); await until(() => launched.length === 2, 'abriu ao terminar'); assert.equal(launched[1], games.gba); await gone();
  // Deixou em segundo plano: avisa e não abre.
  await sheet('psp'); await pad(0); await at('es-yes'); await pad(0); await at('es-hide'); await pad(0); await gone(); await at('sheet-play'); await until("/PPSSPP pronto/.test(document.querySelector('.toasts').innerText)", 'aviso'); await wait(300); assert.equal(launched.length, 2, 'não abre jogo sozinho depois que a pessoa sai'); await clear();
  // Já tem emulador: abre direto, mesmo com a consulta travada.
  answer('emulators:offer', () => new Promise(() => {})); await sheet('gba'); await pad(0); await until(() => launched.length === 3, 'sem esperar a internet');
  // RetroArch sem a parte do console: pergunta na hora, mesmo com a consulta travada, e o jogo não abre para falhar.
  await sheet('nes'); await pad(0); await until("!!document.querySelector('.es-dialog')", 'pergunta sem esperar a internet'); await pad(1); await gone(); assert.equal(launched.length, 3);
  const base = { preset: 'retroarch', name: 'RetroArch', system: 'nes', game: games.nes, from: 'buildbot.libretro.com', license: 'GPL-3.0', notes: [], links: [], disks: [], others: [] };
  answer('emulators:offer', () => ({ ...base, kind: 'core', token: 'x', version: '1.0', size: 3e6, core: 'núcleo de teste', check: 'site' })); await sheet('nes'); await pad(0); await at('es-yes'); assert.match(await says(), /Falta uma parte do RetroArch[\s\S]*precisa da parte que abre jogos de NES[\s\S]*não publica um código/); await shot('emulador-nucleo'); await pad(1); await gone();
  answer('emulators:offer', () => ({ ...base, kind: 'offline', problem: 'Sem conexão com o site oficial.' })); await sheet('nes'); await pad(0); await at('es-again'); assert.match(await says(), /Sem conexão com o site oficial/); await pad(1); await gone();
  // Com a parte no lugar, abre sem internet.
  const core = path.join(path.dirname((await js('window.api.retroState()')).data.emulators.find(e => e.preset === 'retroarch').exe), 'cores', 'mesen_libretro.dll'); fs.mkdirSync(path.dirname(core), { recursive: true }); fs.writeFileSync(core, ''); await sheet('nes'); await pad(0); await until(() => launched.length === 4, 'abre sem internet');
  // Sem emulador e sem internet; e os que o launcher só explica.
  answer('emulators:offer', () => ({ ...base, preset: 'ryujinx', name: 'Ryujinx', system: 'switch', game: games.switch, kind: 'offline', problem: 'Sem conexão com o site oficial.' })); await sheet('switch'); await pad(0); await at('es-again'); assert.match(await says(), /Sem conexão com o site oficial/); await shot('emulador-sem-internet'); restore('emulators:offer'); await pad(0); await at('es-no'); assert.match(await says(), /não baixa o Ryujinx[\s\S]*projetos originais[\s\S]*Já tenho este emulador/); assert.equal(await js("!!document.querySelector('[data-nav-key=es-yes]')"), false); await looks('emulador-manual'); await pad(1); await gone();
  // Já está neste PC, só não está ligado ao console.
  answer('emulators:offer', () => ({ ...base, preset: 'ryujinx', name: 'Ryujinx', system: 'switch', kind: 'ready', token: 'x' })); await at('sheet-play'); await pad(0); await at('es-yes'); assert.match(await says(), /Usar o Ryujinx\?[\s\S]*sem baixar nada[\s\S]*Usar e jogar/); await pad(1); await gone(); restore('emulators:offer');

  // ---------- Página de downloads: cancelar e tentar de novo ----------
  const fake = { id: 'a', preset: 'dolphin', name: 'Dolphin', system: 'gc', kind: 'download', version: '1.2.3', phase: 'downloading', received: 20e6, total: 50e6, speed: 8e6, notes: [], links: [] }, show = list => win.webContents.send('emulators:changed', list), acts = []; await press('Escape');
  answer('emulators:job', (_, id, action) => { acts.push(action); show(action === 'retry' ? [fake] : []); }); await js("window.__debug.go('retro')"); await until("!!document.querySelector('[data-nav-key=rp-drive]')", 'botão'); show([fake]); await until("/Dolphin: Baixando 40%/.test(document.querySelector('[data-nav-key=rp-drive]').innerText)", 'andamento na estante');
  show([{ ...fake, phase: 'error', message: 'O site oficial está ocupado.' }]); await until("/site oficial está ocupado/.test(document.querySelector('.toasts').innerText)", 'aviso de erro');
  await click('rp-drive'); await until("!!document.querySelector('.es-job')", 'cartão'); await looks('emulador-downloads', "document.querySelector('.es-job')"); await click('es-job-retry-a'); await until("/40%[\\s\\S]*de[\\s\\S]*\\/s/.test(document.querySelector('.es-job').innerText)", 'de novo'); await shot('emulador-downloads-andando'); await click('es-job-out-a'); await until("!document.querySelector('.es-job')", 'cancelado'); assert.deepEqual(acts, ['retry', 'cancel']); await until("document.activeElement !== document.body", 'foco'); restore('emulators:job'); await press('Escape');

  // ---------- Configurações do Retrô ----------
  await js("window.__debug.go('retro-setup')"); await until("!!document.querySelector('[data-nav-key=rs-store]')", 'botão Baixar emulador'); await click('rs-store'); await until("/^es-sys-/.test(document.activeElement.dataset.navKey)", 'lista'); await until("!!document.querySelector('[data-nav-key^=es-get-]')", 'emuladores');
  await click('es-sys-ps2'); await at('es-get-pcsx2'); await looks('emulador-lista');
  await size(800, 1280); await js("document.querySelector('[data-nav-key=es-sys-dc]').focus()"); await wait(200);
  assert.equal(await js("(() => { const p = document.querySelector('.es-shop > section').getBoundingClientRect(), b = document.querySelector('.es-shop').getBoundingClientRect(); return p.top >= b.top - 1 && p.top >= 0 && document.querySelector('.es-shop').scrollTop < 2; })()"), true, 'em pé, o quadro do console fica à vista'); await shot('emulador-lista-retrato-fim'); await size(1920, 1080); await js("document.querySelector('[data-nav-key=es-sys-ps2]').focus()"); await click('es-sys-ps2'); await at('es-get-pcsx2'); await pad(14); await at('es-sys-ps2'); await pad(15); await at('es-get-pcsx2');
  await pad(0); await at('es-yes'); assert.match(await says(), /Baixar o PCSX2\?/); await pad(0); await at('es-hide'); await at('es-close'); assert.equal(launched.length, 4); await pad(0); await at('es-get-pcsx2'); await until("/Em uso neste console/.test(document.querySelector('.es-shop > section').innerText)", 'em uso');
  await press('Escape'); await at('rs-store'); await click('rs-sys-ps3'); await click('rs-add-emu'); await until("!!document.querySelector('[data-nav-key=rs-preset-store]')", 'atalho em Adicionar emulador'); await click('rs-preset-store'); await at('es-sys-ps3'); await press('Escape'); await at('rs-add-emu');
  console.log('Baixar emulador OK');
}, dir => {
  const put = (f, t = 'Teste') => { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); return p; };
  put('ps1/Jogo Um.chd'); put('gba/Jogo Dois.gba'); put('psp/Jogo Tres.cso'); put('nes/Jogo Quatro.nes'); put('switch/Jogo Cinco.nsp');
  const system = (s, e = null) => ({ dirs: [path.join(dir, s)], recursive: false, emulator: e, alt: null });
  put('catalog.json', JSON.stringify({ version: 1, library: null, onboardingDone: true, migrated: true, userData: { favorites: [], progress: {} }, retro: { games: [], play: {},
    emulators: [{ id: 'emu-retroarc', preset: 'retroarch', name: 'RetroArch', exe: put('emu/retroarch.exe', ''), args: ['-L', '{core}', '{rom}'], workdir: null, systems: ['nes'] }],
    systems: { ps1: system('ps1'), gba: system('gba'), psp: system('psp'), nes: system('nes', 'emu-retroarc'), switch: system('switch') } } }));
});
