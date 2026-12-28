const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
process.env.RETRO_STABLE_MS ??= '50';

require('./electron-ui.cjs')(__filename, async ({ js, wait, click, capture }) => {
  async function until(code, message) {
    for (let i = 0; i < 80; i++) {
      if (await js(code)) return;
      await wait(125);
    }
    assert.fail(message);
  }
  await until("window.api.retroState().then(s => s.data.games.length === 2)", 'ROMs de teste disponíveis');
  await js("window.__debug.go('retro-setup-wiiu')");
  await until("document.querySelector('.rs-detail h2')?.textContent === 'Wii U'", 'Console nas Configurações');
  await click('rs-console-sound-import');
  await until("!!document.querySelector('[data-nav-key=rs-console-sound-remove]')", 'Áudio importado pelo diálogo');
  await capture('console-sound-import-test');
  await js(`{
    const Original = window.Audio;
    const createSource = AudioContext.prototype.createMediaElementSource;
    window.consoleAnalyzers = [];
    AudioContext.prototype.createMediaElementSource = function(media) {
      const source = createSource.call(this, media);
      const analyzer = this.createAnalyser();
      source.connect(analyzer);
      window.consoleAnalyzers.push(analyzer);
      return source;
    };
    window.consoleMedia = [];
    window.Audio = class extends Original {
      constructor(url) { super(url); window.consoleMedia.push(this); }
    };
    window.__debug.go('retro-grid');
  }`);
  await until("!!document.querySelector('.retro-grid')", 'Grade simples disponível');
  await js("document.querySelector('.retro-grid section:nth-of-type(1) button').focus()");
  await until("consoleMedia.some(a => a.currentTime > 0 && !a.paused)", 'Chromium reproduz o WAV de gameimg');
  await until(`(() => {
    const analyzer = consoleAnalyzers[0];
    if (!analyzer) return false;
    const samples = new Float32Array(analyzer.fftSize);
    analyzer.getFloatTimeDomainData(samples);
    return samples.some(sample => Math.abs(sample) > 0.0002);
  })()`, 'Web Audio recebe amostras do arquivo local');
  await js("document.querySelector('.retro-grid section:nth-of-type(2) button').focus()");
  await until("consoleMedia[0].paused && !consoleMedia[0].hasAttribute('src')", 'Troca interrompe o áudio');
  await js("document.querySelector('.retro-grid section:nth-of-type(1) button').focus()");
  await until("consoleMedia.length === 2 && consoleMedia[1].currentTime > 0", 'Voltar toca novamente');
  await js("window.__museumOff = false; window.__debug.go('retro-setup-wiiu')");
  await until("!!document.querySelector('[data-nav-key=rs-console-sound-remove]')", 'Saiu da grade');
  await js("window.__debug.go('museum')");
  await until("window.Museum?.isActive() && !window.Museum.isFilling() && !window.Museum.isWide()", 'Museu aberto na prateleira');
  // Sem nenhuma partida, o Retrô abre no primeiro console, que já toca o som dele (o terceiro). Entrar no Museu cala esse e a prateleira toca o seu.
  await until("consoleMedia.length === 4 && consoleMedia[3].currentTime > 0", 'Entrada efetiva na prateleira 3D');
  assert.ok(await js("consoleMedia[2].paused && !consoleMedia[2].hasAttribute('src')"), 'o som da tela anterior parou');
  await js('window.Museum.move(1, 0)');
  assert.equal(await js('consoleMedia.length'), 4);
  await js('window.Museum.back()');
  await until("window.Museum.isWide() && consoleMedia[3].paused", 'Voltar à visão geral interrompe o áudio');
  await js('window.Museum.activate()');
  await until("consoleMedia.length === 5 && consoleMedia[4].currentTime > 0", 'Voltar à mesma prateleira toca novamente');
  await js("window.__debug.go('retro-setup-wiiu')");
  await until("!!document.querySelector('[data-nav-key=rs-console-sound-remove]')", 'Remoção disponível');
  await click('rs-console-sound-remove');
  await until("!document.querySelector('[data-nav-key=rs-console-sound-remove]')", 'Restaurou o padrão');
  await click('set-consoleSound');
  assert.equal(await js("window.api.getCatalog().then(s => s.settings.consoleSound)"), false);
}, dir => {
  const systems = {};
  for (const [id, file] of [['wiiu', 'Teste.wua'], ['n3ds', 'Teste.3ds']]) {
    const root = path.join(dir, id);
    fs.mkdirSync(root);
    fs.writeFileSync(path.join(root, file), 'rom fictícia');
    systems[id] = { dirs: [root], recursive: true, emulator: null, alt: null };
  }
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({
    version: 1, library: null, onboardingDone: true, migrated: true,
    userData: { favorites: [], progress: {} }, retro: { systems, emulators: [], games: [], play: {} },
  }));
  // PCM original com amplitude bem baixa para verificar o sinal após a decodificação.
  const wav = Buffer.alloc(44 + 8000 * 2 * 3);
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
  for (let i = 44; i < wav.length; i += 2) {
    wav.writeInt16LE(Math.round(16 * Math.sin((i - 44) * Math.PI * 440 / 8000)), i);
  }
  const file = path.join(dir, 'teste.wav');
  fs.writeFileSync(file, wav);
  require('electron').dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
});
