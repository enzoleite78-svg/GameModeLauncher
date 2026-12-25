// Todo item escolhido com o controle precisa parecer escolhido, no claro e no escuro.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
process.env.RETRO_STABLE_MS ??= '50';
const SCREENS = ['home', 'library', 'game', 'retro', 'retro-setup-snes', 'retro-emus', 'settings-perfil', 'settings-contas', 'settings-nuvem', 'settings-aparencia', 'settings-inicio', 'settings-som', 'settings-controles', 'settings-social', 'settings-rapido', 'settings-rede', 'settings-retro', 'settings-sistema', 'console-mode', 'settings-backup', 'quick-panel', 'profile'];
require('./electron-ui.cjs')(__filename, async ({ js, wait, press, capture }) => {
  await js(`{ const s = document.createElement('style'); s.textContent = '*,*::before,*::after{transition:none!important;animation:none!important}'; document.head.append(s); }`);
  for (let i = 0; i < 60 && (await js('window.api.retroState()')).data.games.length < 3; i++) await wait(100);
  const plain = {};
  let seen = 0; const count = [];
  for (const theme of ['light', 'dark']) for (const layout of ['classic', 'vitrine']) {
    await js(`window.__debug.settings({ pcTheme: '${theme}', retroTheme: '${theme}', pcLayout: '${layout}', retroLayout: '${layout}' })`);
    for (const screen of layout === 'classic' ? SCREENS : ['home', 'retro']) {
      // Janela da tela anterior fechada: ela tomaria o lugar de tudo o que vem depois.
      for (let i = 0; i < 6 && await js("!!document.querySelector('dialog[open], [data-nav-layer]')"); i++) { await press('Escape'); await wait(150); }
      // As Configurações só trocam de categoria ao abrir de novo.
      if (screen.startsWith('settings-')) { await js("window.__debug.go('home')"); await wait(120); }
      await js(`window.__debug.go('${screen}')`); await wait(350);
      if (screen.startsWith('settings-')) { for (let i = 0; i < 20 && !await js("!!document.querySelector('.settings-pane')"); i++) await wait(100); assert.ok(await js("!!document.querySelector('.settings-pane')"), `Configurações não abriram: ${theme} ${screen}: ` + await js("document.querySelector('.app').className + ' | ' + [...document.querySelectorAll('.stage > *')].map(e => e.className).join(', ')")); }
      if (screen.startsWith('settings-')) {
        // A lateral mostra a categoria focada: escolhe a certa antes de conferir.
        await js(`document.querySelector('[data-nav-key="cat-${screen.slice(9)}"]').focus()`); await wait(200);
      }
      const r = await js(`(() => {
        const layers = document.querySelectorAll('[data-nav-layer]'), root = layers.length ? layers[layers.length - 1] : document;
        const look = el => [el, ...(el.closest('label') ? [el.closest('label')] : []), ...el.querySelectorAll('*')].slice(0, 30).flatMap(e => [null, '::before', '::after'].map(p => { const c = getComputedStyle(e, p); return [c.boxShadow, c.outlineStyle === 'none' ? '' : c.outline, c.backgroundColor, c.backgroundImage, c.borderColor, c.transform, c.scale, c.filter, c.opacity].join('|'); })).join('\\n');
        const bad = []; let n = 0;
        for (const el of root.querySelectorAll('[data-nav]')) {
          if (el.disabled || !el.getClientRects().length || el.closest('.rp-row') && !el.hasAttribute('aria-current')) continue;
          document.activeElement?.blur(); const off = look(el); el.focus({ preventScroll: true }); if (document.activeElement !== el) continue;
          n++; if (look(el) === off) bad.push(el.dataset.navKey || el.textContent.slice(0, 40));
        }
        return { bad, n };
      })()`);
      seen += r.n; count.push(screen + ' ' + r.n);
      assert.ok(r.n > 0, 'sem itens em ' + screen);
      if (r.bad.length) plain[theme + ' ' + layout + ' ' + screen] = r.bad;
    }
  }
  for (let i = 0; i < 6 && await js("!!document.querySelector('dialog[open], [data-nav-layer]')"); i++) { await press('Escape'); await wait(150); }
  // O contorno do perfil não encosta no menu, nem com nome comprido.
  await js("window.__debug.settings({ pcLayout: 'vitrine', menuPlace: 'top' })"); await js("window.__debug.go('home')"); await wait(300);
  const gap = await js(`(() => { const name = document.querySelector('.profile-text strong'); name.textContent = 'Um nome de jogador comprido demais para caber aqui em cima'; const p = document.querySelector('button.profile').getBoundingClientRect(), n = document.querySelector('.topnav').getBoundingClientRect(); return n.left - p.right; })()`);
  assert.ok(gap >= 6, 'perfil longe do menu: ' + gap);
  await js("window.__debug.settings({ retroTheme: 'light', retroLayout: 'classic' })"); await js("window.__debug.go('retro-setup-snes')"); await wait(400);
  await js("document.querySelector('[data-nav-key=rs-add-emu]').focus()"); await wait(200); await capture('foco-consoles-claro');
  console.log('itens conferidos: ' + seen + ' · ' + count.join(', '));
  assert.ok(seen > 200, 'as telas abriram: ' + seen);
  assert.deepEqual(plain, {}, 'itens sem marca de foco');
}, dir => {
  const root = path.join(dir, 'snes'); fs.mkdirSync(root);
  for (let i = 1; i < 4; i++) fs.writeFileSync(path.join(root, `Jogo ${i}.sfc`), 'rom ' + i);
  fs.writeFileSync(path.join(dir, 'snes9x-x64.exe'), '');
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ version: 1, library: null, migrated: true, onboardingDone: true, userData: { favorites: [], progress: {} },
    retro: { emulators: [{ id: 'emu-000snes9', preset: 'snes9x', name: 'Snes9x', exe: path.join(dir, 'snes9x-x64.exe'), args: ['{rom}'], workdir: null, systems: ['snes'] }], games: [], play: {},
      systems: { snes: { dirs: [root], recursive: true, emulator: 'emu-000snes9', alt: null } } } }));
});
