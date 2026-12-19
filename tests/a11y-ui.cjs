// Depois de npm run build: acessibilidade, fluidez, pausa com jogo e migração das preferências antigas.
const assert = require('node:assert/strict');

require('./electron-ui.cjs')(__filename, async ({ js: run, wait, catalog, capture }) => {
  const js = code => run(code).catch(() => { throw new Error('falhou: ' + code); });
  const root = name => js(`document.documentElement.getAttribute(${JSON.stringify(name)})`);
  const size = () => js('parseFloat(getComputedStyle(document.documentElement).fontSize)');
  await js("localStorage.setItem('ui-sound', 'off'); localStorage.setItem('trailer-autoplay', 'off'); setTimeout(() => location.reload(), 50)");
  await wait(2500);
  let saved = await catalog();
  assert.equal(saved.settings.sound, false, 'som antigo migrado');
  assert.equal(saved.settings.trailerAutoplay, false, 'trailer antigo migrado');
  assert.equal(await js("localStorage.getItem('ui-sound')"), null);
  await js("window.__debug.settings({ sound: true })");
  await js("localStorage.setItem('ui-sound', 'off'); setTimeout(() => location.reload(), 50)");
  await wait(2500);
  assert.equal((await catalog()).settings.sound, true, 'migração acontece uma vez só');

  const base = await size();
  await js("window.__debug.settings({ textScale: 130, contrast: true, fluidity: 'eco', repeat: 'slow' })");
  await wait(300);
  assert.ok(Math.abs(await size() / base - 1.3) < 0.02, 'texto 130%');
  assert.equal(await root('data-contrast'), '');
  assert.equal(await root('data-fluidity'), 'eco');
  assert.equal(await root('data-motion'), 'reduced', 'Econômico reduz movimento');
  await js("window.__debug.go('home')");
  await wait(600);
  assert.equal(await js("getComputedStyle(document.querySelector('.glass')).backdropFilter"), 'none');
  await capture('a11y-home');
  await js("window.__debug.go('library')");
  await wait(600);
  await capture('a11y-library');
  await js("window.__debug.settings({ textScale: 100, contrast: false, fluidity: 'balanced', repeat: 'normal' })");
  await wait(300);
  assert.equal(await root('data-motion'), null);
  assert.notEqual(await js("getComputedStyle(document.querySelector('.glass')).backdropFilter"), 'none');
  await js("window.__debug.playing(true)");
  assert.equal(await root('data-playing'), '', 'jogo rodando pausa animações');
  await js("window.__debug.playing(false)");
  assert.equal(await root('data-playing'), null);
  await assert.rejects(js("window.__debug.settings({ textScale: 999 })"), 'valor inválido recusado');
  assert.equal((await catalog()).settings.textScale, 100);
  console.log('Acessibilidade e fluidez OK');
});
