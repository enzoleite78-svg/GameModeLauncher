// Fundos da Biblioteca: vídeo da pessoa (sem cópia e sem caminho na interface), preferências deste PC e papéis de parede.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');
let picked = { canceled: true, filePaths: [] };
function load(entry) {
  const mod = {};
  const source = buildSync({ entryPoints: [entry], bundle: true, platform: 'node', write: false, external: ['electron'] }).outputFiles[0].text;
  new Function('module', 'require', source)(mod, name => name === 'electron' ? { dialog: { showOpenDialog: async () => picked } } : require(name));
  return mod.exports;
}
const { LibraryVideos, LibraryPhotos, photoInfo, videoRange, mp4Header } = load('src/main/libraryBackground.ts');
const { validSettingsPatch, normalizeSettings, defaultSettings } = load('src/shared/settings.ts');
const validSetting = (key, value) => validSettingsPatch({ [key]: value });
const { backgroundColors, backgroundPapers, validBackground } = load('src/shared/libraryBackground.ts');
const { paper, paperColors } = load('src/renderer/lib/libraryPapers.ts');
const temp = t => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-fundo-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const mp4 = (size = 5000) => { const b = Buffer.alloc(size, 7); b.writeUInt32BE(24, 0); b.write('ftypisom', 4); return b; };
const url = id => new URL('gameimg://sound/video/' + id);

test('o vídeo é lido do lugar dele, sem cópia, e a interface só recebe um código e o nome', async t => {
  const dir = temp(t), file = path.join(dir, 'Praia à noite.mp4'), store = path.join(dir, 'library-video.json');
  fs.writeFileSync(file, mp4());
  const before = fs.statSync(file);
  const videos = new LibraryVideos(store);
  assert.equal(await videos.current(), null);
  assert.equal(await videos.choose({}), null, 'desistir não muda nada');
  picked = { canceled: false, filePaths: [file] };
  const video = await videos.choose({});
  assert.deepEqual(Object.keys(video), ['id', 'name']);
  assert.equal(video.name, 'Praia à noite');
  assert.match(video.id, /^[0-9a-f]{16}$/);
  assert.ok(!JSON.stringify([video, await videos.current()]).includes(path.basename(dir)));
  assert.deepEqual(fs.readdirSync(dir).sort(), ['Praia à noite.mp4', 'library-video.json'], 'nada copiado');
  assert.equal(fs.statSync(file).mtimeMs, before.mtimeMs);
  assert.deepEqual(await new LibraryVideos(store).current(), video, 'continua depois de reabrir');
  assert.notEqual((await videos.choose({})).id, video.id, 'cada escolha ganha um código novo');
  assert.equal((await videos.serve(url(video.id), null)).status, 404, 'o código antigo deixa de valer');
});

test('arquivo que sumiu ou que não é MP4 é avisado, e o original nunca é apagado', async t => {
  const dir = temp(t), videos = new LibraryVideos(path.join(dir, 'v.json'));
  const bad = path.join(dir, 'texto.mp4'), other = path.join(dir, 'filme.mkv'), good = path.join(dir, 'ok.mp4');
  fs.writeFileSync(bad, 'isto não é um vídeo'); fs.writeFileSync(other, mp4()); fs.writeFileSync(good, mp4());
  await assert.rejects(videos.add(bad), /não é um MP4 de verdade/);
  await assert.rejects(videos.add(other), /Escolha um vídeo MP4/);
  await assert.rejects(videos.add('ok.mp4'), /Escolha um vídeo MP4/);
  await assert.rejects(videos.add(path.join(dir, 'nao-existe.mp4')), /arquivo de vídeo comum/);
  assert.ok(fs.existsSync(bad) && fs.existsSync(other));
  const video = await videos.add(good);
  fs.renameSync(good, good + '.fora');
  assert.deepEqual(await videos.current(), { ...video, missing: true });
  assert.equal((await videos.serve(url(video.id), null)).status, 404);
  fs.renameSync(good + '.fora', good);
  assert.deepEqual(await videos.current(), video, 'voltou ao lugar, volta a valer');
  await assert.rejects(new LibraryVideos(path.join(dir, 'x.json'), () => true).add(good), /somente leitura/);
  fs.writeFileSync(path.join(dir, 'y.json'), JSON.stringify({ id: video.id, path: '..\\segredo.txt', name: 'x' }));
  assert.equal(await new LibraryVideos(path.join(dir, 'y.json')).current(), null, 'arquivo mexido à mão é ignorado');
});

test('a leitura por partes entrega só o trecho pedido, em pedaços limitados', async t => {
  const dir = temp(t), file = path.join(dir, 'v.mp4'), bytes = mp4(5 * 1024 ** 2);
  bytes[4_500_000] = 99; fs.writeFileSync(file, bytes);
  const videos = new LibraryVideos(path.join(dir, 'v.json')), { id } = await videos.add(file);
  const first = await videos.serve(url(id), 'bytes=0-');
  assert.equal(first.status, 206);
  assert.equal(first.headers.get('content-range'), `bytes 0-${4 * 1024 ** 2 - 1}/${bytes.length}`);
  assert.equal(first.headers.get('content-type'), 'video/mp4');
  const middle = Buffer.from(await (await videos.serve(url(id), 'bytes=4499999-4500001')).arrayBuffer());
  assert.deepEqual([...middle], [7, 99, 7]);
  assert.equal((await videos.serve(url(id), `bytes=${bytes.length}-`)).status, 416);
  assert.equal(await videos.serve(new URL('gameimg://sound/music/x'), null), null, 'a música continua com a rota dela');
  for (const bad of ['..%2Fv.json', id + '/x', '0000000000000000']) assert.equal((await videos.serve(url(bad), null)).status, 404);
  assert.deepEqual(videoRange('bytes=-10', 100), { start: 90, end: 99 });
  assert.deepEqual(videoRange(null, 100, 40), { start: 0, end: 39 });
  assert.equal(videoRange('bytes=9-3', 100), null);
  assert.equal(videoRange(null, 0), null);
  assert.equal(mp4Header(Buffer.from('RIFFxxxxWAVE')), false);
});

/** Só o começo de cada formato, com o tamanho dentro. */
const heads = {
  png: (w, h) => { const b = Buffer.alloc(60); Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(b); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; },
  // Um bloco de dados da câmera vem antes do tamanho, e nele cabe uma miniatura com outro tamanho.
  jpeg: (w, h) => { const exif = Buffer.alloc(304, 0xff); exif.writeUInt16BE(0xffe1, 0); exif.writeUInt16BE(302, 2); const size = Buffer.from('ffc20011080000000003011100', 'hex'); size.writeUInt16BE(h, 5); size.writeUInt16BE(w, 7); return Buffer.concat([Buffer.from('ffd8', 'hex'), exif, size, Buffer.alloc(30)]); },
  gif: (w, h) => { const b = Buffer.alloc(60); b.write('GIF89a'); b.writeUInt16LE(w, 6); b.writeUInt16LE(h, 8); return b; },
  bmp: (w, h) => { const b = Buffer.alloc(60); b.write('BM'); b.writeUInt32LE(40, 14); b.writeInt32LE(w, 18); b.writeInt32LE(-h, 22); return b; },
  webp: (w, h) => { const b = Buffer.alloc(60); b.write('RIFF'); b.write('WEBPVP8X', 8); b.writeUIntLE(w - 1, 24, 3); b.writeUIntLE(h - 1, 27, 3); return b; },
};
const photoUrl = id => new URL('gameimg://library/photo/' + id);
test('foto: tipo e tamanho vêm do conteúdo, e a interface só recebe um código e o nome', async t => {
  const dir = temp(t), store = path.join(dir, 'library-photo.json');
  for (const [type, head] of Object.entries(heads)) assert.deepEqual(photoInfo(head(4000, 3000)), { type: 'image/' + type, width: 4000, height: 3000 }, type);
  for (const bad of ['', '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>', 'MZ' + 'x'.repeat(80)]) assert.equal(photoInfo(Buffer.from(bad)), null);
  for (const head of Object.values(heads)) for (let n = 0; n < 60; n++) photoInfo(head(9, 9).subarray(0, n));
  // A extensão não manda: um PNG chamado .jpg abre como PNG.
  const file = path.join(dir, 'Férias.jpg'); fs.writeFileSync(file, heads.png(1920, 1080));
  const photos = new LibraryPhotos(store); picked = { canceled: false, filePaths: [file] };
  const photo = await photos.choose({});
  assert.deepEqual(Object.keys(photo), ['id', 'name']); assert.equal(photo.name, 'Férias');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['Férias.jpg', 'library-photo.json'], 'nada copiado');
  const answer = await photos.serve(photoUrl(photo.id));
  assert.equal(answer.headers.get('content-type'), 'image/png'); assert.deepEqual(Buffer.from(await answer.arrayBuffer()), heads.png(1920, 1080));
  assert.deepEqual(await new LibraryPhotos(store).current(), photo, 'continua depois de reabrir');
  for (const bad of ['0000000000000000', photo.id + '/x', '..%2Flibrary-photo.json']) assert.equal((await photos.serve(photoUrl(bad))).status, 404);
  assert.equal(await photos.serve(url(photo.id)), null, 'o vídeo continua com a rota dele');
  fs.writeFileSync(file, 'virou outra coisa que não é foto, com texto comprido'); assert.equal((await photos.serve(photoUrl(photo.id))).status, 415, 'trocado depois da escolha');
  fs.renameSync(file, file + '.fora'); assert.deepEqual(await photos.current(), { ...photo, missing: true }); assert.equal((await photos.serve(photoUrl(photo.id))).status, 404);
});

test('foto que não serve é recusada com explicação, e a anterior continua', async t => {
  const dir = temp(t), photos = new LibraryPhotos(path.join(dir, 'p.json')), put = (name, bytes) => { const f = path.join(dir, name); fs.writeFileSync(f, bytes); return f; };
  const good = await photos.add(put('ok.png', heads.png(800, 600)));
  await assert.rejects(photos.add(put('texto.jpg', 'isto não é uma foto, mas o nome diz que sim')), /não é uma foto que o launcher abre/);
  await assert.rejects(photos.add(put('desenho.svg', '<svg/>')), /Escolha uma imagem JPG/);
  await assert.rejects(photos.add(put('gigante.png', heads.png(30000, 30000))), /120 megapixels/);
  const heavy = put('pesada.png', heads.png(800, 600)); fs.truncateSync(heavy, 60 * 1024 ** 2 + 1);
  await assert.rejects(photos.add(heavy), /60 MB/);
  await assert.rejects(photos.add('ok.png'), /Escolha uma imagem/);
  await assert.rejects(photos.add(path.join(dir, 'nao-existe.png')), /foto comum/);
  await assert.rejects(new LibraryPhotos(path.join(dir, 'x.json'), () => true).add(path.join(dir, 'ok.png')), /somente leitura/);
  assert.deepEqual(await photos.current(), good);
});

test('quem já tinha um fundo escolhido continua com ele', async t => {
  const dir = temp(t), file = path.join(dir, 'antigo.mp4'), store = path.join(dir, 'library-video.json'); fs.writeFileSync(file, mp4());
  fs.writeFileSync(store, JSON.stringify({ id: 'abcdef0123456789', path: file, name: 'antigo' }));
  assert.deepEqual(await new LibraryVideos(store).current(), { id: 'abcdef0123456789', name: 'antigo' });
  const old = normalizeSettings({ libraryBackground: 'video', libraryVideoMuted: true, libraryVideoVolume: 80, libraryDim: 'strong' });
  assert.deepEqual([old.libraryBackground, old.libraryVideoMuted, old.libraryVideoVolume, old.libraryDim, old.libraryPhotoFit], ['video', true, 80, 'strong', 'cover']);
});

test('o padrão continua o de hoje e valor desconhecido é recusado', () => {
  assert.equal(defaultSettings.libraryBackground, 'default');
  for (const v of ['default', 'video', 'photo', 'cor-vinho', 'papel-ondas']) assert.ok(validBackground(v) && validSetting('libraryBackground', v), v);
  for (const v of ['cor-', 'cor-toString', 'papel-x', 'C:\\video.mp4', 1, null]) assert.ok(!validSetting('libraryBackground', v), String(v));
  assert.equal(normalizeSettings({ libraryBackground: 'papel-antigo' }).libraryBackground, 'default');
  assert.ok(!validSetting('libraryVideoVolume', 45) && !validSetting('libraryDim', 'none') && !validSetting('libraryPhotoFit', 'fill'));
});

test('fundo, vídeo e foto são deste PC e não vão para a conta', () => {
  const source = fs.readFileSync('src/main/accountData.ts', 'utf8');
  const local = source.slice(source.indexOf('const LOCAL'), source.indexOf('satisfies', source.indexOf('const LOCAL')));
  for (const key of ['libraryBackground', 'libraryDim', 'libraryVideoVolume', 'libraryVideoMuted', 'libraryPhotoFit']) assert.ok(local.includes(`'${key}'`), key);
});

const light = hex => { const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
test('textos legíveis em todas as cores e papéis, nos dois temas, com poucas camadas', () => {
  for (const [theme, ink] of [['dark', '#eef2f7'], ['light', '#1d1b29']]) {
    for (const [id, c] of Object.entries(backgroundColors)) assert.ok(contrast(c[theme], ink) >= 7, `${id} ${theme}`);
    for (const id of Object.keys(backgroundPapers)) {
      for (const c of paperColors(id, theme)) assert.ok(contrast(c, ink) >= 4.5, `${id} ${theme} ${c}: ${contrast(c, ink).toFixed(2)}`);
      const p = paper(id, theme);
      assert.ok(p.layers.length >= 2 && p.layers.length <= 4 && p.layers.some(l => l.motion !== 'still'), id);
      assert.ok(JSON.stringify(p).length < 20_000 && !/NaN|undefined/.test(JSON.stringify(p)), id);
      assert.equal(paper(id, theme), p, 'desenhado uma vez só');
    }
  }
});

test('a animação só usa transform e opacity', () => {
  const css = fs.readFileSync('src/renderer/components/libraryBackground.css', 'utf8');
  const frames = css.split('@keyframes').slice(1).map(s => s.split('\n')[0]);
  assert.ok(frames.length >= 6);
  for (const f of frames) for (const [, prop] of f.matchAll(/([a-z-]+):/g)) assert.ok(['transform', 'opacity'].includes(prop), prop);
});

test('música: segue com o launcher à vista e sem foco; para com jogo aberto, janela escondida e vídeo com som', () => {
  const source = buildSync({ entryPoints: ['src/renderer/lib/music.ts'], bundle: true, platform: 'node', write: false, external: ['react', './settings'] }).outputFiles[0].text;
  /** `allowed` é falso com jogo aberto. O áudio começa tocando. */
  const start = allowed => {
    const mod = {}, timers = [], audio = { paused: false, volume: 0.5, async play() { this.paused = false; }, pause() { this.paused = true; } }, now = { focused: true, visible: true, video: false };
    const doc = { get visibilityState() { return now.visible ? 'visible' : 'hidden'; }, hasFocus: () => now.focused, querySelectorAll: () => now.video ? [{ paused: false, muted: false, volume: 1 }] : [] };
    const win = { api: { music: async () => null }, addEventListener() {}, setTimeout: f => timers.push(f) }, hooks = { useState: initial => [initial === undefined ? audio : initial, () => {}], useEffect: run => run() };
    new Function('module', 'require', 'document', 'window', source)(mod, id => id === 'react' ? hooks : { useSettings: () => ({ music: true, musicVolume: 50 }) }, doc, win);
    mod.exports.useMusic(allowed);
    return change => { Object.assign(now, change); for (let i = 0; i < 25; i++) timers.shift()(); return !audio.paused; };
  };
  const plays = start(true);
  assert.equal(plays({}), true);
  assert.equal(plays({ focused: false }), true, 'à vista e sem foco');
  assert.equal(plays({ visible: false }), false, 'escondida');
  assert.equal(plays({ visible: true }), true, 'à vista de novo, ainda sem foco');
  // Sem foco, ela só volta depois que o vídeo termina de sumir.
  assert.equal(plays({ focused: true, video: true }), false); assert.equal(plays({ focused: false }), false); assert.equal(plays({ video: false }), true);
  assert.equal(start(false)({}), false, 'jogo aberto');
});
