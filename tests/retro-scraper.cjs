const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { buildSync } = require('esbuild');

function load(entry) {
  const mod = {};
  new Function('module', 'require', buildSync({ entryPoints: [entry], bundle: true, platform: 'node',
    write: false, external: ['electron'] }).outputFiles[0].text)(mod, id => id === 'electron' ? {} : require(id));
  return mod.exports;
}
const { parseTitle, emptyRetro } = load('src/shared/retro.ts');
const { groupVersions, normalizedTitle, category, duplicate, REGIONS } = load('src/shared/retroVersions.ts');
const { RetroHashes } = load('src/main/retroHash.ts');
const { ScreenScraper, screenUrl } = load('src/main/screenscraper.ts');
const { RetroArtStore } = load('src/main/retroArt.ts');
const { CatalogStore } = load('src/main/catalog.ts');

function rom(root, n, file, system = 'snes') {
  const full = path.join(root, file);
  return { ...parseTitle(file), id: 'r' + String(n).padStart(12, '0'), system, path: full, files: [full],
    added: n, kind: 'rom', size: 9, mtime: 1, missing: false, hidden: false, emulator: null, cover: null };
}

async function temp(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'retro-etapa3-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
}

test('versões por regiões, título No-Intro/Redump e escolhas manuais', () => {
  const [us, br, jp, hack, psx] = [
    rom('fixture', 1, 'The Legend of Zelda - A Link to the Past (USA) (Rev 1).sfc'),
    rom('fixture', 2, 'Legend of Zelda: A Link to the Past (Brazil).sfc'),
    rom('fixture', 3, 'The Legend of Zelda - A Link to the Past (Japan).sfc'),
    rom('fixture', 4, 'The Legend of Zelda - A Link to the Past (USA) [T+Por].sfc'),
    rom('fixture', 5, 'The Legend of Zelda - A Link to the Past (Europe) (En,Fr,De).bin', 'ps1'),
  ];
  const data = { ...emptyRetro(), games: [us, br, jp, hack, psx] };
  const [group] = groupVersions(data);
  assert.equal(normalizedTitle('  Uma AÇÃO: em Tóquio! '), 'acao em toquio');
  assert.equal(group.key, 'snes|legend of zelda a link to the past');
  assert.equal(group.primary.id, br.id);
  assert.equal(groupVersions(data).length, 3);
  assert.equal(category(hack), 'Tradução');
  data.regionOrder = [...REGIONS].reverse();
  assert.equal(groupVersions(data)[0].primary.id, jp.id);
  data.versions = { manual: { [us.id]: '', [hack.id]: group.key }, primary: { [group.key]: br.id } };
  assert.equal(groupVersions(data).find(g => g.key === group.key).primary.id, br.id);
  assert.deepEqual(groupVersions(data).find(g => g.key === group.key).games.map(g => g.id), [jp.id, hack.id, br.id]);
  assert.equal(duplicate(us, br, { [us.id]: { size: 9, sha1: 'mesmo' }, [br.id]: { size: 9, sha1: 'mesmo' } }), true);
  assert.equal(duplicate(us, { ...us, id: jp.id }, {}), true);
  assert.equal(duplicate(us, br, {}), false);
});

test('hash em stream, pausa durante partida, cache sem regravação e primeira faixa da lista', async t => {
  const root = await temp(t), cache = path.join(root, 'retro-hashes.json');
  const game = rom(root, 1, 'Jogo.m3u', 'ps1');
  const cue = path.join(root, 'Disco 1.cue'), track = path.join(root, 'Faixa 1.bin'), other = path.join(root, 'Outro.bin');
  game.files.push(cue, track, other);
  await fs.writeFile(game.path, 'Disco 1.cue\nOutro.bin');
  await fs.writeFile(cue, 'FILE "Faixa 1.bin" BINARY\nFILE "Outro.bin" BINARY');
  await fs.writeFile(track, '123456789');
  await fs.writeFile(other, 'Outro conteúdo');
  let running = true;
  const hashes = new RetroHashes(cache, () => running);
  const result = hashes.identify(game);
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.deepEqual(hashes.snapshot, {});
  await assert.rejects(fs.stat(cache), { code: 'ENOENT' });
  running = false;
  const expected = { size: 9, crc: 'cbf43926', md5: '25f9e794323b453885f5181f1b624d0b', sha1: 'f7c3bc1d808e04732adf679965ccc34ca7ae3441' };
  assert.deepEqual(await result, expected);
  const before = await fs.stat(cache);
  // Força a leitura da ROM a falhar se o caminho cacheado for aberto para calcular novamente.
  const original = fs.open;
  let opened = 0;
  fs.open = async (file, ...args) => {
    if (file === track) { opened++; throw new Error(); }
    return original(file, ...args);
  };
  try { assert.deepEqual(await new RetroHashes(cache, () => false).identify(game), expected); }
  finally { fs.open = original; }
  assert.equal(opened, 0);
  assert.equal((await fs.stat(cache)).mtimeMs, before.mtimeMs);
  await fs.writeFile(cue, 'FILE "Outro.bin" BINARY');
  assert.notEqual((await new RetroHashes(cache, () => false).identify(game)).sha1, expected.sha1);
});

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jMhkAAAAASUVORK5CYII=', 'base64');

test('ScreenScraper com HTTP local: hash, artes, cache, confirmação, travas e cota', async t => {
  const root = await temp(t);
  const db = new CatalogStore(root);
  const games = [rom(root, 1, 'Exato.sfc'), rom(root, 2, 'Pelo nome.sfc'), rom(root, 3, 'Sem cota.sfc')];
  const [exact, name, next] = games;
  await db.saveRetroGames(games);
  await db.saveRetroMeta(exact.id, { title: 'Título manual', locked: ['title'], source: 'manual' });
  const art = new RetroArtStore(db, path.join(root, 'art'));
  await art.edit(exact.id, 'back', false);
  const digest = { size: 9, crc: '12345678', md5: 'a'.repeat(32), sha1: 'b'.repeat(40) };
  const candidates = { id: '403', noms: [{ region: 'wor', text: 'Resultado remoto' }], systeme: { id: '4' },
    rom: { romsha1: digest.sha1, romtaille: '9' },
    synopsis: [{ langue: 'en', text: 'English' }, { langue: 'pt', text: 'Português' }],
    medias: [{ type: 'box-2D', region: 'us', url: 'https://media.screenscraper.fr/us.png' },
      { type: 'box-2D', region: 'br', url: 'https://media.screenscraper.fr/br.png' },
      { type: 'box-2D-back', region: 'br', url: 'https://media.screenscraper.fr/back.png' }] };
  const requests = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    requests.push(url);
    if (url.pathname.endsWith('.png')) { res.end(png); return; }
    res.setHeader('Content-Type', 'application/json');
    if (url.searchParams.get('romnom') === 'Sem cota.sfc') { res.statusCode = 430; res.end('{}'); return; }
    if (url.searchParams.get('recherche') === 'ocupado') { res.statusCode = 429; res.end('{}'); return; }
    if (url.searchParams.get('romnom') === 'Pelo nome.sfc') { res.statusCode = 400; res.end('{}'); return; }
    const response = url.pathname.endsWith('jeuRecherche.php') ? { jeux: [candidates] } : { jeu: candidates };
    res.end(JSON.stringify({ response, ssuser: url.searchParams.get('recherche') === 'limite diário' ?
      { requeststoday: '12', maxrequestsperday: '12' } : undefined }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const dir = path.join(root, 'ss');
  const deps = { catalog: db, art, hashes: { identify: async g => g.id === exact.id ? digest : null },
    credentials: async () => ({}), changed() {}, interval: 0,
    transport: (url, opts) => fetch('http://127.0.0.1:' + server.address().port + url.pathname + url.search, opts) };
  const ss = new ScreenScraper(dir, deps);
  const linked = await ss.search(exact.id);
  assert.equal(linked.state, 'linked');
  assert.equal(db.retro.meta[exact.id].title, 'Título manual');
  assert.equal(db.retro.meta[exact.id].desc, 'Português');
  assert.equal(db.retro.art[exact.id].front.source, 'screenscraper');
  assert.equal(db.retro.art[exact.id].back, undefined);
  assert.ok(requests.some(u => u.pathname === '/br.png'));
  assert.ok(!requests.some(u => u.pathname === '/us.png' || u.pathname === '/back.png'));
  assert.deepEqual(['crc', 'md5', 'sha1', 'romtaille', 'systemeid'].map(k => requests[0].searchParams.get(k)),
    [digest.crc, digest.md5, digest.sha1, '9', '4']);
  const count = requests.length, catalogBefore = await fs.stat(path.join(root, 'catalog.json'));
  assert.equal((await new ScreenScraper(dir, deps).search(exact.id)).state, 'linked');
  assert.equal(requests.length, count);
  assert.equal((await fs.stat(path.join(root, 'catalog.json'))).mtimeMs, catalogBefore.mtimeMs);
  const match = await ss.search(name.id);
  assert.equal(match.state, 'confirm');
  assert.equal(match.candidates[0].cover, true);
  assert.equal(db.retro.meta[name.id], undefined);
  assert.equal((await ss.serve(new URL('gameimg://screenpreview/' + name.id + '/403'))).status, 200);
  assert.equal((await ss.review(name.id, 403)).state, 'linked');
  const error = await ss.search(next.id);
  assert.match(error.message, /Cota/);
  const stopped = requests.length;
  assert.match((await ss.search(next.id, 'mesmo após o bloqueio')).message, /Cota/);
  const reopened = new ScreenScraper(dir, deps);
  await assert.rejects(reopened.start(null), /Cota/);
  assert.equal(requests.length, stopped);
  await reopened.credentialsChanged();
  assert.equal((await reopened.search(next.id, 'limite diário')).state, 'confirm');
  assert.ok(reopened.pausedUntil > Date.now());
  assert.equal(requests.length, stopped + 1);
  // 429 (buscas simultâneas) pausa só por pouco tempo, não pelo dia inteiro.
  await reopened.credentialsChanged();
  assert.match((await reopened.search(next.id, 'ocupado')).message, /pausa curta/);
  assert.ok(reopened.pausedUntil > Date.now() && reopened.pausedUntil <= Date.now() + 61_000);
});

test('ScreenScraper: cancela o lote enquanto o hash está pausado sem enviar pedidos', async t => {
  const root = await temp(t), db = new CatalogStore(root);
  await db.saveRetroGames([rom(root, 1, 'Primeiro.sfc'), rom(root, 2, 'Segundo.sfc')]);
  let began, started = 0;
  const entered = new Promise(resolve => { began = resolve; });
  const ss = new ScreenScraper(path.join(root, 'ss'), {
    catalog: db, credentials: async () => ({}), art: {}, changed() {}, interval: 0,
    hashes: { identify() { started++; began(); return new Promise(() => {}); } },
    transport: () => assert.fail('Lote cancelado não pode enviar pedidos'),
  });
  await ss.start('snes');
  await entered;
  ss.cancelBatch();
  for (let i = 0; i < 20 && (await ss.status()).batch.running; i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.deepEqual((await ss.status()).batch, { running: false, done: 0, total: 2, message: 'Busca cancelada.' });
  assert.equal(started, 1);
});

test('ScreenScraper: hosts, HTTPS e remoção de parâmetros sensíveis', () => {
  assert.equal(screenUrl('https://not-screenscraper.fr/img', true), null);
  assert.equal(screenUrl('https://media.screenscraper.fr.example.net/a', true), null);
  assert.equal(screenUrl('http://api.screenscraper.fr/', false), null);
  assert.equal(screenUrl('https://media.screenscraper.fr/', false), null);
  assert.equal(screenUrl('https://media.screenscraper.fr:8888/', true), null);
  assert.equal(screenUrl('https://api.screenscraper.fr/api2/mediaJeu.php?jeuid=5&devpassword=&ssid=', true).search, '?jeuid=5');
});
