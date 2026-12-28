const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ID = 'local:3f0c1c52-6f0e-4d0e-9a51-0d6b7a2c9e11';
let toggle;
let game;
const registered = new Set();

require('./electron-ui.cjs')(__filename, async ({ js, wait }) => {
  const { BrowserWindow } = require('electron');
  async function open() {
    assert.equal(typeof toggle, 'function');
    toggle();
    // A segunda janela pode inicializar devagar sob carga; a mesma condição continua obrigatória.
    const deadline=Date.now()+60_000;
    while(Date.now()<deadline) {
      const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('#overlay'));
      if (win && win.isVisible() && !win.webContents.isLoading()) {
        const run = code => win.webContents.executeJavaScript(code);
        await run('navigator.getGamepads=()=>[];void 0');
        // Aguarda o primeiro foco do Windows após showInactive.
        await wait(200);
        const key = () => run('document.activeElement.dataset.navKey');
        const action = async a => { win.webContents.send('pause:action', a); await wait(120); };
        const click = async id => {
          // A troca de tela destrói o frame. Envia A sem aguardar JavaScript
          // nesse frame depois que o processo principal já fechou a janela.
          await run('document.querySelector("[data-nav-key=pause-' + id + ']").focus()');
          await action('accept');
        };
        for (let n = 0; n < 30 && !await key(); n++) await wait(100);
        assert.equal(await key(), 'pause-resume');
        await assert.rejects(run('window.api.getCatalog()'));
        return { win, run, key, action, click };
      }
      await wait(100);
    }
    assert.fail('O overlay não abriu');
  }
  // v1.1: fora de uma partida, Ctrl+Shift+Home não fica registrado no Windows.
  assert.ok(!registered.has('Control+Shift+Home'));
  assert.ok(!registered.has('Control+Shift+End'));
  // Um jogo de PC adicionado à mão: os do Retrô têm o Menu HOME (pause-skins-ui.cjs). Quem fica aberto é uma cópia do ping do Windows, sem janela.
  await js('window.api.launch(' + JSON.stringify(ID) + ')');
  for (let i = 0; i < 100 && !registered.has('Control+Shift+Home'); i++) await wait(100);
  assert.ok(registered.has('Control+Shift+Home') && registered.has('Control+Shift+End'));
  const inside = await open();
  assert.match(await inside.run('document.querySelector("h1").textContent'), /Aurora/);
  // O Windows empurra a janela para fora da barra de tarefas só um pouco depois de mostrar.
  await wait(300);
  const { screen } = require('electron');
  const cover = inside.win.getBounds(), { bounds: whole, scaleFactor } = screen.getDisplayMatching(cover);
  // Monitor com escala que começa num ponto que ela não divide (2560 a 300%): o Windows arredonda a largura para cima. A janela passa 1 unidade da borda direita e não deixa faixa descoberta.
  if (whole.x % scaleFactor && cover.width === whole.width + 1) cover.width--;
  assert.deepEqual(cover, whole, 'o pause cobre o monitor inteiro');
  await inside.action('right');
  assert.equal(await inside.key(), 'pause-capture');
  // Fechar pede confirmação e mostra o programa; cancelar não fecha nada.
  const asks = async (menu, text) => { for (let i = 0; i < 120 && !text.test(await menu.run('document.body.innerText')); i++) await wait(100); assert.match(await menu.run('document.body.innerText'), text); };
  await inside.click('close'); await asks(inside, /será perdido.*\.exe/i); await inside.click('cancel'); await wait(200);
  assert.equal(game.exitCode, null); assert.equal(inside.win.isDestroyed(), false);
  // O teclado só volta a valer depois da trava que evita o mesmo aperto chegar por duas fontes.
  await wait(750);
  inside.win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  await wait(300);
  assert.ok(inside.win.isDestroyed());
  const route = await open();
  await route.click('settings');
  for (let i = 0; i < 30 && !await js('!!document.querySelector(".settings-screen")'); i++) await wait(100);
  assert.ok(route.win.isDestroyed());
  assert.ok(await js('!!document.querySelector(".settings-screen")'));
  const home = await open();
  await home.click('home');
  for (let i = 0; i < 30 && await js('!!document.querySelector(".settings-screen")'); i++) await wait(100);
  assert.ok(home.win.isDestroyed());
  assert.ok(await js('!document.querySelector(".settings-screen")'));
  // O jogo sem janela recusa o pedido educado; o launcher avisa que está fechando e força sozinho.
  const end = await open();
  await end.click('close'); await asks(end, /\.exe/i); await end.click('confirm'); await asks(end, /Fechando o jogo/);
  assert.equal(await end.run('document.querySelectorAll(".pause-shade button").length'), 0); assert.equal(game.exitCode ?? game.signalCode, null);
  for (let i = 0; i < 120 && !end.win.isDestroyed(); i++) await wait(100);
  assert.ok(end.win.isDestroyed(), 'o menu fecha junto com o jogo'); assert.ok(game.exitCode !== null || game.signalCode, 'jogo fechado');
  // Ao fechar o jogo, os atalhos são devolvidos ao Windows.
  for (let i = 0; i < 150 && registered.has('Control+Shift+Home'); i++) await wait(100);
  assert.ok(!registered.has('Control+Shift+Home') && !registered.has('Control+Shift+End'));
  // O mesmo callback é o que o Guide usa fora da partida.
  // O documento do launcher não tem acesso ao canal privilegiado do pause.
  await assert.rejects(js("window.api.pause('state')"));
  const outside = await open();
  assert.ok(await outside.run('document.querySelector("[data-nav-key=pause-close]").disabled'));
  for (const id of ['suspend', 'shutdown']) {
    // Clica no botão específico, sem depender do foco do Windows entre dois IPCs.
    await outside.run('{const button=document.querySelector("[data-nav-key=pause-' + id + ']");button.focus();button.click();}');
    for(let i=0;i<30&&await outside.key()!=='pause-cancel';i++)await wait(100);
    assert.equal(await outside.key(),'pause-cancel');
    await outside.action('back');
    for(let i=0;i<30&&await outside.key()!=='pause-'+id;i++)await wait(100);
    assert.equal(await outside.key(),'pause-'+id);
  }
  await outside.action('back');
  assert.ok(outside.win.isDestroyed());

  console.log('Pause dentro e fora da partida, canais, rotas, foco e Voltar OK');
}, dir => {
  const { globalShortcut } = require('electron');
  globalShortcut.register = (key, cb) => {
    if (key === 'Control+Shift+Home') toggle = cb;
    registered.add(key);
    return true;
  };
  globalShortcut.unregister = key => { registered.delete(key); };
  const folder = path.join(fs.realpathSync(dir), 'Aurora'), exe = path.join(folder, 'aurora.exe');
  fs.mkdirSync(folder);
  fs.copyFileSync(path.join(process.env.SystemRoot, 'System32', 'PING.EXE'), exe);
  fs.writeFileSync(path.join(dir, 'local-games.json'), JSON.stringify({ version: 1, games: [{ id: ID, name: 'Aurora', exe, args: [], cwd: folder }] }));
  const cp = require('node:child_process');
  const spawn = cp.spawn;
  cp.spawn = (file, ...args) => {
    assert.doesNotMatch(file, /shutdown\.exe$/i);
    // Só o processo que este teste abriu pode ser encerrado.
    if (/taskkill\.exe$/i.test(file)) assert.deepEqual(args[0].slice(0, 2), ["/PID", String(game.pid)]);
    if (file.toLowerCase() !== exe.toLowerCase()) return spawn(file, ...args);
    // Fecha sozinho em 90 s se o teste for interrompido.
    return game = spawn(exe, ['-n', '90', '127.0.0.1'], { windowsHide: true, stdio: 'ignore' });
  };
  process.on('exit', () => game?.kill());
});
