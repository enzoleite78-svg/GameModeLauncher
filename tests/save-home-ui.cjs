// Depois de npm run build: pasta única de saves pela tela, com controle simulado e emuladores fictícios.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let at;
require('./electron-ui.cjs')(__filename, async ({ js, wait, press, pad, click, key, capture }) => {
  const until = async (code, what) => { for (let i = 0; i < 60; i++) { if (await js(code)) return; await wait(100); } assert.fail('não apareceu: ' + what); };
  // Pastas do console: o launcher acha as do emulador sozinho; "Esquecer" vale até a pessoa voltar atrás.
  await js("window.api.retroSetSystem('ps2', { emulator: 'emu-000pcsx2' })");
  await js("window.__debug.go('retro-setup-ps2')");
  await until("['saves', 'states'].every(k => document.querySelector(`[data-nav-key=rs-folder-${k}-clear]`)?.disabled === false)", 'pasta preenchida sozinha');
  const auto = (await js("window.api.retroState()")).data.systems.ps2;
  assert.equal(auto.saves, at('Documents/PCSX2/memcards')); assert.ok(auto.states, 'save states também');
  await click('rs-folder-states-clear'); await until("!!document.querySelector('[data-nav-key=rs-folder-states-use]')", 'save states esquecidos');
  await click('rs-folder-saves-clear'); await until("!!document.querySelector('[data-nav-key=rs-folder-saves-use]')", 'sugestão da pasta de saves');
  await wait(3300);
  assert.equal(await js("window.api.retroState().then(s => s.data.systems.ps2.saves ?? null)"), null, 'pasta esquecida não volta sozinha');
  await js("document.querySelector('[data-nav-key=rs-folder-saves-use]').scrollIntoView({ block: 'center' })"); await wait(300);
  await capture('pastas-sugeridas');
  await click('rs-folder-saves-use');
  await until("!document.querySelector('[data-nav-key=rs-folder-saves-use]')", 'pasta confirmada');
  assert.equal(await js("window.api.retroState().then(s => s.data.systems.ps2.saves)"), at('Documents/PCSX2/memcards'));
  await until("document.activeElement?.dataset.navKey === 'rs-folder-saves-choose'", 'foco devolvido');
  assert.equal(await js("!!document.querySelector('[data-nav-key=rs-folder-states-use]')"), true, 'uma pasta não confirma a outra');
  await wait(300);
  await capture('pastas-confirmada');
  await assert.rejects(js("window.api.retroFolder('ps2', 'bios', 'use')"), /Não encontrei/);
  await click('rs-folder-saves-clear');
  await until("!!document.querySelector('[data-nav-key=rs-folder-saves-use]')", 'pasta esquecida');
  assert.equal(fs.existsSync(at('Documents/PCSX2/memcards/Mcd001.ps2')), true);
  await js("window.__debug.go('retro-setup-gba')");
  await wait(500);
  await click('rs-tab-emus');
  await until("!!document.querySelector('[data-nav-key=rs-saves-emu-000pcsx2]')", 'botão do PCSX2');
  assert.equal(await js("!!document.querySelector('[data-nav-key=rs-saves-emu-000xenia]')"), false, 'sem botão onde ainda não há saves');
  // Sem pasta, o botão leva para a escolha.
  await click('rs-saves-emu-000pcsx2');
  assert.equal(await key(), 'rs-home-choose');
  await pad(0);
  await until("!!document.querySelector('[data-nav-key=rs-home-open]')", 'pasta escolhida');
  await capture('saves-lista');
  await click('rs-saves-emu-000pcsx2');
  await until("!document.querySelector('[data-nav-key=rs-home-ok]').disabled", 'revisão');
  assert.equal(await key(), 'rs-home-cancel', 'o foco começa em Cancelar');
  assert.match(await js("document.querySelector('.folder-dialog').innerText"), /Vou copiar 2 arquivos[\s\S]*originais ficam/);
  await wait(400);
  await capture('saves-revisao');
  await js("document.querySelector('.rs-cheevos-others').open = true"); await wait(200);
  await capture('saves-detalhes');
  // B fecha sem mudar nada.
  const ini = fs.readFileSync(at('Documents/PCSX2/inis/PCSX2.ini'), 'utf8');
  await pad(1); await wait(250);
  assert.equal(await js("!!document.querySelector('.folder-dialog')"), false);
  assert.equal(fs.readFileSync(at('Documents/PCSX2/inis/PCSX2.ini'), 'utf8'), ini);
  await click('rs-saves-emu-000pcsx2');
  await until("!document.querySelector('[data-nav-key=rs-home-ok]').disabled", 'revisão');
  await click('rs-home-ok');
  await until("!!document.querySelector('[data-nav-key=rs-saves-open-emu-000pcsx2]')", 'saves na pasta única');
  assert.equal(fs.readFileSync(at('Unica/PCSX2/Memory Cards/Mcd001.ps2'), 'utf8'), 'cartão');
  assert.equal(await js("document.querySelector('[data-nav-key=rs-home-choose]').disabled"), true);
  await wait(300);
  await capture('saves-pronto');
  // Os canais não aceitam caminho nem token inventado.
  await assert.rejects(js("window.api.saveHomeApply('x')"), /expirou/);
  await assert.rejects(js("window.api.saveHomeReview('C:/Windows', false)"), /inválido/);
  await click('rs-saves-emu-000pcsx2');
  await until("!document.querySelector('[data-nav-key=rs-home-ok]')?.disabled", 'revisão da volta');
  await click('rs-home-ok');
  await until("!document.querySelector('[data-nav-key=rs-saves-open-emu-000pcsx2]')", 'saves de volta');
  assert.equal(fs.readFileSync(at('Documents/PCSX2/inis/PCSX2.ini'), 'utf8'), ini);
  // Snes9x: só atalho.
  await click('rs-saves-emu-000snes9');
  await until("!!document.querySelector('[data-nav-key=rs-saves-open-emu-000snes9]')", 'atalho');
  assert.equal(fs.readFileSync(at('Unica/Snes9x/Saves/a.srm'), 'utf8'), 'save');
  await js("document.querySelector('[data-nav-key=rs-saves-open-emu-000snes9]').scrollIntoView({ block: 'center' })"); await wait(300);
  await capture('saves-atalho');
  await click('rs-saves-emu-000snes9');
  await until("!document.querySelector('[data-nav-key=rs-saves-open-emu-000snes9]')", 'sem atalho');
  assert.equal(fs.existsSync(at('Unica/Snes9x/Saves')), false);
  assert.equal(fs.readFileSync(at('Emu/Saves/a.srm'), 'utf8'), 'save');
  // RPCS3: a revisão avisa do atalho.
  await click('rs-saves-emu-000rpcs3');
  await until("!document.querySelector('[data-nav-key=rs-home-ok]')?.disabled", 'revisão do RPCS3');
  assert.match(await js("document.querySelector('.folder-dialog').innerText"), /Vou criar um atalho/);
  await wait(300);
  await capture('saves-revisao-atalho');
  await pad(1); await wait(300);
  // Todos de uma vez: um desmarcado fica de fora, um sem saves nem aparece.
  await click('rs-home-all');
  await until("document.querySelector('[data-nav-key=rs-all-ok]')?.disabled === false", 'revisão de todos');
  assert.equal(await key(), 'rs-all-cancel');
  assert.deepEqual(await js("[...document.querySelectorAll('.rs-all b')].map(b => b.textContent)"), ['PCSX2', 'RPCS3', 'Snes9x']);
  await click('rs-all-emu-000rpcs3');
  await wait(300);
  await capture('saves-todos');
  await click('rs-all-ok');
  await until("document.querySelector('[data-nav-key=rs-all-cancel]')?.textContent === 'Fechar'", 'fim');
  await capture('saves-todos-fim');
  await pad(0); await wait(400);
  const state = Object.fromEntries((await js('window.api.saveHome()')).items.map(i => [i.id, i.status]));
  assert.deepEqual(state, { 'emu-000pcsx2': 'moved', 'emu-000rpcs3': 'ready', 'emu-000snes9': 'linked', 'emu-000xenia': 'unavailable' });
  console.log('Save home OK');
}, dir => {
  at = p => path.join(dir, ...p.split('/'));
  const put = (file, text) => { fs.mkdirSync(path.dirname(at(file)), { recursive: true }); fs.writeFileSync(at(file), text); };
  put('Emu/pcsx2-qt.exe', ''); put('Emu/snes9x.exe', ''); put('Emu/rpcs3.exe', ''); put('Emu/config/config.yml', ''); put('Emu/xenia.exe', ''); put('Emu/Saves/a.srm', 'save');
  put('Documents/PCSX2/inis/PCSX2.ini', '[Folders]\r\nSavestates = sstates\r\nMemoryCards = memcards\r\n');
  put('Documents/PCSX2/memcards/Mcd001.ps2', 'cartão'); put('Documents/PCSX2/sstates/a.00.p2s', 'estado');
  fs.mkdirSync(at('Unica'));
  require('electron').dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [at('Unica')] });
  const emu = (id, preset, name, exe, systems) => ({ id, preset, name, exe: at('Emu/' + exe), args: ['{rom}'], workdir: null, systems });
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ version: 1, library: null, migrated: true, onboardingDone: true, userData: { favorites: [], progress: {} },
    retro: { emulators: [emu('emu-000pcsx2', 'pcsx2', 'PCSX2', 'pcsx2-qt.exe', ['ps2']), emu('emu-000rpcs3', 'rpcs3', 'RPCS3', 'rpcs3.exe', ['ps3']), emu('emu-000snes9', 'snes9x', 'Snes9x', 'snes9x.exe', ['snes']), emu('emu-000xenia', 'xenia', 'Xenia', 'xenia.exe', ['x360'])], games: [], play: {}, systems: {} } }));
});
