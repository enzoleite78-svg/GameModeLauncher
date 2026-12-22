// Falha de gravação real no perfil temporário do Electron, sem alterar o catálogo do usuário.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('./electron-ui.cjs')(__filename, async ({ js, click, wait, catalog, capture }) => {
  const dir = process.env.UI_PROFILE;
  const tmp = path.join(dir, 'catalog.json.tmp');
  const go = async step => { await js('window.__debug.go(' + JSON.stringify(step) + ')'); await wait(500); };
  await go('game');
  const active = key => js("document.querySelector('[data-nav-key=" + key + "]').className");
  const orig = await catalog();
  fs.mkdirSync(tmp);
  await click('game-fav');
  await click('progress-playing');
  assert.ok(!(await active('game-fav')).includes(' on'));
  assert.ok(!(await active('progress-playing')).includes('active'));
  assert.deepEqual((await catalog()).userData, orig.userData);
  await go('settings-inicio');
  await click('section-continue');
  await click('order-continue-1');
  await click('home-motion');
  for (const name of ['section-continue', 'home-motion']) {
    assert.equal(await js("document.querySelector('[data-nav-key=" + name + "]').ariaChecked"), 'true');
  }
  assert.equal(await js("document.querySelector('.section-setting button').dataset.navKey"), 'section-continue');
  assert.deepEqual((await catalog()).homeSections, orig.homeSections);
  await capture('catalog-save-failed');
  fs.rmdirSync(tmp);
  await click('home-motion');
  assert.equal((await catalog()).homeMotion, false);
  await click('section-continue');
  assert.equal((await catalog()).homeSections[0].enabled, false);
  console.log('Falha e retomada das gravações OK');
});
