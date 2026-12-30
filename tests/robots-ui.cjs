// Robôs da v1.8 pela tela: escrever no teclado do PC, títulos parecidos, fundo de um jogo do PC e saves dos emuladores na nuvem. Sem rede.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { load } = require('./cloud-kit.cjs');
process.env.RETRO_STABLE_MS ??= '50';
const ID = 'local:11111111-1111-4111-8111-111111111111';
const shot = process.env.BOXART_FIXTURE = process.env.RETRO_ART_TEST_FILE = path.join(require('node:os').tmpdir(), `robos-${process.pid}.png`);
let at, put;
require('./electron-ui.cjs')(__filename, async ({ js, key, click, press, pad, wait, capture }) => {
  const until = async (code, what) => { for (let i = 0; i < 80; i++) { if (await js(code)) return; await wait(100); } await capture('robos-falha'); assert.fail('não apareceu: ' + what); };
  const has = k => `!!document.querySelector('[data-nav-key="${k}"]')`, dialog = "(document.querySelector('.folder-dialog')?.innerText ?? '')";
  const type = async text => { for (const c of text) { await js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(c)}, bubbles: true, cancelable: true }))`); await wait(20); } };
  const output = () => js("document.querySelector('.wide-keys output').textContent");

  // Fundo de um jogo de fora da Steam.
  await until("window.api.getCatalog().then(() => true)", 'catálogo');
  await js("window.__debug.go('library')"); await until(has('lib-' + ID), 'jogo'); await click('lib-' + ID);
  await until(has('game-backdrop'), 'botão do fundo'); await click('game-backdrop');
  await until("document.querySelectorAll('.backdrops button').length === 2 && document.querySelector('.backdrops img').naturalWidth > 0", 'fundos com prévia');
  await wait(300); await capture('fundo-opcoes');
  // Busca: o nome já vem escrito e o teclado do PC funciona, inclusive x, q, espaço e Backspace.
  await click('back-query'); await until("!!document.querySelector('.wide-keys')", 'teclado');
  assert.match(await output(), /Castelo Azul/);
  await click('clear'); await type('xq zz'); assert.match(await output(), /xq zz/);
  await press('Backspace'); await press('Backspace'); await press('Backspace'); await press('Backspace'); await press('Backspace');
  assert.equal((await output()).replace('│', ''), ''); assert.ok(await js("!!document.querySelector('.wide-keys')"), 'Backspace apaga, não fecha');
  await type('casteloo'); await press('Enter');
  await until(`${dialog}.includes('Estes são parecidos')`, 'parecidos'); assert.equal(await key(), 'back-query');
  await wait(200); await capture('fundo-parecidos');
  await click('back-query-clear'); await until("document.querySelectorAll('.backdrops button').length === 2", 'de volta');
  await click('back-0'); await until("!document.querySelector('.folder-dialog')", 'escolhido');
  assert.equal(await key(), 'game-backdrop');
  await until("[...document.querySelectorAll('.backdrop-img')].some(i => i.src.startsWith('gameimg://fundo/') && i.naturalWidth > 0)", 'fundo na página');
  await wait(900); await capture('fundo-pagina');
  await click('game-backdrop'); await until(has('back-original'), 'voltar ao original'); await click('back-original');
  await until("!document.querySelector('.backdrop-img')", 'sem fundo de novo');
  await click('game-backdrop'); await until(has('back-own'), 'imagem própria'); await click('back-own');
  await until("[...document.querySelectorAll('.backdrop-img')].some(i => i.src.startsWith('gameimg://fundo/'))", 'imagem própria no fundo');
  await assert.rejects(js("window.api.backdropPick('local:x', null)"), /inválido/); await assert.rejects(js(`window.api.backdropPick('${ID}', 'C:/x.png')`), /lista mudou/);

  // Retrô: sem o nome exato, mostra os parecidos e a escolha fica.
  await until('window.api.retroState().then(s => s.data.games.length === 1)', 'ROM');
  const rom = await js('window.api.retroState().then(s => s.data.games[0].id)');
  const back = await js(`window.api.boxArtOptions('${rom}', 'back')`);
  assert.equal(back.similar, true); assert.equal(back.title, 'Aurora do Norte');
  await js("window.__debug.go('retro')"); await until(has('rp-' + rom), 'vitrine');
  await js(`document.querySelector('[data-nav-key="rp-${rom}"]').focus()`); await press('Enter'); await until(has('sheet-art'), 'ficha'); await click('sheet-art');
  await until(has('found-kind-back'), 'montar a caixa'); await click('found-kind-back');
  await until(`${dialog}.includes('Estes são parecidos') && document.querySelector('.found-grid img')?.naturalWidth > 0`, 'versos parecidos');
  await wait(300); await capture('verso-parecidos');
  await click('found-0'); await until(`window.api.retroState().then(s => s.data.art?.['${rom}']?.back?.source === 'manual')`, 'verso escolhido');
  await until(`${dialog}.includes('Pronto, trocada')`, 'confirmação');
  await click('found-close'); await wait(200);

  // Saves dos emuladores.
  const { CloudSync, FolderStore } = load(['cloudSync', 'cloudStore']);
  const deck = new CloudSync({ file: at('deck/saves.json'), dir: at('deck'), deviceName: 'Steam Deck', store: () => new FolderStore(at('NuvemDeTeste')), running: async () => null, foreign: async () => false, forbidden: () => [] });
  put('saves-deck/a.srm', 'save do Deck'); await deck.connect('x', 'Snes9x', at('saves-deck'), null);
  put('outro/x', '1'); await deck.connect('y', 'Castelo Azul', at('outro'), null);
  await js("window.__debug.go('retro-setup')"); await until(has('rs-sys-snes'), 'consoles'); await click('rs-sys-snes'); await until(has('rs-system-cloud'), 'saves do console');
  await click('rs-system-cloud'); await until(has('cloud-login'), 'pede a conta'); await wait(300); await capture('emus-sem-conta');
  await click('cloud-login'); await until(has('ec-have'), 'pergunta'); await until("document.activeElement.dataset.navKey === 'ec-have'", 'foco na pergunta');
  assert.match(await js(dialog), /Parece que sim: “Snes9x”/); await wait(300); await capture('emus-pergunta');
  await click('ec-have'); await until(has('ec-ok'), 'lista'); const k = 'emu:emu-000snes9:saves';
  assert.match(await js(dialog), /Usar “Snes9x” da nuvem/); assert.match(await js(dialog), /Ligar 1 pasta/); await wait(300); await capture('emus-lista');
  await click('ec-place-' + k); await until(has('ec-new'), 'opções'); await wait(300); await capture('emus-escolha');
  assert.match(await js(dialog), /Parece ser esta/); await pad(1); await wait(200); assert.equal(await key(), 'ec-place-' + k, 'B volta para a mesma pasta');
  // Um botão tira da lista e põe de volta com a mesma pasta da nuvem.
  await click('ec-on-' + k); assert.match(await js(dialog), /Fica fora da nuvem/); assert.equal(await key(), 'ec-on-' + k, 'o foco fica no item'); assert.ok(await js("document.querySelector('[data-nav-key=ec-ok]').disabled"));
  await click('ec-on-' + k); assert.match(await js(dialog), /Usar “Snes9x” da nuvem/); await click('ec-close');
  // Arrumar tudo, com a conta ligada: a mesma lista já vem preenchida.
  const top = "([...document.querySelectorAll('.folder-dialog')].at(-1)?.innerText ?? '')";
  await js("window.__debug.go('retro-emus')"); await until(has('rs-folders-open'), 'aviso na aba'); await click('rs-folders-open'); await until("document.activeElement.dataset.navKey === 'ef-fix'", 'Arrumar tudo em foco');
  await click('ef-fix'); await until("document.activeElement.dataset.navKey === 'ec-ok'", 'lista de confirmação'); assert.match(await js(top), /Usar “Snes9x” da nuvem/); await wait(300); await capture('emus-arrumar');
  await click('ec-ok'); await until(has('cloud-choose-cloud'), 'saves diferentes perguntam'); assert.equal(fs.readFileSync(at('Emu/Saves/a.srm'), 'utf8'), 'save daqui');
  await click('cloud-choose-cloud'); await until(`${top}.includes('Na nuvem')`, 'resultado'); await wait(300); await capture('emus-pronto');
  assert.equal(fs.readFileSync(at('Emu/Saves/a.srm'), 'utf8'), 'save do Deck');
  await click('ec-close'); await until("/na nuvem/.test(document.querySelector('[data-nav-key=ef-emu-emu-000snes9]').getAttribute('aria-label')) && document.activeElement.dataset.navKey === 'ef-fix'", 'ligada, com o foco de volta'); await press('Escape'); await until("document.activeElement.dataset.navKey === 'rs-folders-open'", 'foco no aviso');
  // Jogo do PC com duas pastas possíveis e um de mesmo nome na nuvem: nada vem marcado em nenhum dos passos.
  const pressed = "document.querySelectorAll('.folder-dialog [aria-pressed=true]').length", off = k => js(`document.querySelector('[data-nav-key=${k}]').disabled`);
  await js("window.__debug.go('library')"); await until(has('lib-' + ID), 'jogo'); await click('lib-' + ID); await until(has('cloud-connect-' + ID), 'botão da nuvem'); await click('cloud-connect-' + ID);
  await until(has('cloud-folder-option-1'), 'duas pastas'); await wait(200); assert.equal(await key(), 'cloud-folder-option-0'); assert.equal(await js(pressed), 0); assert.equal(await off('cloud-ok'), true);
  assert.match(await js(dialog), /mais de uma pasta/); assert.match(await js(dialog), /cuida só da pasta que você escolher/); await capture('pasta-duas');
  await click('cloud-rescan'); await until("document.activeElement.dataset.navKey === 'cloud-rescan'", 'procurou de novo'); assert.equal(await js(pressed), 0);
  await click('cloud-folder-option-0'); await until("document.querySelector('[data-nav-key=cloud-ok]')?.innerText === 'Continuar'", 'próximo passo'); await click('cloud-ok');
  await until(has('cloud-join-ok'), 'juntar'); await wait(200); assert.match(await key(), /^cloud-game-/); assert.equal(await js(pressed), 0); assert.equal(await off('cloud-join-ok'), true);
  assert.match(await js(dialog), /Já existe na nuvem[\s\S]*Steam Deck[\s\S]*1 arquivo[\s\S]*Criar separado: Castelo Azul 2/); await capture('juntar');
  await pad(1); await until(has('cloud-ok'), 'B volta para as pastas'); assert.ok(await js("!!document.querySelector('.folder-dialog')")); await click('cloud-folder-option-0'); await click('cloud-ok'); await until(has('cloud-join-ok'), 'juntar de novo');
  await js("document.querySelector('.folder-dialog [data-nav-key^=cloud-game-]').click()"); await wait(150); await click('cloud-join-ok'); await until(has('cloud-choose-local'), 'qual save fica');
  assert.equal(await key(), 'cloud-choose-cancel'); assert.match(await js(dialog), /não é somado/); await capture('juntar-escolha');
  await click('cloud-choose-local'); await until("!document.querySelector('.folder-dialog')", 'juntou'); assert.equal(fs.readFileSync(at('Documents/Castelo A/1'), 'utf8'), 'daqui A'); assert.equal(fs.readFileSync(at('Documents/Castelo B/1'), 'utf8'), 'daqui B');
  await js("window.__debug.settings({ retroTheme: 'light' })"); await wait(500); await capture('emus-claro');
  console.log('Robots OK');
}, dir => {
  at = p => path.join(dir, ...p.split('/'));
  put = (file, body = '') => { fs.mkdirSync(path.dirname(at(file)), { recursive: true }); fs.writeFileSync(at(file), body); return at(file); };
  const w = 960, h = 540, dots = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) dots.set([90 + x / 8, 60 + y / 5 + 40 * Math.sin(x / 40), 120 + 60 * Math.sin((x + y) / 60), 255], (y * w + x) * 4);
  fs.writeFileSync(shot, require('electron').nativeImage.createFromBitmap(dots, { width: w, height: h }).toPNG()); process.on('exit', () => fs.rmSync(shot, { force: true }));
  put('local-games.json', JSON.stringify({ version: 1, games: [{ id: ID, name: 'Castelo Azul', exe: put('Jogos/Castelo/castelo.exe'), args: [], cwd: at('Jogos/Castelo') }] }));
  put('Documents/Castelo A/1', 'daqui A'); put('Documents/Castelo B/1', 'daqui B');
  put('nuvem/pastas.json', JSON.stringify([{ name: 'Castelo Azul', steam: 0, saves: ['<winDocuments>/Castelo A', '<winDocuments>/Castelo B'] }]));
  put('boxart/base.json', JSON.stringify({ v: 1, at: Date.now() }));
  put('boxart/base-pc.json', JSON.stringify([{ s: 0, t: 'Castelo Azul', n: ['castelo azul'], i: ['a.jpg', 'b.jpg'] }]));
  put('boxart/base-snes.json', JSON.stringify([{ t: 'Grande Aurora do Norte', n: ['grande aurora do norte'], i: [['back', 'Brazil', 'verso.png']] }, { t: 'Norte e Sul', n: ['norte sul'], i: [['back', '', 'x.png']] }]));
  put('boxart/capas-snes.json', JSON.stringify({ at: Date.now(), names: ['Outra Coisa (USA)'] }));
  put('Emu/snes9x.exe'); put('Emu/Saves/a.srm', 'save daqui'); put('roms/Aurora do Norte - Copia.sfc', 'ROM de teste');
  put('catalog.json', JSON.stringify({ version: 1, library: null, migrated: true, onboardingDone: true, userData: { favorites: [], progress: {} },
    retro: { emulators: [{ id: 'emu-000snes9', preset: 'snes9x', name: 'Snes9x', exe: at('Emu/snes9x.exe'), args: ['{rom}'], workdir: null, systems: ['snes'] }], games: [], play: {},
      systems: { snes: { dirs: [at('roms')], recursive: false, emulator: 'emu-000snes9', alt: null } } } }));
});
