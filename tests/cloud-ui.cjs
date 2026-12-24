// Nuvem de saves pela tela (v1.7), com o controle. A nuvem é uma pasta e o segundo aparelho é simulado: nada sai para a internet.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./cloud-kit.cjs');

process.env.RETRO_STABLE_MS ??= '50';
const ID = 'local:11111111-1111-4111-8111-111111111111', OTHER = 'local:22222222-2222-4222-8222-222222222222';
let at, put, picked;
require('./electron-ui.cjs')(__filename, async ({ js, key, click, pad, wait, capture }) => {
  const until = async (code, what) => { for (let i = 0; i < 80; i++) { if (await js(code)) return; await wait(100); } await capture('nuvem-falha'); assert.fail('não apareceu: ' + what); };
  const has = k => `!!document.querySelector('[data-nav-key="${k}"]')`, panel = "document.querySelector('.cloud-panel')?.innerText ?? ''", dialog = "document.querySelector('.folder-dialog')?.innerText ?? ''";
  const see = async name => { await js("document.querySelector('.cloud-panel').scrollIntoView({ block: 'center', behavior: 'instant' })"); await wait(400); await capture(name); };
  const open = async id => { await js("window.__debug.go('library')"); await wait(400); await js("document.querySelectorAll('.scroll').forEach(s => { s.scrollTop = 0; }); 0"); await until(has('lib-' + id), 'jogo na biblioteca'); await click('lib-' + id); await until("!!document.querySelector('.game-page .cloud-panel')", 'painel da nuvem'); };
  // Sem conta: o painel oferece o login.
  await open(ID);
  await until(`(${panel}).includes('Não conectado')`, 'situação');
  await see('nuvem-sem-conta');
  await click('cloud-login');
  await until(has('cloud-connect-' + ID), 'botão Conectar');
  assert.match(await js(panel), /Quer guardar no seu Google Drive/);
  await see('nuvem-oferta');
  await click('cloud-connect-' + ID);
  await until(has('cloud-folder-option-0'), 'pasta conhecida');
  assert.match(await js(dialog), /Castelo Azul/);
  assert.equal(await js(`document.querySelector('[data-nav-key=cloud-folder-option-0]').getAttribute('aria-pressed')`), 'true');
  await wait(300); await capture('nuvem-conectar');
  // B desiste sem ligar nada.
  await pad(1); await wait(400);
  assert.equal(await key(), 'cloud-connect-' + ID);
  assert.deepEqual((await js('window.api.cloudOverview()')).entries, []);
  await click('cloud-connect-' + ID); await until(has('cloud-folder-option-0'), 'pasta conhecida');
  await click('cloud-ok');
  await until(`(${panel}).includes('Em dia')`, 'jogo na nuvem');
  await until("!!document.querySelector('.cloud-chip.synced')", 'selo no topo');
  await see('nuvem-em-dia');

  // Outro aparelho joga no mesmo save.
  const { CloudSync, FolderStore } = load(['cloudSync', 'cloudStore']);
  const deck = new CloudSync({ file: at('deck/saves.json'), dir: at('deck'), deviceName: 'Steam Deck', store: () => new FolderStore(at('NuvemDeTeste')), running: async () => null, foreign: async () => false, forbidden: () => [] });
  fs.mkdirSync(at('saves-deck'));
  const [game] = await deck.games('Castelo Azul');
  await deck.connect('j', '', at('saves-deck'), game.id);
  put('saves-deck/fase.sav', 'fase 9 do Deck'); await deck.sync('j', null);
  await click('cloud-sync-' + ID);
  await until("document.body.innerText.includes('Trouxe o save de Steam Deck')", 'save trazido');
  assert.equal(fs.readFileSync(at('Documents/Castelo Azul/fase.sav'), 'utf8'), 'fase 9 do Deck');

  // Conflito ao apertar Jogar: pergunta antes de abrir.
  put('saves-deck/fase.sav', 'fase 12 do Deck'); await deck.sync('j', null);
  put('Documents/Castelo Azul/fase.sav', 'fase 10 do PC');
  await js("document.querySelector('[data-nav-key=game-play]').focus()"); await pad(0);
  await until(has('cloud-choose-cloud'), 'pergunta do conflito');
  assert.equal(await key(), 'cloud-choose-cancel');
  assert.match(await js(dialog), /Steam Deck/);
  await wait(500); await capture('nuvem-conflito');
  assert.equal(await js("document.body.innerText.includes('Não foi possível iniciar')"), false);
  await click('cloud-choose-cloud');
  await until("!document.querySelector('.folder-dialog')", 'resolvido');
  assert.equal(fs.readFileSync(at('Documents/Castelo Azul/fase.sav'), 'utf8'), 'fase 12 do Deck');
  assert.ok(fs.readdirSync(at('nuvem/copias'), { recursive: true }).some(f => f.endsWith('fase.sav') && fs.readFileSync(at('nuvem/copias/' + f.replaceAll('\\', '/')), 'utf8') === 'fase 10 do PC'), 'o save do PC ficou guardado');

  // Versões.
  await until(has('cloud-versions-' + ID), 'versões'); await click('cloud-versions-' + ID);
  await until(has('cloud-restore-1'), 'lista de versões');
  await wait(300); await capture('nuvem-versoes');
  await click('cloud-keep-1'); await until("document.querySelector('[data-nav-key=cloud-keep-1]').getAttribute('aria-pressed') === 'true'", 'para sempre');
  await click('cloud-restore-1'); await until(has('cloud-version-ok'), 'confirmação');
  assert.equal(await key(), 'cloud-version-back');
  await click('cloud-version-ok'); await until("!document.querySelector('.folder-dialog')", 'versão de volta');
  assert.equal(fs.readFileSync(at('Documents/Castelo Azul/fase.sav'), 'utf8'), 'fase 1');

  // Jogo que o GameModeSync já cuida: só mostra.
  const state = fs.readFileSync(at('Roaming/GameModeSync/estado.json'), 'utf8');
  await open(OTHER);
  await until(`(${panel}).includes('GameModeSync deste PC cuida')`, 'dono dos saves');
  assert.equal(await js(has('cloud-connect-' + OTHER)), false);
  assert.match(await js(panel), /Pasta no GameModeSync: Trem Noturno/);
  await see('nuvem-gamemodesync');
  // Trocar: as dele só com ele; o launcher mostra o caminho e o abre.
  await click('cloud-swap-' + OTHER); await until(has('cloud-swap-open'), 'como trocar'); assert.equal(await key(), 'cloud-swap-cancel');
  assert.match(await js(dialog), /SavesTrem/); await wait(300); await capture('nuvem-trocar-gamemodesync');
  await click('cloud-swap-open'); await until("!document.querySelector('.folder-dialog')", 'fechou');
  assert.equal(fs.readFileSync(at('pedidos-sync.txt'), 'utf8'), 'abrir\n'); assert.equal(fs.readFileSync(at('Roaming/GameModeSync/estado.json'), 'utf8'), state);
  // Versão dele que aceita o pedido: troca por aqui, e quem pergunta sobre saves diferentes é ele.
  put('Roaming/GameModeSync/recursos.json', JSON.stringify({ formato: 1, versao: '0.16.2', trocarPasta: 1 }));
  await click('cloud-swap-' + OTHER); await until(has('cloud-swap-new'), 'pastas livres dele'); assert.equal(await js(`!!document.querySelector('[data-nav-key="cloud-swap-to-${game.id}"]')`), false, 'a pasta em uso pelo launcher não aparece');
  await click('cloud-swap-new'); await wait(200); await capture('nuvem-trocar-direto'); await click('cloud-swap-ok'); await until(`(${dialog}).includes('Escolha no GameModeSync')`, 'resposta dele'); await wait(200); assert.equal(await key(), 'cloud-swap-cancel');
  assert.equal(fs.readFileSync(at('pedidos-sync.txt'), 'utf8'), 'abrir\n--trocar-pasta zzzzzz --nova Trem Noturno 2 --pedido\n'); assert.equal(fs.readFileSync(at('Roaming/GameModeSync/estado.json'), 'utf8'), state);
  fs.unlinkSync(at('pedidos-sync.txt')); await click('cloud-swap-cancel'); await until("!document.querySelector('.folder-dialog')", 'fechou'); assert.equal(await key(), 'cloud-swap-' + OTHER);
  // As do launcher trocam na hora e voltam.
  await open(ID); await until(has('cloud-swap-' + ID), 'trocar'); const first = (await js('window.api.cloudOverview()')).entries[0].name;
  assert.match(await js(panel), /Pasta na nuvem: Castelo Azul/);
  await click('cloud-swap-' + ID); await until(has('cloud-swap-new'), 'pastas livres'); assert.equal(await js("document.querySelector('[data-nav-key=cloud-swap-ok]').disabled"), true);
  await click('cloud-swap-new'); await wait(300); await capture('nuvem-trocar'); await click('cloud-swap-ok'); await until("!document.querySelector('.folder-dialog')", 'trocou');
  await until(`(${panel}).includes('Em dia')`, 'em dia na nova'); await wait(200); assert.equal(await key(), 'cloud-swap-' + ID);
  await click('cloud-swap-' + ID); await until(`!!document.querySelector('[data-nav-key="cloud-swap-to-${game.id}"]')`, 'pasta antiga livre'); await click('cloud-swap-to-' + game.id); await click('cloud-swap-ok');
  await until("!document.querySelector('.folder-dialog') || " + has('cloud-choose-cloud'), 'voltou'); if (await js(has('cloud-choose-cloud'))) await click('cloud-choose-cloud');
  await until("!document.querySelector('.folder-dialog')", 'resolvido'); assert.equal(first, 'Castelo Azul');
  // Selos nas capas.
  await js("window.__debug.go('library')"); await until("document.querySelectorAll('.card-cloud.synced').length >= 2", 'selos');
  await wait(600); await capture('nuvem-selos');

  // Emulador: a pasta vale para todos os jogos dele.
  await until('window.api.retroState().then(s => s.data.games.length === 1)', 'ROM');
  const rom = await js('window.api.retroState().then(s => s.data.games[0].id)');
  const view = await js(`window.api.cloudView(${JSON.stringify('retro:' + rom)})`);
  assert.deepEqual(view.slots.map(s => s.key), ['emu:emu-000snes9:saves']);
  await js("window.__debug.go('museum')");
  await until("window.Museum?.isActive() && !window.Museum.isWide() && !window.Museum.isFilling()", 'estante');
  await js("window.__debug.go('shelf-x')"); await until(has('sheet-details'), 'ficha'); await click('sheet-details');
  await until(has('rg-tab-3'), 'página'); await js("[...document.querySelectorAll('.rg-tabs button')].find(b => b.textContent.includes('Saves')).click()");
  await until(has('cloud-connect-emu:emu-000snes9:saves'), 'nuvem do emulador');
  assert.match(await js(panel), /todos os jogos deste emulador/);
  await see('nuvem-retro');
  await click('cloud-connect-emu:emu-000snes9:saves'); await until("document.querySelector('[data-nav-key=cloud-ok]')?.disabled === false", 'conexão');
  await click('cloud-ok'); await until(`(${panel}).includes('Em dia')`, 'emulador na nuvem');

  // Página do console: nome da pasta e o botão de trocar.
  await js("window.__debug.go('retro-setup')"); await until(has('rs-sys-snes'), 'consoles'); await click('rs-sys-snes'); await until(has('rs-swap-emu:emu-000snes9:saves'), 'trocar no console');
  assert.match(await js("document.querySelector('.rs-cloud').innerText"), /Pasta na nuvem: Snes9x/); await js("document.querySelector('.rs-cloud').scrollIntoView({ block: 'center' })"); await wait(500); await capture('console-pasta');
  await click('rs-swap-emu:emu-000snes9:saves'); await until(has('cloud-swap-new'), 'troca no console'); await wait(300); await capture('console-trocar'); await pad(1); await wait(400);
  assert.equal(await key(), 'rs-swap-emu:emu-000snes9:saves');

  // O selo também aparece na vitrine do Retrô, na capa e ao lado do nome.
  await js("window.__debug.go('home')"); await wait(500);
  await js("window.__debug.go('retro')"); await until("!!document.querySelector('.retro-picker .rp-item .card-cloud.synced')", 'selo na capa do Retrô');
  assert.match(await js("document.querySelector('.rp-facts').innerText"), /Na nuvem/); await wait(900); await capture('nuvem-vitrine-retro');

  // Painel rápido: situação de tudo, sincronizar na mão, pedido ao GameModeSync e conflito resolvido ali.
  await js("window.__debug.go('quick-tab-nuvem')");
  const quick = "document.querySelector('.quick-body')?.innerText ?? ''";
  await until(`(${quick}).includes('Trem Noturno') && (${quick}).includes('Castelo Azul')`, 'lista no painel');
  await until(`(${quick}).includes('Saiu da nuvem')`, 'problema do GameModeSync à vista');
  await wait(400); await capture('painel-nuvem');
  put('Documents/Castelo Azul/fase.sav', 'pelo painel'); await click('cloud-panel-all');
  await until(`(${quick}).includes('Pronto, tudo conferido')`, 'sincronizou tudo');
  assert.equal(fs.readFileSync(at('pedidos-sync.txt'), 'utf8'), 'sincronizar\n', 'quem envia as pastas dele é ele');
  await deck.sync('j', null); assert.equal(fs.readFileSync(at('saves-deck/fase.sav'), 'utf8'), 'pelo painel');
  put('saves-deck/fase.sav', 'do Deck'); await deck.sync('j', null); put('Documents/Castelo Azul/fase.sav', 'fase 1');
  await js("[...document.querySelectorAll('[data-nav-key^=cloud-panel-sync-]')].find(b => b.closest('.cp-row').innerText.includes('Castelo Azul')).click()");
  await until("!!document.querySelector('[data-nav-key^=cloud-panel-choose-]')", 'conflito no painel');
  await wait(300); await capture('painel-nuvem-conflito');
  await js("document.querySelector('[data-nav-key^=cloud-panel-choose-]').click()"); await until(has('cloud-choose-local'), 'pergunta'); assert.equal(await key(), 'cloud-choose-cancel');
  await wait(300); await capture('painel-nuvem-escolha');
  await click('cloud-choose-local'); await until("!document.querySelector('.folder-dialog')", 'resolvido no painel');
  await until("!document.querySelector('[data-nav-key^=cloud-panel-choose-]')", 'sem conflito');
  await click('quick-back'); await until("!document.querySelector('.quick-drawer')", 'painel fechado');

  // Configurações.
  await js("window.__debug.go('settings-nuvem')");
  await until("document.querySelectorAll('.cloud-list > div').length === 2", 'lista de jogos na nuvem');
  await wait(500); await capture('nuvem-config');
  // Dados do launcher na conta: liga, recebe o que veio de outro PC e a tela muda sem reabrir.
  const mine = at('NuvemDeTeste/GameModeHub/Configs/Launcher/Principal/dados.json');
  assert.equal(await js("document.querySelector('[data-nav-key=cloud-launcher]').getAttribute('aria-checked')"), 'false'); assert.ok(!fs.existsSync(mine));
  await click('cloud-launcher'); await until(`(document.querySelector('[data-nav-key=cloud-launcher-now]')?.innerText ?? '').includes('Última vez')`, 'dados na conta');
  const saved = JSON.parse(fs.readFileSync(mine, 'utf8')); assert.ok(!/[A-Z]:\\\\/.test(JSON.stringify(saved)), 'sem caminhos');
  saved.dados.userData.favorites.push(ID); saved.dados.settings.hideClock = true; saved.dados.settings.contrast = true; fs.writeFileSync(mine, JSON.stringify(saved));
  await wait(300); await click('cloud-launcher-now');
  await until("document.documentElement.classList.contains('high-contrast') || document.documentElement.dataset.contrast !== undefined || !!document.querySelector('html[data-contrast]')", 'preferência aplicada');
  assert.ok((await js('window.api.getCatalog()')).userData.favorites.includes(ID));
  await js("window.__debug.settings({ contrast: false })"); await js("document.querySelector('[data-nav-key=cloud-launcher]').scrollIntoView({ block: 'center' })"); await wait(500); await capture('nuvem-launcher');
  await js("window.__debug.settings({ pcTheme: 'light' })"); await wait(600); await capture('nuvem-config-claro');
  await open(ID); await see('nuvem-claro');
  await click('cloud-versions-' + ID); await until(has('cloud-version-close'), 'versões'); await wait(400); await capture('nuvem-versoes-claro');
  await pad(1); await wait(300);
  await js("window.__debug.settings({ pcTheme: 'dark' })");
  await click('cloud-off-' + ID); await until(has('cloud-leave-ok'), 'confirmação'); assert.equal(await key(), 'cloud-leave-cancel');
  await click('cloud-leave-ok'); await until(has('cloud-connect-' + ID), 'solto');
  assert.ok(fs.existsSync(at('Documents/Castelo Azul/fase.sav')));
  // Os canais não aceitam caminhos nem chaves inventadas.
  await assert.rejects(js("window.api.cloudConnect('C:/Windows', null)"), /expirou/);
  await assert.rejects(js("window.api.cloudSync('C:/Windows', null)"), /não está na nuvem/);
  await assert.rejects(js("window.api.cloudOptions('C:/Windows', 'x')"), /inválido/);
  await js('window.api.cloudLeave()');
  // Sem o programa no PC: aviso, confirmação que começa em Cancelar e o que falta ligar à mão.
  await js('window.api.cloudEnter()'); fs.writeFileSync(at('Roaming/GameModeSync/sem-programa'), ''); await wait(15500);
  await js("window.__debug.go('home')"); await wait(300); await js("window.__debug.go('settings-nuvem')");
  await until(has('cloud-adopt'), 'aviso de que ele saiu'); await js("document.querySelector('[data-nav-key=cloud-adopt]').scrollIntoView({ block: 'center' })"); await wait(500); await capture('nuvem-sem-gamemodesync');
  await click('cloud-adopt'); await until(has('cloud-adopt-ok'), 'confirmação'); assert.equal(await key(), 'cloud-adopt-cancel'); await wait(400); await capture('nuvem-assumir');
  await click('cloud-adopt-ok'); await until("/Trem Noturno/.test(document.querySelector('.folder-dialog')?.innerText ?? '')", 'resultado');
  await click('cloud-adopt-cancel'); await until('!' + has('cloud-adopt'), 'aviso some');
  assert.equal(fs.readFileSync(at('Roaming/GameModeSync/estado.json'), 'utf8'), state, 'o GameModeSync não foi tocado');
  assert.ok(!(await js('JSON.stringify([document.body.innerHTML])')).includes('SEGREDO'));
  console.log('Cloud OK');
}, dir => {
  at = p => path.join(dir, ...p.split('/'));
  put = (file, body = '') => { fs.mkdirSync(path.dirname(at(file)), { recursive: true }); fs.writeFileSync(at(file), body); return at(file); };
  picked = put('Outra/x.sav', 'x');
  require('electron').dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path.dirname(picked)] });
  const local = (id, name, exe) => ({ id, name, exe: put(exe), args: [], cwd: path.dirname(at(exe)) });
  put('local-games.json', JSON.stringify({ version: 1, games: [local(ID, 'Castelo Azul', 'Jogos/Castelo/castelo.exe'), local(OTHER, 'Trem Noturno', 'Jogos/Trem/trem.exe')] }));
  put('Documents/Castelo Azul/fase.sav', 'fase 1');
  put('nuvem/pastas.json', JSON.stringify([{ name: 'Castelo Azul', steam: 0, saves: ['<winDocuments>/Castelo Azul'] }]));
  put('SavesTrem/a', 'x');
  put('Roaming/GameModeSync/estado.json', JSON.stringify({ provedor: 'google', senha: 'SEGREDO', jogos: [{ id: 'zzzzzz', pasta: at('SavesTrem'), nomeConhecido: 'Trem Noturno', ultimaSyncUtc: new Date().toISOString() }] }));
  put('Emu/snes9x.exe'); put('Emu/Saves/a.srm', 'save'); put('roms/Aurora.sfc', 'ROM de teste');
  put('catalog.json', JSON.stringify({ version: 1, library: null, migrated: true, onboardingDone: true, userData: { favorites: [], progress: {} },
    retro: { emulators: [{ id: 'emu-000snes9', preset: 'snes9x', name: 'Snes9x', exe: at('Emu/snes9x.exe'), args: ['{rom}'], workdir: null, systems: ['snes'] }], games: [], play: {},
      systems: { snes: { dirs: [at('roms')], recursive: false, emulator: 'emu-000snes9', alt: null } } } }));
});
