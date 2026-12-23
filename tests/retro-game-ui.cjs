// Perfil descartável com duas ROMs fictícias. O teste usa o Museu e o controle simulado.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
process.env.RETRO_STABLE_MS ??= '50';

require('./electron-ui.cjs')(__filename, async ({ js, wait, click, key, pad, capture }) => {
  async function until(code, message) {
    for (let i = 0; i < 80; i++) {
      if (await js(code)) return;
      await wait(150);
    }
    assert.fail(message);
  }
  await until("window.api.retroState().then(s => s.data.games.length === 2)", 'Leitura das ROMs');
  await js("window.__debug.go('museum')");
  await until("window.Museum?.isActive() && !window.Museum.isFilling() && !window.Museum.isWide()", 'Estante aberta');
  await pad(0);
  await wait(900);
  await pad(0);
  await until("!!document.querySelector('.retro-sheet')", 'Ficha aberta');
  const id = await js('window.Museum.current().game.id');
  // O Museu reaproveita o canvas entre aberturas, então o teste também observa open e setPaused.
  await js(`(() => {
    window.testCanvas = document.querySelector('#museum canvas');
    window.testPagePauses = [];
    window.testMuseumOpens = 0;
    const open = window.Museum.open;
    const pause = window.Museum.setPaused;
    window.Museum.open = (...args) => { window.testMuseumOpens++; return open(...args); };
    window.Museum.setPaused = (on, reason) => {
      if (reason === 'page') window.testPagePauses.push(on);
      return pause(on, reason);
    };
  })()`);
  await click('sheet-details');
  assert.equal(await key(), 'rg-tab-1');
  await click('rg-edit-title');
  await click('rg-keyboard');
  await click('clear');
  await click('key-0');
  await click('done');
  await click('rg-save');
  await until("document.querySelector('.rg-heading h1')?.textContent === 'A'", 'Título salvo');
  assert.equal(await js("window.api.retroState().then(s => s.data.meta[" + JSON.stringify(id) + "].locked[0])"), 'title');
  // Robô de informações: preenche o vazio, respeita o título escrito à mão.
  await js("window.api.retroGameMeta(" + JSON.stringify(id) + ", 'title', 'Castelo Azul')");
  await until("document.querySelector('.rg-heading h1')?.textContent === 'Castelo Azul'", 'Título novo');
  await click('rg-facts');
  await until("/Informações preenchidas/.test(document.querySelector('.rg-details').innerText)", 'Informações');
  assert.match(await js("document.querySelector('.rg-fields').innerText"), /2004[\s\S]*Estúdio Um[\s\S]*Corrida[\s\S]*Um jogo de corrida/);
  assert.equal((await js('window.api.boxArtComplete(' + JSON.stringify(id) + ')')).saved, 0, 'completar a caixa responde mesmo sem rede');
  // O rodapé fica preso embaixo da janela mesmo com a página rolada.
  await js("document.querySelector('.retro-game-page').scrollTo(0, 9999)"); await wait(400);
  assert.equal(await js("(() => { const p = document.querySelector('.retro-game-page'), r = p.querySelector('.hints').getBoundingClientRect(); return p.scrollTop > 0 && Math.abs(r.bottom - innerHeight) < 3; })()"), true, 'rodapé no lugar');
  await capture('retro-detalhes-rolado');
  await js("window.__debug.settings({ retroTheme: 'light' })"); await wait(500); await capture('retro-detalhes-claro'); await js("window.__debug.settings({ retroTheme: 'dark' })"); await wait(300);
  await js("window.api.retroGameMeta(" + JSON.stringify(id) + ", 'title', 'A')");
  await until("document.querySelector('.rg-heading h1')?.textContent === 'A'", 'Título de volta');
  await js("document.querySelector('.retro-game-page').scrollTo(0, 0)"); await click('rg-tab-1');
  await pad(5);
  assert.equal(await key(), 'rg-tab-2');
  await pad(4);
  assert.equal(await key(), 'rg-tab-1');
  await click('rg-tab-4');
  await click('rg-emulator');
  assert.equal(await js("window.api.retroState().then(s => s.data.games.find(g => g.id === " + JSON.stringify(id) + ").emulator)"), 'emu-000snes9');
  await click('rg-edit-args');
  await click('rg-save');
  await until("document.querySelector('[data-nav-key=rg-reset-args]') !== null", 'Argumentos salvos');
  await click('rg-reset-args');
  await until("document.querySelector('[data-nav-key=rg-reset-args]') === null", 'Herança restaurada');
  await capture('retro-game-options-test');
  await pad(1);
  await until("document.activeElement?.dataset.navKey === 'shelf'", 'Foco devolvido');
  assert.equal(await js('window.Museum.current().game.id'), id);
  assert.equal(await js("window.testCanvas === document.querySelector('#museum canvas')"), true);
  assert.equal(await js('window.Museum.isHolding()'), true);
  assert.equal(await js('window.testMuseumOpens'), 0);
  // o título editado chega na caixa da estante no lugar (refreshArt), sem reabrir o Museu
  assert.equal(await js('window.Museum.current().game.title'), 'A');
  assert.deepEqual(await js('window.testPagePauses'), [true, false]);
  console.log('Página retrô OK');
}, dir => {
  process.env.FACTS_FIXTURE = path.join(dir, 'informacoes.json');
  const ref = id => [{ mainsnak: { datavalue: { value: { id } } } }];
  fs.writeFileSync(process.env.FACTS_FIXTURE, JSON.stringify({
    search: { query: { search: [{ title: 'Q1' }] } },
    'labels|aliases|claims|sitelinks': { entities: { Q1: { id: 'Q1', labels: { pt: { value: 'Castelo Azul' } }, sitelinks: { ptwiki: { title: 'Castelo Azul' } },
      claims: { P400: ref('Q183259'), P577: [{ mainsnak: { datavalue: { value: { time: '+2004-09-07T00:00:00Z' } } } }], P178: ref('Q50'), P136: ref('Q52') } } } },
    labels: { entities: { Q50: { id: 'Q50', labels: { pt: { value: 'Estúdio Um' } } }, Q52: { id: 'Q52', labels: { pt: { value: 'jogo eletrônico de corrida' } } } } },
    extracts: { query: { pages: [{ extract: 'Um jogo de corrida de teste. ' + 'Uma descrição comprida para conferir o corte na lista. '.repeat(8) }] } },
  }));
  const root = path.join(dir, 'roms');
  fs.mkdirSync(root);
  for (const name of ['Aurora.sfc', 'Horizonte.sfc']) fs.writeFileSync(path.join(root, name), 'rom de teste');
  const emulator = { id: 'emu-000snes9', preset: 'snes9x', name: 'Snes9x', exe: path.join(dir, 'Snes9x.exe'),
    args: ['-fullscreen', '{rom}'], workdir: null, systems: ['snes'] };
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({
    version: 1, library: null, onboardingDone: true, migrated: true, userData: { favorites: [], progress: {} },
    retro: { emulators: [emulator], games: [], play: {}, systems: { snes: { dirs: [root], recursive: true, emulator: emulator.id, alt: null } } },
  }));
});
