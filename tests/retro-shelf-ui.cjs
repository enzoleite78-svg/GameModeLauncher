// Retrô com vários consoles: abre em Últimos jogados e o perfil abre com o controle em todos os desenhos.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
process.env.RETRO_STABLE_MS ??= '50';
const SYSTEMS = { nes: '.nes', snes: '.sfc', n64: '.z64', gb: '.gb', gba: '.gba', nds: '.nds', ps2: '.iso', md: '.md' };
const idOf = (system, file) => 'r' + createHash('sha1').update(system + '|' + file.toLowerCase()).digest('hex').slice(0, 12);
const [UP, DOWN, LEFT] = [12, 13, 14];

require('./electron-ui.cjs')(__filename, async ({ js, wait, key, click, pad, capture }) => {
  const until = async (code, what) => { for (let i = 0; i < 60; i++) { if (await js(code)) return; await wait(100); } assert.fail('esperando: ' + what + ' · foco em ' + await key()); };
  const go = async (...buttons) => { for (const b of buttons) { await pad(b); await wait(120); } };
  await until("window.api.retroState().then(s => s.data.games.length === 16)", 'leitura das ROMs');
  await js("window.__debug.go('retro')"); await until("!!document.querySelector('.rp-item[aria-current]')", 'seletor');

  // Do mais recente para o mais antigo, com jogos de consoles diferentes.
  const filters = await js("[...document.querySelectorAll('.rp-filters button')].map(b => b.innerText.replace(/\\s*\\d+$/, ''))");
  assert.equal(filters[0], 'Últimos jogados'); assert.ok(!filters.includes('Todos'));
  assert.equal(await js("document.querySelector('.rp-filters [aria-current]').dataset.navKey"), 'rp-filter-recent');
  assert.deepEqual(await js("[...document.querySelectorAll('.rp-item')].map(b => b.getAttribute('aria-label'))"), ['Jogo ps2 1', 'Jogo gba 2', 'Jogo nes 1']);
  await wait(600); await capture('retro-ultimos');

  for (const theme of ['dark', 'light']) for (const [layout, menuPlace] of [['classic', 'top'], ['vitrine', 'top'], ['vitrine', 'side']]) for (const grid of [false, true]) {
    const where = [layout, menuPlace, grid ? 'grade' : 'fileira', theme].join(' ');
    await js(`window.__debug.settings(${JSON.stringify({ retroLayout: layout, menuPlace, retroTheme: theme, retroBox: 'large' })})`); await wait(400);
    if (await js("!!document.querySelector('.is-grid')") !== grid) { await click('rp-view'); await wait(200); }
    await js("document.querySelector('.rp-item[aria-current]').focus()");
    const box = await key();
    // B sobe para o menu; dali, o caminho até o perfil não passa pela barra de consoles.
    await go(1); assert.equal(await key(), 'mode-retro', where);
    await go(...(menuPlace === 'side' ? [UP] : [LEFT])); assert.equal(await key(), 'mode-pc', where);
    await go(...(menuPlace === 'side' ? [UP] : [LEFT])); assert.equal(await key(), 'profile', where);
    await capture('retro-perfil-' + where.replaceAll(' ', '-'));
    await go(0); await until("!!document.querySelector('dialog[open] .profile-panel, dialog[open].profile-panel')", 'perfil aberto: ' + where);
    await wait(200); assert.ok(await js("document.querySelector('dialog[open]').contains(document.activeElement)"), 'foco no perfil: ' + where);
    await go(1); await until("!document.querySelector('dialog[open]') && document.activeElement?.dataset.navKey === 'profile'", 'perfil fechado: ' + where);
    await go(1); assert.equal(await key(), box, 'B volta para o jogo: ' + where);
    // Também só com o direcional: subir da caixa até o menu.
    for (let i = 0; i < 4 && !await js("!!document.activeElement.closest('.topbar, .rail')"); i++) await go(menuPlace === 'side' ? LEFT : UP);
    assert.ok(await js("!!document.activeElement.closest('.topbar, .rail')"), 'o direcional chega ao menu: ' + where);
    if (menuPlace === 'top') { await js("document.querySelector('[data-nav-key=profile]').focus()"); await go(DOWN); assert.ok(await js("!!document.activeElement.closest('.retro-picker')"), 'para baixo volta aos jogos: ' + where); }
  }
  console.log('Estante do Retrô OK');
}, dir => {
  const systems = {}, play = {}, now = Date.now() - 864e5;
  for (const [id, ext] of Object.entries(SYSTEMS)) {
    const root = path.join(dir, id); fs.mkdirSync(root);
    for (const n of [1, 2]) fs.writeFileSync(path.join(root, `Jogo ${id} ${n}${ext}`), `rom ${id} ${n}`);
    systems[id] = { dirs: [root], recursive: true, emulator: null, alt: null };
  }
  for (const [i, [system, n]] of [['nes', 1], ['gba', 2], ['ps2', 1]].entries()) play[idOf(system, `Jogo ${system} ${n}${SYSTEMS[system]}`)] = { favorite: false, sessions: [{ start: now + i * 6e5, end: now + i * 6e5 + 6e4, durationMs: 6e4 }] };
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ version: 1, library: null, migrated: true, onboardingDone: true,
    userData: { favorites: [], progress: {} }, retro: { emulators: [], games: [], play, systems } }));
});
