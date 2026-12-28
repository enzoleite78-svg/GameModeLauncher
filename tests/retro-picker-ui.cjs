// Seletor do Retrô (v1.3): fileira, filtros, grade, favorito, troca de capa por token e ida e volta do Museu.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
process.env.RETRO_STABLE_MS ??= '50';
process.env.BOXART_NAMES = 'Jogo 05 (USA)|Jogo 05 (Japan)|Outro Jogo (USA)';

require('./electron-ui.cjs')(__filename, async ({ js, wait, click, key, capture }) => {
  const send = async k => { await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)} }))`); await wait(60); };
  const until = async (code, what) => { for (let i = 0; i < 60; i++) { if (await js(code)) return; await wait(100); } assert.fail('esperando: ' + what); };
  const title = () => js("document.querySelector('.rp-item[aria-current]')?.getAttribute('aria-label')");
  await until("window.api.retroState().then(s => s.data.games.length === 41)", 'leitura das ROMs');
  await js("window.__debug.go('retro')");
  await until("!!document.querySelector('.rp-item[aria-current]') && document.activeElement?.dataset.navKey?.startsWith('rp-r')", 'seletor aberto');
  assert.equal(await js('!!window.Museum'), false, 'a estante 3D não é carregada');
  // Quem nunca jogou começa no primeiro console, sem "Todos" nem uma lista de últimos jogados vazia.
  assert.deepEqual(await js("[...document.querySelectorAll('.rp-filters button')].map(b => b.dataset.navKey)"), ['rp-filter-snes', 'rp-filter-gba']);
  assert.equal(await title(), 'Jogo 01');
  assert.ok(await js("document.querySelectorAll('.rp-item').length") < 25, 'só as caixas próximas são montadas');
  for (let i = 0; i < 30; i++) await js("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))");
  await wait(150);
  assert.equal(await title(), 'Jogo 31', 'repetição rápida passa da área montada');
  assert.match(await key(), /^rp-r/);
  // Mudar o foco entre a caixa e os filtros nunca rola a tela inteira.
  const steady = async where => {
    const seen = await js(`(async () => {
      let most = 0, who = '';
      const look = () => { for (const el of document.querySelectorAll('html, body, #root, .app, .stage, .screen, .retro-picker, .rp-view')) if (el.scrollTop > most) { most = el.scrollTop; who = el.className || el.tagName; } };
      for (const k of ['ArrowUp', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'ArrowLeft']) { window.dispatchEvent(new KeyboardEvent('keydown', { key: k })); for (let i = 0; i < 12; i++) { await new Promise(r => setTimeout(r, 25)); look(); } }
      return { most, who };
    })()`);
    assert.deepEqual(seen, { most: 0, who: '' }, 'a tela subiu: ' + where);
  };
  // Com a capa borrada no fundo, que passa das bordas e dava espaço para rolar.
  await js("{ const i = new Image(); i.className = 'soft'; i.id = 'fundo'; i.src = 'data:image/svg+xml,<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"9\" height=\"9\"/>'; document.querySelector('.rp-backdrop').append(i); }"); await wait(100);
  await steady('fileira');
  await js("document.getElementById('fundo').remove()");
  // Analógico direito gira a caixa; trocar de jogo devolve a pose da vitrine.
  const stick = (x, y) => js(`navigator.getGamepads = () => [{ index: 0, id: 'Xbox', connected: true, axes: [0, 0, ${x}, ${y}], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }]; window.dispatchEvent(new Event('focus'))`);
  const pose = () => js("document.querySelector('.rp-item[aria-current] .rp-case').style.transform");
  assert.equal(await js("document.querySelectorAll('.rp-item[aria-current] .rp-face').length"), 6);
  assert.deepEqual(await js("['.is-spine', '.is-open'].map(s => document.querySelectorAll('.rp-item[aria-current] ' + s).length)"), [1, 1], 'lombada de um lado, abertura do outro');
  await capture('retro-box-rest');
  await stick(1, 0); await wait(900);
  await stick(0, 0); await wait(80);
  const turned = Number(/rotateY\((-?[\d.]+)deg/.exec(await pose())[1]);
  assert.ok(turned > 90, 'a caixa virou: ' + turned);
  await capture('retro-box-back');
  await stick(0, 1); await wait(500); await stick(0, 0); await wait(80);
  assert.match(await pose(), /rotateX\(-\d/);
  await capture('retro-box-top');
  await stick(0, -1); await wait(1000); await stick(0, 0); await wait(80);
  await capture('retro-box-bottom');
  await send('ArrowLeft'); await wait(120);
  assert.equal(await js("document.querySelectorAll('.is-held, .is-holding').length"), 0);
  assert.equal(await pose(), '');
  await send('ArrowRight');
  await js('void (navigator.getGamepads = () => [])'); await wait(100);
  // RB filtra por console e mantém o foco na fileira.
  assert.ok(await js("document.querySelector('.rp-filters [aria-current]').textContent.startsWith('Super Nintendo')"), 'filtro do SNES');
  await send('e');
  await until("document.querySelectorAll('.rp-item').length === 1", 'filtro do GBA');
  assert.match(await key(), /^rp-r/);
  assert.equal(await title(), 'Corrida');
  await send('f');
  await until("!!document.querySelector('[data-nav-key=rp-filter-fav]')", 'favoritar cria o filtro');
  await click('rp-filter-snes'); await wait(100);
  await click('rp-view'); await wait(150);
  assert.ok(await js("!!document.querySelector('.is-grid')"));
  await send('ArrowDown'); await wait(80);
  assert.match(await key(), /^rp-r/);
  const first = await title();
  await send('ArrowDown'); await wait(80);
  assert.notEqual(await title(), first, 'desce uma linha');
  await capture('retro-picker-grid');
  await steady('grade');
  await click('rp-view'); await wait(100);

  // Trocar a capa: ficha → busca → escolha. A imagem escolhida fica travada.
  await click('rp-filter-snes'); await wait(150);
  const id = await js("window.api.retroState().then(s => s.data.games.find(g => g.title === 'Jogo 05').id)");
  await js(`document.querySelector('[data-nav-key="rp-${id}"]').focus()`); await wait(100);
  await send('Enter');
  await until("!!document.querySelector('.retro-sheet')", 'ficha');
  await click('sheet-art');
  await until("document.querySelectorAll('.found-grid button').length === 2 && document.querySelector('.found-grid img').naturalWidth > 0", 'duas capas com prévia');
  assert.ok(await js("!!document.querySelector('[data-nav-key=found-base]')"), 'oferece a base');
  await capture('retro-art-finder');
  await click('found-1');
  await until(`window.api.retroState().then(s => !!s.data.art?.['${id}']?.front)`, 'capa escolhida');
  await wait(200); await click('found-close'); await wait(100);
  await until("!document.querySelector('dialog[open]')", 'busca fechada');
  const art = await js(`window.api.retroState().then(s => s.data.art['${id}'].front)`);
  assert.equal(art.locked, true); assert.equal(art.source, 'manual');
  await wait(100);
  assert.equal(await key(), 'rp-' + id);
  await until("!!document.querySelector('.rp-item[aria-current] .rp-cover')", 'capa nova na fileira');

  // Museu: abre pelo botão, B na visão geral volta ao seletor no mesmo jogo.
  await click('rp-museum');
  await until("window.Museum?.isActive() && !window.Museum.isFilling() && !window.Museum.isWide()", 'Museu aberto');
  for (let i = 0; i < 6 && await key() === 'shelf'; i++) { await send('Escape'); await wait(400); }
  await until("!!document.querySelector('.retro-picker')", 'voltou ao seletor');
  assert.equal(await js("document.getElementById('museum').hidden"), true);
  assert.equal(await title(), 'Jogo 05');
  await send('Escape');
  assert.equal(await key(), 'mode-retro');
  await send('Escape');
  assert.equal(await key(), 'rp-' + id, 'B no menu volta para a caixa');
  // Duas trocas de modo antes de a tela redesenhar: vale a última.
  await js("window.__debug.go('performance-reset')");
  await wait(300);
  await js("window.__debug.go('retro')");
  await wait(300);
  await js("window.__debug.go('performance-reset'); window.__debug.go('retro')");
  await wait(500);
  assert.equal(await js("!!document.querySelector('.app.mode-retro .retro-picker')"), true, 'a segunda troca foi ignorada');
}, dir => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jMhkAAAAASUVORK5CYII=', 'base64');
  process.env.BOXART_FIXTURE = path.join(dir, 'capa.png');
  fs.writeFileSync(process.env.BOXART_FIXTURE, png);
  const systems = {};
  for (const [id, names] of [['snes', Array.from({ length: 40 }, (_, i) => `Jogo ${String(i + 1).padStart(2, '0')}.sfc`)], ['gba', ['Corrida.gba']]]) {
    const root = path.join(dir, id); fs.mkdirSync(root);
    for (const n of names) fs.writeFileSync(path.join(root, n), 'rom ' + n);
    systems[id] = { dirs: [root], recursive: true, emulator: null, alt: null };
  }
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ version: 1, library: null, migrated: true, onboardingDone: true,
    userData: { favorites: [], progress: {} }, retro: { emulators: [], games: [], play: {}, systems } }));
});
