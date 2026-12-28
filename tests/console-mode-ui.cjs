// Modo Console: a ponte e as telas, com registro, reinício e área de trabalho de mentira.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
process.env.CONSOLE_FIXTURE = '1';
// `over` muda o que a tela lê; `slow` segura a resposta; `fail` recusa o pedido; o arquivo `stuck` faz a área de trabalho não abrir.
const gate = { calls: [], over: null, slow: 0, fail: '' };
require('./electron-ui.cjs')(__filename, async ({ js, key, click, pad, wait, capture }) => {
  const ask = change => js(`window.api.consoleMode(${change ? JSON.stringify(change) : ''}).catch(e => ({ error: e.message }))`);
  const until = async code => { for (let i = 0; i < 50 && !await js(code); i++) await wait(100); assert.ok(await js(code), code); };
  const has = id => js(`!!document.querySelector('[data-nav-key="${id}"]')`);
  const text = where => js(`document.querySelector('${where}')?.innerText ?? ''`);
  const on = id => js(`document.querySelector('[data-nav-key="${id}"]').getAttribute('aria-checked')`);
  const asked = kind => gate.calls.filter(c => c.kind === kind).length;
  const page = async () => { await js("window.__debug.go('home')"); await wait(150); await js("window.__debug.go('settings-sistema')"); await until("!!document.querySelector('[data-nav-key=set-console-mode]')"); await click('set-console-mode'); await until("!!document.querySelector('.console-about')"); await wait(80); };

  const rescue = /Se a tela ficar vazia: Ctrl \+ Shift \+ Esc, escolha GameModeLauncher e Finalizar tarefa\. A área de trabalho volta\. Tenha um teclado por perto\./;
  const stuck = path.join(process.env.UI_PROFILE, 'sem-area');
  // ---- A ponte ----
  let s = await ask();
  assert.deepEqual([s.supported, s.reason, s.armed, s.always, s.desktopless], [true, null, false, false, true]);
  assert.equal(await js("window.api.system('state').then(r => r.state.desktopless)"), true);
  assert.ok(s.samples.console.processes > 0); assert.equal(s.apps.length, 3); assert.ok(!/[A-Z]:\\|\.exe/i.test(JSON.stringify(s)));
  const [app, second] = s.apps.map(a => a.id);
  assert.match((await ask({ kind: 'keep', id: 'C:\\x.exe', on: true })).error, /não está mais na lista/);
  assert.match((await ask({ kind: 'formatar' })).error, /Opção inválida/);

  // ---- A página: foco no que importa e nada marcado sozinho ----
  await page();
  assert.equal(await key(), 'console-desktop');
  assert.match(await text('.console-start'), /Quando eu ligar o PC, abrir:[\s\S]*Área de trabalho normal[\s\S]*Modo Console/); assert.equal(await on('console-start-desktop'), 'true');
  assert.equal(await js("document.querySelectorAll('.console-tag').length"), 1);
  assert.match(await text(`[data-nav-key="console-app-${app}"]`), /GameModeSync\s*Sugerido/);
  assert.deepEqual([await on('console-app-' + app), await on('console-app-' + second), await on('console-start-console')], ['false', 'false', 'false']);
  assert.match(await text('[data-nav-key=console-samples]'), /Falta a da área de trabalho/);
  await capture('modo-console-sem-area');

  // ---- Confirmação: começa em Cancelar e B desiste ----
  for (const kind of ['restart', 'signout']) {
    await click('console-' + kind);
    assert.equal(await key(), 'console-no'); assert.match(await text('dialog[open]'), /programas abertos serão fechados/i); assert.match(await text('dialog[open]'), rescue); assert.doesNotMatch(await text('dialog[open]'), /download/);
    if (kind === 'restart') await capture('modo-console-confirmar');
    await pad(1); await wait(150);
    assert.equal(await key(), 'console-' + kind); assert.equal(asked(kind), 0);
    // Enquanto trabalha: sem botões para apertar duas vezes, e B não fecha.
    gate.slow = 700;
    await click('console-' + kind); await js("{ const b = document.querySelector('[data-nav-key=console-yes]'); b.click(); b.click(); }"); await wait(120);
    assert.equal(await key(), 'console-wait'); assert.equal(await has('console-yes'), false);
    await pad(1); await pad(0); await wait(60); assert.equal(await has('console-wait'), true);
    await until("!document.querySelector('dialog[open]')"); gate.slow = 0; await wait(80);
    assert.equal(asked(kind), 1);
    // O programa que segura o reinício: continua preparado e dá para cancelar.
    assert.equal(await key(), 'console-cancel'); assert.match(await text('.console-mode'), kind === 'restart' ? /está reiniciando/ : /saindo da conta/);
    assert.equal((await ask()).armed, true);
    await pad(0); await until("!document.querySelector('[data-nav-key=console-cancel]')"); await wait(80);
    assert.equal((await ask()).armed, false); assert.equal(await key(), 'console-desktop');
  }
  gate.fail = 'O Windows não aceitou reiniciar.';
  await click('console-restart'); await click('console-yes');
  assert.match(await text('dialog[open] [role=alert]'), /^O Windows não aceitou reiniciar\.$/); assert.equal(await key(), 'console-no');
  await pad(1); await wait(150); assert.equal(await key(), 'console-restart');

  // ---- Sempre e programas ----
  // Ligar pergunta antes e mostra a saída de emergência; B desiste sem pedir nada.
  const before = gate.calls.length;
  await click('console-start-desktop'); assert.equal(gate.calls.length, before, 'já é o normal');
  await click('console-start-console'); assert.equal(await key(), 'console-no'); assert.match(await text('dialog[open]'), rescue); await capture('modo-console-sempre');
  await pad(1); await wait(150); assert.equal(await key(), 'console-start-console'); assert.equal(gate.calls.length, before);
  gate.fail = 'O Windows não guardou o ajuste.';
  await click('console-start-console'); await click('console-yes');
  assert.equal(await on('console-start-console'), 'false'); assert.match(await text('dialog[open] [role=alert]'), /não guardou/); assert.equal(await key(), 'console-no');
  gate.fail = '';
  await click('console-yes'); await until("!document.querySelector('dialog[open]')"); await wait(80);
  assert.deepEqual([await on('console-start-console'), await on('console-start-desktop')], ['true', 'false']); assert.equal(await key(), 'console-start-console'); assert.equal(await js("!!document.querySelector('.console-mode [role=alert]')"), false);
  assert.match(await text('.console-mode'), /Cancelar também volta à área de trabalho normal/); await capture('modo-console-inicio');
  // “Área de trabalho normal” desliga na hora, sem perguntar.
  await click('console-start-desktop'); assert.deepEqual(gate.calls.at(-1), { kind: 'always', on: false }); s = await ask(); assert.deepEqual([s.always, s.armed], [false, false]); assert.equal(await on('console-start-desktop'), 'true');
  await click('console-start-console'); await click('console-yes'); await until("!document.querySelector('dialog[open]')"); await wait(80);
  await click('console-app-' + app); assert.equal(await on('console-app-' + app), 'true'); assert.equal((await ask()).apps[0].chosen, true);
  await click('console-app-' + app); assert.equal(await on('console-app-' + app), 'false');
  await click('console-cancel'); s = await ask(); assert.deepEqual([s.always, s.armed], [false, false]); assert.equal(await on('console-start-console'), 'false');

  // ---- Ícone na área de trabalho: um atalho de verdade, numa pasta do perfil de teste ----
  const icon = path.join(process.env.UI_PROFILE, 'area-de-trabalho', 'Modo Console.lnk'), { shell } = require('electron');
  assert.equal(await on('console-icon'), 'false'); assert.equal(fs.existsSync(icon), false);
  await click('console-icon'); assert.equal(await on('console-icon'), 'true'); assert.equal(await key(), 'console-icon');
  const link = shell.readShortcutLink(icon); assert.equal(link.target.toLowerCase(), process.execPath.toLowerCase()); assert.equal(link.args, '--modo-console'); assert.match(link.icon, /console\.ico$/); assert.ok(fs.existsSync(link.icon));
  await capture('modo-console-icone');
  await click('console-icon'); assert.equal(await on('console-icon'), 'false'); assert.equal(fs.existsSync(icon), false);
  await click('console-icon'); fs.rmSync(icon); await page(); assert.equal(await on('console-icon'), 'false', 'apagado à mão'); assert.equal(fs.existsSync(icon), false);
  shell.writeShortcutLink(icon, 'create', { target: process.execPath, args: '--outro' }); await page();
  assert.equal(await on('console-icon'), 'false'); assert.match(await text('[data-nav-key=console-icon]'), /não é deste launcher/); await click('console-icon'); assert.equal(shell.readShortcutLink(icon).args, '--outro'); assert.equal(gate.calls.at(-1).kind, 'icon');
  const icons = gate.calls.filter(c => c.kind === 'icon').length; await click('console-icon'); assert.equal(asked('icon'), icons); fs.rmSync(icon); await page();

  // ---- Todo item alcançado só pelo direcional, sem perder o foco ----
  await js("document.querySelector('[data-nav-key=console-back]').focus()");
  const seen = new Set();
  for (let i = 0; i < 18; i++) { seen.add(await key()); await pad(13); await wait(30); }
  for (const id of ['console-desktop', 'console-restart', 'console-signout', 'console-icon', 'console-app-' + second, 'console-samples', 'console-help', 'console-help-more']) assert.ok(seen.has(id), id + ' em ' + [...seen]);

  assert.ok(seen.has('console-start-desktop') || seen.has('console-start-console'));
  // A escolha vem antes de tudo; a ajuda, logo depois dos botões; e cada parte cabe na tela.
  const order = await js("[...document.querySelectorAll('.console-mode [data-nav]')].map(e => e.dataset.navKey)");
  assert.equal(order.indexOf('console-help'), order.indexOf('console-signout') + 1); assert.ok(order.indexOf('console-start-desktop') < order.indexOf('console-restart')); assert.ok(order.indexOf('console-start-console') < order.indexOf('console-icon') && order.indexOf('console-icon') < order.indexOf('console-restart'));
  assert.match(await text('[data-nav-key=console-help]'), /Não feche a janela preta[\s\S]*traz a área de trabalho/); assert.match(await text('[data-nav-key=console-help]'), /em segundos[\s\S]*até 2 minutos/);
  assert.ok((await text('[data-nav-key=console-help-more]')).includes('reg delete "HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon" /v Shell /f')); assert.match(await text('[data-nav-key=console-help-more]'), /uma janela pisca e fecha: é normal[\s\S]*Ctrl \+ Alt \+ Del[\s\S]*foto[\s\S]*Sem teclado[\s\S]*duas vezes/i);
  for (const scale of [100, 130]) {
    await js(`document.documentElement.style.setProperty('--text-scale', '${scale / 100}')`);
    for (const id of ['console-help', 'console-help-more']) { await js(`document.querySelector('[data-nav-key=${id}]').focus()`); await wait(400); assert.ok(await js(`(() => { const r = document.querySelector('[data-nav-key=${id}]').getBoundingClientRect(); return r.height < innerHeight * .8; })()`), id + ' em ' + scale); await capture(`modo-console-${id}-${scale}`); }
  }
  await js("document.querySelector('[data-nav-key=console-back]').focus()"); await js("document.querySelector('.console-mode .settings-pane').scrollTop = 0"); await wait(200); await capture('modo-console-inicio-130');
  await js("document.querySelector('[data-nav-key=console-icon]').focus()"); await wait(400); await capture('modo-console-icone-130');
  await click('console-start-console'); await capture('modo-console-sempre-130'); await pad(1); await wait(150); await js("document.documentElement.style.setProperty('--text-scale', '1')");

  // ---- Acesso rápido: primeiro item, mesmo com o módulo oculto; o erro não se perde ----
  await js("window.__debug.settings({ quickLayout: { order: ['summary','system','actions','pads','battery','network','storage','console','display','power','audio','wireless','cloud'], hidden: ['console'] } })");
  await js("window.__debug.go('home')"); await wait(200);
  await js("window.__debug.go('quick-tab-sistema')"); await until("!!document.querySelector('.quick-drawer [data-nav-key=system-desktop][data-main]')");
  assert.equal(await js("document.querySelector('.quick-body [data-nav]').dataset.navKey"), 'system-desktop');
  await capture('modo-console-acesso-rapido');
  fs.writeFileSync(stuck, ''); gate.slow = 700;
  await click('system-desktop'); assert.equal(await key(), 'system-cancel');
  await js("{ const b = document.querySelector('[data-nav-key=system-confirm]'); b.click(); b.click(); }"); await wait(120);
  assert.equal(await key(), 'system-wait'); await pad(1); await wait(60); assert.equal(await has('system-wait'), true);
  await capture('modo-console-esperando');
  await until("!document.querySelector('.system-confirm[open]')"); await wait(80); gate.slow = 0;
  assert.match(await text('.quick-drawer .system-message'), /área de trabalho não abriu/); assert.equal(await key(), 'system-desktop');
  assert.equal(asked('system-confirm'), 1); assert.equal(await has('notice-ok'), false);
  await pad(1); await wait(350); await pad(1); await wait(350);

  // ---- Pela página: erro, tentar de novo e sucesso ----
  await page();
  await click('console-desktop'); await click('console-yes');
  assert.match(await text('dialog[open] [role=alert]'), /área de trabalho não abriu/);
  fs.rmSync(stuck);
  await click('console-yes'); await until("!document.querySelector('dialog[open]')"); await wait(80);
  assert.equal(await has('console-desktop'), false); assert.equal(await key(), 'console-restart'); assert.equal((await ask()).desktopless, false);
  await pad(1); await wait(150); assert.equal(await key(), 'set-console-mode');

  // ---- As duas medidas, inclusive quando o Modo Console é pior ----
  const at = Date.UTC(2026, 0, 5, 15);
  gate.over = { samples: { console: { at, memoryMb: 6144, totalMb: 32768, processes: 139 }, desktop: { at, memoryMb: 5120, totalMb: 32768, processes: 210 } } };
  await page();
  assert.match(await text('.console-versus'), /1,0 GB de memória a mais e 71 processos a menos/); assert.match(await text('.console-sample'), /05\/01\/2026/);

  // ---- “Sempre” em pausa: aparece desligado, explica, e um toque liga de novo ----
  gate.over = { always: true, paused: true, armed: false, notes: ['Aviso da pausa.'] };
  await page(); assert.equal(await on('console-start-console'), 'false'); assert.match(await text('[data-nav-key=console-start-console]'), /Em pausa[\s\S]*Escolha de novo para retomar/); assert.match(await text('.console-mode'), /Aviso da pausa/);
  await capture('modo-console-em-pausa');
  // Em pausa, mas armado por “Reiniciar no Modo Console”: a faixa diz a próxima entrada, e a escolha segue em pausa.
  gate.over = { always: true, paused: true, armed: true, notes: [] }; await page(); assert.equal(await on('console-start-console'), 'false'); assert.match(await text('[data-nav-key=console-start-console]'), /Em pausa/);
  assert.match(await text('.console-mode'), /A próxima entrada será no Modo Console[\s\S]*Vale para uma entrada só/); assert.doesNotMatch(await text('.console-mode'), /entrada no Windows será a normal|ainda não está preparado/);
  // Escolhido, mas sem preparo no Windows: não aparece como se valesse.
  gate.over = { always: true, paused: false, armed: false, notes: [] }; await page(); assert.equal(await on('console-start-desktop'), 'true'); assert.match(await text('.console-start'), /ainda não está preparado/);
  gate.over = null; await click('console-start-console'); await click('console-yes'); await until("!document.querySelector('dialog[open]')"); await wait(80);
  assert.deepEqual(gate.calls.at(-1), { kind: 'always', on: true }); assert.equal(await on('console-start-console'), 'true');
  await click('console-cancel'); await wait(150);

  // ---- Sem suporte: o motivo e nenhum botão morto ----
  gate.over = { supported: false, reason: 'Outro programa já toma o lugar da área de trabalho neste PC. Nada foi mudado.', apps: [], notes: ['Aviso de teste.'], icon: { on: false, reason: 'Só funciona no launcher instalado.' } };
  await page();
  assert.match(await text('.console-mode'), /Outro programa já toma/); assert.match(await text('.console-mode'), /Aviso de teste/);
  assert.deepEqual(await js("[...document.querySelectorAll('.console-mode [data-nav]')].map(e => e.dataset.navKey)"), ['console-back', 'console-icon']); assert.equal(await key(), 'console-back'); assert.match(await text('[data-nav-key=console-icon]'), /Só funciona no launcher instalado/);
  await capture('modo-console-sem-suporte');
  // Modo seguro: não arma, mas deixa desligar o “Sempre”.
  gate.over = { supported: false, reason: 'Indisponível no modo seguro.', always: true, armed: true, apps: [] };
  await page(); assert.equal(await on('console-start-console'), 'true'); assert.equal(await has('console-restart'), false);
  await click('console-start-desktop'); assert.deepEqual(gate.calls.at(-1), { kind: 'always', on: false });
  gate.over = null;

  // ---- Falha pedida no menu sobre o jogo: o launcher mostra o aviso ----
  await js("window.__debug.go('home')"); await wait(250);
  const [win] = require('electron').BrowserWindow.getAllWindows();
  win.webContents.send('system:notice', 'A área de trabalho não abriu.'); await until("!!document.querySelector('[data-nav-key=notice-ok]')");
  assert.equal(await key(), 'notice-ok'); await pad(1); await wait(150); assert.equal(await has('notice-ok'), false);

  // ---- Pelo acesso rápido, com sucesso: o launcher sai da frente ----
  gate.over = { desktopless: true };
  await js("window.__debug.go('quick-tab-sistema')"); await until("!!document.querySelector('.quick-drawer [data-nav-key=system-desktop][data-main]')");
  await click('system-desktop'); gate.over = null; await click('system-confirm');
  for (let i = 0; i < 30 && !win.isMinimized(); i++) await wait(100);
  assert.equal(win.isMinimized(), true); win.restore(); await until("!document.querySelector('.system-confirm[open]')");
  // O painel relê o estado do Windows logo depois de fechar a confirmação.
  await until("!document.querySelector('[data-nav-key=system-desktop][data-main]')");
  console.log('Modo Console: ok');
  // ---- Fechar a janela principal encerra o launcher, mesmo com um aviso escondido ----
  const { app: main, BrowserWindow } = require('electron'), hidden = new BrowserWindow({ show: false });
  let quitting = false; main.once('before-quit', () => { quitting = true; });
  win.close(); for (let i = 0; i < 20 && !quitting; i++) await wait(50);
  assert.ok(quitting, 'o launcher ficou aberto sem tela'); if (!hidden.isDestroyed()) hidden.destroy();
}, () => {
  const { ipcMain } = require('electron'), handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, run) => handle(channel, channel !== 'console:mode' && channel !== 'system:command' ? run : async (event, ...args) => {
    const change = channel === 'console:mode' ? args[0] : args[0] === 'confirm' ? { kind: 'system-confirm' } : undefined;
    if (change) {
      gate.calls.push(change);
      if (gate.slow) await new Promise(r => setTimeout(r, gate.slow));
      if (gate.fail) throw new Error(gate.fail);
    }
    const result = await run(event, ...args);
    if (!gate.over) return result;
    if (channel === 'console:mode') return { ...result, ...gate.over };
    return result.state && 'desktopless' in gate.over ? { state: { ...result.state, desktopless: gate.over.desktopless } } : result;
  });
});
