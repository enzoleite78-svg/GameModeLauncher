// v1.8 pela tela: capa de instalar do Wii U, instalação no Cemu, saves na página do console e teste da nuvem. Sem rede e com pastas de mentira.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
process.env.RETRO_STABLE_MS ??= '50';
const ID = 'local:11111111-1111-4111-8111-111111111111';
let at;
require('./electron-ui.cjs')(__filename, async ({ js, key, click, press, wait, capture }) => {
  const until = async (code, what) => { for (let i = 0; i < 80; i++) { if (await js(code)) return; await wait(100); } await capture('wiiu-falha'); assert.fail('não apareceu: ' + what); };
  const has = k => `!!document.querySelector('[data-nav-key="${k}"]')`, dialog = "(document.querySelector('.folder-dialog')?.innerText ?? '')";
  await until('window.api.retroState().then(s => s.data.games.length === 2)', 'os dois jogos, sem a atualização');
  const games = await js('window.api.retroState().then(s => s.data.games.map(g => [g.id, g.title]))'), kirby = games.find(g => g[1] === 'Castelo Azul')[0];
  await js("window.__debug.go('retro')"); await until(has('rp-' + kirby), 'vitrine');
  await js(`document.querySelector('[data-nav-key="rp-${kirby}"]').focus()`); await until("!!document.querySelector('.rp-install.is-needed')", 'capa de instalar');
  await until("document.querySelector('.rp-gray img')?.naturalWidth > 0", 'capa cinza'); await wait(1200); await capture('wiiu-instalar');
  await js("window.__debug.settings({ retroLayout: 'classic' })"); await wait(900); await capture('wiiu-instalar-classico'); await js("window.__debug.settings({ retroLayout: 'vitrine' })"); await wait(300);
  await js(`document.querySelector('[data-nav-key="rp-${kirby}"]').focus()`); await press('Enter'); await until(has('wiiu-install'), 'ficha com instalar'); await wait(300); await capture('wiiu-ficha');
  await click('wiiu-install'); await until("document.activeElement.dataset.navKey === 'wiiu-yes'", 'confirmação'); await js("document.querySelector('[data-nav-key=wiiu-yes]').click(); 0"); await press('Escape');
  await js("window.vistos = []; new MutationObserver(() => { const t = document.querySelector('.rp-install.is-installing b')?.textContent; if (t && window.vistos.at(-1) !== t) window.vistos.push(t); }).observe(document.body, { subtree: true, childList: true, characterData: true }); 0");
  await until("!!document.querySelector('.rp-install.is-installing')", 'instalando'); 
  await until("(() => { const n = Number(/(\\d+)%/.exec(document.querySelector('.rp-install.is-installing b')?.textContent ?? '')?.[1]); return n >= 20; })()", 'progresso');
  await capture('wiiu-instalando');
  await until("!document.querySelector('.rp-install')", 'pronto');
  assert.ok((await js('window.vistos')).some(t => /INSTALANDO… \d+%/.test(t)));
  assert.ok(fs.existsSync(at('Cemu/mlc01/usr/title/0005000e/101abc00/code/app.xml'))); assert.ok(fs.existsSync(at('roms/Atualização/code/app.xml')));

  // Página do console: a pasta que falta tem símbolo de erro e botão.
  await js("window.__debug.go('retro-setup')"); await until(has('rs-sys-snes'), 'consoles'); await js(`document.querySelector('[data-nav-key="rs-sys-snes"]').focus()`);
  await until("/Saves na nuvem/i.test(document.querySelector('.rs-detail')?.innerText ?? '') && !!document.querySelector('.rs-cloud')", 'saves na página do console');
  assert.match(await js("document.querySelector('.rs-detail').innerText"), /Não achei a pasta/);
  assert.ok(await js("!!document.querySelector('[data-nav-key^=\"rs-place-\"]')")); assert.ok(await js(has('rs-system-cloud')));
  await js("document.querySelector('.rs-cloud').scrollIntoView({ block: 'center' })"); await wait(300); await capture('console-saves');
  await click('rs-system-cloud'); await until(has('ec-close'), 'escolher na nuvem'); await wait(200); await capture('console-nuvem'); await click('ec-close'); await wait(200);
  await js("window.__debug.settings({ retroTheme: 'light', pcTheme: 'light' })"); await wait(400); await js("document.querySelector('.rs-cloud').scrollIntoView({ block: 'center' })"); await wait(200); await capture('console-saves-claro');
  await js("window.__debug.settings({ retroTheme: 'dark', pcTheme: 'dark' })");

  // Teste de integridade na página do jogo.
  await js("window.__debug.go('library')"); await until(has('lib-' + ID), 'jogo'); await click('lib-' + ID); await until(has('game-cloud-test'), 'botão do teste'); await wait(400); await capture('teste-botao');
  await click('game-cloud-test'); await until("document.querySelectorAll('.cloud-test li').length > 0", 'resultado'); await wait(200); await capture('teste-resultado');
  assert.match(await js(dialog), /nuvem|saves/i); await press('Escape'); await until("!document.querySelector('.folder-dialog')", 'fechou'); await wait(150); assert.equal(await key(), 'game-cloud-test');
  await assert.rejects(js("window.api.cloudTest('C:/x')"), /inválido/i);
  console.log('Wii U OK');
}, dir => {
  at = p => path.join(dir, ...p.split('/'));
  const put = (file, body = '') => { fs.mkdirSync(path.dirname(at(file)), { recursive: true }); fs.writeFileSync(at(file), body); return at(file); };
  const w = 460, h = 640, dots = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) dots.set([200 - y / 5, 90 + 80 * Math.sin(x / 50), 60 + y / 4, 255], (y * w + x) * 4);
  const cover = require('electron').nativeImage.createFromBitmap(dots, { width: w, height: h }).toPNG();
  const title = (name, id, v, body) => { put(name + '/code/app.xml', `<app><title_id type="hexBinary">${id}</title_id><title_version type="hexBinary">${v}</title_version></app>`); put(name + '/code/main.rpx', 'x');
    put(name + '/meta/meta.xml', '<menu><product_code type="string">WUP-P-AXYE</product_code></menu>'); for (const [i, b] of body.entries()) put(`${name}/content/${i}.bin`, b); };
  title('roms/Castelo Azul [AXYE01]', '00050000101ABC00', '0010', ['x']); title('roms/Atualização', '0005000E101ABC00', '0020', Array(60).fill(Buffer.alloc(24 * 1024 * 1024, 7))); title('roms/Rio Verde [ABCE01]', '0005000010162D00', '0010', ['x']);
  put('roms/Castelo Azul [AXYE01].png', cover); put('roms/Rio Verde [ABCE01].png', cover);
  put('Cemu/Cemu.exe'); put('Cemu/settings.xml', '<content><mlc_path></mlc_path><GamePaths></GamePaths></content>'); put('Snes/snes9x.exe'); put('Snes/Saves/a.srm', 'save'); /* No Snes9x saves e estados dividem a pasta: só com outra configurada, e que ainda não existe, falta uma. */ put('Snes/snes9x.conf', 'Dir:Savestates = .\\Estados\n');
  put('local-games.json', JSON.stringify({ version: 1, games: [{ id: ID, name: 'Castelo Azul', exe: put('Jogos/Castelo/castelo.exe'), args: [], cwd: at('Jogos/Castelo') }] }));
  const emulators = [{ id: 'emu-0000cemu', preset: 'cemu', name: 'Cemu', exe: at('Cemu/Cemu.exe'), args: ['-f', '-g', '{rom}'], workdir: null, systems: ['wiiu'] }, { id: 'emu-000snes9', preset: 'snes9x', name: 'Snes9x', exe: at('Snes/snes9x.exe'), args: ['{rom}'], workdir: null, systems: ['snes'] }];
  put('catalog.json', JSON.stringify({ version: 1, library: null, migrated: true, onboardingDone: true, userData: { favorites: [], progress: {} },
    retro: { emulators, games: [], play: {}, systems: { wiiu: { dirs: [at('roms')], recursive: true, emulator: 'emu-0000cemu', alt: null }, snes: { dirs: [], recursive: false, emulator: 'emu-000snes9', alt: null } } } }));
});
