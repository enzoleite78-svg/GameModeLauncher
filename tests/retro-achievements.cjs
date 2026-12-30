const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { createHash, randomBytes } = require('node:crypto');
const { buildSync } = require('esbuild');

function load(entry, electron = {}) {
  const mod = {};
  new Function('module', 'require', buildSync({ entryPoints: [entry], bundle: true, platform: 'node',
    write: false, external: ['electron'] }).outputFiles[0].text)(mod, id => id === 'electron' ? electron : require(id));
  return mod.exports;
}
const { RetroAchievementHashes } = load('src/main/retroAchievementHash.ts');
const { RetroAchievements } = load('src/main/retroAchievements.ts');
const { ImageCache } = load('src/main/imageCache.ts');
const md5 = (...parts) => parts.reduce((hash, part) => hash.update(part), createHash('md5')).digest('hex');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jMhkAAAAASUVORK5CYII=', 'base64');

async function folder(t) {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'retro-conquistas-'));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));
  return tmp;
}

async function rom(tmp, file, system, body) {
  const full = path.join(tmp, file);
  await fs.writeFile(full, body);
  return { id: file, kind: 'rom', system, path: full, files: [full], missing: false };
}

test('RetroAchievements: iNES, SNES e PC Engine ignoram seus cabeçalhos', async t => {
  const tmp = await folder(t), hashes = new RetroAchievementHashes();
  const nes = Buffer.alloc(16); nes.writeUInt32BE(0x4e45531a);
  const body = randomBytes(128 * 1024), copier = Buffer.alloc(512, 0xa1);
  assert.equal(await hashes.get(await rom(tmp, 'A.nes', 'nes', Buffer.concat([nes, body]))), md5(body));
  assert.equal(await hashes.get(await rom(tmp, 'B.nes', 'nes', body)), md5(body));
  assert.equal(await hashes.get(await rom(tmp, 'A.smc', 'snes', Buffer.concat([copier, body]))), md5(body));
  assert.equal(await hashes.get(await rom(tmp, 'B.sfc', 'snes', body)), md5(body));
  assert.equal(await hashes.get(await rom(tmp, 'A.pce', 'pce', Buffer.concat([copier, body]))), md5(body));
});

test('RetroAchievements: N64 normaliza v64 e n64, formatos comuns usam MD5, arquivos trocados invalidam o cache', async t => {
  const tmp = await folder(t), hashes = new RetroAchievementHashes();
  const body = randomBytes(300_000); body.writeUInt32BE(0x80371240);
  for (const [extension, layout] of [['z64', body], ['v64', Buffer.from(body).swap16()], ['n64', Buffer.from(body).swap32()]]) {
    assert.equal(await hashes.get(await rom(tmp, 'A.' + extension, 'n64', layout)), md5(body));
  }
  for (const [system, file] of [['gb', 'A.gb'], ['gbc', 'A.gbc'], ['gba', 'A.gba'], ['sms', 'A.sms'], ['md', 'A.gen']]) {
    assert.equal(await hashes.get(await rom(tmp, file, system, body)), md5(body));
  }
  assert.equal(await hashes.get(await rom(tmp, 'A.zip', 'gba', body)), null);
  const game = await rom(tmp, 'mutável.gba', 'gba', Buffer.from('original'));
  assert.equal(await hashes.get(game), md5('original'));
  await fs.writeFile(game.path, 'mudei de arquivo');
  assert.equal(await hashes.get(game), md5('mudei de arquivo'));
});

test('RetroAchievements: NDS usa cabeçalho, ARM9, ARM7 e banner com preenchimento, inclusive no SuperCard', async t => {
  const tmp = await folder(t), hashes = new RetroAchievementHashes();
  const body = Buffer.alloc(1400, 0xad);
  body.writeUInt32LE(700, 0x20); body.writeUInt32LE(12, 0x2c);
  body.writeUInt32LE(900, 0x30); body.writeUInt32LE(20, 0x3c); body.writeUInt32LE(1000, 0x68);
  const banner = Buffer.alloc(0xa00);
  body.copy(banner, 0, 1000);
  const expected = md5(body.subarray(0, 0x160), body.subarray(700, 712), body.subarray(900, 920), banner);
  const prefix = Buffer.alloc(512);
  prefix.writeUInt32BE(0x2e0000ea); prefix.writeUInt32BE(0x44469600, 0xb0);
  assert.equal(await hashes.get(await rom(tmp, 'A.nds', 'nds', body)), expected);
  assert.equal(await hashes.get(await rom(tmp, 'B.nds', 'nds', Buffer.concat([prefix, body]))), expected);
  body.writeUInt32LE(0xffffff, 0x20);
  assert.equal(await hashes.get(await rom(tmp, 'C.nds', 'nds', body)), null);
});

test('RetroAchievements com servidor local: identificação só pelo hash, cache, Hardcore, ícones e troca de conta', async t => {
  const tmp = await folder(t);
  const game = await rom(tmp, 'Mesmo nome.sfc', 'snes', 'jogo de exemplo');
  const mismatch = await rom(tmp, 'Outro.sfc', 'snes', 'hash desconhecido');
  const disc = await rom(tmp, 'Jogo.chd', 'pce', 'formato de disco');
  const seen = [];
  let offline = false;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    seen.push({ route: url.pathname, i: url.searchParams.get('i'), h: url.searchParams.get('h'),
      f: url.searchParams.get('f'), user: url.searchParams.get('u'), g: url.searchParams.get('g') });
    if (offline) { res.writeHead(503).end(); return; }
    if (url.pathname.startsWith('/Badge/')) { res.end(png); return; }
    if (url.pathname.endsWith('API_GetGameList.php')) {
      res.end(JSON.stringify([{ ID: 77, ConsoleID: 3, Title: 'Outro',
        Hashes: [md5('jogo de exemplo')] }]));
      return;
    }
    const secret = url.searchParams.get('y');
    res.end(JSON.stringify({ ID: 77, ConsoleID: 3, Title: 'Jogo RA ' + secret, NumAwardedToUserHardcore: url.searchParams.get('u') === 'PerfilA' ? 1 : 0,
      Achievements: {
        1: { Title: 'Bloqueada', BadgeName: '123', Description: 'Eco ' + secret, DisplayOrder: 1 },
        2: { Title: 'Conquista', BadgeName: '124', Description: 'Objetivo', DisplayOrder: 2, Points: 10,
          DateEarnedHardcore: url.searchParams.get('u') === 'PerfilA' ? '2025-04-09 10:00:00' : undefined },
      } }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  let credentials = null, now = 10_000_000;
  const imageCache = new ImageCache(path.join(tmp, 'imgcache'));
  const cache = path.join(tmp, 'cache');
  const opts = { root: cache, imageCache, now: () => now,
    credentials: async () => credentials, game: id => [game, mismatch, disc].find(g => g.id === id),
    transport: (url, options) => {
      assert.equal(url.protocol, 'https:');
      assert.equal(options.redirect, 'error');
      assert.equal(url.hostname, url.pathname.startsWith('/Badge/') ? 'media.retroachievements.org' : 'retroachievements.org');
      if (url.pathname.startsWith('/Badge/')) assert.equal(url.search, '');
      return fetch('http://127.0.0.1:' + server.address().port + url.pathname + url.search, options);
    },
  };
  const ra = new RetroAchievements(opts);
  assert.deepEqual(await ra.forGame(game.id), { status: 'no-key' });
  assert.equal(seen.length, 0);
  credentials = { username: 'PerfilA', key: randomBytes(16).toString('hex') };
  ra.accountChanged();
  assert.equal((await ra.forGame(disc.id)).status, 'disc');
  assert.equal((await ra.forGame(mismatch.id)).status, 'no-match');
  assert.deepEqual(seen.map(r => [r.i, r.h, r.f]), [['3', '1', '1']]);
  const data = await ra.forGame(game.id);
  assert.equal(data.status, 'ok');
  assert.deepEqual(seen.map(r => r.g), [null, '77']);
  assert.equal(data.items[0].name, 'Conquista');
  assert.equal(data.items[0].hardcore, true);
  assert.equal(data.hardcore, 1);
  assert.ok(!JSON.stringify(data).includes(credentials.key));
  assert.equal((await ra.serve(new URL(data.items[0].icon))).status, 200);
  assert.equal((await ra.serve(new URL('gameimg://ra-badge/000.png'))).status, 404);
  assert.equal((await ra.serve(new URL(data.items[0].icon))).status, 200);
  assert.equal(seen.length, 3);
  const reopened = new RetroAchievements(opts);
  // v1.2: a estante lê título, jogo do launcher, data e pontos do cache, sem rede e sem a chave.
  const shelf = await reopened.cachedShelf();
  assert.deepEqual(shelf.map(g => [g.system, g.id, g.title, g.game]), [[3, 77, 'Jogo RA ••••', game.id]]);
  assert.deepEqual([shelf[0].items[0].date, shelf[0].items[0].points], [Date.UTC(2025, 3, 9, 10), 10]);
  assert.equal(shelf[0].items[1].date, undefined);
  assert.equal(seen.length, 3);
  assert.equal((await reopened.forGame(game.id)).hardcore, 1);
  assert.equal(seen.length, 3);
  for (const file of await fs.readdir(cache)) assert.ok(!(await fs.readFile(path.join(cache, file), 'utf8')).includes(credentials.key));
  now += 11 * 60_000;
  offline = true;
  assert.equal((await reopened.forGame(game.id)).stale, true);
  assert.equal((await reopened.forGame(game.id, true)).stale, true);
  offline = false;
  credentials = { ...credentials, username: 'PerfilB' };
  reopened.accountChanged();
  assert.equal((await reopened.forGame(game.id)).hardcore, 0);
  assert.equal(seen.at(-1).user, 'PerfilB');
  assert.equal(seen.filter(r => r.i).length, 1);
  now += 8 * 86_400_000;
  await reopened.forGame(game.id, true);
  assert.equal(seen.filter(r => r.i).length, 2);
});

test('credenciais do RetroAchievements usam o backend seguro e devolvem só final do usuário', async () => {
  const cipher = randomBytes(64);
  let encoded = '';
  const app = { safeStorage: { isAsyncEncryptionAvailable: async () => true, getSelectedStorageBackend: () => 'test',
    encryptStringAsync: async clear => { encoded = clear; return cipher; },
    decryptStringAsync: async bytes => { assert.deepEqual(bytes, cipher); return { result: encoded }; },
  } };
  const { saveRaCredentials, readRaCredentials, raAccount } = load('src/main/steamKey.ts', app);
  const catalog = { async saveEncryptedRaCredentials(bytes) { this.encryptedRaCredentials = bytes?.toString('base64'); } };
  const values = { username: 'PerfilFicticio', key: randomBytes(16).toString('hex') };
  await assert.rejects(saveRaCredentials(catalog, { username: values.username }), /Não foi possível/);
  // Senha no lugar da chave e e-mail ou nome que o site não aceita não são salvos.
  for (const wrong of [{ ...values, key: 'senha-de-exemplo-1' }, { ...values, username: 'a@b.c' }, { ...values, username: 'nome_x' }])
    await assert.rejects(saveRaCredentials(catalog, wrong), /Não foi possível/);
  assert.equal(encoded, '');
  await saveRaCredentials(catalog, values);
  assert.equal(catalog.encryptedRaCredentials, cipher.toString('base64'));
  assert.deepEqual(await readRaCredentials(catalog), values);
  assert.deepEqual(await raAccount(catalog), { mask: '••••icio' });
  // Conta antiga com chave fora do formato: a tela sabe que está errada, sem receber a chave.
  const old = JSON.stringify({ ...values, key: 'senha-de-exemplo-1' });
  encoded = old; assert.deepEqual(await raAccount(catalog), { mask: '••••icio', wrong: 'key' });
  // Uma tentativa errada não apaga a antiga; a certa a substitui por inteiro.
  await assert.rejects(saveRaCredentials(catalog, { ...values, key: 'curta' })); assert.equal(encoded, old);
  await saveRaCredentials(catalog, values); assert.deepEqual(await readRaCredentials(catalog), values); assert.deepEqual(await raAccount(catalog), { mask: '••••icio' });
  encoded = JSON.stringify({ ...values, username: 'nome_x' }); assert.equal((await raAccount(catalog)).wrong, 'user');
  await saveRaCredentials(catalog, null);
  assert.equal(await raAccount(catalog), null);
});

// Revisão da etapa 5: unidade subst/rede devolve outro realpath e não pode recusar o arquivo; junction continua recusada.
test('noLinks aceita unidade subst e recusa junction', async t => {
  const { noLinks } = load('src/main/realPath.ts');
  const { execFileSync } = require('node:child_process');
  const tmp = await folder(t);
  await fs.mkdir(path.join(tmp, 'real'));
  await fs.writeFile(path.join(tmp, 'real', 'jogo.sfc'), 'x');
  assert.equal(await noLinks(path.join(tmp, 'real', 'jogo.sfc')), true);
  await fs.symlink(path.join(tmp, 'real'), path.join(tmp, 'atalho'), 'junction');
  assert.equal(await noLinks(path.join(tmp, 'atalho', 'jogo.sfc')), false);
  await assert.rejects(noLinks(path.join(tmp, 'sumiu.sfc')));
  if (process.platform !== 'win32') return;
  const used = new Set((await Promise.all('QRSTUVWXYZ'.split('').map(async l =>
    await fs.stat(l + ':\\').then(() => l, () => null)))).filter(Boolean));
  const letter = 'QRSTUVWXYZ'.split('').find(l => !used.has(l));
  if (!letter) return t.skip('sem letra livre para subst');
  execFileSync('subst', [letter + ':', path.join(tmp, 'real')]);
  t.after(() => { try { execFileSync('subst', [letter + ':', '/D']); } catch {} });
  assert.equal(await noLinks(letter + ':\\jogo.sfc'), true);
});

test('RetroAchievements: a estante recebe tudo da conta, em partes, e só o que mudou', async t => {
  const tmp = await folder(t), key = randomBytes(16).toString('hex'), calls = [];
  let now = 50_000_000, down = false, credentials = { username: 'PerfilA', key }, busy = false;
  const list = Array.from({ length: 14 }, (_, i) => ({ GameID: 100 + i, Title: 'x', ConsoleID: 21, ImageIcon: '/Images/00' + (10 + i) + '.png', MaxPossible: 2, NumAwarded: 1, NumAwardedHardcore: 0 }));
  list.push({ GameID: 900, ConsoleID: 3, MaxPossible: 5, NumAwarded: 0 }, { GameID: '../x', ConsoleID: 3, NumAwarded: 3 });
  const ra = new RetroAchievements({ root: path.join(tmp, 'cache'), imageCache: new ImageCache(path.join(tmp, 'img')), now: () => now, credentials: async () => credentials, game: () => undefined, playing: () => busy,
    transport: async (url, o) => {
      assert.equal(o.redirect, 'error'); calls.push(url.pathname.split('/').pop() + ':' + (url.searchParams.get('g') ?? ''));
      if (url.hostname === 'media.retroachievements.org') return new Response(png);
      if (down) return new Response('', { status: 503 });
      if (url.pathname.endsWith('API_GetUserCompletionProgress.php')) return new Response(JSON.stringify({ Count: list.length, Total: list.length, Results: list }));
      const id = Number(url.searchParams.get('g')), row = list.find(g => g.GameID === id);
      if (id === 105) return new Response('', { status: 500 });
      return new Response(JSON.stringify({ ID: id, ConsoleID: 21, Title: 'Jogo ' + id, Achievements: { 1: { Title: 'A', BadgeName: '1', DateEarned: '2025-04-09 10:00:00', Points: 5 }, 2: { Title: 'B', BadgeName: '2', ...(row.NumAwarded > 1 && { DateEarned: '2025-05-09 10:00:00' }) } } }));
    } });
  assert.deepEqual(await ra.syncAccount(), { status: 'ok', changed: true, more: true }); assert.equal(calls.length, 13);
  assert.deepEqual(await ra.syncAccount(), { status: 'ok', changed: true, more: false, missed: 1, reason: 'down' }); assert.equal(calls.length, 15);
  const shelf = await ra.cachedShelf(); assert.equal(shelf.length, 13, 'um jogo com erro não derruba os outros'); assert.equal(shelf[0].image, 'gameimg://ra-badge/i0010.png');
  assert.equal((await ra.serve(new URL(shelf[0].image))).status, 200); assert.equal(calls.pop(), '0010.png:'); assert.equal((await ra.serve(new URL('gameimg://ra-badge/i9999.png'))).status, 404);
  assert.deepEqual(await ra.syncAccount(), { status: 'ok', changed: false, more: false, missed: 1, reason: 'down' }); assert.equal(calls.length, 16, 'só o que falhou é pedido de novo');
  // Conquista nova: só aquele jogo é consultado (e o que falhou ganha outra chance).
  now += 11 * 60_000; list[3].NumAwarded = 2; calls.length = 0;
  assert.equal((await ra.syncAccount()).changed, true); assert.deepEqual(calls.sort(), ['API_GetGameInfoAndUserProgress.php:103', 'API_GetGameInfoAndUserProgress.php:105', 'API_GetUserCompletionProgress.php:']);
  assert.equal((await ra.cachedShelf()).find(g => g.id === 103).items.filter(i => i.unlocked).length, 2);
  now += 11 * 60_000; down = true; assert.deepEqual(await ra.syncAccount(), { status: 'error', changed: false, more: false, reason: 'down' }); assert.equal((await ra.cachedShelf()).length, 13, 'sem internet, vale o salvo');
  busy = true; calls.length = 0; assert.equal((await ra.syncAccount()).status, 'playing'); assert.equal(calls.length, 0, 'jogando, não usa a rede');
  credentials = null; assert.equal((await ra.syncAccount()).status, 'no-key');
  for (const f of await fs.readdir(path.join(tmp, 'cache'))) assert.ok(!(await fs.readFile(path.join(tmp, 'cache', f), 'utf8')).includes(key));
});

// "Não foi possível consultar o site agora" escondia a causa: cada uma tem o próprio motivo.
test('RetroAchievements: cada falha do site diz a causa certa', async t => {
  const tmp = await folder(t), json = { 'Content-Type': 'application/json' };
  let answer, sent = 0, accept, key = randomBytes(16).toString('hex'), locked = false;
  const game = await rom(tmp, 'Jogo.sfc', 'snes', 'jogo de exemplo');
  const make = name => new RetroAchievements({ root: path.join(tmp, name), imageCache: new ImageCache(path.join(tmp, 'img')), game: () => game,
    credentials: async () => { if (locked) throw new Error('x'); return { username: 'PerfilA', key }; },
    transport: async (url, o) => { sent++; accept = o.headers.Accept; return answer(url.pathname.split('/').pop().replace('.php', '')); } });
  const failed = code => () => { throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('x'), { code }) }); };
  const status = (code, body = '', headers = {}) => () => new Response(body, { status: code, headers });
  // Corpo real do site para chave recusada (consulta sem credencial em 29/12/2026).
  const refused = '{"message":"Unauthenticated.","errors":[{"status":"401","code":"unauthorized","title":"Unauthenticated."}]}';
  const cases = [
    ['offline', failed('ENOTFOUND')], ['offline', failed('EAI_AGAIN')], ['down', failed('ECONNREFUSED')],
    ['down', () => { throw new DOMException('tempo', 'TimeoutError'); }], ['key', status(401, refused, json)],
    ['down', status(403, '<html>', { 'Content-Type': 'text/html' })], ['limit', status(429, '{}', json)], ['down', status(503)],
    ['user', status(422, '{}', json)], ['answer', status(404)], ['answer', status(200, '<html>manutenção</html>')], ['answer', status(200, '{"success":false}', json)],
  ];
  for (const [i, [reason, reply]] of cases.entries()) {
    answer = reply;
    assert.deepEqual(await make('c' + i).syncAccount(), { status: 'error', changed: false, more: false, reason }, reason + ' ' + i);
    if (i < 11) assert.deepEqual(await make('c' + i).forGame(game.id), { status: 'error', reason }, 'página do jogo: ' + reason + ' ' + i);
  }
  assert.equal(accept, 'application/json');
  // O site responde igual para usuário errado e conta sem jogos; o perfil separa os dois.
  const nothing = JSON.stringify({ Count: 0, Total: 0, Results: [] });
  answer = e => e === 'API_GetUserProfile' ? new Response('[]', { status: 404 }) : new Response(nothing);
  assert.equal((await make('u').syncAccount()).reason, 'user');
  answer = e => new Response(e === 'API_GetUserProfile' ? '{"User":"PerfilA","ID":1}' : nothing);
  assert.deepEqual(await make('v').syncAccount(), { status: 'empty', changed: false, more: false });
  // Muitos jogos e o site pede pausa: para na hora e retoma depois.
  const rows = Array.from({ length: 5 }, (_, i) => ({ GameID: i + 1, ConsoleID: 16, MaxPossible: 1, NumAwarded: 1, NumAwardedHardcore: 0 }));
  let paused = true;
  const site = make('l');
  answer = e => e === 'API_GetUserCompletionProgress' ? new Response(JSON.stringify({ Count: 5, Total: 5, Results: rows })) : paused ? new Response('', { status: 429 }) :
    new Response(JSON.stringify({ ID: 0, ConsoleID: 16, Achievements: {} }));
  sent = 0; assert.equal((await site.syncAccount()).reason, 'limit'); assert.equal(sent, 2);
  paused = false; sent = 0; assert.equal((await site.syncAccount()).reason, 'answer'); assert.equal(sent, 3, 'três falhas seguidas param a busca');
  // Texto que não é uma chave (talvez a senha) nunca sai do PC.
  key = 'senha-de-exemplo-1'; sent = 0;
  assert.equal((await make('k').syncAccount()).reason, 'key'); assert.equal((await make('k').forGame(game.id)).reason, 'key');
  await assert.rejects(make('k').cachedShelf(), { reason: 'key' });
  locked = true; assert.equal((await make('k').syncAccount()).reason, 'locked');
  assert.equal(sent, 0);
});

test('estante: conta com problema não se passa por "sem conta" e a lista dos outros continua', async () => {
  const { AchievementShelfService } = load('src/main/achievementShelf.ts');
  const shelf = ra => new AchievementShelfService({ steamKey: () => true, steam: async () => [{ appId: 10, items: [{ name: 'A', description: '', unlocked: true, icon: null }] }],
    steamGame: () => undefined, ra, retroGames: () => [], trophies: { configured: false } }).shelf();
  const broken = await shelf(async () => { throw new Error('x'); });
  assert.equal(broken.sources.ra, 'locked'); assert.equal(broken.games.length, 1);
  assert.equal((await shelf(async () => { throw Object.assign(new Error('x'), { reason: 'key' }); })).sources.ra, 'key');
  assert.equal((await shelf(async () => null)).sources.ra, 'no-key');
});
