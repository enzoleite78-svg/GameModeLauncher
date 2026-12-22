// Depois de npm run build: aba Discord com uma página falsa em https://discord.com (sem rede).
const assert = require('node:assert/strict');
const electron = require('electron');

// Um botão toca áudio para simular a voz de uma chamada.
const page = `<!doctype html><title>Discord de teste</title><body style="background:#313338;color:#fff;font:20px sans-serif">
<p>Discord de teste</p><input id="msg" onkeydown="window.keys=(window.keys||'')+event.key+' '"><p id="chat" style="margin-top:300px">conversa</p><button id="call" onclick="const a=new AudioContext(),o=a.createOscillator(),g=a.createGain();g.gain.value=.02;o.connect(g).connect(a.destination);o.start();window.call=a">Chamada</button></body>`;

require('./electron-ui.cjs')(__filename, async ({ js, wait, click, key, press, capture }) => {
  const { BrowserWindow, session } = electron;
  session.fromPartition('persist:discord').protocol.handle('https', req =>
    new URL(req.url).hostname === 'discord.com' ? new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8' } })
      : new Response('fora', { status: 404 }));
  const win = BrowserWindow.getAllWindows()[0];
  const view = () => win.contentView.children[0];
  const state = () => js('window.api.discordState()');
  const until = async (check, label) => {
    for (let i = 0; i < 80; i++) { if (await check()) return; await wait(100); }
    assert.fail(label);
  };

  await js("window.__debug.go('home')");
  await wait(400);
  // A aba aparece no topo e a vista só nasce quando ela é escolhida.
  assert.ok(await js("!!document.querySelector('[data-nav-key=tab-discord]')"), 'aba no topo');
  assert.equal(win.contentView.children.length, 0);
  await click('tab-discord');
  await until(async () => (await state()).phase === 'ready', 'Discord carregado');
  assert.equal(view().webContents.getURL(), 'https://discord.com/app');
  assert.doesNotMatch(view().webContents.getUserAgent(), /Electron|gamemodelauncher/i);
  await capture('discord-tab');

  // Navegação para fora do Discord é barrada na vista.
  await view().webContents.executeJavaScript("location.href='https://example.com/'", true).catch(() => {});
  await wait(400);
  assert.equal(view().webContents.getURL(), 'https://discord.com/app');
  // Câmera negada, microfone liberado.
  const perm = q => view().webContents.executeJavaScript(`navigator.permissions.query({name:'${q}'}).then(r=>r.state)`, true);
  assert.equal(await perm('camera'), 'denied');

  // "Usar o Discord" passa o foco para dentro; Esc devolve ao launcher.
  await click('discord-use');
  await until(async () => (await state()).focused, 'Foco dentro do Discord');
  view().webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  await until(async () => !(await state()).focused, 'Esc devolve o foco');

  // Clique do controle num campo abre o teclado do launcher, que escreve no site.
  const site = code => view().webContents.executeJavaScript(code, true);
  const clickOn = async id => {
    const [x, y] = await site(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return [Math.round(r.x + 8), Math.round(r.y + 8)]; })()`);
    for (const type of ['mouseDown', 'mouseUp']) view().webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 });
    await wait(300);
  };
  await click('discord-use');
  await until(async () => (await state()).focused, 'Foco dentro do Discord de novo');
  await clickOn('msg');
  assert.ok(!(await state()).typing, 'clique do mouse físico não abre o teclado');
  process.env.UI_PAD_CLICK = '1';
  await clickOn('chat');
  assert.ok(!(await state()).typing, 'clicar na conversa não abre o teclado');
  const full = view().getBounds().height;
  await clickOn('msg');
  await until(async () => (await state()).typing, 'Teclado aberto');
  await until(() => js("document.activeElement?.dataset.navKey==='key-0'"), 'Foco no teclado');
  await until(() => view().getBounds().height < full - 100, 'Site encolhe para o teclado');
  await click('shift'); await click('key-0'); await click('space'); await click('key-1');
  await until(async () => await site("document.getElementById('msg').value") === 'a b', 'Texto chegou ao site');
  await click('erase');
  await until(async () => await site("document.getElementById('msg').value") === 'a ', 'Apagar chegou ao site');
  await click('enter');
  await until(async () => /Enter/.test(await site('window.keys')), 'Enter chegou ao site');
  await capture('discord-keyboard');
  assert.equal(await js("window.api.discordKey('F5')"), false);
  await click('done');
  await until(async () => (await state()).focused && !(await state()).typing, 'Pronto volta ao site');
  view().webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  await until(async () => !(await state()).focused, 'Esc devolve o foco outra vez');

  // Sair sem chamada destrói a vista.
  await click('discord-back');
  await until(async () => (await state()).phase === 'closed', 'Vista destruída ao sair');
  assert.equal(win.contentView.children.length, 0);

  // Em chamada (áudio tocando), sair mantém a vista viva em segundo plano, com o aviso no topo.
  await click('tab-discord');
  await until(async () => (await state()).phase === 'ready', 'Discord reaberto');
  await view().webContents.executeJavaScript("document.getElementById('call').click()", true);
  await until(async () => (await state()).call, 'Chamada detectada');
  await click('discord-back');
  await until(async () => (await state()).background, 'Segundo plano durante a chamada');
  assert.equal(win.contentView.children.length, 0);
  assert.notEqual((await state()).phase, 'closed');
  assert.ok(await js("!!document.querySelector('[data-nav-key=discord-call]')"), 'aviso Em chamada');
  await capture('discord-call');

  // Voltar pelo aviso reaproveita a mesma vista; o ✕ encerra de vez.
  await click('discord-call');
  await until(async () => win.contentView.children.length === 1, 'Volta para a chamada');
  await click('discord-back');
  await until(async () => (await state()).background, 'Segundo plano de novo');
  await click('discord-call-end');
  await until(async () => (await state()).phase === 'closed', 'Encerrar destrói a vista');
  assert.ok(!await js("!!document.querySelector('[data-nav-key=discord-call]')"));

  // Desligar a opção tira a aba do topo.
  await js("window.__debug.settings({ discordTab: false })");
  await wait(300);
  assert.ok(!await js("!!document.querySelector('[data-nav-key=tab-discord]')"));
  await press('Escape');
});
