// Avatares prontos e criador, pelo painel de perfil.
const assert = require('node:assert/strict');
require('./electron-ui.cjs')(__filename, async ({ js, click, key, pad, wait, capture, catalog }) => {
  await js("window.__debug.go('home')"); await wait(500);
  await click('profile');
  await click('pick-icons');
  assert.equal(await js("document.querySelectorAll('.avatar-icons .portrait').length"), 50);
  assert.equal(await key(), 'avatar-icon-0');
  await capture('avatar-icons');
  await pad(13); await pad(15);
  assert.equal(await key(), 'avatar-icon-11');
  await pad(0); await wait(300);
  assert.equal((await catalog()).avatar, 'icon-11');
  assert.equal(await key(), 'pick-icon-11');

  await click('pick-create');
  assert.equal(await key(), 'avatar-symbol-1');
  await click('avatar-symbol-10'); await click('avatar-bg-4'); await click('avatar-pattern-raios'); await click('avatar-frame-neon');
  await capture('avatar-creator');
  await click('avatar-create'); await wait(500);
  const saved = await catalog();
  assert.equal(saved.avatar, 'custom');
  assert.match(saved.customAvatar, /^avatar-[0-9a-f]{8}\.png$/);
  assert.equal(await key(), 'pick-custom');
  assert.equal(await js("(async()=>{const im=new Image();im.src='gameimg://avatar/custom?v=t';await im.decode();return im.width})()"), 512);
  // O processo principal confere o conteúdo e o nome.
  assert.equal(await js("window.api.createAvatar(new Uint8Array([1,2,3])).then(()=>1,()=>0)"), 0);
  assert.equal(await js("window.api.saveAvatar('icon-50').then(()=>1,()=>0)"), 0);
  await pad(1); await wait(200);
  assert.equal(await js("!!document.querySelector('dialog[open]')"), false);
});
