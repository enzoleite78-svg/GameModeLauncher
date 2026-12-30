const assert = require('node:assert/strict');
const { shell } = require('electron');

require('./electron-ui.cjs')(__filename, async ({ js, wait, click, key, pad, press }) => {
  await js("window.__debug.go('settings-social')");
  await wait(180);
  await click('set-steam-popup-help');
  assert.equal(await key(), 'steam-popup-open');
  const steps = await js("Array.from(document.querySelectorAll('.steam-popup-help li'), li => li.textContent)");
  assert.equal(steps.length, 3);
  assert.match(steps[2], /Conquista alcançada.*Exibir notificação visual/);

  // A abre o destino validado no main. O segundo acionamento simula ausência do protocolo.
  await pad(0);
  await wait(120);
  assert.equal(await key(), 'steam-popup-open');
  await pad(0);
  await wait(120);
  assert.equal(await js("document.querySelector('[data-nav-key=steam-popup-open]')"), null);
  assert.equal(await key(), 'steam-popup-back');
  assert.equal(await js("document.querySelectorAll('.steam-popup-help li').length"), 3);
  await pad(1);
  await wait(120);
  assert.equal(await key(), 'set-steam-popup-help');

  await press('Enter');
  await click('steam-popup-back');
  assert.equal(await key(), 'set-steam-popup-help');
  await press('Enter');
  await press('Escape');
  assert.equal(await key(), 'set-steam-popup-help');

  // "A Steam precisa da sua atenção": sempre na frente das outras janelas do launcher, com o foco nele.
  const web = require('electron').BrowserWindow.getAllWindows()[0].webContents;
  const warn = async (title = 'Conflito de nuvem') => { web.send('steam:attention', title); await wait(250); };
  const onTop = () => js("(() => { const d = document.querySelector('dialog.steam-attention'); return !!d && d.contains(document.elementFromPoint(innerWidth / 2, innerHeight / 2)) && d.contains(document.activeElement); })()");
  const gone = async text => assert.equal(await js("document.querySelector('.steam-attention')"), null, text);
  const opened = sel => js(`!!document.querySelector('${sel}')?.closest('dialog[open]')`);
  await js("window.__debug.go('home')"); await wait(300);
  await js("window.__debug.go('library')"); await wait(400);
  await js("window.__debug.go('profile')"); await wait(400);
  await js("document.querySelector('[data-nav-key=pick-icons]').focus()");
  for (const leave of [() => pad(1), () => press('Escape'), () => click('steam-dismiss'), () => click('steam-show')]) {
    await warn();
    assert.ok(await onTop(), 'o aviso fica na frente do Perfil e com o foco'); assert.equal(await key(), 'steam-show');
    await pad(14); await pad(12); await pad(13); await pad(4);
    assert.ok(await onTop(), 'o direcional não sai do aviso');
    await leave(); await wait(200);
    await gone('o aviso fechou'); assert.ok(await opened('.profile-panel'), 'o Perfil continua aberto');
    assert.equal(await key(), 'pick-icons', 'o foco volta para onde estava');
  }
  // O aviso repetido só troca o nome da janela.
  await warn(); await warn('Atualização'); assert.equal(await js("document.querySelectorAll('.steam-attention').length"), 1);
  assert.match(await js("document.querySelector('.steam-attention p').textContent"), /Atualização/);
  // A janela de baixo some sozinha: o aviso fica, e ao fechar o foco cai num item da tela.
  await js("window.__debug.go('home')"); await wait(400);
  if (await opened('.profile-panel')) await js("document.querySelector('.profile-panel').closest('dialog').querySelector('[data-nav-key=profile-close]')?.click()");
  await wait(200); assert.ok(!await opened('.profile-panel')); assert.ok(await onTop(), 'o aviso continua sem a janela de baixo');
  await pad(1); await wait(200); await gone('B fecha');
  assert.ok(await js("document.activeElement.hasAttribute('data-nav')"), 'o foco não some');
  // Outra janela abre depois do aviso: ela entra por baixo.
  await warn(); await js("window.__debug.go('profile')"); await wait(500);
  assert.ok(await opened('.profile-panel')); assert.ok(await onTop(), 'o aviso volta para a frente');
  await pad(1); await wait(200); await gone('B fecha só o aviso'); assert.ok(await opened('.profile-panel'));
  assert.ok(await js("!!document.activeElement.closest('dialog[open]') && document.activeElement.hasAttribute('data-nav')"), 'o foco fica no Perfil');
  await pad(1); await wait(200); assert.ok(!await opened('.profile-panel'), 'o próximo B fecha o Perfil');
  // Nas Configurações também.
  await js("window.__debug.go('settings-social')"); await wait(300); await js("document.querySelector('[data-nav-key=set-steam-popup-help]').focus()");
  await warn(); assert.ok(await onTop()); await pad(1); await wait(200); await gone('B fecha');
  assert.equal(await key(), 'set-steam-popup-help');
}, () => {
  let calls = 0;
  shell.openExternal = async url => {
    assert.equal(url, 'steam://open/settings');
    if (++calls === 2) throw new Error('Protocolo indisponível no teste.');
  };
});
