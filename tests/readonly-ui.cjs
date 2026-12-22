const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

require('./electron-ui.cjs')(__filename, async ({ js, click, wait, catalog, capture }) => {
  const go = async step => { await js('window.__debug.go(' + JSON.stringify(step) + ')'); await wait(650); };
  const disabled = name => js("document.querySelector('[data-nav-key=" + name + "]').disabled");
  assert.ok((await catalog()).readOnly);
  await go('game');
  assert.ok(await js("document.querySelector('.catalog-warning').textContent.includes('somente leitura')"));
  for (const name of ['game-fav','game-organize','game-folders','game-art','rate-1','progress-playing'])
    assert.ok(await disabled(name), name);
  assert.equal(await disabled('game-play'), false);
  await capture('readonly-game');
  await click('game-notes');
  assert.ok(await disabled('journal-save'));
  await click('backlog-close');
  await go('library');
  assert.ok(await disabled('layout'));
  for (const [area, names] of [['inicio', ['section-continue','home-motion']], ['contas', ['steam-input','grid-save']], ['aparencia', ['fullscreen']]]) {
    await go('settings-' + area);
    for (const name of names) assert.ok(await disabled(name), name);
  }
  await go('settings-contas');
  assert.equal(await disabled('rescan'), false);
  await capture('readonly-settings');
  console.log('Controles somente leitura OK');
}, dir => {
  const file = path.join(dir, 'catalog.json');
  fs.writeFileSync(file, '{"version":999}');
  fs.writeFileSync(file + '.bak', JSON.stringify({ version: 1, userData: { favorites: [], progress: {} },
    migrated: true, library: { profile: null, games: [{ id: 'steam:42', appId: 42, source: 'steam',
      name: 'Exemplo', installed: true, playtimeMin: 0, lastPlayed: 0, sizeBytes: 0 }] } }));
});
