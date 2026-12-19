// Depois de npm run build: tela "Consoles, Emuladores e Jogos" (v0.5 etapa 2).
// Estados dos consoles, remover pasta sem apagar arquivos, validação dos canais e B para voltar.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Encurta a espera de "arquivo ainda copiando" do scanner (3 s no uso normal).
process.env.RETRO_STABLE_MS ??= '100';

let root;
require('./electron-ui.cjs')(__filename, async ({ js, wait, press, click, key }) => {
  const chip = id => js(`document.querySelector('[data-nav-key="rs-sys-${id}"] .rs-chip').textContent`);
  await js("window.__debug.go('retro-setup-gba')");
  await wait(600);
  assert.equal(await chip('gba'), 'Pronto para jogar');
  assert.equal(await chip('snes'), 'Caminho não encontrado');
  assert.equal(await chip('n64'), 'Configurado');
  assert.equal(await chip('nes'), 'Não configurado');
  assert.match(await js("document.querySelector('.rs-detail h2').textContent"), /Game Boy Advance/);

  // Etapa 3: a leitura ao abrir achou a ROM; um jogo copiado com o launcher aberto entra sozinho (fs.watch).
  for (let i = 0; i < 40 && !(await js('window.api.retroState()')).data.games.length; i++) await wait(150);
  const games = (await js('window.api.retroState()')).data.games;
  assert.deepEqual(games.map(g => [g.system, g.title]), [['gba', 'Jogo']]);
  assert.match(await js("document.querySelector('[data-nav-key=\"rs-sys-gba\"] small').textContent"), /1 jogo/);
  fs.writeFileSync(path.join(root, 'Jogos', 'N64', 'Corrida (Europe).z64'), 'rom');
  let toast = '';
  for (let i = 0; i < 60 && !/Nintendo 64/.test(toast); i++) { await wait(150); toast = await js("[...document.querySelectorAll('.toast')].map(t => t.textContent).join(' ')"); }
  assert.match(toast, /1 jogo novo no Nintendo 64/);
  assert.equal((await js('window.api.retroState()')).data.games.find(g => g.system === 'n64')?.title, 'Corrida');

  // Remover a pasta tira só a referência: a ROM continua no disco.
  await click('rs-dir-0');
  await wait(300);
  const state = await js('window.api.retroState()');
  assert.deepEqual(state.data.systems.gba.dirs, []);
  await js("window.api.retroScan('gba')");
  assert.equal((await js('window.api.retroState()')).data.games.some(g => g.system === 'gba'), false, 'jogos da pasta tirada saem da estante');
  assert.ok(fs.existsSync(path.join(root, 'Jogos', 'GBA', 'Jogo.gba')), 'arquivo do usuário intacto');
  assert.equal(await chip('gba'), 'Configurado');

  // O main valida tudo que chega pelos canais.
  await assert.rejects(js("window.api.retroUpdateEmulator('emu-0000mgba', { args: '-f' })"), /\{rom\}/);
  await assert.rejects(js("window.api.retroSetSystem('gba', { emulator: 'emu-000snes9' })"), /não atende/);
  await assert.rejects(js("window.api.retroSetSystem('ps9', { recursive: true })"), /Console inválido/);
  await assert.rejects(js("window.api.retroRemoveDir('snes', 7)"), /Pasta inválida/);
  const updated = await js(`window.api.retroUpdateEmulator('emu-0000mgba', { args: '-f "{rom}" --x "a b"' })`);
  assert.deepEqual(updated.data.emulators.find(e => e.id === 'emu-0000mgba').args, ['-f', '{rom}', '--x', 'a b']);
  assert.equal((await js("window.api.retroTestEmulator('emu-0000mgba')")).ok, true);
  assert.equal((await js("window.api.retroTestEmulator('emu-000snes9')")).ok, false);

  // Remover emulador limpa as referências; o .exe continua no disco.
  const after = await js("window.api.retroRemoveEmulator('emu-0000mgba')");
  assert.equal(after.data.systems.gba.emulator, null);
  assert.ok(fs.existsSync(path.join(root, 'Emu', 'mGBA.exe')));

  // B: Emuladores → Consoles → estante.
  await click('rs-tab-emus');
  await press('Escape');
  assert.equal(await js("!!document.querySelector('.rs-body')"), true, 'voltou para Consoles');
  await press('Escape');
  // Com jogos encontrados a tela Retrô é a estante (foco "shelf"); sem WebGL seria a lista simples.
  for (let i = 0; i < 40 && !['shelf', 'retro-setup'].includes(await key()) && !String(await key()).startsWith('rgrid-'); i++) await wait(200);
  const back = String(await key());
  assert.ok(back === 'shelf' || back.startsWith('rgrid-'), 'voltou para a estante: ' + back);
  console.log('Retro setup OK');
}, dir => {
  root = path.join(dir, 'retro');
  fs.mkdirSync(path.join(root, 'Jogos', 'GBA'), { recursive: true });
  fs.mkdirSync(path.join(root, 'Jogos', 'N64'), { recursive: true });
  fs.mkdirSync(path.join(root, 'Emu'), { recursive: true });
  fs.writeFileSync(path.join(root, 'Jogos', 'GBA', 'Jogo.gba'), 'rom');
  fs.writeFileSync(path.join(root, 'Emu', 'mGBA.exe'), '');
  const mgba = { id: 'emu-0000mgba', preset: 'mgba', name: 'mGBA', exe: path.join(root, 'Emu', 'mGBA.exe'), args: ['-f', '{rom}'], workdir: null, systems: ['gb', 'gba'] };
  const snes9x = { id: 'emu-000snes9', preset: 'snes9x', name: 'Snes9x', exe: path.join(root, 'Emu', 'nao-existe.exe'), args: ['{rom}'], workdir: null, systems: ['snes'] };
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ version: 1, library: null, migrated: true, onboardingDone: true,
    userData: { favorites: [], progress: {} },
    retro: { emulators: [mgba, snes9x], games: [], play: {}, systems: {
      gba: { dirs: [path.join(root, 'Jogos', 'GBA')], recursive: true, emulator: mgba.id, alt: null },
      snes: { dirs: [], recursive: true, emulator: snes9x.id, alt: null },
      n64: { dirs: [path.join(root, 'Jogos', 'N64')], recursive: true, emulator: null, alt: null },
    } } }));
});
