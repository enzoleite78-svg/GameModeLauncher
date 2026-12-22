const assert = require('node:assert/strict');

// Edita apenas o perfil descartável do teste e confere a leitura pelo IPC do catálogo.
require('./electron-ui.cjs')(__filename, async ({ js, click, pad, wait }) => {
  await js("window.__debug.go('home')");
  await wait(400);
  await js("window.__debug.go('game')");
  await wait(700);
  const games = () => js('window.api.controllers().then(c => c.games ?? {})');
  await click('gc-haptics');
  const [id] = Object.keys(await games());
  assert.deepEqual((await games())[id], { haptics:true });
  await pad(0);
  await wait(250);
  assert.equal((await games())[id].haptics, false);
  await click('gc-haptics');
  assert.deepEqual(await games(), {});
  await click('gc-pause');
  await click('gc-quick');
  const config = (await games())[id];
  assert.ok(config.pause && config.quick && config.pause !== config.quick);
  await click('gc-mouseOnPause');
  assert.equal((await games())[id].mouseOnPause, true);
});
