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
}, () => {
  let calls = 0;
  shell.openExternal = async url => {
    assert.equal(url, 'steam://open/settings');
    if (++calls === 2) throw new Error('Protocolo indisponível no teste.');
  };
});
