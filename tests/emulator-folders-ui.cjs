// Depois de npm run build: pastas de saves dos emuladores em um lugar só (v1.9). Dados de mentira (EMULATOR_FOLDERS_DEMO) e
// respostas trocadas no processo principal: nenhuma pasta, nuvem ou janela do Windows de verdade é aberta.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
process.env.EMULATOR_FOLDERS_DEMO = '1';
require('./electron-ui.cjs')(__filename, async ({ js, key, pad, press, click, wait }) => {
  const { ipcMain, BrowserWindow } = require('electron'), cdp = BrowserWindow.getAllWindows()[0].webContents.debugger;
  const TOP = "[...document.querySelectorAll('.folder-dialog')].at(-1)", says = () => js(`${TOP}?.innerText ?? ''`);
  const until = async (code, label) => { for (let i = 0; i < 60; i++) { if (await js(code)) return; await wait(100); } assert.fail(label + ' · foco: ' + await key() + ' · ' + (await says()).slice(0, 500)); };
  const at = k => until(`document.activeElement?.dataset.navKey === ${JSON.stringify(k)}`, 'foco em ' + k), has = k => js(`!!document.querySelector('[data-nav-key="${k}"]')`);
  const message = re => until(`${re}.test(document.querySelector('.ef-message').innerText)`, 'mensagem ' + re);
  const shot = async name => { const { data } = await cdp.sendCommand('Page.captureScreenshot', { format: 'png' }); fs.mkdirSync(path.join(__dirname, '../.captures'), { recursive: true }); fs.writeFileSync(path.join(__dirname, '../.captures', name + '.png'), Buffer.from(data, 'base64')); };
  const size = async (width, height) => { await cdp.sendCommand('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }); await wait(300); };
  const look = async patch => { await js(`window.__debug.settings(${JSON.stringify(patch)})`); await wait(350); };
  const tidy = async label => assert.deepEqual(await js(`(() => { const root = ${TOP}, bad = [], r = root.getBoundingClientRect();
    if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) bad.push('fora da janela');
    const list = [...root.querySelectorAll('button, h2, h3, p, .ef-tag')].filter(e => e.getClientRects().length);
    for (const e of list) if (e.scrollWidth > e.clientWidth + 3 && getComputedStyle(e).display !== 'inline') bad.push('cortado: ' + e.innerText.slice(0, 40));
    const foot = root.querySelector('footer').getBoundingClientRect(); if (foot.bottom > r.bottom + 1) bad.push('rodapé fora');
    const b = list.filter(e => e.tagName === 'BUTTON' && !e.closest('.list-body')).map(e => [e, e.getBoundingClientRect()]);
    b.forEach(([x, p], i) => b.slice(i + 1).forEach(([y, q]) => { if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 2 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 2) bad.push(x.innerText + ' sobre ' + y.innerText); }));
    return bad; })()`), [], label);
  /** Tamanhos, temas e texto grande da mesma tela. */
  const looks = async name => {
    await size(1280, 800); await tidy(name + ' 1280x800'); await shot(name); await look({ retroTheme: 'light', pcTheme: 'light' }); await shot(name + '-claro'); await look({ textScale: 130 }); await tidy(name + ' texto grande'); await shot(name + '-grande');
    await look({ retroTheme: 'dark', pcTheme: 'dark', textScale: 100 }); await size(800, 1280); await tidy(name + ' em pé'); await shot(name + '-retrato'); await size(1920, 1080); await tidy(name + ' 1080p');
  };
  const { DEMO } = { DEMO: await js('window.api.emulatorFolders()') }, calls = [];
  const answer = (channel, fn) => { ipcMain.removeHandler(channel); ipcMain.handle(channel, (_, ...args) => { calls.push([channel, ...args]); return fn(...args); }); };
  const account = { state: 'connected', name: 'conta de teste', ownKey: false };
  const place = (n, emulator, label, match = null, problem) => ({ token: 't' + n, key: 'emu:demo:' + n, emulator, label, path: 'Pasta de teste ' + n, files: 3, bytes: 4e6, newest: Date.UTC(2026, 11, 20), match, ...(problem && { problem }) });
  const plan = places => ({ account, places, games: [{ id: 'nuvem-1', name: 'Dolphin - GameCube', same: true, when: Date.UTC(2026, 11, 1), bytes: 3e6, files: 2, device: 'Steam Deck' }], done: [], missing: [], notes: [] });
  let next = DEMO; answer('emulatorFolders:state', () => next);

  // ---------- Entradas ----------
  await js("window.__debug.go('settings-nuvem')"); await until("!!document.querySelector('[data-nav-key=set-emulator-folders]')", 'entrada em Saves e nuvem');
  await click('set-emulator-folders'); await at('ef-fix'); await press('Escape'); await at('set-emulator-folders');
  await js("window.__debug.go('retro-emus')"); await until("!!document.querySelector('[data-nav-key=rs-folders-open]')", 'aviso na aba'); await until("/Dá para arrumar sozinho: Dolphin\\. Precisa de você: melonDS e Emulador antigo\\./.test(document.body.innerText)", 'resumo na aba');
  await click('rs-folders-emu-demo0005'); await at('ef-emu-emu-demo0005'); await pad(1); await at('rs-folders-emu-demo0005');
  await click('rs-folders-open'); await at('ef-fix');

  // ---------- Lista ----------
  assert.match(await says(), /O launcher arruma 1 sozinho · 2 precisam de você/); await looks('pastas-lista');
  assert.match(await js("document.querySelector('[data-nav-key=ef-emu-emu-demo0001]').getAttribute('aria-label')"), /PCSX2: Tudo certo\. 16 saves · na nuvem/);
  const detail = async id => { await js(`document.querySelector('[data-nav-key="ef-emu-${id}"]').focus()`); await wait(80); return js("document.querySelector('.ef-detail').innerText"); };
  assert.match(await detail('emu-demo0001'), /Pasta achada[\s\S]*Na nuvem[\s\S]*PCSX2 › memcards[\s\S]*2 saves · última mudança[\s\S]*Cuidada pelo GameModeSync/);
  assert.match(await detail('emu-demo0002'), /Fora da nuvem[\s\S]*Mudou de lugar[\s\S]*A nuvem parou/); await size(1280, 800); await tidy('mudou de lugar'); await shot('pastas-mudou');
  assert.match(await detail('emu-demo0003'), /Ainda não nasceu[\s\S]*Aparece sozinha/); assert.match(await detail('emu-demo0004'), /Junto dos jogos/); assert.match(await detail('emu-demo0005'), /Não achada/); await shot('pastas-nao-achada');
  assert.match(await detail('emu-demo0007'), /mandou esquecer/); await size(1920, 1080);
  assert.doesNotMatch(await says(), /[A-Z]:\\/, 'nenhum caminho na tela');
  // Tudo alcançável pelo direcional.
  const seen = new Set(), queue = ['ef-fix'];
  while (queue.length) { const k = queue.shift(); if (seen.has(k)) continue; seen.add(k); for (const d of [12, 13, 14, 15]) { if (!await has(k)) await detail('emu-' + k.match(/demo\d{4}/)?.[0]); await js(`document.querySelector('[data-nav-key="${k}"]').focus()`); await pad(d); const n = await key(); if (n && !seen.has(n)) queue.push(n); } }
  for (const k of ['ef-close', 'ef-emu-emu-demo0007', 'ef-choose-emu-demo0005-saves', 'ef-relink-emu-demo0002-wii', 'ef-home-emu-demo0004-saves']) assert.ok(seen.has(k), 'fora do alcance: ' + k);

  // Pasta já achada também dá para trocar, sem esconder o "Ligar de novo".
  for (const k of ['ef-choose-emu-demo0001-saves', 'ef-choose-emu-demo0002-wii', 'ef-choose-emu-demo0003-states']) assert.ok(seen.has(k), 'fora do alcance: ' + k);
  assert.match(await detail('emu-demo0002'), /Ligar de novo[\s\S]*Não é esta\? Escolher pasta/); assert.doesNotMatch(await detail('emu-demo0004'), /Escolher pasta/);
  answer('emulatorFolders:choose', () => ({ status: 'wrong', why: 'Não reconheci saves do Dolphin nessa pasta.', anyway: { token: 'w', name: 'Outra › coisa', saves: 0, newest: 0 } })); answer('emulatorFolders:use', () => ({ status: 'done', label: 'Saves do Wii', name: 'Outra › coisa', saves: 0, adjusted: false, view: DEMO }));
  await detail('emu-demo0002'); await click('ef-choose-emu-demo0002-wii'); await at('ef-again'); assert.deepEqual(calls.at(-1), ['emulatorFolders:choose', 'emu-demo0002', 'wii']); await pad(1); await at('ef-choose-emu-demo0002-wii');
  await click('ef-choose-emu-demo0002-wii'); await at('ef-again'); await click('ef-anyway'); await message(/Dolphin · Saves do Wii: pasta escolhida, Outra › coisa/); assert.deepEqual(calls.filter(c => c[0] === 'emulatorFolders:use').at(-1), ['emulatorFolders:use', 'w']); calls.length = 0;

  // ---------- Escolher pasta ----------
  const old = { emulator: 'emu-demo0005', slug: 'saves' }, choose = 'ef-choose-emu-demo0005-saves', option = (n, name) => ({ token: 'op' + n, name, saves: n, newest: Date.UTC(2026, 11, 20) });
  await detail('emu-demo0005'); answer('emulatorFolders:choose', () => null); await click(choose); await at(choose);
  answer('emulatorFolders:choose', () => ({ status: 'wrong', why: 'Essa pasta tem os jogos, e não os saves.', suggestion: option(4, 'Antigo › saves') }));
  await click(choose); await at('ef-use'); assert.match(await says(), /tem os jogos, e não os saves[\s\S]*Antigo › saves[\s\S]*4 saves/); await looks('pastas-errada'); await pad(1); await at(choose);
  answer('emulatorFolders:choose', () => ({ status: 'wrong', why: 'Não reconheci saves nessa pasta.', anyway: option(0, 'Outra › coisa') })); await click(choose); await at('ef-again'); assert.ok(await has('ef-anyway'));
  answer('emulatorFolders:choose', () => ({ status: 'pick', options: [option(1, 'Um › saves'), option(2, 'Dois › saves')] })); await click('ef-again'); await at('ef-option-0'); await size(1280, 800); await tidy('várias pastas'); await shot('pastas-varias'); await size(1920, 1080);
  answer('emulatorFolders:use', () => { throw new Error('A pasta não existe mais.'); }); await click('ef-option-1'); await until(`/não existe mais/.test(${TOP}.innerText)`, 'erro dentro da janela');
  const solved = structuredClone(DEMO); Object.assign(solved.emulators[4].folders[0], { state: 'ok', cloud: 'off', name: 'Dois › saves', saves: 2, choose: false, need: '' }); solved.emulators[4].state = 'todo';
  answer('emulatorFolders:use', () => { next = solved; return { status: 'done', label: 'Saves', name: 'Dois › saves', saves: 2, adjusted: true, view: solved }; });
  await click('ef-option-1'); await message(/achei a pasta certa ali perto, Dois › saves\. 2 saves/); await at(choose);
  assert.deepEqual(calls.filter(c => c[0] === 'emulatorFolders:choose').at(-1), ['emulatorFolders:choose', old.emulator, old.slug]); assert.deepEqual(calls.at(-1)[0], 'emulatorFolders:use'); assert.equal(calls.filter(c => c[0] === 'emulatorFolders:use').at(-1)[1], 'op2');

  // ---------- Arrumar tudo e a lista de confirmação ----------
  answer('emulatorFolders:fix', () => ({ view: solved, filled: ['GameCube'], moved: ['Wii'], plan: null })); await click('ef-fix'); await message(/Atualizei a pasta de Wii\. Preparei a pasta de GameCube\./);
  answer('emulatorFolders:fix', () => ({ view: solved, filled: [], moved: [], plan: null, cloudError: 'Não consegui ler a nuvem agora.' })); await click('ef-fix'); await message(/Não consegui ler a nuvem/);
  answer('emulatorFolders:fix', () => ({ view: solved, filled: [], moved: [], plan: plan([place(1, 'Dolphin', 'Saves do GameCube', 'nuvem-1'), place(2, 'Emulador antigo', 'Saves'), place(3, 'mGBA', 'Saves'), place(4, 'Cemu', 'Saves', null, 'Essa pasta é grande demais.')]) }));
  await click('ef-fix'); await at('ec-ok'); assert.match(await says(), /Usar “Dolphin - GameCube” da nuvem[\s\S]*Ligar 3 pastas/); assert.equal(calls.some(c => c[0] === 'cloud:connect'), false, 'nada liga antes do sim'); await looks('pastas-confirmar');
  await js("document.querySelector('[data-nav-key=\"ec-on-emu:demo:3\"]').focus()"); await pad(0); await wait(100); await at('ec-on-emu:demo:3'); assert.equal(await js("document.activeElement.getAttribute('aria-checked')"), 'false'); assert.match(await says(), /Ligar 2 pastas/);
  answer('cloud:connect', token => { if (token === 't2') throw new Error('Sem internet.'); return { status: 'synced', detail: 'Em dia' }; });
  await click('ec-ok'); await at('ec-close'); assert.deepEqual(calls.filter(c => c[0] === 'cloud:connect'), [['cloud:connect', 't1', 'nuvem-1'], ['cloud:connect', 't2', null]], 'só as marcadas');
  assert.match(await says(), /Emulador antigo[\s\S]*Sem internet[\s\S]*Dolphin[\s\S]*Na nuvem/, 'o que falhou vem primeiro'); await shot('pastas-resultado'); await pad(0); await at('ef-fix');

  // ---------- Pasta com compactados: começa desmarcada e avisa ----------
  await press('Escape'); await at('rs-folders-open'); await click('rs-folders-open'); await at('ef-fix');
  answer('emulatorFolders:fix', () => ({ view: solved, filled: [], moved: [], plan: plan([place(1, 'Dolphin', 'Saves do GameCube', 'nuvem-1'), { ...place(5, 'Emulador antigo', 'Saves'), packs: 12 }]) }));
  await click('ef-fix'); await at('ec-ok'); assert.match(await says(), /Fica fora da nuvem[\s\S]*Tem 12 arquivos \.zip\/\.7z aqui\. Se forem jogos, eles também vão para o seu Drive\.[\s\S]*Ligar 1 pasta/); await looks('pastas-compactados');
  await js("document.querySelector('[data-nav-key=\"ec-on-emu:demo:5\"]').focus()"); await pad(0); await wait(100); assert.match(await says(), /Vai criar uma pasta nova na nuvem[\s\S]*Ligar 2 pastas/); await pad(1); await at('ef-fix');

  // ---------- A nuvem parou: ligar de novo ----------
  const relink = 'ef-relink-emu-demo0002-wii', folder = DEMO.emulators[1].folders[1], cloud = () => calls.filter(c => ['cloud:disconnect', 'cloud:connect'].includes(c[0])); next = DEMO; calls.length = 0;
  const linked = structuredClone(DEMO); linked.emulators[1].folders[1].cloud = 'on'; const loose = structuredClone(DEMO); loose.emulators[1].folders[1].cloud = 'off';
  const only = (match = 'nuvem-1') => ({ view: DEMO, filled: [], moved: [], plan: plan([{ ...place(9, 'Dolphin', 'Saves do Wii', match), key: folder.key }, place(1, 'Dolphin', 'Saves do GameCube')]) });
  const again = async view => { next = view; await press('Escape'); await at('rs-folders-open'); await click('rs-folders-open'); await at('ef-fix'); };
  const open = async () => { await detail('emu-demo0002'); await click(relink); await at('ef-relink-no'); };
  await again(DEMO); assert.match(await detail('emu-demo0002'), /A nuvem parou: o emulador usa outra pasta agora\. Nenhum save foi apagado\.[\s\S]*Ligar de novo/);
  await open(); assert.match(await says(), /Nenhum save é apagado/); await looks('pastas-religar'); await pad(0); await at(relink); assert.deepEqual(cloud(), [], 'nada muda sem o sim');
  answer('cloud:plan', () => { throw new Error('Sem internet.'); }); answer('cloud:disconnect', () => {});
  await open(); await click('ef-relink-yes'); await until(`/Sem internet/.test(${TOP}.innerText)`, 'erro'); assert.deepEqual(cloud(), [], 'sem ler a nuvem, a ligação fica'); await pad(1); await at(relink);
  // Só esta pasta na confirmação, e a ligação só depois dela.
  answer('cloud:plan', () => plan([])); answer('emulatorFolders:fix', () => only()); answer('cloud:connect', () => { next = linked; return { status: 'synced', detail: 'Em dia' }; });
  await open(); await click('ef-relink-yes'); await at('ec-ok'); assert.match(await says(), /Dolphin · Saves do Wii[\s\S]*Usar “Dolphin - GameCube” da nuvem[\s\S]*Ligar 1 pasta/); assert.doesNotMatch(await says(), /Saves do GameCube/); assert.deepEqual(cloud(), [['cloud:disconnect', folder.key]]);
  await click('ec-ok'); await at('ec-close'); assert.deepEqual(cloud(), [['cloud:disconnect', folder.key], ['cloud:connect', 't9', 'nuvem-1']]); await click('ec-close'); await at('ef-emu-emu-demo0002'); await until(`!document.querySelector('[data-nav-key="${relink}"]')`, 'ligada de novo');
  // Saves diferentes: a pergunta de sempre.
  answer('cloud:connect', () => { next = linked; return { status: 'conflict', detail: 'Os saves são diferentes.', local: { when: Date.UTC(2026, 11, 20), files: 3, bytes: 4e6, device: 'Este PC' }, cloud: { when: Date.UTC(2026, 11, 1), files: 2, bytes: 3e6, device: 'Steam Deck' } }; });
  await again(DEMO); await open(); await click('ef-relink-yes'); await at('ec-ok'); await click('ec-ok'); await at('cloud-choose-cancel'); await pad(1); await at('ec-close'); await pad(1); await at('ef-emu-emu-demo0002');
  // Fechou a confirmação: diz que ficou fora da nuvem.
  await again(DEMO); answer('cloud:disconnect', () => { next = loose; }); await open(); await click('ef-relink-yes'); await at('ec-ok'); await pad(1); await message(/Fora da nuvem por enquanto: Dolphin · Saves do Wii\. Nenhum save foi apagado/);
  await again(DEMO); answer('emulatorFolders:fix', () => { throw new Error('Feche o jogo antes.'); }); await open(); await click('ef-relink-yes'); await message(/a ligação antiga saiu[\s\S]*Feche o jogo antes[\s\S]*continuam neste PC e na nuvem/);

  // ---------- Console que manteve a pasta escolhida à mão ----------
  await again(DEMO); await detail('emu-demo0005'); answer('emulatorFolders:choose', () => ({ status: 'done', label: 'Saves', name: 'Antigo › saves', saves: 4, adjusted: false, view: DEMO, kept: ['Wii'], note: 'Wii: continua com a pasta que já tinha. Para trocar, mude nas opções do console.' }));
  await click(choose); await message(/pasta escolhida, Antigo › saves\. 4 saves\. Wii: continua com a pasta que já tinha/);

  // ---------- Guardar saves na minha pasta termina na nuvem ----------
  const home = 'ef-home-emu-demo0004-saves', melon = structuredClone(DEMO); Object.assign(melon.emulators[3].folders[0], { state: 'ok', cloud: 'off', name: 'melonDS › saves', saves: 6, need: '', key: 'emu:demo:melon' });
  answer('retro:saveHome', () => ({ root: 'Pasta de teste', busy: false, items: [{ id: 'emu-demo0004', status: 'ready', note: '' }] }));
  answer('retro:saveHomeReview', () => ({ token: 'h', name: 'melonDS', undo: false, config: 'melonDS.toml', moves: [], copyFiles: 6, copyBytes: 3e6, free: 9e9, replaced: 0, kept: 0, changes: [], links: [], notes: [], running: false }));
  answer('retro:saveHomeApply', () => { next = melon; return { copied: 6, replaced: 0, kept: 0, left: 0, unlinked: 0 }; }); calls.length = 0;
  answer('emulatorFolders:fix', () => ({ view: melon, filled: [], moved: [], plan: plan([{ ...place(7, 'melonDS', 'Saves'), key: 'emu:demo:melon' }]) })); answer('cloud:connect', () => { melon.emulators[3].folders[0].cloud = 'on'; return { status: 'synced', detail: 'Em dia' }; });
  await detail('emu-demo0004'); await click(home); await at('rs-home-cancel'); await until("document.querySelector('[data-nav-key=rs-home-ok]')?.disabled === false", 'revisão'); await click('rs-home-ok'); await at('ef-relink-no'); assert.match(await says(), /Ligar a nuvem na pasta nova\?[\s\S]*melonDS · Saves[\s\S]*Nenhum save é apagado/); await looks('pastas-nuvem-nova');
  await click('ef-relink-yes'); await at('ec-ok'); await click('ec-ok'); await at('ec-close'); await click('ec-close'); await at('ef-emu-emu-demo0004'); assert.deepEqual(cloud(), [['cloud:connect', 't7', null]], 'estava fora da nuvem: não há o que soltar');

  // ---------- O mesmo caminho em Saves e nuvem ----------
  next = DEMO; await press('Escape'); await at('rs-folders-open');
  answer('cloud:overview', () => ({ account, entries: [{ key: folder.key, name: 'Dolphin - Wii', status: 'error', detail: '', busy: false, at: 0 }], launcher: { on: false, at: 0, busy: false, error: '', folder: '' }, folder: '', waiting: [], syncApp: 0, syncGone: false }));
  await js("window.__debug.go('settings-nuvem')"); const row = 'cloud-relink-' + folder.key; await until(`!!document.querySelector('[data-nav-key="${row}"]')`, 'pasta parada na lista'); assert.match(await js("document.querySelector('.settings-pane').innerText"), /Dolphin - Wii[\s\S]*Parou[\s\S]*A nuvem parou: o emulador usa outra pasta agora/);
  await js(`document.querySelector('[data-nav-key="${row}"]').scrollIntoView({ block: 'center' })`); await wait(200); await shot('pastas-saves-e-nuvem'); await click(row); await at('ef-relink-no'); await pad(1); await at(row);
  await js("window.__debug.go('retro-emus')"); await until("!!document.querySelector('[data-nav-key=rs-folders-open]')", 'aba'); await click('rs-folders-open'); await at('ef-fix');

  // ---------- Sem conta, vazio e erro ----------
  next = { ...DEMO, account: { state: 'signed-out', ownKey: false } }; await press('Escape'); await at('rs-folders-open'); await click('rs-folders-open'); await at('ef-fix'); await until("!!document.querySelector('.ef-login [data-nav-key=cloud-login]')", 'como ligar a conta'); assert.equal(await has(relink), false); await looks('pastas-sem-conta');
  answer('emulatorFolders:fix', () => ({ view: next, filled: ['GameCube'], moved: [], plan: null })); await click('ef-fix'); await message(/Preparei a pasta de GameCube\. Para guardar os saves na nuvem, entre no Google/); await press('Escape'); await at('rs-folders-open');
  next = { account, emulators: [], todo: false }; await js("window.__debug.go('settings-nuvem')"); await until("!!document.querySelector('[data-nav-key=set-emulator-folders]')", 'configurações'); await click('set-emulator-folders'); await at('ef-close'); assert.match(await says(), /Nenhum emulador cadastrado ainda/); await press('Escape');
  answer('emulatorFolders:state', () => { throw new Error('Não deu para ler.'); }); await click('set-emulator-folders'); await until(`/Não deu para ler/.test(${TOP}.innerText)`, 'erro'); await at('ef-close'); await press('Escape'); await at('set-emulator-folders');
  console.log('Pastas de saves dos emuladores OK');
}, dir => {
  const names = ['PCSX2', 'Dolphin', 'Azahar', 'melonDS', 'Emulador antigo', 'xemu', 'Snes9x'], presets = ['pcsx2', 'dolphin', 'azahar', 'melonds', null, 'xemu', 'snes9x'], systems = [['ps2'], ['gc', 'wii'], ['n3ds'], ['nds'], ['nes'], ['xbox'], ['snes']];
  const emulators = names.map((name, i) => { const exe = path.join(dir, `emu${i}.exe`); fs.writeFileSync(exe, ''); return { id: `emu-demo000${i + 1}`, preset: presets[i], name, exe, args: ['{rom}'], workdir: null, systems: systems[i] }; });
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ version: 1, library: null, onboardingDone: true, migrated: true, userData: { favorites: [], progress: {} }, retro: { emulators, games: [], play: {}, systems: {} } }));
});
