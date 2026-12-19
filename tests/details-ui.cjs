// Depois de npm run build: aba Detalhes com site falso em https://site.test (sem rede).
const assert = require('node:assert/strict');
const electron = require('electron');
const opened = [];

require('./electron-ui.cjs')(__filename, async ({ js, wait, press, capture }) => {
  const { BrowserWindow, session } = electron;
  const pages = {
    'https://site.test/': '<title>Início do site</title><h1>Site</h1><a href="/dois">dois</a><div style="height:4000px"></div>',
    'https://site.test/dois': '<title>Página dois</title><h1>Dois</h1>',
  };
  session.fromPartition('persist:details').protocol.handle('https', req => {
    const body = pages[req.url.split('#')[0]];
    return body ? new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } })
      : new Response('fora', { status: 404 });
  });
  const win = BrowserWindow.getAllWindows()[0];
  const view = () => win.contentView.children[0];
  const url = () => view()?.webContents.getURL();

  await js("window.__debug.go('details')");
  await wait(400);
  assert.ok(await js("!!document.querySelector('[data-nav-key=details-settings]')"), 'tela vazia sem endereço');
  assert.equal(win.contentView.children.length, 0);
  await js("window.__debug.settings({ detailsURL: 'https://site.test/' })");
  await wait(1500);
  assert.equal(win.contentView.children.length, 1, 'site aberto numa vista própria');
  assert.equal(url(), 'https://site.test/');
  const wc = view().webContents;
  assert.equal(await js('document.hasFocus()'), true, 'o launcher continua com o foco');
  assert.equal(wc.session, session.fromPartition('persist:details'));
  assert.equal(await wc.executeJavaScript('typeof require + typeof process'), 'undefinedundefined');
  assert.equal(await wc.executeJavaScript('Notification.requestPermission()'), 'denied');

  // sendInputEvent vai para a vista nativa quando ela existe; o teclado do launcher é simulado na página.
  const key = k => js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}' }))`);
  await key('ArrowDown');
  await wait(500);
  assert.ok(await wc.executeJavaScript('scrollY') > 0, 'direcional rola o site');

  await wc.executeJavaScript("location.href = '/dois'", true);
  await wait(800);
  assert.equal(url(), 'https://site.test/dois');
  await wc.executeJavaScript("location.href = 'https://outro.test/x'");
  await wait(800);
  assert.equal(url(), 'https://site.test/dois', 'outra origem não abre dentro da aba');
  assert.deepEqual(opened, ['https://outro.test/x'], 'outra origem vai para o navegador');
  await wc.executeJavaScript("window.open('https://site.test/')", true);
  await wait(800);
  assert.equal(BrowserWindow.getAllWindows().length, 1, 'sem janelas novas');
  assert.equal(url(), 'https://site.test/', 'pop-up da mesma origem abre na própria aba');

  await key('q');
  await wait(800);
  assert.equal(url(), 'https://site.test/dois', 'LB volta no histórico');
  await wait(300);
  assert.equal(await js("document.querySelector('[data-nav-key=details-back]').getAttribute('aria-disabled')"), 'false', 'barra mostra o histórico');
  await capture('details-site');

  await js("window.__debug.go('profile')");
  await wait(500);
  assert.equal(win.contentView.children.length, 0, 'modal esconde a vista nativa');
  await key('Escape');
  await wait(500);
  assert.equal(win.contentView.children.length, 1);
  await key('Escape');
  await wait(500);
  assert.equal(win.contentView.children.length, 0, 'B sai da aba');
  assert.ok(await js("document.querySelector('[data-nav-key=tab-home]').classList.contains('active')"));
  console.log('Aba Detalhes OK');
}, () => { electron.shell.openExternal = async url => { opened.push(url); }; });
