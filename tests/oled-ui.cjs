// Depois de npm run build: escurecer, modo descanso, primeira entrada só acorda, opções de tela.
const assert = require('node:assert/strict');

require('./electron-ui.cjs')(__filename, async ({ js, wait, capture }) => {
  const key = k => js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}' }))`);
  const focused = () => js('document.activeElement?.dataset?.navKey ?? null');
  await js("window.__debug.go('home')");
  await wait(800);
  const before = await focused();
  await js("window.__debug.go('idle-dim')");
  await wait(300);
  assert.ok(await js("!!document.querySelector('.idle-dim')"), 'tela escurecida');
  await key('ArrowRight');
  await wait(200);
  assert.equal(await js("!!document.querySelector('.idle-dim')"), false, 'qualquer entrada volta');
  assert.equal(await focused(), before, 'a entrada que acorda não move o foco');
  await key('ArrowRight');
  await wait(200);
  assert.notEqual(await focused(), before, 'a próxima entrada funciona');

  await js("window.__debug.go('idle-rest')");
  await wait(1500);
  assert.ok(await js("!!document.querySelector('.idle-rest img')"), 'modo descanso com arte');
  assert.equal(await js("!!document.querySelector('.idle-rest .clock')"), false, 'sem relógio fixo');
  await capture('idle-rest');
  await js("document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))");
  await wait(200);
  assert.equal(await js("!!document.querySelector('.idle-rest')"), false, 'clique acorda');

  await js("window.__debug.playing(true)");
  await js("window.__debug.go('idle-rest')");
  await wait(200);
  await js("window.__debug.playing(false)");
  await key('Escape');

  await js("window.__debug.settings({ hideClock: true, hideHints: true, pixelShift: true, focusGlow: 'low', glass: 'high' })");
  await wait(300);
  assert.equal(await js("getComputedStyle(document.querySelector('.clock')).display"), 'none');
  assert.equal(await js("getComputedStyle(document.querySelector('.hints')).display"), 'none');
  assert.ok(await js("!!document.documentElement.style.getPropertyValue('--shift-x')"), 'pixel shift ativo');
  await js("window.__debug.settings({ hideClock: false, hideHints: false, pixelShift: false })");
  await wait(300);
  assert.equal(await js("document.documentElement.style.getPropertyValue('--shift-x')"), '');
  console.log('Tela OLED e descanso OK');
});
