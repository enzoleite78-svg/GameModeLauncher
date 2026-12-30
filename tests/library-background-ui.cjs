// Fundos da Biblioteca com o controle: escolher, voltar, foto, vídeo com ou sem som, música do launcher esperando e avisos de erro.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const wav = () => {
  const n = 8000, b = Buffer.alloc(44 + n, 128);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  return b;
};
const DIR = process.env.UI_PROFILE;
require('./electron-ui.cjs')(__filename, async ({ js, key, wait, click, pad, capture, catalog }) => {
  const { dialog } = require('electron');
  const until = async (code, what) => { for (let i = 0; i < 80; i++) { if (await js(code)) return; await wait(100); } assert.fail('esperando: ' + what); };
  const setting = async k => (await catalog()).settings[k];
  const bg = () => js("document.documentElement.dataset.libraryBg ?? ''");
  const sound = () => js("(() => { const v = document.querySelector('.lb-video video'); return v && { paused: v.paused, volume: v.volume, w: v.videoWidth, ready: v.classList.contains('is-ready') }; })()");
  await js("window.__debug.go('library')"); await until("!!document.querySelector('[data-nav-key=library-bg]')", 'Biblioteca');
  assert.equal(await bg(), '', 'o padrão continua o de hoje');
  assert.equal(await js("!!document.querySelector('.library-bg')"), false);

  // Página rolada: o véu do topo esconde o que passa por baixo do perfil e do relógio, também com movimento reduzido e jogo aberto.
  const veil = () => js("Number(getComputedStyle(document.querySelector('.topbar'), '::before').opacity)");
  const scroll = async px => { await js(`{ const s = document.querySelector('.library'); s.querySelector('.lib-head, .folder-head').style.marginBottom = '200vh'; s.scrollTop = ${px}; }`); await wait(200); };
  await scroll(0); assert.equal(await veil(), 0, 'sem véu no começo da página');
  await scroll(600); assert.equal(await veil(), 1, 'véu com a página rolada');
  await js("window.__debug.settings({ reduceMotion: true })"); await wait(200); await scroll(0); assert.equal(await veil(), 0); await scroll(600); assert.equal(await veil(), 1, 'véu com movimento reduzido');
  await js("window.__debug.settings({ reduceMotion: false })"); await js('window.__debug.playing(true)'); await scroll(0); assert.equal(await veil(), 0); await scroll(600); assert.equal(await veil(), 1, 'véu com jogo aberto');
  await js('window.__debug.playing(false)'); await scroll(0); await js("document.querySelector('.library :is(.lib-head, .folder-head)').style.marginBottom = ''");
  // Capa sem imagem: fundo escuro e nome claro nos dois temas.
  for (const theme of ['light', 'dark']) { await js(`window.__debug.settings({ pcTheme: '${theme}' })`); await wait(150);
    for (const c of ['card-fallback', 'gp-store-cover']) assert.equal(await js(`(() => { const e = document.createElement('div'); e.className = '${c}'; document.querySelector('.library').append(e); const color = getComputedStyle(e).color; e.remove(); return color; })()`), 'rgb(238, 242, 247)', c + ' ' + theme); }

  // Escolher pelo controle: abre na escolha atual, A aplica, B volta para o botão.
  await click('library-bg'); assert.equal(await key(), 'bg-default');
  assert.equal(await js("[...document.querySelectorAll('.lb-tiles button, .lb-colors button')].every(b => { const r = b.getBoundingClientRect(), d = b.closest('dialog').getBoundingClientRect(); return r.left >= d.left && r.right <= d.right; })"), true);
  await pad(15); await pad(15); await pad(15); await wait(200); assert.equal(await key(), 'bg-papel-triangulos');
  await pad(0); await until("document.documentElement.dataset.libraryBg === 'paper'", 'papel aplicado');
  assert.equal(await setting('libraryBackground'), 'papel-triangulos'); assert.equal(await key(), 'bg-papel-triangulos', 'o foco não pula');
  // Toda peça é alcançada pelo direcional.
  const seen = new Set();
  for (const steps of [[14, 14, 14], Array(7).fill(15), [13], Array(7).fill(14), [13], Array(10).fill(15), [13], [13]]) for (const b of steps) { await pad(b); seen.add(await key()); }
  for (const k of ['bg-default', 'bg-video', 'bg-photo', 'bg-papel-faixas', 'bg-papel-prisma', 'bg-cor-grafite', 'bg-cor-indigo', 'set-libraryDim', 'bg-close']) assert.ok(seen.has(k), 'alcançar ' + k + ' em ' + [...seen]);
  await pad(1); await wait(400);
  assert.equal(await js("!!document.querySelector('dialog[open]')"), false); assert.equal(await key(), 'library-bg', 'B volta para o botão');

  // Só a Biblioteca muda.
  for (const step of ['home', 'settings']) { await js(`window.__debug.go('${step}')`); await wait(500); assert.equal(await js("!!document.querySelector('.library-bg')"), false, step); }
  await pad(1); await wait(400); await js("window.__debug.go('library')"); await until("!!document.querySelector('.library-bg')", 'volta à Biblioteca');

  // Com um jogo aberto tudo para; movimento reduzido também.
  const running = () => js("document.getAnimations().filter(a => a.effect.target.closest?.('.library-bg .lb-layer') && a.playState === 'running').length");
  assert.ok(await running() > 0);
  await js('window.__debug.playing(true)'); await wait(200); assert.equal(await running(), 0, 'parado com jogo aberto');
  await js('window.__debug.playing(false)'); await wait(200); assert.ok(await running() > 0);
  await js('window.__debug.settings({ reduceMotion: true })'); await wait(300); assert.equal(await running(), 0, 'movimento reduzido');
  await js('window.__debug.settings({ reduceMotion: false })'); await wait(300);

  // Vídeo de verdade, gravado agora pelo próprio Chromium, com som.
  const film = await js(`(async () => {
    const c = document.createElement('canvas'); c.width = 640; c.height = 360; const g = c.getContext('2d'); let i = 0;
    const t = setInterval(() => { g.fillStyle = 'hsl(' + (i++ * 9 % 360) + ' 90% 70%)'; g.fillRect(0, 0, 640, 360); }, 33);
    const ac = new AudioContext(), o = ac.createOscillator(), d = ac.createMediaStreamDestination(), q = ac.createGain(); q.gain.value = .02; o.connect(q); q.connect(d); o.start();
    const s = new MediaStream([...c.captureStream(30).getVideoTracks(), ...d.stream.getAudioTracks()]);
    const type = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4;codecs=avc1.42E01F,opus', 'video/mp4'].find(x => MediaRecorder.isTypeSupported(x)); if (!type) return '';
    const r = new MediaRecorder(s, { mimeType: type }), b = []; r.ondataavailable = e => b.push(e.data);
    const done = new Promise(k => r.onstop = k); r.start(); await new Promise(k => setTimeout(k, 2500)); r.stop(); await done; clearInterval(t); o.stop(); await ac.close();
    const u = new Uint8Array(await new Blob(b).arrayBuffer()); let z = ''; for (let k = 0; k < u.length; k += 8192) z += String.fromCharCode(...u.subarray(k, k + 8192)); return btoa(z);
  })()`);
  assert.ok(film, 'o Chromium grava MP4');
  const file = path.join(DIR, 'Meu filme.mp4'); fs.writeFileSync(file, Buffer.from(film, 'base64'));
  const size = fs.statSync(file).size;
  // A música do launcher toca antes.
  const song = path.join(DIR, 'tema.wav'); fs.writeFileSync(song, wav());
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [song] });
  await js("{ const A = window.Audio; window.Audio = function (src) { const a = new A(src); if (String(src).includes('/music/')) window.__song = a; return a; }; } window.api.importMusic().then(() => window.dispatchEvent(new Event('music-changed')))");
  await until("window.__song && !window.__song.paused && window.__song.volume > .29", 'música do launcher');
  // Vigia: nunca os dois sons ao mesmo tempo.
  await js("window.__both = 0; setInterval(() => { const v = [...document.querySelectorAll('video[data-library]')].some(v => !v.paused && v.volume > 0); if (v && !window.__song.paused) window.__both++; }, 30); void 0");
  dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
  await click('library-bg'); await click('bg-video');
  // Antes de abrir o arquivo, a pergunta do som. Voltar não muda nada.
  assert.equal(await key(), 'bg-sound-on'); await pad(15); assert.equal(await key(), 'bg-sound-off'); await pad(13); assert.equal(await key(), 'bg-sound-close'); await pad(1); await wait(200);
  assert.equal(await key(), 'bg-video', 'B volta para a peça do vídeo'); assert.equal(await js("document.querySelectorAll('dialog[open]').length"), 1);
  await click('bg-video'); await capture('fundo-som-escuro'); await js("window.__debug.settings({ pcTheme: 'light' })"); await wait(300); await capture('fundo-som-claro'); await js("window.__debug.settings({ pcTheme: 'dark' })");
  await click('bg-sound-off'); await wait(200); assert.equal(await setting('libraryBackground'), 'papel-triangulos', 'desistir não troca'); assert.equal(await setting('libraryVideoMuted'), false);
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  // Sem som: a imagem anda e a música do launcher nunca para.
  await click('bg-video'); await click('bg-sound-off'); await until("document.querySelector('.lb-video video.is-ready')?.currentTime > .3", 'vídeo sem som'); await wait(1200);
  assert.equal(await setting('libraryVideoMuted'), true); assert.deepEqual(await js("[document.querySelector('.lb-video video').volume, window.__song.paused, window.__song.volume > .29]"), [0, false, true], 'a música continua');
  assert.equal(await js("!!document.querySelector('[data-nav-key=set-libraryVideoVolume]')"), false, 'sem som não há volume'); assert.equal(await key(), 'bg-video');
  // Já escolhido, ele volta com a outra resposta sem abrir o arquivo de novo.
  await click('bg-default'); dialog.showOpenDialog = async () => { throw new Error('não era para abrir'); };
  await click('bg-video'); assert.equal(await key(), 'bg-sound-off', 'começa na última resposta'); await click('bg-sound-on');
  await until("document.querySelector('.lb-video video')?.volume >= .49", 'som do vídeo entra'); assert.equal(await key(), 'bg-video');
  assert.equal(await js('window.__song.paused'), true, 'a música do launcher espera');
  let v = await sound(); assert.equal(v.paused, false); assert.equal(v.w, 640); assert.equal(v.ready, true);
  assert.equal(/[A-Z]:|\\|Temp/.test(await js("window.api.libraryVideo().then(v => JSON.stringify([v, document.querySelector('.lb-video video').src]))")), false, 'sem caminho na interface');
  await click('set-libraryVideoMuted'); await until("document.querySelector('.lb-video video').volume === 0", 'mudo'); assert.equal((await sound()).paused, false, 'mudo continua com imagem');
  await click('set-libraryVideoMuted'); await until("document.querySelector('.lb-video video').volume >= .49", 'som volta');
  await pad(1); await wait(400);
  await js('window.__debug.playing(true)'); await until("document.querySelector('.lb-video video').paused", 'jogo aberto para o vídeo');
  await js('window.__debug.playing(false)'); await until("!document.querySelector('.lb-video video').paused", 'vídeo volta depois do jogo');
  await until("document.querySelector('.lb-video video').volume >= .49", 'som depois do jogo');
  await capture('fundo-video-teste');
  // O vídeo de fundo não impede o descanso de tela, e nele o som também para.
  await js("window.__debug.settings({ dimAfter: 5 })"); await js("window.__now = Date.now; Date.now = () => window.__now() + 6 * 60000; void 0");
  await until("!!document.querySelector('.idle-dim') && document.querySelector('.lb-video video').paused", 'descanso com vídeo de fundo');
  await js("Date.now = window.__now; window.__debug.settings({ dimAfter: 0 })"); await pad(1); await until("!document.querySelector('.idle-dim') && document.querySelector('.lb-video video').volume >= .49", 'acordar');
  // Sair: a imagem some na hora, o som some aos poucos e nada fica tocando.
  await js("window.__debug.go('home')"); await until("!!document.querySelector('.library-video-leaving')", 'som sumindo');
  assert.equal(await js("!!document.querySelector('.lb-video')"), false);
  await until("!document.querySelector('video[data-library]')", 'vídeo solto');
  await until('!window.__song.paused && window.__song.volume > .29', 'a música volta');
  await js("window.__debug.go('library')"); await until("!!document.querySelector('.lb-video video.is-ready')", 'vídeo de volta');
  assert.equal(fs.statSync(file).size, size, 'arquivo da pessoa intacto');

  // Formato que não abre: aviso e fundo padrão, sem tela preta.
  const broken = path.join(DIR, 'Quebrado.mp4'), bytes = Buffer.alloc(4000, 1); bytes.writeUInt32BE(24, 0); bytes.write('ftypisom', 4); fs.writeFileSync(broken, bytes);
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [broken] });
  await click('library-bg'); await click('bg-choose'); await click('bg-sound-on'); await until("document.body.innerText.includes('“Quebrado” não abre aqui')", 'aviso do formato'); assert.equal(await bg(), '');
  // Arquivo que sumiu.
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  await click('bg-choose'); await click('bg-sound-on'); await until("!!document.querySelector('.lb-video video.is-ready')", 'vídeo bom');
  await pad(1); await js("window.__debug.go('home')"); await wait(1200); fs.renameSync(file, file + '.fora');
  await js("window.__debug.go('library')"); await until("document.body.innerText.includes('Não encontrei o vídeo “Meu filme”')", 'aviso do arquivo'); assert.equal(await bg(), '');
  assert.equal(await setting('libraryBackground'), 'video', 'a escolha não é apagada');
  await click('library-bg'); assert.equal(await key(), 'bg-video'); assert.ok(await js("document.querySelector('.background-picker').innerText.includes('Não encontrei')")); await pad(1);

  // Foto: uma enorme, uma deitada pela câmera, uma que não abre e uma que sumiu.
  const paint = (w, h, type, back) => js(`(async () => { const c = document.createElement('canvas'); c.width = ${w}; c.height = ${h}; const g = c.getContext('2d');
    const s = g.createLinearGradient(0, 0, ${w}, ${h}); s.addColorStop(0, '#ffd36b'); s.addColorStop(.5, '#ff7a59'); s.addColorStop(1, '#3d6bd6'); g.fillStyle = s; g.fillRect(0, 0, ${w}, ${h}); g.fillStyle = '${back}'; g.fillRect(0, 0, ${w} / 2, ${h} / 2);
    g.fillStyle = '#fff'; g.beginPath(); g.arc(${w} * .7, ${h} * .4, ${h} * .15, 0, 7); g.fill();
    const u = new Uint8Array(await (await new Promise(k => c.toBlob(k, '${type}', .8))).arrayBuffer()); let z = ''; for (let k = 0; k < u.length; k += 8192) z += String.fromCharCode(...u.subarray(k, k + 8192)); return btoa(z); })()`).then(z => Buffer.from(z, 'base64'));
  const big = path.join(DIR, 'Praia.jpg'), bigBytes = await paint(9000, 6000, 'image/jpeg', '#2f8f6b'); fs.writeFileSync(big, bigBytes);
  const pickPhoto = f => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); };
  dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
  await click('library-bg'); await click('bg-photo'); assert.equal(await setting('libraryBackground'), 'video', 'desistir não troca');
  pickPhoto(big); await js("window.__slow = 0; { let last = performance.now(); const f = () => { const n = performance.now(); window.__slow = Math.max(window.__slow, n - last); last = n; window.__watch = requestAnimationFrame(f); }; f(); } void 0");
  await click('bg-photo'); await until("document.documentElement.dataset.libraryBg === 'photo'", 'foto no fundo'); await wait(300);
  console.log('maior pausa com a foto de 54 megapixels:', Math.round(await js('cancelAnimationFrame(window.__watch), window.__slow')), 'ms');
  assert.equal(await setting('libraryBackground'), 'photo'); assert.equal(await key(), 'bg-photo');
  const canvas = await js("(() => { const c = document.querySelector('.lb-photo canvas'); return { w: c.width, h: c.height, max: Math.max(screen.width, screen.height) * devicePixelRatio }; })()");
  assert.ok(canvas.w < 9000 && canvas.w <= canvas.max * 1.6 && Math.abs(canvas.w / canvas.h - 1.5) < .01, 'reduzida e sem distorcer: ' + JSON.stringify(canvas));
  assert.equal(/[A-Z]:|\\\\|Temp/.test(await js("window.api.libraryPhoto().then(p => JSON.stringify(p))")), false, 'sem caminho na interface');
  assert.ok(await js("Number(getComputedStyle(document.querySelector('.lb-veil')).opacity) >= .6"), 'véu para a leitura');
  await until("document.querySelector('[data-nav-key=bg-photo] canvas').width === 384", 'miniatura'); await js("document.querySelector('[data-nav-key=bg-photo]').focus()"); await capture('fundo-foto-janela');
  await click('set-libraryPhotoFit'); assert.equal(await js("getComputedStyle(document.querySelector('.lb-photo canvas')).objectFit"), 'contain'); await click('set-libraryPhotoFit'); assert.equal(await js("getComputedStyle(document.querySelector('.lb-photo canvas')).objectFit"), 'cover');
  await pad(1); await wait(400); assert.equal(await key(), 'library-bg'); await until('!window.__song.paused', 'a música toca com a foto');
  await capture('fundo-foto-escuro'); await js("window.__debug.settings({ pcTheme: 'light' })"); await wait(400); await capture('fundo-foto-claro'); await js("window.__debug.settings({ pcTheme: 'dark' })");
  await js("window.__debug.go('home')"); await wait(400); assert.equal(await bg(), ''); await js("window.__debug.go('library')"); await until("!!document.querySelector('.lb-photo canvas')", 'foto de volta');
  // Gravada deitada, com o aviso da câmera para girar: aparece em pé, com as cores no lugar.
  const flat = await paint(1200, 800, 'image/jpeg', '#00ff00'), exif = Buffer.from('ffe1002245786966000049492a00080000000100120103000100000006000000000000000000'.slice(0, 72), 'hex');
  const turned = path.join(DIR, 'Em pé.jpg'); fs.writeFileSync(turned, Buffer.concat([flat.subarray(0, 2), exif, flat.subarray(2)]));
  pickPhoto(turned); await click('library-bg'); await click('bg-choose-photo'); await until("(c => c && c.height > c.width)(document.querySelector('.lb-photo canvas'))", 'foto em pé');
  assert.deepEqual(await js("(() => { const c = document.querySelector('.lb-photo canvas'), at = (x, y) => { const p = c.getContext('2d').getImageData(c.width * x, c.height * y, 1, 1).data; return p[1] > 200 && p[0] < 60; }; return [c.width / c.height, at(.75, .25), at(.25, .25), at(.75, .75)]; })()"), [800 / 1200, true, false, false], 'girada certo');
  const fake = path.join(DIR, 'Falsa.jpg'); fs.writeFileSync(fake, 'isto é só um texto com nome de foto, sem imagem nenhuma'); pickPhoto(fake); await click('bg-choose-photo'); await until("document.body.innerText.includes('não é uma foto que o launcher abre')", 'aviso da foto falsa'); assert.equal(await bg(), 'photo', 'a anterior continua');
  const torn = path.join(DIR, 'Cortada.png'), tornBytes = Buffer.alloc(200, 3); Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(tornBytes); tornBytes.writeUInt32BE(400, 16); tornBytes.writeUInt32BE(300, 20); fs.writeFileSync(torn, tornBytes);
  pickPhoto(torn); await click('bg-choose-photo'); await until("document.body.innerText.includes('“Cortada” não abre aqui')", 'aviso da foto estragada'); assert.equal(await bg(), '', 'fundo padrão');
  pickPhoto(big); await click('bg-choose-photo'); await until("document.documentElement.dataset.libraryBg === 'photo'", 'foto boa'); await pad(1); await js("window.__debug.go('home')"); await wait(300); fs.renameSync(big, big + '.fora');
  await js("window.__debug.go('library')"); await until("document.body.innerText.includes('Não encontrei a foto “Praia”')", 'aviso da foto que sumiu'); assert.equal(await bg(), ''); assert.equal(await setting('libraryBackground'), 'photo', 'a escolha não é apagada');
  assert.deepEqual(fs.readFileSync(big + '.fora'), bigBytes, 'foto da pessoa intacta');
  assert.equal(await js('window.__both'), 0, 'vídeo e música nunca juntos');
  console.log('Fundos da Biblioteca OK');
}, dir => {
  fs.mkdirSync(path.join(dir, 'sounds'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ version: 1, library: null, migrated: true, onboardingDone: true,
    userData: { favorites: [], progress: {} }, settings: {} }));
});
