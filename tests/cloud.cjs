// Nuvem de saves (v1.7): Steam Cloud, motor, Google Drive de mentira, banco de pastas e serviço. Nada sai para a internet.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const crypto = require('node:crypto');
const { load, world } = require('./cloud-kit.cjs');
const { SteamCloud, readAppInfo, CloudSync, decide, FolderStore, DriveStore, GoogleLogin, googleKey, CloudOffline, LoginExpired, writeZip, readZip, extract,
  parseManifest, resolveRule, SaveDatabase, emulatorPlaces, plain, sameName, CloudService, matchPlace, CONFLICT, CatalogStore, AccountSync, join, joinEntries, pick } = load(['catalog', 'accountData', 'steamCloud', 'cloudSync', 'cloudStore', 'zip', 'ludusavi', 'cloudPlaces', 'cloudService']);
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const place = t => { const w = world(); t.after(w.end); return w; };

// ---------- Steam Cloud ----------
function kv(node, key) {
  const parts = [];
  for (const [k, v] of Object.entries(node)) {
    parts.push(Buffer.from([typeof v === 'object' ? 0 : typeof v === 'string' ? 1 : 2]), key(k));
    if (typeof v === 'object') parts.push(kv(v, key)); else if (typeof v === 'string') parts.push(Buffer.from(v + '\0')); else { const b = Buffer.alloc(4); b.writeInt32LE(v); parts.push(b); }
  }
  return Buffer.concat([...parts, Buffer.from([8])]);
}
const u32 = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((x, i) => b.writeUInt32LE(x, i * 4)); return b; };
const app = (cloud, quota) => ({ appinfo: { common: { name: 'x', ...(cloud && { category: { category_23: 1 } }) }, ...(quota && { ufs: { quota, savefiles: { 0: { root: 'a' } } } }) } });
function shard(apps) {
  const strings = [], key = k => { if (!strings.includes(k)) strings.push(k); return u32(strings.indexOf(k)); };
  const rows = [], data = []; let at = 0;
  for (const [id, node] of apps) { const rec = Buffer.concat([Buffer.alloc(20), kv(node, key)]), row = Buffer.alloc(80); u32(id, at, rec.length).copy(row); rows.push(row); data.push(rec); at += rec.length; }
  const table = Buffer.from(strings.map(s => s + '\0').join('')), head = Buffer.alloc(44);
  u32(0x0756442a).copy(head); u32(rows.length, rows.length * 80, strings.length, table.length).copy(head, 16);
  return Buffer.concat([head, ...rows, table, ...data]);
}
function single(apps, tabled) {
  const strings = [], key = k => { if (!tabled) return Buffer.from(k + '\0'); if (!strings.includes(k)) strings.push(k); return u32(strings.indexOf(k)); };
  const body = Buffer.concat([...apps.map(([id, node]) => { const d = Buffer.concat([Buffer.alloc(60), kv(node, key)]); return Buffer.concat([u32(id, d.length), d]); }), u32(0)]);
  if (!tabled) return Buffer.concat([u32(0x07564428, 1), body]);
  const off = Buffer.alloc(8); off.writeBigInt64LE(BigInt(16 + body.length));
  return Buffer.concat([u32(0x07564429, 1), off, body, u32(strings.length), Buffer.from(strings.map(s => s + '\0').join(''))]);
}
test('Steam Cloud: lê os três formatos e a situação de cada jogo', async t => {
  const apps = [[10, app(true)], [20, app(false)], [30, app(false, 1000)]];
  for (const b of [shard(apps), single(apps, false), single(apps, true)]) {
    const m = readAppInfo(b, new Set([10, 20, 30]));
    assert.deepEqual([m.get(10).listed, m.get(20).listed, m.get(20).rules, m.get(30).quota], [true, false, false, 1000]);
  }
  assert.throws(() => readAppInfo(Buffer.alloc(64), new Set()));
  const w = place(t);
  w.put('appcache/appinfo/appinfo_0a.vdf', shard(apps)); w.put('appcache/appinfo/appinfo_0b.vdf', 'estragado, mas grande o bastante');
  w.put('userdata/7/config/localconfig.vdf', '"UserLocalConfigStore"{"Software"{"Valve"{"Steam"{"apps"{"10"{"cloud"{"last_sync_state" "synchronized"}}"30"{"cloud"{"last_sync_state" "changesincloud"}}}}}}}');
  const steam = new SteamCloud(() => w.dir);
  assert.deepEqual([...await steam.supported([10, 20, 30], '7')], [10, 30]);
  assert.deepEqual([await steam.state(10, '7'), await steam.state(30, '7'), await steam.state(20, '7'), await steam.state(10, null)], ['synced', 'pending', 'idle', 'idle']);
  assert.equal(await new SteamCloud(() => null).supported([10]), null);
  // A loja não anuncia a nuvem, mas a Steam já sincronizou: conta como nuvem.
  w.put('appcache/appinfo/appinfo_0a.vdf', shard([[40, app(false, 5000)], [50, app(false)]]));
  const list = JSON.parse(JSON.stringify(app(false, 5000)));  delete list.appinfo.ufs.savefiles;
  w.put('appcache/appinfo/appinfo_0c.vdf', shard([[60, list]]));
  w.put('userdata/7/config/localconfig.vdf', '"UserLocalConfigStore"{"Software"{"Valve"{"Steam"{"apps"{"60"{"cloud"{"last_sync_state" "synchronized"}}"50"{"cloud"{"last_sync_state" "synchronized"}}}}}}}');
  assert.ok((await new SteamCloud(() => w.dir).supported([60], '7')).has(60));
});
test('Steam Cloud: o teste compara os arquivos com os que a Steam anotou', async t => {
  const w = place(t), sum = s => crypto.createHash('sha1').update(s).digest('hex'), f = (name, root, body, state = 1) => `"${name}"{"root" "${root}" "size" "${body.length}" "sha" "${sum(body)}" "syncstate" "${state}"}`;
  w.put('userdata/7/10/remotecache.vdf', `"10"{"ChangeNumber" "3" ${f('a.sav', 0, 'igual')} ${f('Jogo/b.sav', 2, 'antes')} ${f('c.sav', 0, 'sumiu')} ${f('d.sav', 0, 'x', 2)} ${f('e.sav', 9, 'x')} ${f('../../fora', 0, 'x')}}`);
  w.put('userdata/7/10/remote/a.sav', 'igual'); w.put('Docs/Jogo/b.sav', 'agora');
  const steam = new SteamCloud(() => w.dir);
  assert.deepEqual(await steam.integrity(10, '7', { 2: w.at('Docs') }), { total: 6, same: 1, changed: ['Jogo/b.sav'], missing: ['c.sav'], waiting: 1, unknown: 2 });
  assert.equal(await steam.integrity(11, '7', {}), null);
});

// ---------- motor ----------
const pc = (w, name, extra = {}) => new CloudSync({ file: w.at('pc-' + name, 'saves.json'), dir: w.at('pc-' + name), deviceName: name, store: () => new FolderStore(w.at('drive')), running: async () => null, foreign: async () => false, forbidden: () => [], ...extra });
test('dois PCs: enviar, trazer, juntar, escolher num conflito e voltar no tempo', async t => {
  const w = place(t), a = pc(w, 'A'), b = pc(w, 'B');
  w.put('a/1.sav', 'um'); w.put('a/sub/2.sav', 'dois'); fs.mkdirSync(w.at('b'));
  assert.equal((await a.connect('j', 'Jogo', w.at('a'), null)).status, 'synced');
  const [game] = await b.games('jogo');
  assert.ok(game.same);
  assert.equal((await b.connect('j', 'Jogo', w.at('b'), game.id)).status, 'synced');
  assert.equal(w.read('b/sub/2.sav'), 'dois');
  // Arquivos diferentes mudaram: junta.
  w.put('a/1.sav', 'um A'); w.put('b/sub/2.sav', 'dois B');
  await a.sync('j', null); assert.equal((await b.check('j')).status, 'merge');
  await b.sync('j', null); await a.sync('j', null);
  assert.deepEqual([w.read('a/1.sav'), w.read('a/sub/2.sav'), w.read('b/1.sav')], ['um A', 'dois B', 'um A']);
  // O mesmo arquivo mudou: pergunta. Nenhum lado se perde.
  w.put('a/1.sav', 'conflito A'); w.put('b/1.sav', 'conflito B');
  await a.sync('j', null);
  const r = await b.sync('j', null, { auto: true });
  assert.equal(r.status, 'conflict'); assert.equal(w.read('b/1.sav'), 'conflito B'); assert.equal(r.cloud.device, 'A');
  assert.equal((await b.sync('j', 'cloud')).status, 'synced');
  assert.equal(w.read('b/1.sav'), 'conflito A');
  const kept = fs.readdirSync(b.copies('j'), { recursive: true }).filter(f => f.endsWith('1.sav')).map(f => fs.readFileSync(path.join(b.copies('j'), f), 'utf8'));
  assert.ok(kept.includes('conflito B'), 'o save deste PC ficou guardado');
  const versions = await b.versions('j');
  assert.equal(versions[0].current, true);
  await b.restore('j', versions.at(-1).number);
  assert.equal(w.read('b/1.sav'), 'um');
  await a.sync('j', null); assert.equal(w.read('a/1.sav'), 'um');
});
test('pasta vazia ou em branco nunca apaga o save da nuvem; sem internet nada muda', async t => {
  const w = place(t), a = pc(w, 'A');
  w.put('a/1.sav', 'save bom'); await a.connect('j', 'Jogo', w.at('a'), null);
  fs.unlinkSync(w.at('a/1.sav'));
  assert.equal((await a.sync('j', null)).status, 'empty');
  w.put('a/1.sav', Buffer.alloc(8));
  assert.equal((await a.sync('j', null)).status, 'empty');
  assert.equal((await a.sync('j', 'cloud')).status, 'synced'); assert.equal(w.read('a/1.sav'), 'save bom');
  const off = pc(w, 'A', { store: () => ({ read: async () => { throw new CloudOffline(); } }) });
  w.put('a/1.sav', 'novo'); assert.equal((await off.sync('j', null)).status, 'offline'); assert.equal(w.read('a/1.sav'), 'novo');
  // Jogo aberto: espera.
  const open = pc(w, 'A', { running: async () => 'o jogo' });
  assert.match((await open.sync('j', null)).detail, /Feche o jogo/);
});
test('pastas largas, repetidas ou de outro programa são recusadas', async t => {
  const w = place(t), a = pc(w, 'A', { forbidden: () => [w.at('Docs')], foreign: async f => f.includes('deles') });
  w.put('Docs/Jogo/1', 'x'); w.put('deles/1', 'x');
  assert.match(await a.problem(w.at('Docs'), 'j'), /grande demais/); assert.match(await a.problem(path.parse(w.dir).root, 'j'), /disco/);
  assert.match(await a.problem(w.at('deles'), 'j'), /GameModeSync/); assert.match(await a.problem(w.at('nada'), 'j'), /não existe/); assert.match(await a.problem(w.at('pc-A'), 'j'), /do próprio launcher/);
  await a.connect('j', 'Jogo', w.at('Docs/Jogo'), null);
  assert.match(await a.problem(w.at('Docs/Jogo'), 'outro'), /já está na nuvem/);
});
test('um pacote com caminho malicioso não escreve fora da pasta', async t => {
  const w = place(t), a = pc(w, 'A'), b = pc(w, 'B');
  w.put('a/1.sav', 'um'); fs.mkdirSync(w.at('b')); await a.connect('j', 'Jogo', w.at('a'), null);
  const [g] = await b.games('Jogo'), file = w.at('drive/GameModeSync/jogos', g.id, 'jogo.json'), json = JSON.parse(fs.readFileSync(file, 'utf8'));
  json.atual.arquivos[0].caminho = '../fora.sav'; fs.writeFileSync(file, JSON.stringify(json));
  await b.connect('j', 'Jogo', w.at('b'), g.id).catch(() => {});
  assert.equal(w.has('fora.sav'), false); assert.deepEqual(fs.readdirSync(w.at('b')), []);
});
test('zip: grava, lê e recusa conteúdo trocado', async t => {
  const w = place(t); w.put('x', 'conteúdo');
  await writeZip(w.at('z.zip'), [{ name: 'nome', file: w.at('x'), sha256: sha('conteúdo') }]);
  const all = await readZip(w.at('z.zip')), e = all instanceof Map ? all.get('nome') : all.find(x => x.name === 'nome');
  await extract(w.at('z.zip'), e, w.at('y'), { sha256: sha('conteúdo'), size: Buffer.byteLength('conteúdo') });
  assert.equal(w.read('y'), 'conteúdo');
  await assert.rejects(extract(w.at('z.zip'), e, w.at('k'), { sha256: sha('outro'), size: Buffer.byteLength('conteúdo') }));
});

// ---------- Google ----------
const KEY = { installed: { client_id: '123456789012-abc.apps.googleusercontent.com', client_secret: 'segredo-teste' } };
/** Um Drive minúsculo em memória, com os tropeços do verdadeiro. */
async function google(t) {
  const files = new Map([['root', { id: 'root' }]]), log = [], state = { fail: [], refresh: true, tokens: 0 };
  let n = 0;
  const server = http.createServer((req, res) => {
    const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => {
      const body = Buffer.concat(chunks), url = new URL(req.url, 'http://x'), json = (code, v, h) => { res.writeHead(code, { 'content-type': 'application/json', ...h }); res.end(JSON.stringify(v)); };
      log.push(req.method + ' ' + url.pathname);
      if (url.pathname === '/token') {
        const f = new URLSearchParams(body.toString()); state.form = f;
        if (f.get('grant_type') === 'refresh_token' && !state.refresh) return json(400, { error: 'invalid_grant' });
        return json(200, { access_token: 'a' + ++state.tokens, expires_in: 3600, ...(f.get('code') && { refresh_token: 'longo' }) });
      }
      const fail = state.fail.shift(); if (fail) return json(fail, {});
      if (url.pathname.startsWith('/put/')) {
        const s = files.get(url.pathname.slice(5)); s.data = body; s.md5Checksum = crypto.createHash('md5').update(body).digest('hex'); s.ready = true; return json(200, { id: s.id });
      }
      if (req.headers.authorization !== 'Bearer a' + state.tokens) return json(401, {});
      if (url.pathname === '/api/about') return json(200, { user: { emailAddress: 'teste@exemplo' }, storageQuota: { limit: '100', usage: '40' } });
      const id = url.pathname.split('/')[3];
      if (url.pathname.startsWith('/up/')) {
        const f = id ? files.get(id) : { id: 'f' + ++n, ...JSON.parse(body) }; files.set(f.id, f);
        return json(200, {}, { location: `http://127.0.0.1:${server.address().port}/put/${f.id}` });
      }
      if (req.method === 'POST') { const f = { id: 'f' + ++n, ready: true, ...JSON.parse(body) }; files.set(f.id, f); return json(200, { id: f.id }); }
      if (req.method === 'PATCH') {
        const f = files.get(id), to = url.searchParams.get('addParents');
        if (to && state.stuck) return json(403, {});
        // Outro aparelho mudou a pasta entre a leitura e o pedido.
        if (to && url.searchParams.get('removeParents') !== f.parents[0]) return json(400, {});
        if (to) f.parents = [to];
        Object.assign(f, JSON.parse(body)); return json(200, {});
      }
      if (id) return url.searchParams.get('alt') ? (res.writeHead(200), res.end(files.get(id).data)) : json(200, files.get(id));
      const q = url.searchParams.get('q'), parent = /^'([^']+)' in parents/.exec(q)[1], name = / and name = '(.*)'$/.exec(q)?.[1].replace(/\\'/g, "'");
      json(200, { files: [...files.values()].filter(f => f.ready && !f.trashed && f.parents?.[0] === parent && (name === undefined || f.name === name)) });
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { files, log, state, hosts: { login: base + '/login', token: base + '/token', api: base + '/api', upload: base + '/up' } };
}
/** Caminho de tudo o que existe no Drive de mentira. */
const paths = g => { const of = f => f.parents[0] === 'root' ? f.name : of(g.files.get(f.parents[0])) + '/' + f.name; return [...g.files.values()].filter(f => f.name && !f.trashed).map(of).sort(); };
test('login do Google: PKCE, estado conferido, recusa e token vencido', async t => {
  const g = await google(t); let saved = null;
  const vault = { read: async () => saved, save: async x => { saved = x; } }, login = new GoogleLogin(async () => googleKey(KEY), vault, g.hosts);
  assert.equal(googleKey('{"installed":{"client_id":"x"}}'), null); assert.equal(googleKey('lixo'), null);
  let asked;
  await login.enter(async url => {
    asked = new URL(url).searchParams;
    const back = asked.get('redirect_uri');
    assert.equal((await fetch(back + '/?state=errado&code=x')).status, 404);
    void fetch(`${back}/?state=${asked.get('state')}&code=certo&scope=${encodeURIComponent(asked.get('scope'))}`).then(r => r.text());
  }, AbortSignal.timeout(5000));
  assert.equal(saved, 'longo'); assert.equal(asked.get('scope'), 'https://www.googleapis.com/auth/drive.file');
  assert.equal(crypto.createHash('sha256').update(g.state.form.get('code_verifier')).digest('base64url'), asked.get('code_challenge'));
  await assert.rejects(login.enter(async url => { const q = new URL(url).searchParams; void fetch(`${q.get('redirect_uri')}/?state=${q.get('state')}&error=access_denied`); }, AbortSignal.timeout(5000)), /não autorizou/);
  const stop = new AbortController();
  await assert.rejects(login.enter(async () => stop.abort(), stop.signal), /cancelado/);
  g.state.refresh = false;
  await assert.rejects(login.token(true), LoginExpired); assert.equal(saved, null);
});
test('Google Drive: dois PCs pelo servidor, com 401, 429 e corrida', async t => {
  const g = await google(t), w = place(t);
  const drive = () => new DriveStore(new GoogleLogin(async () => googleKey(KEY), { read: async () => 'longo', save: async () => {} }, g.hosts), g.hosts, fetch, 1);
  const da = drive(), a = pc(w, 'A', { store: () => da });
  w.put('a/1.sav', "um"); fs.mkdirSync(w.at('b'));
  assert.equal((await a.connect('j', "Jogo d'água", w.at('a'), null)).status, 'synced');
  assert.deepEqual(await da.about(), { name: 'teste@exemplo', free: 60 });
  // O segundo PC renova o token: o do primeiro passa a dar 401 e ele se recupera.
  const db = drive(), b = pc(w, 'B', { store: () => db }), [game] = await b.games("Jogo d'água");
  assert.equal((await b.connect('j', 'x', w.at('b'), game.id)).status, 'synced'); assert.equal(w.read('b/1.sav'), 'um');
  w.put('a/1.sav', 'dois'); g.state.fail = [429, 503];
  assert.equal((await a.sync('j', null)).status, 'synced');
  const race = await da.read(`jogos/${game.id}/jogo.json`);
  await assert.rejects(da.write(`jogos/${game.id}/jogo.json`, Buffer.from('{}'), 'f'.repeat(32)), /Outro aparelho/);
  assert.equal((await da.read(`jogos/${game.id}/jogo.json`)).tag, race.tag);
  assert.deepEqual(paths(g).filter(p => p.split('/').length < 3), ['GameModeHub', 'GameModeHub/Saves'], 'uma pasta só, no lugar novo');
  assert.ok(!g.log.some(l => l.startsWith('DELETE')), 'nada é apagado de vez');
});

// ---------- pastas ----------
const MANIFEST = `Castelo Azul:
  files:
    <winDocuments>/My Games/Castelo Azul/*.sav:
      tags:
        - save
      when:
        - os: windows
    <winAppData>/Castelo/config.ini:
      tags:
        - config
    <home>/.castelo:
      tags:
        - save
      when:
        - os: linux
    <winDocuments>:
      tags:
        - save
  steam:
    id: 555
"Outro: \\"Jogo\\"":
  files:
    "<winLocalAppData>/Outro/<storeUserId>/saves":
      tags:
        - save
    <base>:
      tags:
        - save
`;
async function* lines(s) { yield* s.split('\n'); }
test('banco de pastas: só saves do Windows, e nunca uma pasta larga', async t => {
  const rules = await parseManifest(lines(MANIFEST));
  assert.deepEqual(rules.map(r => [r.name, r.steam, r.saves.length]), [['Castelo Azul', 555, 2], ['Outro: "Jogo"', 0, 2]]);
  const w = place(t), at = { home: w.at('eu'), documents: w.at('Docs'), roaming: w.at('R'), local: w.at('L/Local') };
  w.put('Docs/My Games/Castelo Azul/1.sav', 'x'); w.put('L/Local/Outro/123/saves/a', 'x'); w.put('jogo/x.exe', ''); w.put('banco.json', JSON.stringify(rules));
  const db = new SaveDatabase(w.at('banco.json'), null);
  assert.equal(await db.ready(), true);
  assert.deepEqual((await db.folders({ name: 'qualquer', steam: 555 }, at)).folders, [w.at('Docs/My Games/Castelo Azul')]);
  assert.deepEqual((await db.folders({ name: 'outro jogo', steam: 0, dir: w.at('jogo') }, at)).folders, [w.at('L/Local/Outro/123/saves')]);
  assert.deepEqual(await resolveRule('<winDocuments>/../x', at, { steam: 0 }), []);
  assert.deepEqual(await resolveRule('<winDocuments>/My Games/*', at, { steam: 0 }), []);
  assert.equal(await new SaveDatabase(w.at('nada.json'), null).ready(), false);
});
test('nomes: outros alfabetos e números vizinhos não se confundem, e os de sempre continuam iguais', async t => {
  const apart = [['青い城', '赤い森'], ['カキ', 'ガキ'], ['Синий замок', 'Красный лес'], ['Castelo I & II', 'Castelo III'], ['Castelo I II', 'Castelo III'], ['Castelo 1 + 2', 'Castelo 12'], ['Caverna', 'Caverna+'], ['★★', '♥♥'], ['青い城', ''], ['', '']];
  const alike = [['Castelo: Azul', 'castelo azul'], ['Castelo™ Azul®', 'Castelo Azul'], ['Ação & Reação', 'Acao Reacao'], ['Castelo I & II', 'Castelo I and II'], ['Terra-Média', 'Terra Media'], ['青い城', '青い城 '], ['★★', '★★']];
  for (const [a, b] of apart) assert.equal(sameName(a, b), false, a + ' / ' + b);
  for (const [a, b] of alike) assert.equal(sameName(a, b), true, a + ' / ' + b);
  assert.equal(plain('Castelo: Azul 2'), 'casteloazul2');
  // Na nuvem e no banco de pastas.
  const w = place(t), a = pc(w, 'A'), b = pc(w, 'B'), at = { home: w.at('eu'), documents: w.at('Docs'), roaming: w.at('R'), local: w.at('L') };
  w.put('a/1', 'x'); await a.connect('j', '青い城', w.at('a'), null);
  assert.equal((await b.games('赤い森'))[0].same, false); assert.equal((await b.games('青い城'))[0].same, true);
  w.put('Docs/Azul/1', 'x'); w.put('Docs/Tres/1', 'x'); w.put('Docs/Dois/1', 'x');
  w.put('banco.json', JSON.stringify([['青い城', 'Azul'], ['Castelo III', 'Tres'], ['Dobro!', 'Tres'], ['Dobro?', 'Dois']].map(([name, dir]) => ({ name, steam: 0, saves: ['<winDocuments>/' + dir] }))));
  const db = new SaveDatabase(w.at('banco.json'), null), find = async name => (await db.folders({ name, steam: 0 }, at)).folders;
  assert.deepEqual(await find('赤い森'), []); assert.deepEqual(await find('Castelo I & II'), []); assert.deepEqual(await find('青い城'), [w.at('Docs/Azul')]);
  assert.deepEqual(await find('Dobro'), [], 'dois jogos possíveis: nenhum'); assert.deepEqual(await find('Dobro?'), [w.at('Docs/Dois')]);
  assert.equal(matchPlace({ name: '青', preset: null }, 'saves', 'Saves', [{ id: 'x', name: '赤 Saves' }]), null);
});
test('nomes: quem já estava ligado continua no mesmo registro da nuvem', async t => {
  const w = place(t), a = pc(w, 'A');
  w.put('a/1', 'um'); w.put('b/1', 'dois');
  await a.connect('j1', '青い城', w.at('a'), null); await a.connect('j2', 'Castelo I & II', w.at('b'), null);
  const before = structuredClone(await a.links()), again = pc(w, 'A');
  w.put('a/1', 'novo'); assert.equal((await again.sync('j1', null)).status, 'synced'); assert.equal((await again.sync('j2', null)).status, 'synced');
  const now = await again.links();
  for (const k of ['j1', 'j2']) assert.deepEqual([now[k].id, now[k].name, now[k].folder], [before[k].id, before[k].name, before[k].folder]);
  assert.equal(fs.readdirSync(w.at('drive/GameModeSync/jogos')).length, 2, 'nenhum registro novo');
});
const XBOX = 'L/Packages/Estudio.Castelo_8wekyb3d8bbwe/SystemAppData/wgs';
test('Xbox: a pasta nunca é proposta nem aceita, e quem já tinha ligado continua com aviso', async t => {
  const w = place(t), extra = { database: new SaveDatabase(w.at('banco.json'), null) }, { s } = service(t, w, extra);
  w.put(XBOX + '/000/container', 'save');
  // Um banco guardado pela versão antiga também passa pelo cuidado.
  w.put('banco.json', JSON.stringify([{ name: 'Castelo Azul', steam: 0, saves: ['<winLocalAppData>/Packages/Estudio.Castelo_8wekyb3d8bbwe/SystemAppData/wgs'] }]));
  await s.enter();
  const o = await s.options('local:1', 'local:1');
  assert.deepEqual(o.options, []); assert.match(o.note, /conta do Xbox/);
  for (const dir of [XBOX, XBOX + '/000', 'L/Packages/Estudio.Castelo_8wekyb3d8bbwe']) {
    const p = await s.picked('local:1', 'local:1', w.at(dir));
    assert.match(p.problem, /Xbox/); await assert.rejects(s.connect(p.token, null), /Xbox/);
  }
  w.put('L/Packages/Estudio.Castelo_8wekyb3d8bbwe/LocalState/1', 'x');
  assert.equal((await s.picked('local:1', 'local:1', w.at('L/Packages/Estudio.Castelo_8wekyb3d8bbwe/LocalState'))).problem, undefined, 'app comum da loja continua podendo');
  // Ligado por uma versão antiga: segue sincronizando, com o aviso na tela.
  await s.sync.connect('local:1', 'Castelo Azul', w.at(XBOX), null);
  w.put(XBOX + '/000/container', 'joguei'); await s.after('local:1');
  const slot = (await s.view('local:1')).slots[0];
  assert.deepEqual([slot.owner, slot.status], ['launcher', 'synced']); assert.match(slot.warn, /conta do Xbox/);
  assert.equal((await s.versions('local:1')).length, 2); assert.equal(w.read(XBOX + '/000/container'), 'joguei');
});
test('contas: só marca sozinho a pasta certa, com save', async t => {
  const w = place(t), at = { home: w.at('eu'), documents: w.at('Docs'), roaming: w.at('R'), local: w.at('L') }, ONE = '76561197960265730', TWO = '76561197960265731';
  w.put('banco.json', JSON.stringify([{ name: 'Anel', steam: 30, saves: ['<winAppData>/Anel/<storeUserId>'] }, { name: 'Corrida', steam: 31, saves: ['<winLocalAppData>/Corrida/Shared/User_<storeUserId>'] },
    { name: 'Arquivo', steam: 32, saves: ['<winDocuments>/Arquivo/save_<storeUserId>.dat'] }, { name: 'Duas', steam: 33, saves: ['<winDocuments>/Duas/A', '<winDocuments>/Duas/B'] }]));
  const db = new SaveDatabase(w.at('banco.json'), null), find = async (steam, account = '2') => { const r = await db.folders({ name: '', steam, account }, at); return [r.folders.map(f => path.basename(f)), r.sure && path.basename(r.sure)]; };
  w.put('R/Anel/' + TWO + '/s', 'x'); assert.deepEqual(await find(30), [[TWO], undefined], 'só a de outra conta'); assert.deepEqual(await find(30, null), [[TWO], TWO]);
  w.put('R/Anel/' + ONE + '/s', 'x'); assert.deepEqual(await find(30), [[ONE, TWO], ONE], 'a conta em uso'); assert.deepEqual(await find(30, null), [[ONE, TWO], undefined]); assert.deepEqual((await find(30, '9'))[1], undefined);
  w.put('L/Corrida/Shared/config', 'x'); assert.deepEqual(await find(31), [[], undefined], 'sem a pasta da conta, a de cima não serve');
  w.put('L/Corrida/Shared/User_abc/s', 'x'); assert.deepEqual(await find(31), [['User_abc'], 'User_abc']);
  w.put('L/Corrida/Shared/User_def/s', 'x'); assert.deepEqual(await find(31), [['User_abc', 'User_def'], undefined]);
  w.put('Docs/Arquivo/save_2.dat', 'x'); assert.deepEqual(await find(32), [['Arquivo'], 'Arquivo']);
  w.put('Docs/Duas/A/s', 'x'); w.put('Docs/Duas/B/s', 'x'); assert.deepEqual(await find(33), [['A', 'B'], undefined]);
});
test('contas: a tela recebe a pasta marcada só quando ela tem save', async t => {
  const w = place(t), { s } = service(t, w, { database: new SaveDatabase(w.at('banco.json'), null) });
  w.put('banco.json', JSON.stringify([{ name: 'Castelo Azul', steam: 0, saves: ['<winDocuments>/Castelo/<storeUserId>'] }]));
  await s.enter(); fs.mkdirSync(w.at('Docs/Castelo/a'), { recursive: true });
  const ask = async () => { const o = await s.options('local:1', 'local:1'); return [o.options.map(x => !!x.sure), o.note]; };
  let r = await ask(); assert.deepEqual(r[0], [false], 'vazia'); assert.match(r[1], /Confira/);
  w.put('Docs/Castelo/a/s', Buffer.alloc(64)); assert.deepEqual((await ask())[0], [false], 'em branco');
  w.put('Docs/Castelo/a/s', 'save'); r = await ask(); assert.deepEqual(r, [[true], undefined]);
  w.put('Docs/Castelo/b/s', 'save'); r = await ask(); assert.deepEqual(r[0], [false, false]); assert.match(r[1], /mais de uma pasta/);
});
test('banco de pastas: o guardado por outra versão é baixado de novo, e sem internet ainda serve', async t => {
  const w = place(t), old = [{ name: 'Velho', steam: 1, saves: ['<winDocuments>/Velho'] }], at = { home: w.at('eu'), documents: w.at('Docs'), roaming: w.at('R'), local: w.at('L') };
  w.put('banco.json', JSON.stringify(old)); w.put('Docs/Novo/s', 'x'); w.put('Docs/Velho/s', 'x');
  let asked = 0;
  const offline = new SaveDatabase(w.at('banco.json'), async () => { asked++; throw new Error('sem rede'); });
  assert.equal(await offline.ready(), true); assert.equal(asked, 1); assert.deepEqual((await offline.folders({ name: 'Velho', steam: 1 }, at)).folders, [w.at('Docs/Velho')]);
  const body = Array.from({ length: 1000 }, (_, i) => `Jogo ${i}:\n  files:\n    <winDocuments>/Novo:\n      tags:\n        - save\n  steam:\n    id: ${i + 1}\n`).join('');
  const online = new SaveDatabase(w.at('banco.json'), async () => { asked++; return new Response(body); });
  assert.equal(await online.ready(), true); assert.equal(asked, 2); assert.deepEqual((await online.folders({ name: 'Velho', steam: 1 }, at)).folders, [w.at('Docs/Novo')]);
  const again = new SaveDatabase(w.at('banco.json'), async () => { asked++; throw new Error(); });
  assert.equal(await again.ready(), true); assert.equal(asked, 2, 'na mesma versão, não baixa outra vez');
});
test('conflito: o save da nuvem que perde fica para sempre; sem vaga, avisa antes e não apaga nenhum', async t => {
  const w = place(t), a = pc(w, 'A'), b = pc(w, 'B');
  w.put('a/1', 'começo'); w.put('b/1', 'começo'); await a.connect('j', 'Jogo', w.at('a'), null); const [g] = await b.games('Jogo'); await b.connect('j', '', w.at('b'), g.id);
  const fight = async n => { w.put('a/1', 'nuvem ' + n); await a.sync('j', null); w.put('b/1', 'daqui ' + n); return b.sync('j', null); };
  assert.equal((await fight(0)).status, 'conflict');
  const lost = (await b.versions('j'))[0].number;
  assert.equal((await b.sync('j', 'local')).status, 'synced');
  for (let i = 0; i < 14; i++) { w.put('b/1', 'envio ' + i); await b.sync('j', null); }
  const kept = (await b.versions('j')).find(v => v.number === lost);
  assert.equal(kept?.forever, true, 'continua lá depois de muitos envios');
  assert.equal((await b.versions('j')).filter(v => !v.forever).length, 10);
  await b.restore('j', lost); assert.equal(w.read('b/1'), 'nuvem 0'); await a.sync('j', null);
  // Enche as 20 vagas.
  const file = w.at('drive/GameModeSync/jogos', g.id, 'jogo.json'), full = JSON.parse(fs.readFileSync(file, 'utf8')), one = full.anteriores.find(v => v.numero === lost);
  while (full.anteriores.filter(v => v.paraSempre).length < 20) full.anteriores.push({ ...one, numero: 900 + full.anteriores.length, nota: 'minha' });
  fs.writeFileSync(file, JSON.stringify(full));
  const r = await fight(1); assert.deepEqual([r.status, r.full], ['conflict', true]);
  const before = fs.readFileSync(file, 'utf8'), refused = await b.sync('j', 'local');
  assert.deepEqual([refused.status, refused.full], ['conflict', true]); assert.equal(fs.readFileSync(file, 'utf8'), before, 'nada muda antes do aviso'); assert.equal(w.read('b/1'), 'daqui 1');
  assert.equal((await b.sync('j', 'local-anyway')).status, 'synced');
  const now = await b.versions('j'); assert.equal(now.filter(v => v.forever).length, 20, 'nenhuma marcada saiu'); assert.equal(now[1].forever, false);
  await a.sync('j', null); assert.equal(w.read('a/1'), 'daqui 1');
});
test('emuladores: só a pasta dos saves, nunca o HD virtual', async t => {
  const w = place(t), pcAt = { documents: w.at('Docs'), roaming: w.at('R'), local: w.at('L'), registry: async () => null, env: () => undefined };
  const emu = (preset, exe) => ({ id: 'e-' + preset, name: preset, preset, exe: w.at(exe), args: ['{rom}'], workdir: null, systems: [] });
  w.put('PCSX2/pcsx2-qt.exe', ''); w.put('Docs/PCSX2/inis/PCSX2.ini', '[Folders]\r\nMemoryCards = memcards\r\nSavestates = sstates\r\n'); w.put('Docs/PCSX2/memcards/Mcd001.ps2', 'x');
  assert.deepEqual((await emulatorPlaces(emu('pcsx2', 'PCSX2/pcsx2-qt.exe'), pcAt)).places.map(p => [p.slug, p.folder]), [['saves', w.at('Docs/PCSX2/memcards')]]);
  w.put('RPCS3/rpcs3.exe', ''); w.put('RPCS3/config/config.yml', ''); w.put('RPCS3/dev_hdd0/home/00000001/savedata/J/a', 'x'); w.put('RPCS3/dev_hdd0/game/enorme', 'x');
  assert.deepEqual((await emulatorPlaces(emu('rpcs3', 'RPCS3/rpcs3.exe'), pcAt)).places.map(p => p.folder), [w.at('RPCS3/dev_hdd0/home/00000001/savedata')]);
  const x = await emulatorPlaces(emu('xemu', 'xemu.exe'), pcAt); assert.equal(x.places.length, 0); assert.match(x.note, /grande demais/);
});

// ---------- serviço ----------
function service(t, w, extra = {}) {
  const seen = { conflicts: [], notices: [], idle: true }, targets = [{ id: 'local:1', name: 'Castelo Azul' }, { id: 'steam:10', name: 'Com nuvem', steam: 10 }, { id: 'steam:20', name: 'Do Sync', steam: 20 }];
  w.put('steam/appcache/appinfo.vdf', single([[10, app(true)], [20, app(false)]], true));
  const s = new CloudService({ dir: w.at('nuvem'), syncApp: w.at('sync'), syncAppHere: async () => seen.here !== false, machine: {}, places: { home: w.at('eu'), documents: w.at('Docs'), roaming: w.at('R'), local: w.at('L') }, forbidden: () => [], deviceName: 'PC', embeddedKey: '',
    protect: async x => Buffer.from(x).toString('base64'), unprotect: async x => Buffer.from(x, 'base64').toString(), launcher: { profile: () => 'Principal', catalog: () => ({ version: 1, library: null, userData: { favorites: [], progress: {} }, migrated: false }), update: async () => {}, achievements: async () => [], applied: () => {} }, steam: new SteamCloud(() => w.at('steam')), steamAccount: () => null,
    target: id => targets.find(x => x.id === id) ?? null, targets: () => targets, emulators: () => [], running: async () => null, auto: () => true, idle: () => seen.idle, openUrl: async () => {}, notify: n => seen.notices.push(n), changed: () => {},
    conflict: (id, key) => seen.conflicts.push([id, key]), fixture: w.at('drive'), ...extra });
  t.after(() => s.stop());
  return { s, seen };
}
test('serviço: selos, GameModeSync respeitado e segredos dele fora da tela', async t => {
  const w = place(t);
  w.put('deles/1', 'x');
  w.put('sync/estado.json', '\uFEFF' + JSON.stringify({ provedor: 'google', senha: 'SEGREDO', jogos: [{ id: 'z', pasta: w.at('deles'), nomeConhecido: 'Do Sync', steamId: 20, ultimaSyncUtc: '2026-12-01T00:00:00Z', senha: 'SEGREDO' }] }));
  const before = w.read('sync/estado.json'), { s } = service(t, w);
  await s.refreshSteam();
  assert.deepEqual(await s.badges(), { 'steam:10': 'steam', 'steam:20': 'synced' });
  // Pasta cadastrada que nunca subiu deste PC não pode dizer "Na nuvem".
  w.put('sync/estado.json', before.replace('2026-12-01T00:00:00Z', '')); s.foreign = undefined;
  assert.deepEqual(await s.badges(), { 'steam:10': 'steam', 'steam:20': 'waiting' });
  w.put('sync/estado.json', before); s.foreign = undefined;
  const v = await s.view('steam:20');
  assert.equal(v.slots[0].owner, 'sync-app');
  assert.ok(!JSON.stringify([v, await s.overview()]).includes('SEGREDO'));
  assert.equal((await s.view('steam:10')).kind, 'steam');
  await assert.rejects(s.view('steam:99'), /inválido/); await assert.rejects(s.run('__proto__', null), /não está/);
  await s.enter();
  assert.match((await s.picked('local:1', 'local:1', w.at('deles'))).problem, /GameModeSync/);
  assert.equal(w.read('sync/estado.json'), before);
});
test('serviço: confere as pastas do GameModeSync com a nuvem sem mexer em nada', async t => {
  const w = place(t), other = pc(w, 'Deck');
  for (const n of ['igual', 'mudou', 'novo', 'briga', 'mapa']) { w.put(n + '/1.sav', 'um'); w.put('d-' + n + '/1.sav', 'um'); await other.connect(n, n, w.at('d-' + n), null); }
  const links = await other.links(), jogo = (n, extra) => ({ id: links[n].id, principal: links[n].id, pasta: w.at(n), nomeConhecido: n, ultimaSyncUtc: '2026-12-01T00:00:00Z', baseNumero: links[n].base.number, baseArquivos: links[n].base.files, ...extra });
  w.put('sync/estado.json', JSON.stringify({ provedor: 'google', senha: 'SEGREDO', jogos: [jogo('igual'), jogo('mudou'), jogo('novo'), jogo('briga'), jogo('mapa', { mapa: 'x' })] }));
  w.put('mudou/1.sav', 'dois'); w.put('briga/1.sav', 'daqui');
  for (const n of ['novo', 'briga']) { w.put('d-' + n + '/1.sav', 'deck'); await other.sync(n, null); }
  const before = w.read('sync/estado.json'), { s } = service(t, w);
  const status = r => Object.fromEntries(r.folders.map(f => [f.name, f.status]));
  assert.equal((await s.folders(true)).online, false, 'sem conta, não diz que conferiu');
  await s.enter();
  const r = await s.folders(true);
  assert.deepEqual(status(r), { igual: 'synced', mudou: 'upload', novo: 'download', briga: 'conflict', mapa: 'unknown' });
  assert.equal(r.online, true); assert.equal(r.app, 'open');
  assert.ok(!JSON.stringify(r).includes('SEGREDO') && !/\.sav|:\\/.test(JSON.stringify(r)), 'sem segredos nem caminhos');
  assert.equal(w.read('mudou/1.sav'), 'dois'); assert.equal(w.read('novo/1.sav'), 'um'); assert.equal(w.read('sync/estado.json'), before);
});
test('serviço: GameModeSync saiu do PC, a pessoa manda o launcher assumir e ele devolve se o outro voltar', async t => {
  const w = place(t), other = pc(w, 'Deck');
  w.put('igual/1.sav', 'um'); w.put('deck/1.sav', 'um'); w.put('diferente/1.sav', 'daqui'); w.put('deck2/1.sav', 'da nuvem'); w.put('mapa/1.sav', 'x');
  await other.connect('a', 'Castelo Azul', w.at('deck'), null); await other.connect('b', 'Do Sync', w.at('deck2'), null);
  const id = Object.fromEntries(Object.entries(await other.links()).map(([k, l]) => [k, l.id])), when = '2026-12-01T00:00:00Z';
  const jogo = (id, pasta, nome, extra) => ({ id, principal: id, pasta: w.at(pasta), nomeConhecido: nome, ultimaSyncUtc: when, ...extra });
  w.put('sync/estado.json', JSON.stringify({ provedor: 'google', jogos: [jogo(id.a, 'igual', 'Castelo Azul'), jogo(id.b, 'diferente', 'Do Sync', { steamId: 20 }), jogo('m', 'mapa', 'Com mapa', { mapa: {} })] }));
  const before = w.read('sync/estado.json'), { s, seen } = service(t, w);
  await s.refreshSteam(); await s.enter();
  await assert.rejects(s.adopt(), /continua cuidando/);
  seen.here = false; s.foreign = undefined;
  assert.equal((await s.overview()).syncGone, true); assert.equal((await s.badges())['local:1'], 'alert');
  const v = (await s.view('local:1')).slots[0]; assert.equal(v.abandoned, true); assert.match(v.detail, /ninguém está enviando/);
  assert.match((await s.picked('local:1', 'local:1', w.at('igual'))).problem, /GameModeSync/, 'antes do sim, nada muda');
  assert.deepEqual(await s.adopt(), { linked: 2, review: 1, left: ['Com mapa'] });
  assert.equal((await s.view('local:1')).slots[0].owner, 'launcher'); assert.equal((await s.view('local:1')).slots[0].status, 'synced');
  assert.equal((await s.view('steam:20')).slots[0].status, 'conflict'); assert.equal(w.read('diferente/1.sav'), 'daqui', 'diferença nunca é resolvida sozinha');
  assert.equal((await s.overview()).syncGone, false);
  // O launcher envia de verdade depois de assumir.
  w.put('igual/1.sav', 'dois'); await s.after('local:1'); await other.sync('a', null); assert.equal(w.read('deck/1.sav'), 'dois');
  // Ele voltou: as pastas são dele e o launcher para de enviar.
  seen.here = true; s.foreign = undefined;
  assert.equal((await s.view('local:1')).slots[0].owner, 'sync-app'); assert.equal(w.has('nuvem/assumido.json'), false);
  w.put('igual/1.sav', 'três'); await s.after('local:1'); await other.sync('a', null); assert.equal(w.read('deck/1.sav'), 'dois');
  // Saiu de novo: pergunta outra vez e não perde o que já estava ligado.
  seen.here = false; s.foreign = undefined;
  assert.equal((await s.view('local:1')).slots[0].abandoned, true);
  assert.deepEqual(await s.adopt(), { linked: 0, review: 0, left: ['Com mapa'] });
  assert.equal(w.read('sync/estado.json'), before, 'o arquivo dele nunca é tocado');
});
test('serviço: traz antes de jogar, envia depois e só para num conflito', async t => {
  const w = place(t), { s, seen } = service(t, w), other = pc(w, 'Deck');
  w.put('save/1.sav', 'um'); fs.mkdirSync(w.at('deck'));
  assert.equal((await s.state()).state, 'signed-out'); await s.before('local:1');
  assert.equal((await s.enter()).state, 'connected');
  const o = await s.picked('local:1', 'local:1', w.at('save'));
  assert.equal((await s.connect(o.token, null)).status, 'synced');
  await assert.rejects(s.connect(o.token, null), /expirou/);
  const [g] = await other.games('Castelo Azul'); await other.connect('j', '', w.at('deck'), g.id);
  w.put('deck/1.sav', 'do deck'); await other.sync('j', null);
  await s.before('local:1'); assert.equal(w.read('save/1.sav'), 'do deck');
  w.put('save/1.sav', 'joguei'); await s.after('local:1'); await other.sync('j', null);
  assert.equal(w.read('deck/1.sav'), 'joguei'); assert.ok(seen.notices.some(n => n.text === 'Save enviado para a nuvem.'));
  w.put('deck/1.sav', 'lado D'); await other.sync('j', null); w.put('save/1.sav', 'lado PC');
  await assert.rejects(s.before('local:1'), { message: CONFLICT }); assert.deepEqual(seen.conflicts, [['local:1', 'local:1']]);
  assert.equal((await s.badges())['local:1'], 'alert');
  await s.skipOnce('local:1'); await s.before('local:1'); await assert.rejects(s.before('local:1'));
  assert.equal(w.read('save/1.sav'), 'lado PC');
  await s.run('local:1', 'local'); assert.equal((await s.badges())['local:1'], 'synced');
  await s.leave(); assert.equal((await s.view('local:1')).account.state, 'signed-out'); assert.equal(w.read('save/1.sav'), 'lado PC');
  // A conta reaberta do disco continua fora; a chave guardada nunca aparece no estado.
  assert.equal((await service(t, w).s.state()).state, 'signed-out');
});
test('chave do Google: recusa outro arquivo e não vaza', async t => {
  const w = place(t), { s } = service(t, w, { fixture: undefined });
  assert.equal((await s.state()).state, 'no-key');
  w.put('errado.json', '{"a":1}'); w.put('certo.json', JSON.stringify(KEY));
  await assert.rejects(s.useKey(w.at('errado.json')), /não é a chave/);
  const state = await s.useKey(w.at('certo.json'));
  assert.deepEqual([state.state, state.ownKey], ['signed-out', true]); assert.ok(!JSON.stringify(state).includes('segredo'));
  assert.ok(!w.read('nuvem/conta.json').includes('segredo-teste'));
});
test('conta: sair ao mesmo tempo que outra gravação não perde nenhuma das duas', async t => {
  const w = place(t), { s } = service(t, w); w.put('certo.json', JSON.stringify(KEY));
  for (let i = 0; i < 5; i++) {
    await s.enter(); await Promise.all([s.leave(), s.useKey(w.at('certo.json')), s.save({ name: 'conta ' + i })]);
    const saved = JSON.parse(Buffer.from(w.read('nuvem/conta.json'), 'base64'));
    assert.deepEqual([saved.token, saved.key?.id, saved.name], [undefined, KEY.installed.client_id, 'conta ' + i]); assert.equal((await s.state()).state, 'signed-out');
    assert.equal((await service(t, w).s.state()).ownKey, true, 'reaberto do disco');
  }
});
test('decidir: a mesma pasta em dois jogos novos não vira conflito quando é igual', () => {
  const f = [{ caminho: 'a', tamanho: 1, sha256: sha('a') }];
  assert.equal(decide({ base: null }, { files: f, blank: false, bytes: 1, newest: 1 }, { atual: { numero: 1, arquivos: f, nomeAparelho: 'x' } }).status, 'synced');
});

// ---------- GameModeHub no Drive ----------
const DIR = 'application/vnd.google-apps.folder';
/** Uma nuvem como o GameModeSync 0.15 deixava: a pasta solta no Drive. */
function oldCloud(g, devices) {
  const add = (id, parent, name, data) => g.files.set(id, { id, name, parents: [parent], ready: true, ...(data === undefined ? { mimeType: DIR } : { data: Buffer.from(data), md5Checksum: crypto.createHash('md5').update(data).digest('hex') }) });
  add('velha', 'root', 'GameModeSync'); add('ap', 'velha', 'aparelhos'); add('jg', 'velha', 'jogos'); add('z', 'jg', 'zelda'); add('zj', 'z', 'jogo.json', 'save');
  devices.forEach((d, i) => add('d' + i, 'ap', `d${i}.json`, typeof d === 'string' ? d : JSON.stringify({ programa: 'GameModeSync', vistoUtc: new Date(Date.now() - (d.days ?? 0) * 86_400_000).toISOString(), ...d })));
}
const store = g => new DriveStore(new GoogleLogin(async () => googleKey(KEY), { read: async () => 'longo', save: async () => {} }, g.hosts), g.hosts, fetch, 1);
test('Drive: a pasta antiga só muda quando todos atualizaram, inteira e sem cópia', async t => {
  const g = await google(t);
  oldCloud(g, [{ nome: 'PC', versao: '0.16.0' }, { nome: 'Steam Deck', versao: '0.15.3' }, { nome: 'Launcher', programa: 'GameModeLauncher' }, { nome: 'Velho', versao: '0.14.0', days: 90 }, 'lixo']);
  let d = store(g);
  assert.equal((await d.read('jogos/zelda/jogo.json')).data.toString(), 'save');
  assert.deepEqual(d.waiting, ['Steam Deck', 'd4']); assert.equal(d.place, 'GameModeSync');
  const look = store(g); assert.equal(look.place, ''); await look.locate(); assert.equal(look.place, 'GameModeSync'); assert.equal(look.waiting.length, 2);
  await d.write('jogos/zelda/a.zip', Buffer.from('a'), '');
  assert.ok(paths(g).includes('GameModeSync/jogos/zelda/a.zip')); assert.ok(!paths(g).includes('GameModeHub'));
  // O launcher já usa a pasta dele enquanto espera.
  await d.write('/Configs/Launcher/Principal/dados.json', Buffer.from('{}'), '');
  assert.ok(paths(g).includes('GameModeHub/Configs/Launcher/Principal/dados.json'));
  // Deck atualizado: muda. Um aparelho que já estava com a pasta aberta continua no lugar certo.
  g.files.get('d1').data = Buffer.from(JSON.stringify({ nome: 'Steam Deck', versao: '0.16.1', vistoUtc: new Date().toISOString() })); g.files.delete('d4');
  g.state.stuck = true; const stuck = store(g);
  await stuck.read('jogos/zelda/jogo.json'); assert.equal(stuck.place, 'GameModeSync', 'o Drive recusou: segue na antiga'); g.state.stuck = false;
  const before = g.files.size, n = store(g), other = store(g);
  await Promise.all([n.read('jogos/zelda/jogo.json'), n.write('jogos/zelda/b.zip', Buffer.from('b'), ''), other.write('jogos/zelda/c.zip', Buffer.from('c'), '')]);
  await d.write('jogos/zelda/d.zip', Buffer.from('d'), '');
  const last = store(g); assert.equal(g.files.size, before + 3);
  assert.deepEqual((await last.list('jogos/zelda')).sort(), ['a.zip', 'b.zip', 'c.zip', 'd.zip', 'jogo.json']);
  assert.equal(last.place, 'GameModeHub/Saves'); assert.ok(!paths(g).some(p => p.startsWith('GameModeSync')));
});

// ---------- launcher na conta ----------
const session = (start, minutes = 60) => ({ start, end: start + minutes * 60_000, durationMs: minutes * 60_000 });
const trophies = (...on) => ['Um', 'Dois', 'Três'].map((name, i) => ({ name, description: '', unlocked: on.includes(i), icon: 'gameimg://x', ...(on.includes(i) && { date: 1000 + i }) }));
async function account(t, w, name, o = {}) {
  const catalog = new CatalogStore(w.at(name)); fs.mkdirSync(w.at(name), { recursive: true }); await catalog.load();
  const got = { applied: 0, shelf: o.shelf ?? [] };
  const s = new AccountSync({ dir: w.at(name, 'nuvem'), store: () => o.store ?? new FolderStore(w.at('drive')), profile: () => 'Principal', deviceName: name, catalog: () => catalog.accountState,
    update: c => catalog.updateAccount(c), achievements: async () => got.shelf, applied: () => got.applied++, changed: () => {} });
  return { catalog, s, got };
}
const DATA = 'drive/GameModeHub/Configs/Launcher/Principal/dados.json';
test('conta: dois PCs juntam favoritos, horas, coleções e conquistas; apagar também viaja', async t => {
  const w = place(t), F = 'folder:11111111-1111-4111-8111-111111111111', G = 'folder:22222222-2222-4222-8222-222222222222';
  const folder = (id, name, gameIds) => ({ id, name, color: '#112233', opacity: 50, gameIds });
  const a = await account(t, w, 'A', { shelf: [{ source: 'rpcs3', key: '00000001-NPWR00001_00', title: 'Jogo', entries: trophies(0) }] });
  const b = await account(t, w, 'B', { shelf: [{ source: 'rpcs3', key: '00000001-NPWR00001_00', title: 'Jogo', entries: trophies(2) }] });
  await a.catalog.saveUser({ favorites: ['steam:1', 'steam:2'], progress: { 'steam:1': 'beaten' } }); await a.catalog.saveSettings({ hideClock: true, volume: 30, soundPack: 'user-abcdefgh' });
  await a.catalog.saveCollections({ folders: [folder(F, 'RPG', ['steam:1'])], pinned: [F] }); await a.catalog.recordSession(1, session(1000)); await a.catalog.saveAvatar('icon-5');
  await a.catalog.recordRetroSession('r0123456789ab', session(5000));
  assert.equal((await a.s.view()).on, false); await a.s.run(); assert.ok(!w.has(DATA), 'desligado não envia nada');
  await a.s.turn(true); assert.equal((await a.s.view()).error, ''); assert.equal(a.got.applied, 0);
  assert.ok(!/volume|user-abcdefgh|"library"|encrypted|"emulators"|"exe"/.test(w.read(DATA)), 'nada deste PC vai junto');

  await b.catalog.saveUser({ favorites: ['steam:3'], progress: { 'steam:1': 'playing', 'steam:3': 'paused' } }); await b.catalog.saveSettings({ volume: 80 }); await b.catalog.recordSession(1, session(9000));
  await b.catalog.saveCollections({ folders: [folder(G, 'Corrida', ['steam:3'])], pinned: [G] });
  await b.s.turn(true); assert.equal((await b.s.view()).error, ''); assert.equal(b.got.applied, 1);
  let x = b.catalog.accountState;
  assert.deepEqual([...x.userData.favorites].sort(), ['steam:1', 'steam:2', 'steam:3']); assert.deepEqual(x.userData.progress, { 'steam:1': 'beaten', 'steam:3': 'paused' });
  assert.equal(x.backlogs['steam:1'].sessions.length, 2); assert.equal(x.collections.folders.length, 2); assert.equal(x.settings.volume, 80); assert.equal(x.settings.hideClock, true); assert.equal(x.avatar, 'icon-5');
  assert.equal(x.retro.play['r0123456789ab'].sessions.length, 1);
  assert.deepEqual((await b.s.achievements())[0].entries.map(e => [e.unlocked, e.icon]), [[true, null], [false, null], [true, null]]);
  await a.s.run(true); assert.equal((await a.s.achievements())[0].entries.filter(e => e.unlocked).length, 2);

  // Sem novidade, ninguém regrava.
  const still = w.read(DATA); await b.s.run(true); await a.s.run(true); assert.equal(w.read(DATA), still);
  // Tirar um favorito e uma pasta em A vale em B; o que B fez no meio tempo fica.
  await a.catalog.saveUser({ ...a.catalog.accountState.userData, favorites: ['steam:1', 'steam:3'] }); await a.catalog.saveCollections({ folders: a.catalog.accountState.collections.folders.filter(f => f.id !== F), pinned: [] });
  await b.catalog.saveUser({ ...b.catalog.accountState.userData, favorites: [...b.catalog.accountState.userData.favorites, 'steam:9'] }); await b.catalog.recordSession(1, session(20_000));
  await a.s.run(); await b.s.run(); await a.s.run(); x = a.catalog.accountState;
  assert.deepEqual([...x.userData.favorites].sort(), ['steam:1', 'steam:3', 'steam:9']); assert.deepEqual(x.collections.folders.map(f => f.id), [G]); assert.equal(x.backlogs['steam:1'].sessions.length, 3);
  assert.deepEqual(pick(b.catalog.accountState).userData.progress, x.userData.progress); assert.equal(x.settings.soundPack, 'user-abcdefgh');
});
test('conta: catálogo novo, outra conta, dados estranhos e versão futura nunca apagam nada', async t => {
  const w = place(t), a = await account(t, w, 'A');
  await a.catalog.saveUser({ favorites: ['steam:1'], progress: {} }); await a.s.turn(true);
  // O catálogo sumiu, mas a lembrança da conta ficou: não pode parecer que a pessoa apagou tudo.
  fs.rmSync(w.at('A/catalog.json')); fs.rmSync(w.at('A/catalog.json.bak'), { force: true });
  const again = await account(t, w, 'A'); await again.s.run(); assert.deepEqual(again.catalog.accountState.userData.favorites, ['steam:1']);
  // Catálogo ilegível abre só para leitura: nem envia nem recebe.
  const good = w.read(DATA), local = w.read('A/catalog.json');
  w.put('A/catalog.json', '{lixo'); const broken = await account(t, w, 'A'); await broken.s.run(); assert.match((await broken.s.view()).error, /só para leitura/); assert.equal(w.read(DATA), good); w.put('A/catalog.json', local);
  // Pasta recriada do zero na nuvem.
  fs.rmSync(w.at('drive'), { recursive: true }); const c = await account(t, w, 'C'); await c.s.turn(true); const b = await account(t, w, 'A'); await b.s.run(); assert.deepEqual(b.catalog.accountState.userData.favorites, ['steam:1']);
  // Campo e opção que esta versão não conhece ficam guardados.
  const raw = JSON.parse(w.read(DATA)); raw.dados.futuro = { a: 1 }; raw.dados.settings.novidade = 3; w.put(DATA, JSON.stringify(raw));
  await b.catalog.saveSettings({ hideHints: true }); await b.s.run(); await b.s.run(); const kept = JSON.parse(w.read(DATA)).dados;
  assert.deepEqual([kept.futuro, kept.settings.novidade, kept.settings.hideHints], [{ a: 1 }, 3, true]);
  for (const [text, what] of [['{', /danificados/], [JSON.stringify({ ...raw, versao: 2 }), /mais novo/], [JSON.stringify({ ...raw, dados: { ...raw.dados, userData: { favorites: ['C:/x'], progress: {} } } }), /danificados/]]) {
    w.put(DATA, text); const before = w.read('A/catalog.json');
    await b.s.run(); assert.match((await b.s.view()).error, what); assert.equal(w.read(DATA), text); assert.equal(w.read('A/catalog.json'), before);
  }
});
test('conta: corrida entre PCs tenta de novo e a mudança feita no meio não se perde', async t => {
  const w = place(t), base = new FolderStore(w.at('drive')), a = await account(t, w, 'A');
  await a.catalog.saveUser({ favorites: ['steam:1'], progress: {} }); await a.s.turn(true);
  let once = true, b;
  const store = new Proxy(base, { get: (o, k) => k !== 'write' ? o[k].bind(o) : async (...args) => {
    if (once && args[0].endsWith('dados.json')) { once = false; await a.catalog.saveUser({ favorites: ['steam:1', 'steam:2'], progress: {} }); await a.s.run(); await b.catalog.saveUser({ favorites: ['steam:7', 'steam:8'], progress: {} }); }
    return o.write(...args);
  } });
  b = await account(t, w, 'B', { store }); await b.catalog.saveUser({ favorites: ['steam:7'], progress: {} });
  await b.s.turn(true); assert.equal((await b.s.view()).error, '');
  assert.deepEqual([...b.catalog.accountState.userData.favorites].sort(), ['steam:1', 'steam:2', 'steam:7', 'steam:8']);
  assert.equal(join({ a: 1, b: 2 }, { a: 1, b: 2 }, { a: 5 }).b, undefined); assert.equal(join({ a: 1 }, { a: 2 }, { a: 3 }).a, 2); assert.equal(join(undefined, { a: 2 }, { a: 3 }).a, 3);
  assert.ok(joinEntries(trophies(), trophies(0, 1, 2)).every(e => e.unlocked)); assert.equal(joinEntries(trophies(0), trophies())[0].unlocked, true);
  // Steam e RetroAchievements põem as ganhas primeiro: cada PC tem uma ordem, e a soma não pode perder nem repetir.
  const own = (...names) => names.map(n => ({ name: n.toUpperCase(), description: '', icon: null, unlocked: n !== n.toLowerCase() }));
  assert.deepEqual(joinEntries(own('A', 'b', 'c'), own('B', 'a', 'c')).map(e => e.name + e.unlocked), ['Atrue', 'Btrue', 'Cfalse']);
  // Nome repetido no mesmo jogo: a descrição separa. Lista estragada pela junção antiga: volta a ficar inteira.
  const twin = (d, unlocked) => ({ name: 'Igual', description: d, icon: null, unlocked });
  assert.deepEqual(joinEntries([twin('q', true), twin('p', false)], [twin('p', true), twin('q', false)]).map(e => e.description + e.unlocked), ['qtrue', 'ptrue']);
  for (const [x, y] of [[own('B', 'B', 'c'), own('A', 'b', 'c')], [own('A', 'b', 'c'), own('B', 'B', 'c')]]) assert.deepEqual(joinEntries(x, y).map(e => e.name + e.unlocked), ['Atrue', 'Btrue', 'Cfalse']);
});

test('robô dos emuladores: acha as pastas, sugere a da nuvem e não toca nas do GameModeSync', async t => {
  const g = (id, name) => ({ id, name, same: false, when: 0, bytes: 0, device: '' }), ps2 = { name: 'PCSX2', preset: 'pcsx2' }, cube = { name: 'Dolphin', preset: 'dolphin' };
  const cloud = [g('a', 'PCSX2 (memory cards)'), g('b', 'PCSX2 save states'), g('c', 'Dolphin GameCube'), g('d', 'Dolphin Wii'), g('e', 'Azahar')];
  assert.equal(matchPlace(ps2, 'saves', 'Memory cards', cloud), 'a'); assert.equal(matchPlace(ps2, 'states', 'Save states', cloud), 'b');
  assert.equal(matchPlace(cube, 'wii', 'Saves do Wii', cloud), 'd'); assert.equal(matchPlace(cube, 'gamecube', 'Saves do GameCube', cloud), 'c');
  assert.equal(matchPlace(ps2, 'saves', 'x', [g('a', 'PCSX2 1'), g('b', 'PCSX2 2')]), null, 'duas possíveis: a pessoa escolhe');
  assert.equal(matchPlace({ name: 'Snes9x', preset: 'snes9x' }, 'saves', 'Saves', cloud), null);

  const w = place(t), dirs = { home: w.at('Home'), documents: w.at('Docs'), roaming: w.at('Roaming'), local: w.at('Local') };
  w.put('A/snes9x.exe', ''); w.put('A/Saves/a.srm', 'daqui'); w.put('B/snes9x.exe', ''); w.put('B/Saves/b.srm', 'do sync'); w.put('C/snes9x.exe', '');
  w.put('Roaming/GameModeSync/estado.json', JSON.stringify({ provedor: 'google', jogos: [{ id: 'ocupado', pasta: w.at('B/Saves'), nomeConhecido: 'Snes9x B', ultimaSyncUtc: '2026-01-01T00:00:00Z' }] }));
  const other = new CloudSync({ file: w.at('deck/saves.json'), dir: w.at('deck'), deviceName: 'Deck', store: () => new FolderStore(w.at('Nuvem')), running: async () => null, foreign: async () => false, forbidden: () => [] });
  w.put('deck-saves/a.srm', 'do Deck'); await other.connect('x', 'Snes9x', w.at('deck-saves'), null);
  const list = ['A', 'B', 'C'].map(n => ({ id: 'emu-' + n, name: 'Snes9x', preset: 'snes9x', exe: w.at(n + '/snes9x.exe'), args: [], systems: ['snes'], workdir: null }));
  const service = new CloudService({ dir: w.at('dados'), syncApp: w.at('Roaming/GameModeSync'), syncAppHere: async () => true, machine: dirs, places: dirs, forbidden: () => [], deviceName: 'PC', embeddedKey: '', protect: async s => s, unprotect: async s => s,
    steam: new SteamCloud(() => null), steamAccount: () => null, target: () => null, targets: () => [], emulators: () => list, running: async () => null, auto: () => false, idle: () => true, openUrl: async () => {}, notify() {}, changed() {}, conflict() {},
    launcher: { profile: () => 'Principal', catalog: () => ({}), update: async () => {}, achievements: async () => [], applied() {} }, fixture: w.at('Nuvem') });
  let plan = await service.plan();
  assert.equal(plan.account.state, 'signed-out'); assert.deepEqual(plan.places.map(p => [p.key, p.token]), [['emu:emu-A:saves', '']]); assert.deepEqual(plan.games, []);
  await service.enter();
  plan = await service.plan(['emu-A', 'emu-B', 'emu-C', 7]);
  assert.deepEqual(plan.done, [{ emulator: 'Snes9x', label: plan.done[0].label, by: 'sync-app', key: 'emu:emu-B:saves', name: 'Snes9x B', folder: w.at('B/Saves') }]);
  assert.equal(plan.places.length, 1); assert.equal(plan.notes.length, 1, 'sem pasta ainda: explica');
  assert.equal(plan.games.length, 1); assert.equal(plan.places[0].match, plan.games[0].id); assert.equal(plan.places[0].files, 1);
  const r = await service.connect(plan.places[0].token, plan.places[0].match);
  assert.equal(r.status, 'conflict', 'saves diferentes sempre perguntam'); assert.equal(w.read('A/Saves/a.srm'), 'daqui'); assert.equal(w.read('B/Saves/b.srm'), 'do sync');
  // Pasta que faltou: a pessoa mostra. Teste de integridade: só lê e percebe um pacote estragado.
  assert.deepEqual((await service.plan(['emu-C'])).missing.map(m => [m.id, m.slug]), [['emu-C', 'saves'], ['emu-C', 'states']]);
  w.put('Meus/c.srm', 'daqui'); await service.place('emu-C', 'saves', w.at('Meus'));
  const mine = await service.plan(['emu-C']); assert.equal(mine.places[0].path, w.at('Meus')); assert.deepEqual(mine.missing.map(m => m.slug), ['states']);
  await assert.rejects(service.place('emu-C', '../x', w.at('Meus')), /inválida/); await assert.rejects(service.place('zzz', 'saves', w.at('Meus')), /inválida/);
  assert.equal((await service.connect(mine.places[0].token, null)).status, 'synced');
  assert.equal((await service.test('emu:emu-A')).tone, 'alert', 'saves diferentes');
  const good = await service.test('emu:emu-C'); assert.equal(good.tone, 'ok', JSON.stringify(good)); assert.equal(w.read('Meus/c.srm'), 'daqui');
  const zips = fs.readdirSync(w.at('Nuvem'), { recursive: true }).map(String).filter(f => f.endsWith('.zip')), key = JSON.parse(w.read('dados/saves.json')).links['emu:emu-C:saves'].id;
  const pack = path.join('Nuvem', zips.find(f => f.includes(key))), bytes = fs.readFileSync(w.at(pack)); fs.writeFileSync(w.at(pack), bytes.subarray(0, bytes.length >> 1));
  assert.equal((await service.test('emu:emu-C')).tone, 'alert', 'pacote cortado'); assert.equal(w.read('Meus/c.srm'), 'daqui'); fs.writeFileSync(w.at(pack), bytes);
  assert.equal((await service.test('emu:emu-B')).tone !== 'ok', true);
  plan = await service.plan(['emu-A', 'emu-B']);
  assert.deepEqual([plan.places.length, plan.done.map(d => d.by).sort()], [0, ['launcher', 'sync-app']]);
  // Trocar a pasta da nuvem: só para uma livre, sem perder a antiga e perguntando quando os saves são diferentes.
  const C = 'emu:emu-C:saves', record = id => JSON.parse(w.read('Nuvem/GameModeSync/jogos/' + id + '/jogo.json')), before = JSON.stringify(record(key));
  w.put('deck-b/c.srm', 'outra pasta'); await other.connect('y', 'Outra pasta', w.at('deck-b'), null); w.put('deck-c/c.srm', 'ocupada'); await other.connect('z', 'Ocupada', w.at('deck-c'), null);
  const ids = JSON.parse(w.read('deck/saves.json')).links;
  const state = JSON.parse(w.read('Roaming/GameModeSync/estado.json')); state.jogos[0].id = ids.z.id; w.put('Roaming/GameModeSync/estado.json', JSON.stringify(state)); service.foreign = undefined; service.sync.listing = undefined;
  const free = await service.swapOptions(C); assert.deepEqual(free.games.map(g => g.name), ['Outra pasta'], 'sem as que já estão em uso aqui'); assert.equal(free.name, record(key).nome);
  for (const id of [ids.z.id, ids.x.id, key, 'inventada', 7, undefined]) await assert.rejects(service.swap(C, id), /não está livre/);
  // Pasta do GameModeSync: sem a versão que aceita, só explica; com ela, faz o pedido e lê a resposta.
  const B = 'emu:emu-B:saves', asked = [], reply = (situacao, extra) => { service.o.askSwap = async args => { asked.push(args); if (situacao) w.put('Roaming/GameModeSync/respostas/troca-' + args.at(-1) + '.json', JSON.stringify({ pedido: args.at(-1), situacao, texto: 'Texto dele', ...extra })); }; };
  reply('ok'); assert.equal((await service.swapOptions(B)).direct, false); await assert.rejects(service.swap(B, null), /pelo GameModeSync/); assert.equal(asked.length, 0);
  w.put('Roaming/GameModeSync/recursos.json', JSON.stringify({ trocarPasta: 1 })); const stateFile = w.read('Roaming/GameModeSync/estado.json');
  for (const [v, ok] of [['', false], ['0.16.1.0', false], ['0.9.9', false], ['0.16.2.0', true], ['0.17.0', true], ['1.0.0', true]]) { service.o.syncVersion = async () => v; assert.equal((await service.swapOptions(B)).direct, ok, 'versão ' + v); }
  const wasRunning = service.o.running; service.o.running = async () => 'o Emu'; await assert.rejects(service.swap(B, null), /Feche o Emu/); assert.equal(asked.length, 0); service.o.running = wasRunning;
  const theirs = await service.swapOptions(B); assert.equal(theirs.direct, true); assert.equal(theirs.theirs, undefined, 'o id dele não vai para a tela'); assert.deepEqual(theirs.games.map(g => g.name), ['Outra pasta']);
  assert.deepEqual(await service.swap(B, ids.y.id), { status: 'synced', detail: 'Texto dele' }); assert.deepEqual(asked[0].slice(0, 4), ['--trocar-pasta', ids.z.id, ids.y.id, '--pedido']); assert.match(asked[0][4], /^[0-9a-f]{32}$/);
  reply('conflito'); assert.equal((await service.swap(B, null)).status, 'conflict'); assert.deepEqual(asked[1].slice(2, 4), ['--nova', theirs.fresh]);
  for (const [s, x] of [['recusado'], ['erro'], ['ok', { pedido: 'outro' }]]) { reply(s, x); await assert.rejects(service.swap(B, ids.y.id), /Texto dele/); }
  await assert.rejects(service.swap(B, key), /não está livre/); service.o.swapWait = 300; reply(null); await assert.rejects(service.swap(B, ids.y.id), /não respondeu/);
  assert.equal(w.read('Roaming/GameModeSync/estado.json'), stateFile); await assert.rejects(service.swapOptions('emu:emu-Z:saves'), /inválid/);
  assert.equal((await service.swap(C, ids.y.id)).status, 'conflict'); assert.equal(w.read('Meus/c.srm'), 'daqui'); assert.equal(JSON.stringify(record(key)), before, 'a pasta antiga fica igual');
  assert.equal((await service.run(C, 'cloud')).status, 'synced'); assert.equal(w.read('Meus/c.srm'), 'outra pasta');
  assert.ok(fs.readdirSync(w.at('dados/copias'), { recursive: true }).some(f => String(f).endsWith('c.srm')), 'o save trocado ficou guardado');
  assert.equal((await service.swap(C, null)).status, 'synced'); const now = JSON.parse(w.read('dados/saves.json')).links[C]; assert.ok(![key, ids.y.id].includes(now.id)); assert.equal(now.folder, w.at('Meus')); assert.equal(record(now.id).atual.arquivos.length, 1);
  service.stop();
});

// ---------- "Ter também no GameModeSync": achar a pasta, juntar e modo cópia ----------
const PASTAS = `"Grand Theft Auto: San Andreas":
  files:
    "<winDocuments>/GTA San Andreas User Files":
      tags:
        - save
  installDir:
    Grand Theft Auto San Andreas: {}
  launch:
    <base>/gta-sa.exe:
      - when:
          - os: windows
  steam:
    id: 12120
"Grand Theft Auto: San Andreas - The Definitive Edition":
  files:
    "<winDocuments>/Rockstar Games/GTA San Andreas Definitive Edition/Profiles":
      tags:
        - save
  launch:
    <base>/Gameface/Binaries/Win64/SanAndreas.exe: {}
  steam:
    id: 1547000
Trilogia:
  files:
    "<winDocuments>/Rockstar Games/GTA III":
      tags:
        - save
    "<winDocuments>/Rockstar Games/GTA Vice City":
      tags:
        - save
    "<winDocuments>/Rockstar Games/GTA San Andreas":
      tags:
        - save
  steam:
    id: 817628
Corrida 4:
  files:
    <root>/userdata/<storeUserId>/1293830/remote:
      tags:
        - save
  steam:
    id: 1293830
Corrida 5:
  files:
    <root>/userdata/<storeUserId>/1551360/remote/<storeUserId>:
      tags:
        - save
  steam:
    id: 1551360
Gêmeo A:
  files:
    <winDocuments>/Gemeo A:
      tags:
        - save
  launch:
    <base>/gemeo.exe: {}
Gêmeo B:
  files:
    <winDocuments>/Gemeo B:
      tags:
        - save
  launch:
    <base>/gemeo.exe: {}
`;
test('achar a pasta: nome inteiro, programa só como palpite, várias pastas e saves dentro da Steam', async t => {
  const w = place(t), at = { home: w.at('eu'), documents: w.at('Docs'), roaming: w.at('R'), local: w.at('L'), steam: w.at('steam') };
  w.put('banco.json', JSON.stringify(await parseManifest(lines(PASTAS))));
  const db = new SaveDatabase(w.at('banco.json'), null), find = game => db.folders({ steam: 0, account: null, ...game }, at), GTA = w.at('Docs/GTA San Andreas User Files');
  assert.deepEqual([(await find({ name: 'Grand Theft Auto San Andreas' })).known, (await find({ name: 'Grand Theft Auto San Andreas' })).folders], [true, []], 'conhece, mas ainda não há pasta');
  w.put('Docs/GTA San Andreas User Files/GTASAsf1.b', 'x');
  let r = await find({ name: 'Grand Theft Auto San Andreas' }); assert.deepEqual([r.folders, r.sure, r.guess], [[GTA], GTA, undefined]);
  // O nome curto não está no banco: o programa ou a pasta dão um palpite, nunca marcado.
  assert.deepEqual((await find({ name: 'GTA San Andreas' })).folders, [], 'só o nome curto não diz nada');
  w.put('Jogos/gta/gta_sa.exe', ''); w.put('Jogos/Grand Theft Auto San Andreas/x', '');
  for (const game of [{ dir: w.at('Jogos/gta') }, { exe: w.at('Jogos/gta/gta_sa.exe') }, { dir: w.at('Jogos/Grand Theft Auto San Andreas') }]) {
    r = await find({ name: 'GTA San Andreas', ...game }); assert.deepEqual([r.folders, r.sure, r.guess, r.known], [[GTA], undefined, 'Grand Theft Auto: San Andreas', false]);
  }
  w.put('Jogos/g/gemeo.exe', ''); w.put('Docs/Gemeo A/s', 'x'); assert.deepEqual((await find({ name: 'Outro', dir: w.at('Jogos/g') })).folders, [], 'programa de dois jogos não serve');
  // A edição nova é outro jogo.
  w.put('Docs/Rockstar Games/GTA San Andreas Definitive Edition/Profiles/1/s', 'x');
  assert.deepEqual((await find({ name: 'x', steam: 1547000 })).folders, [w.at('Docs/Rockstar Games/GTA San Andreas Definitive Edition/Profiles')]);
  for (const n of ['GTA III', 'GTA Vice City', 'GTA San Andreas']) w.put('Docs/Rockstar Games/' + n + '/s', 'x');
  r = await find({ name: 'Trilogia', steam: 817628 }); assert.deepEqual([r.folders.length, r.sure], [3, undefined]);
  // Dentro da Steam: só a conta em uso.
  w.put('steam/userdata/7/1293830/remote/s', 'x'); w.put('steam/userdata/8/1293830/remote/s', 'x'); w.put('steam/userdata/7/1551360/remote/7/s', 'x');
  r = await find({ name: 'Corrida 4', steam: 1293830, account: '7' }); assert.deepEqual([r.folders, r.sure], [[w.at('steam/userdata/7/1293830/remote')], w.at('steam/userdata/7/1293830/remote')]);
  assert.equal((await find({ name: 'Corrida 5', steam: 1551360, account: '7' })).sure, w.at('steam/userdata/7/1551360/remote/7'));
  assert.deepEqual((await find({ name: 'Corrida 4', steam: 1293830 })).folders, [], 'sem conta, nenhuma');
  assert.deepEqual((await find({ name: 'Corrida 4', steam: 0, account: '7' })).folders, [], 'cópia de fora da Steam não usa a pasta dela');
});
const entry = (name, root) => `"${name}"{"root" "${root}" "size" "1" "sha" "x" "syncstate" "1"}`;
test('achar a pasta: a lista da própria Steam vem primeiro e nunca vira pasta larga', async t => {
  const w = place(t), steam = new SteamCloud(() => w.at('steam')), dirs = { 2: w.at('Docs'), 4: w.at('R') };
  const ask = async list => { w.put('steam/userdata/7/10/remotecache.vdf', `"10"{"ChangeNumber" "3" ${list.map(x => entry(...x)).join(' ')}}`); return steam.saves(10, '7', dirs); };
  w.put('Docs/My Games/Castelo/Saves/1', 'x'); w.put('Docs/Outro/1', 'x'); w.put('steam/userdata/7/10/remote/1', 'x'); w.put('solto', 'x');
  assert.deepEqual(await ask([['%WinMyDocuments%My Games/Castelo/Saves/1', 2], ['My Games/Castelo/Saves/2', 2]]), { folders: [w.at('Docs/My Games/Castelo/Saves')], whole: true });
  assert.deepEqual(await ask([['1', 0]]), { folders: [w.at('steam/userdata/7/10/remote')], whole: true });
  assert.deepEqual(await ask([['1', 0], ['Outro/1', 2]]), { folders: [w.at('steam/userdata/7/10/remote'), w.at('Docs/Outro')], whole: true });
  assert.deepEqual(await ask([['solto.sav', 2], ['My Games/a.sav', 2], ['../../solto', 2]]), { folders: [], whole: false }, 'solto numa pasta larga');
  assert.deepEqual(await ask([['1', 0], ['x/1', 99]]), { folders: [w.at('steam/userdata/7/10/remote')], whole: false }, 'lugar desconhecido');
  assert.deepEqual(await steam.saves(10, null, dirs), { folders: [], whole: true });
});

const cloudState = (w, id, state) => w.put('steam/userdata/7/config/localconfig.vdf', `"UserLocalConfigStore"{"Software"{"Valve"{"Steam"{"apps"{"${id}"{"cloud"{"last_sync_state" "${state}"}}}}}}}`);
/** Um PC com Steam Cloud no jogo 10, ligado a uma pasta. A nuvem do Drive é a mesma para todos. */
async function steamPc(t, w, n, extra = {}) {
  const own = { at: (...p) => w.at(n, ...p), put: (f, b) => w.put(n + '/' + f, b), read: f => w.read(n + '/' + f), has: f => w.has(n + '/' + f) };
  own.put('steam/userdata/7/10/remotecache.vdf', `"10"{"ChangeNumber" "3" ${entry('Nuvem/1.sav', 2)}}`); fs.mkdirSync(own.at('Docs/Nuvem'), { recursive: true });
  const { s, seen } = service(t, own, { deviceName: n, steamAccount: () => '7', fixture: w.at('drive'), steamWait: 60, database: new SaveDatabase(own.at('banco.json'), null), ...extra });
  // A Steam de verdade anota de novo a cada partida. Sem isso, um teste de mais de 3 s passaria a ser "a Steam ainda não confirmou". Se o teste mexeu na data, ela fica como ele deixou.
  const marks = new Map(), put = own.put, when = f => fs.statSync(f, { throwIfNoEntry: false })?.mtimeMs, state = x => cloudState(own, 10, x);
  own.put = (f, b) => { put(f, b); if (f.endsWith('/localconfig.vdf')) marks.set(own.at(f), when(own.at(f))); };
  for (const k of ['after', 'cycle', 'run']) { const real = s[k].bind(s); s[k] = (...x) => { for (const [f, at] of marks) if (when(f) === at) { const now = new Date(); fs.utimesSync(f, now, now); marks.set(f, when(f)); } return real(...x); }; }
  state('synchronized'); await s.enter();
  const connect = async (cloudId = null) => { const o = await s.options('steam:10', 'steam:10'); return s.connect(o.options[0].token, cloudId); };
  return { ...own, s, seen, connect, save: b => own.put('Docs/Nuvem/1.sav', b), now: () => own.read('Docs/Nuvem/1.sav'), state };
}
const drive = async (w, s) => (await s.versions('steam:10')).length;
test('modo cópia: dois PCs revezando pela Steam não viram conflito e o Drive nunca é trazido sozinho', async t => {
  const w = place(t), a = await steamPc(t, w, 'A'), b = await steamPc(t, w, 'B');
  a.save('um'); const o = await a.s.options('steam:10', 'steam:10');
  assert.deepEqual([o.mirror, o.many, o.options.map(x => [x.path, x.sure])], [true, false, [[a.at('Docs/Nuvem'), true]]]);
  assert.equal((await a.s.connect(o.options[0].token, null)).status, 'synced');
  const v = await a.s.view('steam:10'); assert.deepEqual([v.kind, v.slots[0].mirror, v.slots[0].status], ['steam', true, 'synced']); assert.equal((await a.s.badges())['steam:10'], 'steam');
  const [g] = (await b.s.options('steam:10', 'steam:10')).games; assert.deepEqual([g.match, g.files, g.device], ['code', 1, 'A']);
  b.save('um'); assert.equal((await b.connect(g.id)).status, 'synced');
  for (const [here, there, body] of [[a, b, 'dois'], [b, a, 'tres'], [a, b, 'quatro']]) {
    here.save(body); await here.s.after('steam:10'); assert.equal((await here.s.view('steam:10')).slots[0].status, 'synced');
    const before = there.now();
    await there.s.before('steam:10'); await there.s.cycle(); assert.equal(there.now(), before, 'o Drive não é trazido sozinho'); assert.deepEqual(there.seen.conflicts, []);
    assert.equal((await there.s.run('steam:10', null)).status, 'download'); assert.equal(there.now(), before, 'nem ao conferir na mão');
    there.save(body); await there.s.playing('steam:10');
  }
  assert.equal(await drive(w, a.s), 4);
  // Sem a Steam ter trazido, jogar por cima pergunta em vez de trocar.
  a.save('cinco'); await a.s.after('steam:10'); b.save('outro'); await b.s.playing('steam:10'); await b.s.after('steam:10');
  assert.equal((await b.s.view('steam:10')).slots[0].status, 'conflict'); assert.equal(b.now(), 'outro'); assert.equal(await drive(w, a.s), 5);
  assert.equal((await b.s.badges())['steam:10'], 'alert');
  await b.s.before('steam:10'); assert.deepEqual(b.seen.conflicts, [], 'a cópia nunca segura o jogo'); assert.ok((await a.s.test('steam:10')).lines.some(l => /cópia da nuvem está inteira/.test(l.text)), 'o teste da nuvem também olha a cópia');
  assert.equal((await b.s.run('steam:10', 'cloud')).status, 'synced'); assert.equal(b.now(), 'cinco');
});
test('modo cópia: Steam atrasada é esperada, e em conflito nada é enviado nem trazido', async t => {
  const w = place(t), a = await steamPc(t, w, 'A'); a.save('um'); await a.connect();
  // Atrasada: envia quando ela termina.
  a.s.o.steamWait = 5000; a.save('dois'); a.state('changeslocally'); let done = false;
  const sending = a.s.after('steam:10').then(() => { done = true; }); await new Promise(r => setTimeout(r, 300)); assert.equal(done, false); assert.equal(await drive(w, a.s), 1, 'ainda esperando');
  await a.s.cycle(); assert.equal(await drive(w, a.s), 1, 'a volta também espera');
  a.state('synchronized'); await sending; assert.equal(await drive(w, a.s), 2);
  // Demorou demais: guarda a cópia assim mesmo.
  a.s.o.steamWait = 60; a.save('tres'); a.state('changeslocally'); await a.s.after('steam:10'); assert.equal(await drive(w, a.s), 3);
  await assert.rejects(a.s.run('steam:10', 'cloud'), /Abra o jogo uma vez pela Steam/); await assert.rejects(a.s.restore('steam:10', 1), /pela Steam/);
  a.save('quatro'); a.state('conflictingchanges'); await a.s.after('steam:10'); await a.s.cycle();
  assert.equal(await drive(w, a.s), 3); assert.ok(a.seen.notices.some(n => /dois saves diferentes/.test(n.text) && n.tone === 'warn'));
  for (const c of [null, 'local', 'cloud']) await assert.rejects(a.s.run('steam:10', c), /dois saves diferentes/);
  assert.equal(a.now(), 'quatro');
  // Com ela em dia, a pessoa pode pedir; o save daqui fica guardado.
  a.state('synchronized'); await a.s.restore('steam:10', 1); assert.equal(a.now(), 'um');
  assert.ok(fs.readdirSync(a.at('nuvem/copias'), { recursive: true }).some(f => String(f).endsWith('1.sav')));
});
test('modo cópia: PC novo com a pasta vazia pede a Steam primeiro e não apaga nada', async t => {
  const w = place(t), a = await steamPc(t, w, 'A'), b = await steamPc(t, w, 'B'); a.save('um'); await a.connect();
  const [g] = (await b.s.options('steam:10', 'steam:10')).games, r = await b.connect(g.id);
  assert.equal(r.status, 'download'); assert.match(r.detail, /Abra o jogo uma vez pela Steam/); assert.equal(b.has('Docs/Nuvem/1.sav'), false);
  await b.s.before('steam:10'); await b.s.after('steam:10'); await b.s.cycle(); assert.equal(b.has('Docs/Nuvem/1.sav'), false); assert.equal(await drive(w, a.s), 1);
  b.save('um'); await b.s.playing('steam:10'); assert.equal((await b.s.view('steam:10')).slots[0].status, 'synced');
  // Trocar de pasta na nuvem não sai do modo cópia nem esquece a conta.
  await b.s.swap('steam:10', null); const link = (await b.s.sync.links())['steam:10']; assert.deepEqual([link.mirror, link.account], [true, '7']);
});
const cloudOff = p => p.put('steam/userdata/7/7/remote/sharedconfig.vdf', `"UserRoamingConfigStore"{"Software"{"Valve"{"Steam"{"apps"{"10"{"cloudenabled" "0"}}}}}}`);
/** Dois PCs ligados do jeito antigo, sem modo cópia. */
async function oldPair(t, w) {
  const a = await steamPc(t, w, 'A'), b = await steamPc(t, w, 'B'); a.save('um'); b.save('um');
  await a.s.sync.connect('steam:10', 'J', a.at('Docs/Nuvem'), null); await b.s.sync.connect('steam:10', 'J', b.at('Docs/Nuvem'), (await a.s.sync.links())['steam:10'].id);
  return [a, b];
}
test('modos: quem já estava ligado continua no modo normal, e a mudança só acontece a pedido', async t => {
  for (const off of [true, false]) {
    const w = place(t), [a, b] = await oldPair(t, w); if (off) { cloudOff(a); cloudOff(b); }
    a.save('dois'); await a.s.after('steam:10'); await a.s.cycle(); await b.s.before('steam:10'); assert.equal(b.now(), 'dois', 'o save do outro PC continua vindo');
    const slot = (await b.s.view('steam:10')).slots[0]; assert.deepEqual([slot.mirror, slot.offer, slot.status], [undefined, off ? undefined : 'mirror', 'synced']); assert.equal((await b.s.badges())['steam:10'], 'synced');
    if (off) { await assert.rejects(b.s.run('steam:10', 'mirror-on'), /não está ligada/); continue; }
    assert.equal((await b.s.run('steam:10', 'mirror-on')).status, 'synced'); assert.deepEqual([(await b.s.view('steam:10')).slots[0].offer, (await b.s.sync.links())['steam:10'].account], ['normal', '7']);
    a.save('tres'); await a.s.after('steam:10'); await b.s.before('steam:10'); assert.equal(b.now(), 'dois');
  }
  // Ligar com a nuvem da Steam desligada: modo normal desde o começo.
  const w = place(t), c = await steamPc(t, w, 'C'); cloudOff(c); c.save('um');
  assert.equal((await c.s.options('steam:10', 'steam:10')).mirror, false); await c.s.sync.connect('local:1', 'x', (c.put('z/1', 'z'), c.at('z')), null);
  const o = await c.s.picked('steam:10', 'steam:10', c.at('Docs/Nuvem')); await c.s.connect(o.token, null); assert.equal((await c.s.sync.links())['steam:10'].mirror, undefined);
  await assert.rejects(c.s.run('local:1', 'mirror-on'), /não está ligada/); await assert.rejects(c.s.run('steam:10', 'qualquer'), /inválida/);
});
test('modos: Steam Cloud desligada num jogo em modo cópia avisa antes de jogar, traz a pedido e volta ao normal', async t => {
  const w = place(t), a = await steamPc(t, w, 'A'), b = await steamPc(t, w, 'B'); a.save('um'); await a.connect(); b.save('um'); await b.connect((await b.s.options('steam:10', 'steam:10')).games[0].id);
  cloudOff(b); await b.s.before('steam:10'); assert.deepEqual(b.seen.conflicts, [], 'nada mais novo, nada a avisar');
  a.save('dois'); await a.s.after('steam:10');
  await assert.rejects(b.s.before('steam:10'), { message: CONFLICT }); assert.equal(b.now(), 'um'); assert.equal(b.seen.conflicts.length, 1);
  const slot = (await b.s.view('steam:10')).slots[0]; assert.deepEqual([slot.steamOff, slot.offer, slot.status], [true, 'normal', 'download']); assert.match(slot.detail, /desligada/); assert.doesNotMatch(slot.detail, /Steam traz|pela Steam/);
  await b.s.skipOnce('steam:10'); await b.s.before('steam:10'); await assert.rejects(b.s.before('steam:10'), { message: CONFLICT }, 'pular vale uma vez');
  // Trazer só desta vez: desligada não prende a pessoa, mesmo com a situação antiga dizendo pendente.
  b.state('changesincloud'); fs.utimesSync(b.at('steam/userdata/7/config/localconfig.vdf'), new Date(0), new Date(1e12)); assert.equal((await b.s.run('steam:10', 'cloud')).status, 'synced'); assert.equal(b.now(), 'dois'); assert.equal((await b.s.sync.links())['steam:10'].mirror, true);
  await b.s.restore('steam:10', 1); assert.equal(b.now(), 'um'); await b.s.restore('steam:10', 2); a.save('dois'); await a.s.playing('steam:10');
  a.save('tres'); await a.s.after('steam:10'); assert.equal((await b.s.run('steam:10', 'mirror-off')).status, 'synced'); assert.equal(b.now(), 'tres');
  a.save('quatro'); await a.s.after('steam:10'); await b.s.before('steam:10'); assert.equal(b.now(), 'quatro', 'de volta ao normal, traz sozinho');
});
test('contas da Steam: outra conta ou conta desconhecida não envia por cima, e a escolha guarda o que perde', async t => {
  const w = place(t); let acc = '7'; const a = await steamPc(t, w, 'A', { steamAccount: () => acc }); a.save('da conta 7'); await a.connect();
  const other = state => a.put('steam/userdata/8/config/localconfig.vdf', `"UserLocalConfigStore"{"Software"{"Valve"{"Steam"{"apps"{"10"{"cloud"{"last_sync_state" "${state}"}}}}}}}`);
  acc = '8'; other('synchronized'); a.save('da conta 8');
  for (const step of [() => a.s.after('steam:10'), () => a.s.cycle(), () => a.s.run('steam:10', null)]) { await step(); assert.equal(await drive(w, a.s), 1); }
  let slot = (await a.s.view('steam:10')).slots[0]; assert.equal(slot.status, 'conflict'); assert.match(slot.detail, /conta da Steam/); assert.equal((await a.s.badges())['steam:10'], 'alert'); assert.equal((await a.s.test('steam:10')).tone, 'alert');
  acc = null; assert.match((await a.s.run('steam:10', null)).detail, /Não sei qual conta/); assert.equal(await drive(w, a.s), 1);
  acc = '8'; assert.equal((await a.s.run('steam:10', 'local')).status, 'synced'); assert.equal((await a.s.sync.links())['steam:10'].account, '8');
  for (let i = 0; i < 12; i++) { a.save('conta 8, ' + i); await a.s.after('steam:10'); }
  const v = await a.s.versions('steam:10'); assert.ok(v.some(x => x.number === 1 && x.forever), 'o save da conta 7 não sai da fila'); await a.s.restore('steam:10', 1); assert.equal(a.now(), 'da conta 7');
  // A conta nunca vai para a nuvem.
  assert.ok(!fs.readdirSync(w.at('drive'), { recursive: true }).some(f => /\.json$/.test(f) && /"(?:account|conta)/.test(fs.readFileSync(w.at('drive', String(f)), 'utf8'))));
});
test('contas da Steam: pasta dentro da Steam é de uma conta só, e a outra não aparece "Em dia"', async t => {
  const w = place(t); let acc = '7'; const a = await steamPc(t, w, 'A', { steamAccount: () => acc }), dir = 'steam/userdata/7/10/remote'; a.put(dir + '/1.sav', 'da 7');
  const o = await a.s.picked('steam:10', 'steam:10', a.at(dir)); assert.equal((await a.s.connect(o.token, null)).status, 'synced');
  acc = '8'; a.put('steam/userdata/8/10/remote/1.sav', 'da 8'); a.put(dir + '/1.sav', 'mexido');
  for (const step of [() => a.s.after('steam:10'), () => a.s.cycle(), () => a.s.run('steam:10', null), () => a.s.run('steam:10', 'local')]) { await step(); assert.equal(await drive(w, a.s), 1); }
  const slot = (await a.s.view('steam:10')).slots[0]; assert.equal(slot.status, 'error'); assert.match(slot.detail, /pasta de outra conta/); assert.equal((await a.s.badges())['steam:10'], 'alert'); assert.equal((await a.s.overview()).entries[0].status, 'error'); assert.equal((await a.s.test('steam:10')).tone, 'alert');
  await assert.rejects(a.s.restore('steam:10', 1), /outra conta/); assert.equal(a.read(dir + '/1.sav'), 'mexido');
  acc = '7'; a.state('synchronized'); await a.s.after('steam:10'); assert.equal((await a.s.view('steam:10')).slots[0].status, 'synced'); assert.equal(await drive(w, a.s), 2);
});
test('Steam devolvendo um save antigo: pergunta nos dois modos, e o bom fica para sempre', async t => {
  for (const mirror of [true, false]) {
    const w = place(t), a = await steamPc(t, w, 'A'); a.save('um'); if (mirror) await a.connect(); else await a.s.sync.connect('steam:10', 'J', a.at('Docs/Nuvem'), null);
    a.save('dez horas'); await a.s.after('steam:10'); a.save('um'); await a.s.cycle(); await a.s.after('steam:10');
    assert.equal(await drive(w, a.s), 2); const slot = (await a.s.view('steam:10')).slots[0]; assert.equal(slot.status, 'conflict'); assert.match(slot.detail, /versão 1, que é mais antiga/);
    await a.s.run('steam:10', 'local'); assert.deepEqual((await a.s.versions('steam:10')).map(v => [v.number, v.forever && v.reason !== 'guardada']), [[3, false], [2, true], [1, false]]);
  }
  // Fora da Steam, voltar um save na mão continua indo direto.
  const w = place(t), p = pc(w, 'P'); w.put('p/1', 'um'); await p.connect('j', 'J', w.at('p'), null); w.put('p/1', 'dois'); await p.sync('j', null); w.put('p/1', 'um'); assert.equal((await p.sync('j', null)).status, 'synced');
});
test('Steam: a situação escrita antes de o jogo fechar não decide nada', async t => {
  const w = place(t), a = await steamPc(t, w, 'A'), old = file => fs.utimesSync(a.at(file), new Date(Date.now() - 60_000), new Date(Date.now() - 60_000)), conf = 'steam/userdata/7/config/localconfig.vdf', list = 'steam/userdata/7/10/remotecache.vdf';
  a.save('um'); await a.connect(); a.save('dois'); old(conf); old(list);
  await a.s.after('steam:10'); await a.s.cycle(); assert.equal(await drive(w, a.s), 1); assert.equal((await a.s.view('steam:10')).slots[0].status, 'upload', 'não continua dizendo Em dia'); assert.ok(a.seen.notices.some(n => /ainda não confirmou/.test(n.text)));
  // Um conflito antigo continua valendo.
  a.state('conflictingchanges'); old(conf); await assert.rejects(a.s.run('steam:10', null), /dois saves diferentes/);
  // A lista de arquivos nova, igual à pasta, também prova que ela terminou.
  const sum = crypto.createHash('sha1').update('dois').digest('hex'), wrote = sha => a.put(list, `"10"{"ChangeNumber" "4" "Nuvem/1.sav"{"root" "2" "size" "4" "sha" "${sha}" "syncstate" "1"}}`);
  a.state('synchronized'); old(conf); wrote('outro'); await a.s.cycle(); assert.equal(await drive(w, a.s), 1); wrote(sum); await a.s.cycle(); assert.equal(await drive(w, a.s), 2);
  // Ou a situação escrita depois.
  a.save('tres'); old(conf); old(list); await a.s.after('steam:10'); assert.equal(await drive(w, a.s), 2); a.state('synchronized'); await a.s.cycle(); assert.equal(await drive(w, a.s), 3);
  // Um pedido da pessoa não espera.
  a.save('quatro'); old(conf); old(list); assert.equal((await a.s.run('steam:10', null)).status, 'synced'); assert.equal(await drive(w, a.s), 4);
});
test('Steam sem situação conhecida: trazer e voltar versão pedem um segundo sim', async t => {
  const w = place(t), a = await steamPc(t, w, 'A'); a.save('um'); await a.connect(); a.save('dois'); await a.s.after('steam:10'); a.state('algonovo');
  for (const go of [() => a.s.restore('steam:10', 1), () => a.s.run('steam:10', 'cloud')]) {
    const r = await go(); assert.equal(r.unsure, true); assert.match(r.detail, /Não consegui confirmar/); assert.equal(a.now(), 'dois');
  }
  await a.s.run('steam:10', 'steam-ok'); assert.equal((await a.s.restore('steam:10', 1)).status, 'synced'); assert.equal(a.now(), 'um');
  assert.equal((await a.s.restore('steam:10', 2)).unsure, true, 'o sim vale uma vez'); assert.equal(a.now(), 'um');
});
/** Para a troca de arquivos depois de `after` arquivos, como numa queda de energia. */
async function crash(work, after) {
  const fp = require('node:fs/promises'), real = fp.rename; let n = 0, stuck; const halt = new Promise(r => { stuck = r; });
  fp.rename = async (x, y) => { if (String(x).endsWith('.gms-tmp') && ++n > after) { stuck(); return new Promise(() => {}); } return real(x, y); };
  try { work().catch(() => {}); await halt; } finally { fp.rename = real; }
}
test('troca interrompida: volta o save de antes ou pergunta, e nunca envia arquivos misturados', async t => {
  const names = ['1', '2', '3', 'so-na-1'], fill = (w, text) => names.slice(0, 3).forEach(f => w.put('a/' + f, text)), read = w => names.map(f => w.has('a/' + f) ? w.read('a/' + f) : null);
  const start = async () => { const w = place(t), a = pc(w, 'A'); fill(w, 'velho'); w.put('a/so-na-1', 'velho'); await a.connect('j', 'J', w.at('a'), null); fill(w, 'novo'); fs.unlinkSync(w.at('a/so-na-1')); await a.sync('j', null); return [w, a]; };
  const NEW = ['novo', 'novo', 'novo', null], count = async p => (await p.versions('j')).length;
  for (const [n, how] of [[2, p => p.sync('j', null, { auto: true })], [3, p => p.check('j')], [1, async p => ({ status: await p.mend('j') ? 'conflict' : 'synced' })]]) {
    const [w, a] = await start(); await crash(() => a.restore('j', 1), n); assert.notDeepEqual(read(w), NEW);
    const again = pc(w, 'A'); assert.equal((await how(again)).status, 'synced'); assert.deepEqual(read(w), NEW); assert.equal(await count(again), 2); assert.equal((await again.links()).j.trade, undefined);
  }
  { // A escolha "nuvem" num conflito.
    const [w, a] = await start(), b = pc(w, 'B'); w.put('b/1', 'novo'); w.put('b/2', 'novo'); w.put('b/3', 'novo'); await b.connect('j', '', w.at('b'), (await a.links()).j.id); w.put('b/1', 'B'); w.put('b/2', 'B'); await b.sync('j', null); w.put('a/1', 'A'); w.put('a/2', 'A');
    assert.equal((await a.sync('j', null)).status, 'conflict'); await crash(() => a.sync('j', 'cloud'), 1); assert.deepEqual(read(w).slice(0, 2), ['B', 'A']);
    const again = pc(w, 'A'); assert.equal((await again.sync('j', null)).status, 'conflict'); assert.deepEqual(read(w).slice(0, 2), ['A', 'A']); assert.equal(await count(again), 3);
  }
  { // O jogo gravou depois da queda, ou a cópia sumiu: pergunta.
    for (const spoil of [w => w.put('a/1', 'joguei assim'), w => fs.rmSync(w.at('pc-A/copias'), { recursive: true })]) {
      const [w, a] = await start(); await crash(() => a.restore('j', 1), 2); spoil(w); const mixed = read(w), again = pc(w, 'A');
      for (let i = 0; i < 2; i++) { const r = await again.sync('j', null, { auto: true }); assert.equal(r.status, 'conflict'); assert.match(r.detail, /parou no meio/); }
      await assert.rejects(again.restore('j', 1), /parou no meio/); await assert.rejects(again.swap('j', 'Outro', null), /parou no meio/); assert.deepEqual(read(w), mixed); assert.equal(await count(again), 2);
      assert.equal((await again.sync('j', 'cloud')).status, 'synced'); assert.deepEqual(read(w).slice(0, 3), NEW.slice(0, 3)); assert.equal((await again.links()).j.trade, undefined);
    }
    // Ficar com o que está aqui também encerra a troca parada.
    const [w, a] = await start(); await crash(() => a.restore('j', 1), 2); w.put('a/1', 'joguei assim'); const again = pc(w, 'A'), mixed = read(w);
    assert.equal((await again.sync('j', 'local')).status, 'synced'); assert.equal((await again.links()).j.trade, undefined); assert.deepEqual(read(w), mixed); assert.equal((await again.check('j')).status, 'synced');
  }
  { // Com o jogo aberto, não mexe; sem internet, conserta do mesmo jeito.
    const [w, a] = await start(); await crash(() => a.restore('j', 1), 2); const mixed = read(w);
    assert.match(await pc(w, 'A', { running: async () => 'o Jogo' }).mend('j'), /Feche o Jogo/); assert.deepEqual(read(w), mixed);
    assert.equal(await pc(w, 'A', { store: () => null }).mend('j'), null); assert.deepEqual(read(w), NEW);
  }
});
test('troca interrompida: antes de abrir o jogo o save volta, mesmo fora da conta', async t => {
  const w = place(t), { s } = service(t, w); await s.enter(); w.put('v/1', 'velho'); w.put('v/2', 'velho'); const o = await s.picked('local:1', 'local:1', w.at('v')); await s.connect(o.token, null);
  w.put('v/1', 'novo'); w.put('v/2', 'novo'); await s.after('local:1'); await crash(() => s.restore('local:1', 1), 1); assert.notEqual(w.read('v/1'), w.read('v/2'));
  const { s: again, seen } = service(t, w); await again.leave(); await again.before('local:1'); assert.deepEqual([w.read('v/1'), w.read('v/2')], ['novo', 'novo']); assert.deepEqual(seen.conflicts, []);
});
test('código da Steam: só depois de sincronizar, sai ao desligar ou trocar, e dois códigos não provam nada', async t => {
  const w = place(t); let online = true; const real = new FolderStore(w.at('drive')), net = new Proxy(real, { get: (o, k) => typeof o[k] === 'function' ? (...x) => { if (!online) throw new CloudOffline(); return o[k](...x); } : o[k] });
  const a = pc(w, 'A'), b = pc(w, 'B', { store: () => net }), c = pc(w, 'C'); w.put('g/1', 'g'); await a.connect('steam:21', 'Jogo', w.at('g'), null); await a.tag('steam:21', 21); const id = (await a.links())['steam:21'].id;
  const match = async steam => { c.forget(); return (await c.games('Jogo', undefined, steam)).find(g => g.id === id).match; };
  w.put('e/1', 'e'); assert.equal((await b.connect('steam:20', 'Jogo', w.at('e'), id)).status, 'conflict'); await b.tag('steam:20', 20); assert.equal(await match(20), 'other', 'em conflito, ainda não anota');
  await b.sync('steam:20', 'local'); await b.tag('steam:20', 20); assert.equal(await match(20), 'name', 'dois códigos'); assert.equal(await match(21), 'name');
  // Sem internet, fica pendente e sai depois, mesmo reabrindo o launcher.
  online = false; await b.disconnect('steam:20'); assert.equal(await match(20), 'name'); online = true;
  const later = pc(w, 'B'); await later.untag(); assert.equal(await match(20), 'other'); assert.equal(await match(21), 'code'); assert.deepEqual((await later.load()).untag, {});
  // Trocar de pasta também limpa a antiga.
  assert.equal((await later.connect('steam:20', 'Jogo', w.at('e'), id)).status, 'synced'); await later.tag('steam:20', 20); assert.equal(await match(21), 'name'); await later.swap('steam:20', 'Outro', null); assert.equal(await match(21), 'code');
});
test('gravações ao mesmo tempo: nenhuma ligação some nem volta', async t => {
  for (let i = 0; i < 6; i++) {
    const w = place(t), a = pc(w, 'A'); w.put('a/1', 'a'); w.put('b/1', 'b'); await a.connect('steam:1', 'A', w.at('a'), null);
    const busy = (async () => { for (let k = 0; k < 30; k++) await a.mirror('steam:1', k % 2 === 0); })(); await a.connect('steam:2', 'B', w.at('b'), null); await busy; assert.ok((await a.links())['steam:2']);
    await Promise.all([a.mirror('steam:2', true), a.disconnect('steam:1'), a.mirror('steam:2', false), a.mirror('steam:1', true)]);
    assert.deepEqual(Object.keys((await a.links())), ['steam:2']); assert.deepEqual(Object.keys(JSON.parse(w.read('pc-A/saves.json')).links), ['steam:2']);
  }
});
test('ao abrir o jogo: a foto é tirada antes da fila e da internet, e serve depois', async t => {
  const w = place(t), a = await steamPc(t, w, 'A'), b = await steamPc(t, w, 'B'); a.save('um'); await a.connect(); b.save('um'); await b.connect((await b.s.options('steam:10', 'steam:10')).games[0].id);
  // Fila ocupada: o jogo grava por cima enquanto ela espera.
  a.save('dois'); await a.s.after('steam:10'); b.save('dois'); let free; const hold = b.s.sync.one('x', () => new Promise(r => { free = r; }));
  const playing = b.s.playing('steam:10'); await new Promise(r => setTimeout(r, 150)); b.save('tres'); free(); await hold; await playing; await b.s.after('steam:10');
  assert.equal((await b.s.view('steam:10')).slots[0].status, 'synced'); assert.equal(await drive(w, a.s), 3);
  // Sem internet ao abrir: compara ao fechar, mesmo depois de outra partida sem internet.
  a.save('tres'); await a.s.playing('steam:10'); a.save('quatro'); await a.s.after('steam:10'); b.save('quatro');
  const store = b.s.sync.o.store; b.s.sync.o.store = () => new Proxy({}, { get: () => async () => { throw new CloudOffline(); } });
  await b.s.playing('steam:10').catch(() => {}); b.save('cinco'); await b.s.after('steam:10'); await b.s.playing('steam:10').catch(() => {}); b.save('seis'); await b.s.after('steam:10');
  b.s.sync.o.store = store; await b.s.cycle(); assert.equal((await b.s.view('steam:10')).slots[0].status, 'synced'); assert.equal(await drive(w, a.s), 5);
  // A foto de um save antigo nunca volta o ponto conhecido.
  b.save('um'); await b.s.playing('steam:10'); assert.equal((await b.s.sync.links())['steam:10'].base.number, 5);
});
test('modo cópia: Steam pendente com o Drive mais novo e relógio errado não trocam nem enviam por cima', async t => {
  const w = place(t), a = await steamPc(t, w, 'A'), b = await steamPc(t, w, 'B'); a.save('um'); await a.connect(); b.save('um'); await b.connect((await b.s.options('steam:10', 'steam:10')).games[0].id);
  a.save('dois'); await a.s.after('steam:10'); b.state('changesincloud'); await b.s.after('steam:10'); assert.equal((await b.s.view('steam:10')).slots[0].status, 'download'); assert.equal(b.now(), 'um');
  b.save('um jogado'); await b.s.after('steam:10'); assert.equal((await b.s.view('steam:10')).slots[0].status, 'conflict'); assert.equal(await drive(w, a.s), 2);
  const real = Date.now; Date.now = () => real() - 5 * 365 * 864e5; try { a.save('tres'); await a.s.after('steam:10'); } finally { Date.now = real; } assert.equal((await a.s.sync.result('steam:10')).status, 'synced'); assert.equal(await drive(w, a.s), 3);
});
test('Xbox: as pastas que contêm as dele também ficam de fora, inclusive ao assumir as do GameModeSync', async t => {
  const w = place(t), { s, seen } = service(t, w), deck = pc(w, 'Deck'); await s.enter();
  w.put('L/Packages/E.C_8wekyb3d8bbwe/SystemAppData/wgs/0/c', 'x'); w.put('D/XboxGames/GameSave/wgs/0/c', 'x'); w.put('Jogo/Packages/dados/1', 'x');
  for (const d of ['L/Packages', 'L', 'D', 'D/XboxGames', 'D/XboxGames/GameSave']) { const p = await s.picked('local:1', 'local:1', w.at(d)); assert.match(p.problem ?? '', /Xbox/, d); await assert.rejects(s.connect(p.token, null), /Xbox/); }
  assert.equal((await s.picked('local:1', 'local:1', w.at('Jogo/Packages'))).problem, undefined, 'uma pasta Packages de jogo comum continua valendo');
  w.put('deck/0/c', 'da nuvem'); await deck.connect('k', 'Castelo Azul', w.at('deck'), null); const id = (await deck.links()).k.id, dir = w.at('L/Packages/E.C_8wekyb3d8bbwe/SystemAppData/wgs');
  w.put('sync/estado.json', JSON.stringify({ provedor: 'g', jogos: [{ id, pasta: dir, nomeConhecido: 'Castelo Azul', ultimaSyncUtc: '2026-12-01T00:00:00Z' }] })); seen.here = false; s.foreign = undefined;
  assert.deepEqual(await s.adopt(), { linked: 0, review: 0, left: ['Castelo Azul'] }); assert.deepEqual(await s.sync.links(), {}); assert.deepEqual(fs.readdirSync(dir), ['0']);
});
test('juntar: nada é escolhido pelo launcher, e o código da Steam separa jogos de mesmo nome', async t => {
  const w = place(t), code = async (n, steam) => { const p = pc(w, n); w.put(n + '/1.sav', n); await p.connect('steam:' + steam, 'Do Sync', w.at(n), null); await p.tag('steam:' + steam, steam); return (await p.links())['steam:' + steam].id; };
  const same = await code('Sala', 20), other = await code('Quarto', 21), old = pc(w, 'Velho'); w.put('velho/1.sav', 'v'); await old.connect('x', 'Do Sync', w.at('velho'), null); const plainId = (await old.links()).x.id;
  const note = fs.readdirSync(w.at('drive'), { recursive: true }).map(String).find(f => f.includes(same) && /locais.*\.json$/.test(f)); assert.equal(JSON.parse(w.read('drive/' + note)).steamId, 20);
  const { s } = service(t, w); await s.enter(); w.put('daqui/1.sav', 'daqui');
  const o = await s.options('steam:20', 'steam:20');
  assert.deepEqual(o.games.map(g => [g.id, g.match]), [[same, 'code'], [plainId, 'name'], [other, 'other']]); assert.equal(o.name, 'Do Sync 2', 'separado não repete o nome'); assert.equal(o.mirror, false);
  const p = await s.picked('steam:20', 'steam:20', w.at('daqui')), r = await s.connect(p.token, same);
  assert.equal(r.status, 'conflict'); assert.equal(w.read('daqui/1.sav'), 'daqui'); assert.deepEqual([r.local.files, r.cloud.device], [1, 'Sala']);
  await s.run('steam:20', 'local'); const list = await s.versions('steam:20'); assert.deepEqual([list.length, list[1].forever], [2, true], 'o que perdeu fica guardado');
  // Quem ligou antes desta versão ganha o código na próxima vez que joga, uma vez só.
  const { s: before } = service(t, { at: (...x) => w.at('antes', ...x), put: (f, b) => w.put('antes/' + f, b) }, { fixture: w.at('drive') }); await before.enter(); w.put('antes/save/1.sav', 'x');
  await before.sync.connect('steam:20', 'Antigo', w.at('antes/save'), null); assert.equal((await before.sync.links())['steam:20'].steam, undefined);
  const twin = await before.picked('local:1', 'local:1', (w.put('antes/outro/1', 'x'), w.at('antes/outro'))), taken = pc(w, 'Gemeo'); w.put('gemeo/1', 'g'); await taken.connect('g', 'Castelo Azul', w.at('gemeo'), null);
  before.sync.forget(); await before.connect(twin.token, null); assert.equal((await before.sync.links())['local:1'].name, 'Castelo Azul 2');
  await before.after('steam:20'); const link = (await before.sync.links())['steam:20']; assert.equal(link.steam, 20); assert.deepEqual([...await before.sync.codes(link.id)], [20]);
});
test('GameModeSync: só promete com prova', async t => {
  const w = place(t), { s, seen } = service(t, w), deck = pc(w, 'Deck'); await s.enter();
  const ask = async () => { s.proof = undefined; s.foreign = undefined; return (await s.options('local:1', 'local:1')).sync; }, jogos = list => w.put('sync/estado.json', JSON.stringify({ provedor: 'google', senha: 'SEGREDO', jogos: list }));
  s.database = new SaveDatabase(w.at('nada.json'), null);
  seen.here = false; assert.deepEqual(await ask(), { state: 'missing', devices: [] });
  const device = (id, programa, when) => w.put(`drive/GameModeSync/aparelhos/${id}.json`, JSON.stringify({ id, nome: id, programa, vistoUtc: when ?? new Date().toISOString() }));
  device('pc-launcher', 'GameModeLauncher'); device('antigo', 'GameModeSync', '2020-01-01T00:00:00Z'); assert.equal((await ask()).state, 'missing', 'outro launcher ou aparelho parado não conta');
  device('Steam Deck', 'GameModeSync'); assert.deepEqual(await ask(), { state: 'away', devices: ['Steam Deck'] });
  seen.here = true; jogos([]); assert.equal((await ask()).state, 'unsure');
  jogos([{ id: 'deoutraconta', pasta: w.at('deles'), nomeConhecido: 'X', ultimaSyncUtc: '2026-12-01T00:00:00Z' }]); assert.equal((await ask()).state, 'other');
  w.put('dele/1', 'x'); await deck.connect('k', 'Dele', w.at('dele'), null); const id = (await deck.links()).k.id;
  jogos([{ id, pasta: w.at('deles'), nomeConhecido: 'Dele', ultimaSyncUtc: '2026-12-01T00:00:00Z' }]);
  const r = await ask(); assert.equal(r.state, 'linked'); assert.ok(!JSON.stringify(r).includes('SEGREDO'));
  // O jogo que ele já cuida em outra pasta não pode ser ligado a uma segunda.
  w.put('daqui/1', 'y'); const o = await s.options('local:1', 'local:1'), p = await s.picked('local:1', 'local:1', w.at('daqui')); assert.ok(!o.games.some(g => g.id === id)); await assert.rejects(s.connect(p.token, id), /outra pasta/);
  await s.leave(); assert.equal((await s.view('local:1')).sync, undefined, 'fora da conta não afirma nada');
});

// ---------- nada é enviado com uma dúvida pendente ----------
const FOUR = ['1', '2', '3', '4'], four = (w, text) => FOUR.forEach(f => w.put('a/' + f, text)), read4 = w => FOUR.map(f => w.read('a/' + f)).join(), count = async s => (await s.versions('j')).length;
/** Duas versões na nuvem e a volta para a primeira parada no segundo arquivo. */
async function halfway(t) {
  const w = place(t), a = pc(w, 'A'); four(w, 'velho'); await a.connect('j', 'J', w.at('a'), null); four(w, 'novo'); await a.sync('j', null); await crash(() => a.restore('j', 1), 2);
  assert.equal(read4(w), 'velho,velho,novo,novo'); return w;
}
const never = (w, ...broken) => { const real = new FolderStore(w.at('drive')); return () => new Proxy(real, { get: (o, k) => broken.includes(k) ? async () => { throw new CloudOffline(); } : typeof o[k] === 'function' ? o[k].bind(o) : o[k] }); };
/** Falha as gravações de saves.json a partir da de número `nth`. */
async function fullDisk(nth, work) {
  const fp = require('node:fs/promises'), real = fp.writeFile; let n = 0; fp.writeFile = async (f, ...x) => { if (/saves\.json/.test(String(f)) && ++n >= nth) throw Object.assign(new Error('x'), { code: 'ENOSPC' }); return real(f, ...x); };
  try { return await work(); } finally { fp.writeFile = real; }
}
const eight = (a, state = 'synchronized') => a.put('steam/userdata/8/config/localconfig.vdf', `"UserLocalConfigStore"{"Software"{"Valve"{"Steam"{"apps"{"10"{"cloud"{"last_sync_state" "${state}"}}}}}}}`);
test('dúvida pendente: a escolha que não termina não libera o envio', async t => {
  // Jogo aberto: a troca ainda pode ser desfeita, então nenhuma escolha vale.
  for (const c of ['cloud', 'local']) {
    const w = await halfway(t), busy = pc(w, 'A', { running: async () => 'o jogo' }); assert.match((await busy.sync('j', c)).detail, /parou no meio. Feche o jogo/); assert.equal(read4(w), 'velho,velho,novo,novo');
    const later = pc(w, 'A'); assert.equal((await later.sync('j', null, { auto: true })).status, 'synced'); assert.equal(read4(w), 'novo,novo,novo,novo'); assert.equal(await count(later), 2);
  }
  // O save mudou depois da queda: a escolha para no jogo aberto, na internet ou na falta de vaga, e a pergunta continua.
  const stops = [['cloud', w => ({ running: async () => 'o jogo' })], ['local', w => ({ running: async () => 'o jogo' })], ['cloud', w => ({ store: never(w, 'download') })], ['local', w => ({ store: never(w, 'upload', 'write') })]];
  for (const [c, how] of stops) {
    const w = await halfway(t); w.put('a/1', 'joguei'); assert.notEqual((await pc(w, 'A', how(w)).sync('j', c)).status, 'synced');
    const later = pc(w, 'A'); for (let i = 0; i < 2; i++) { const r = await later.sync('j', null, { auto: true }); assert.equal(r.status, 'conflict'); assert.match(r.detail, /parou no meio/); }
    assert.equal(await count(later), 2); assert.equal(read4(w), 'joguei,velho,novo,novo');
    assert.equal((await later.sync('j', 'cloud')).status, 'synced'); assert.equal(read4(w), 'novo,novo,novo,novo'); assert.equal((await later.links()).j.doubt, undefined);
  }
  { const w = await halfway(t), file = fs.readdirSync(w.at('drive'), { recursive: true }).map(String).find(f => f.endsWith('jogo.json')), g = JSON.parse(w.read('drive/' + file)); w.put('a/1', 'joguei');
    g.anteriores = Array.from({ length: 20 }, (_, i) => ({ ...g.anteriores[0], paraSempre: true, arquivos: [{ ...g.anteriores[0].arquivos[0], sha256: sha('x' + i) }] })); w.put('drive/' + file, JSON.stringify(g));
    const p = pc(w, 'A'); assert.equal((await p.sync('j', 'local')).full, true); const r = await p.sync('j', null, { auto: true }); assert.equal(r.status, 'conflict'); assert.match(r.detail, /parou no meio/); }
  { // A escolha "nuvem" cai no meio também: volta o que havia, e a pergunta continua.
    const w = await halfway(t); w.put('a/1', 'joguei'); await crash(() => pc(w, 'A').sync('j', 'cloud'), 1); const p = pc(w, 'A');
    assert.equal((await p.sync('j', null, { auto: true })).status, 'conflict'); assert.equal(read4(w), 'joguei,velho,novo,novo'); assert.equal(await count(p), 2); }
});
test('dúvida pendente: arquivo a mais, a menos ou diferente depois da queda pergunta', async t => {
  for (const spoil of [w => w.put('a/5', 'progresso'), w => w.put('a/fora', 'mexido'), w => fs.unlinkSync(w.at('a/fora'))]) {
    const w = place(t), a = pc(w, 'A'); w.put('a/fora', 'x'); four(w, 'velho'); await a.connect('j', 'J', w.at('a'), null); four(w, 'novo'); await a.sync('j', null); await crash(() => a.restore('j', 1), 2); spoil(w);
    const p = pc(w, 'A'), r = await p.sync('j', null, { auto: true }); assert.equal(r.status, 'conflict'); assert.match(r.detail, /parou no meio/); assert.equal(read4(w), 'velho,velho,novo,novo', 'não mexe'); assert.equal(await count(p), 2);
  }
});
test('dúvida pendente: a cópia é conferida inteira antes de voltar o primeiro arquivo', async t => {
  const w = await halfway(t), root = w.at('pc-A/copias/j'), dir = fs.readdirSync(root).find(n => /antes-de-voltar$/.test(n)); fs.writeFileSync(path.join(root, dir, '2'), 'estragada');
  const p = pc(w, 'A'); assert.match(await p.mend('j'), /parou no meio/); assert.equal(read4(w), 'velho,velho,novo,novo'); assert.equal((await p.sync('j', null, { auto: true })).status, 'conflict'); assert.equal(await count(p), 2);
});
test('dúvida pendente: erro no meio da troca sem conseguir voltar os arquivos', async t => {
  const w = place(t), a = pc(w, 'A'), fp = require('node:fs/promises'), real = fp.rename; four(w, 'velho'); await a.connect('j', 'J', w.at('a'), null); four(w, 'novo'); await a.sync('j', null);
  let n = 0; fp.rename = async (x, y) => { if (String(x).endsWith('.gms-tmp') && ++n > 2) throw Object.assign(new Error('preso'), { code: 'EBUSY' }); return real(x, y); };
  try {
    await assert.rejects(a.restore('j', 1), /Windows não deixou/); assert.equal(read4(w), 'velho,velho,novo,novo');
    for (const go of [() => a.sync('j', null, { auto: true }), () => a.sync('j', null), () => a.sync('j', 'local'), () => a.sync('j', 'cloud'), () => a.check('j')]) { const r = await go(); assert.equal(r.status, 'conflict'); assert.match(r.detail, /ainda não consegui voltar/); }
    await assert.rejects(a.disconnect('j'), /parou no meio/); await assert.rejects(a.swap('j', 'Outro', null), /parou no meio/); await assert.rejects(a.restore('j', 1), /parou no meio/); assert.equal(await count(a), 2);
  } finally { fp.rename = real; }
  assert.equal((await a.sync('j', null, { auto: true })).status, 'synced'); assert.equal(read4(w), 'novo,novo,novo,novo'); assert.equal(await count(a), 2);
});
test('dúvida pendente: voltar versão que não chega à nuvem não vai sozinha', async t => {
  const w = place(t), a = pc(w, 'A', { store: never(w, 'upload', 'write') }), b = pc(w, 'A'); four(w, 'velho'); await b.connect('j', 'J', w.at('a'), null); four(w, 'novo'); await b.sync('j', null);
  await assert.rejects(a.restore('j', 1), /Sem internet/); assert.equal(read4(w), 'velho,velho,velho,velho'); w.put('a/1', 'joguei'); const p = pc(w, 'A'), r = await p.sync('j', null, { auto: true });
  assert.equal(r.status, 'conflict'); assert.match(r.detail, /volta para a versão 1 não terminou/); assert.equal(await count(p), 2); assert.equal((await p.sync('j', 'local')).status, 'synced'); w.put('a/1', 'mais'); assert.equal((await p.sync('j', null, { auto: true })).status, 'synced');
  // Se nada chegou a mudar aqui, não sobra pergunta.
  w.put('a/1', 'ainda não enviado'); await assert.rejects(pc(w, 'A', { store: never(w, 'download') }).restore('j', 1), /Sem internet/); assert.equal((await pc(w, 'A').links()).j.doubt, undefined);
});
test('gravações: a fila continua depois de uma falha, e disco cheio não deixa troca sem marca', async t => {
  { const w = place(t), a = pc(w, 'A'); w.put('a/1', 'x'); await a.connect('j', 'J', w.at('a'), null); await assert.rejects(fullDisk(1, () => a.mirror('j', true)), { code: 'ENOSPC' }); assert.equal((await a.links()).j.mirror, undefined); await a.mirror('j', true); assert.equal((await a.links()).j.mirror, true); }
  for (const nth of [1, 2, 3, 4]) {
    const w = place(t), a = pc(w, 'A'); four(w, 'velho'); await a.connect('j', 'J', w.at('a'), null); four(w, 'novo'); await a.sync('j', null);
    await assert.rejects(fullDisk(nth, () => a.restore('j', 1)), /sem espaço/); const p = pc(w, 'A'), r = await p.sync('j', null, { auto: true });
    // Só a quarta gravação acontece depois de a nuvem já ter recebido a volta inteira.
    assert.deepEqual([r.status, read4(w), await count(p)], nth === 4 ? ['synced', 'velho,velho,velho,velho', 3] : ['synced', 'novo,novo,novo,novo', 2], 'gravação ' + nth);
  }
});
test('dúvida pendente: a troca parada é desfeita ao abrir o launcher', async t => {
  const w = place(t), { s } = service(t, w); await s.enter(); w.put('v/1', 'velho'); w.put('v/2', 'velho'); const o = await s.picked('local:1', 'local:1', w.at('v')); await s.connect(o.token, null);
  w.put('v/1', 'novo'); w.put('v/2', 'novo'); await s.after('local:1'); await crash(() => s.restore('local:1', 1), 1); const { s: again } = service(t, w, { auto: () => false }); again.start();
  for (let i = 0; i < 100 && (await again.sync.links())['local:1'].trade; i++) await new Promise(r => setTimeout(r, 20)); assert.deepEqual([w.read('v/1'), w.read('v/2')], ['novo', 'novo']);
});
test('contas da Steam: mudar de modo ou de pasta não esquece a conta nem responde a dúvida', async t => {
  const w = place(t); let acc = '7'; const a = await steamPc(t, w, 'A', { steamAccount: () => acc }); a.save('da 7'); await a.connect(); eight(a);
  acc = '8'; a.save('da 8'); await a.s.after('steam:10'); const r = await a.s.run('steam:10', 'mirror-off'); assert.equal(r.status, 'conflict'); assert.match(r.detail, /conta da Steam.*mude o modo de novo/s); assert.equal(await drive(w, a.s), 1); assert.equal((await a.s.sync.links())['steam:10'].mirror, true);
  // De volta à conta 7, com o save dela: o modo muda e a conta continua guardada.
  acc = '7'; a.save('da 7'); assert.equal((await a.s.run('steam:10', 'mirror-off')).status, 'synced'); let link = (await a.s.sync.links())['steam:10']; assert.deepEqual([link.mirror, link.account, link.doubt], [undefined, '7', undefined]);
  acc = '8'; a.save('da 8 de novo'); for (const go of [() => a.s.after('steam:10'), () => a.s.cycle(true), () => a.s.run('steam:10', null), () => a.s.run('steam:10', 'mirror-on'), () => a.s.run('steam:10', 'mirror-off')]) { await go(); assert.equal(await drive(w, a.s), 1); }
  // A conta voltou, mas o que está na pasta foi jogado na outra.
  acc = '7'; for (const go of [() => a.s.after('steam:10'), () => a.s.cycle()]) { await go(); assert.equal(await drive(w, a.s), 1); assert.equal((await a.s.view('steam:10')).slots[0].status, 'conflict'); }
  assert.equal((await a.s.run('steam:10', 'cloud')).status, 'synced'); assert.equal(a.now(), 'da 7'); a.save('da 7, mais'); await a.s.after('steam:10'); assert.equal(await drive(w, a.s), 2);
  // Sem internet, a mudança de modo também não esquece de quem é o save.
  await a.s.run('steam:10', 'mirror-on'); const store = a.s.sync.o.store; a.s.sync.o.store = () => new Proxy({}, { get: () => async () => { throw new CloudOffline(); } }); await a.s.run('steam:10', 'mirror-off'); a.s.sync.o.store = store; link = (await a.s.sync.links())['steam:10']; assert.deepEqual([link.mirror, link.account], [undefined, '7']);
  acc = '8'; await a.s.swap('steam:10', null); assert.equal((await a.s.sync.links())['steam:10'].account, '7', 'trocar a pasta da nuvem também não'); acc = '7';
  // Quem ligou antes desta versão ganha a conta ao sincronizar, sem pergunta.
  const [old] = await oldPair(t, place(t)); await old.s.after('steam:10'); assert.equal((await old.s.sync.links())['steam:10'].account, '7');
});
test('contas da Steam: jogar sem internet com outra conta também pergunta depois, e voltar versão guarda a conta', async t => {
  const w = place(t); let acc = '7'; const a = await steamPc(t, w, 'A', { steamAccount: () => acc }); a.save('da 7'); await a.connect(); a.save('da 7, mais'); await a.s.after('steam:10'); eight(a);
  const store = a.s.sync.o.store; a.s.sync.o.store = () => new Proxy({}, { get: () => async () => { throw new CloudOffline(); } }); acc = '8'; a.save('da 8'); await a.s.playing('steam:10'); a.save('da 8, mais'); await a.s.after('steam:10');
  a.s.sync.o.store = store; acc = '7'; a.state('synchronized'); await a.s.cycle(); assert.equal(await drive(w, a.s), 2); assert.equal((await a.s.view('steam:10')).slots[0].status, 'conflict');
  acc = '8'; eight(a); await a.s.restore('steam:10', 1); assert.equal((await a.s.sync.links())['steam:10'].account, '8'); a.save('da 8 agora'); await a.s.after('steam:10'); assert.equal(await drive(w, a.s), 4);
});
test('ao abrir o jogo: a foto tirada com outra conta não vale como ponto conhecido', async t => {
  const w = place(t); let acc = '7'; const a = await steamPc(t, w, 'A'), b = await steamPc(t, w, 'B', { steamAccount: () => acc }); a.save('um'); await a.connect(); b.save('um'); await b.connect((await b.s.options('steam:10', 'steam:10')).games[0].id); a.save('dois'); await a.s.after('steam:10');
  eight(b); acc = '8'; b.save('dois'); await b.s.playing('steam:10'); assert.equal((await b.s.sync.links())['steam:10'].base.number, 1); acc = '7'; b.state('synchronized'); b.save('três'); await b.s.after('steam:10');
  assert.equal((await b.s.sync.links())['steam:10'].base.number, 1); assert.equal((await b.s.view('steam:10')).slots[0].status, 'conflict'); assert.equal(await drive(w, a.s), 2);
});
test('ao abrir o jogo: a Steam devolve um save antigo, a pessoa joga, e nada vai por cima do bom', async t => {
  for (const mirror of [true, false]) for (const online of [true, false]) {
    const w = place(t), a = await steamPc(t, w, 'A'); a.save('um'); if (mirror) await a.connect(); else await a.s.sync.connect('steam:10', 'J', a.at('Docs/Nuvem'), null); a.save('dez horas'); await a.s.after('steam:10');
    const store = a.s.sync.o.store; if (!online) a.s.sync.o.store = () => new Proxy({}, { get: () => async () => { throw new CloudOffline(); } });
    a.save('um'); await a.s.playing('steam:10').catch(() => {}); a.save('um jogado'); a.s.sync.o.store = store;
    // Reabrir o launcher no meio não esquece.
    const { s: again } = service(t, { at: a.at, put: a.put }, { deviceName: 'A', steamAccount: () => '7', fixture: w.at('drive'), steamWait: 60 }); a.state('synchronized'); await again.enter();
    for (const go of [() => again.after('steam:10'), () => again.cycle(), () => again.run('steam:10', null), () => again.after('steam:10')]) { await go(); assert.equal(await drive(w, again), 2); a.save(a.now() + '+'); }
    const slot = (await again.view('steam:10')).slots[0]; assert.equal(slot.status, 'conflict'); assert.match(slot.detail, /Ao abrir o jogo.*versão 1, que é mais antiga/);
    assert.equal((await again.run('steam:10', 'local')).status, 'synced'); assert.deepEqual((await again.versions('steam:10')).map(v => [v.number, v.forever && v.reason !== 'guardada']), [[3, false], [2, true], [1, false]]);
    a.save('sigo jogando'); await again.after('steam:10'); assert.equal(await drive(w, again), 4, 'depois da escolha, volta a enviar sozinho');
  }
});
test('ao abrir o jogo: versão em branco não conta como antiga, e muitas partidas sem comparar perguntam', async t => {
  const w = place(t), a = await steamPc(t, w, 'A'); a.save('zero'); await a.connect(); a.save('um'); await a.s.after('steam:10'); assert.equal(await drive(w, a.s), 2);
  const file = 'drive/' + fs.readdirSync(w.at('drive'), { recursive: true }).map(String).find(f => f.endsWith('jogo.json')), g = JSON.parse(w.read(file));
  // Uma versão marcada em branco com o mesmo conteúdo de agora não segura nada.
  g.anteriores.unshift({ ...g.atual, numero: 1, emBranco: true, arquivos: [{ ...g.atual.arquivos[0], sha256: sha('dois'), tamanho: 4 }] }); w.put(file, JSON.stringify(g)); a.save('dois'); await a.s.playing('steam:10'); await a.s.after('steam:10'); assert.equal(a.s.sync.result('steam:10').status, 'synced'); assert.equal((await a.s.versions('steam:10'))[0].number, 3);
  // O save sumiu, e o jogo começou outro do zero, sem internet para comparar na hora.
  const live = a.s.sync.o.store; a.s.sync.o.store = () => new Proxy({}, { get: () => async () => { throw new CloudOffline(); } }); fs.unlinkSync(a.at('Docs/Nuvem/1.sav')); await a.s.playing('steam:10'); a.s.sync.o.store = live; a.save('do zero'); await a.s.after('steam:10'); assert.equal(await drive(w, a.s), 4); assert.match(a.s.sync.result('steam:10').detail, /tinha sumido/); assert.equal((await a.s.run('steam:10', 'local')).status, 'synced');
  const store = a.s.sync.o.store; a.s.sync.o.store = () => new Proxy({}, { get: () => async () => { throw new CloudOffline(); } });
  for (let i = 0; i < 21; i++) { a.save('sem internet ' + i); await a.s.playing('steam:10').catch(() => {}); if (i === 19) assert.equal((await a.s.sync.links())['steam:10'].doubt, undefined); } assert.equal((await a.s.sync.links())['steam:10'].photos.length, 20);
  a.s.sync.o.store = store; await a.s.after('steam:10'); assert.equal((await a.s.versions('steam:10'))[0].number, 4); assert.match(a.s.sync.result('steam:10').detail, /muitas partidas/);
});
test('Steam: data no futuro não prende o envio, e a volta pulada não continua "Em dia"', async t => {
  const w = place(t), a = await steamPc(t, w, 'A'), old = () => { const d = new Date(Date.now() - 60_000); for (const f of ['steam/userdata/7/config/localconfig.vdf', 'steam/userdata/7/10/remotecache.vdf']) fs.utimesSync(a.at(f), d, d); }, far = new Date(Date.now() + 30 * 864e5);
  a.save('um'); await a.connect(); a.save('dois'); fs.utimesSync(a.at('Docs/Nuvem/1.sav'), far, far); old(); await a.s.cycle(); assert.equal(await drive(w, a.s), 2);
  // Um arquivo do futuro não esconde outro que acabou de mudar.
  a.put('Docs/Nuvem/2.sav', 'agora'); old(); await a.s.cycle(); assert.equal(await drive(w, a.s), 2); assert.equal((await a.s.view('steam:10')).slots[0].status, 'upload'); a.state('synchronized'); await a.s.cycle(); assert.equal(await drive(w, a.s), 3);
});
test('Steam devolvendo um save antigo: a mesma pergunta não volta, e o que perde fica para sempre uma vez só', async t => {
  const w = place(t), a = await steamPc(t, w, 'A'), second = 'Docs/Nuvem/2.sav'; a.save('p1'); await a.connect(); let asks = 0;
  for (let i = 0; i < 12; i++) { if (i % 2) fs.unlinkSync(a.at(second)); else a.put(second, 'personagem 2'); await a.s.after('steam:10'); if (a.s.sync.result('steam:10').status === 'conflict') { asks++; await a.s.run('steam:10', 'local'); } }
  assert.equal(asks, 2, 'uma por sentido'); const v = await a.s.versions('steam:10'); assert.equal(v[0].number, 13); assert.equal(v.filter(x => x.forever).length, 2);
  // A pessoa desmarcou as guardadas: não pergunta de novo, e o save que sai volta a ficar guardado.
  for (const x of v.filter(y => y.forever)) await a.s.forever('steam:10', x.number, false); a.put(second, 'personagem 2'); await a.s.after('steam:10'); const after = await a.s.versions('steam:10'); assert.deepEqual([after[0].number, after[1].forever], [14, true]); fs.unlinkSync(a.at(second)); await a.s.after('steam:10'); assert.equal((await a.s.versions('steam:10'))[0].number, 15);
  // Outro par continua perguntando.
  a.save('p2'); await a.s.after('steam:10'); a.save('p1'); await a.s.after('steam:10'); assert.equal((await a.s.view('steam:10')).slots[0].status, 'conflict');
});

test('Steam devolvendo um save recusado ou que já saiu da lista: pergunta também', async t => {
  const w = place(t), a = await steamPc(t, w, 'A'), last = async () => (await a.s.versions('steam:10'))[0].number; a.save('um'); await a.connect(); a.save('dois'); await a.s.after('steam:10'); a.save('um'); await a.s.playing('steam:10'); a.save('recusado'); await a.s.after('steam:10');
  assert.equal((await a.s.run('steam:10', 'cloud')).status, 'synced'); assert.equal(a.now(), 'dois');
  a.save('recusado'); await a.s.playing('steam:10'); a.save('recusado, jogado'); await a.s.after('steam:10'); assert.equal(await last(), 2); assert.match(a.s.sync.result('steam:10').detail, /já tinha sido trocado/); await a.s.run('steam:10', 'cloud');
  a.save('recusado'); await a.s.cycle(); assert.equal(await last(), 2); await a.s.run('steam:10', 'cloud');
  let many = 0; for (let i = 0; i < 14; i++) { a.save('mais ' + i); await a.s.playing('steam:10'); await a.s.after('steam:10'); if (a.s.sync.result('steam:10').status !== 'synced') { many++; await a.s.run('steam:10', 'local'); } } assert.ok(many <= 1); assert.equal(await last(), 16); assert.ok(!(await a.s.versions('steam:10')).some(v => v.number === 3));
  a.save('mais 0'); await a.s.playing('steam:10'); a.save('mais 0, jogado'); await a.s.after('steam:10'); assert.equal(await last(), 16, 'a versão 3 já saiu da nuvem, mas este PC lembra dela');
  // Um save que só foi visto ao fechar, sem internet, e nunca chegou à nuvem.
  await a.s.run('steam:10', 'cloud'); const store = a.s.sync.o.store; a.s.sync.o.store = () => new Proxy({}, { get: () => async () => { throw new CloudOffline(); } }); a.save('nunca enviado'); await a.s.after('steam:10'); a.s.sync.o.store = store;
  a.save('mais 13'); await a.s.after('steam:10'); a.save('nunca enviado'); await a.s.playing('steam:10'); a.save('nunca enviado, jogado'); await a.s.after('steam:10'); assert.equal(await last(), 16);
  // Ou que só apareceu numa conferência, enquanto a pergunta estava aberta.
  a.save('visto na volta'); await a.s.cycle(); a.save('mais 13'); await a.s.cycle(); assert.equal(a.s.sync.result('steam:10').status, 'synced'); a.save('visto na volta'); await a.s.playing('steam:10'); a.save('visto na volta, jogado'); await a.s.after('steam:10'); assert.equal(await last(), 16);
});

test('dois PCs enviando no mesmo instante: o que ficou de fora pergunta, sem trocar nem enviar por cima', async t => {
  const w = place(t), a = pc(w, 'A'), b = pc(w, 'B'); w.put('a/1', 'um'); w.put('b/1', 'um'); await a.connect('j', 'J', w.at('a'), null); await b.connect('j', 'J', w.at('b'), (await a.links()).j.id);
  const file = 'drive/' + fs.readdirSync(w.at('drive'), { recursive: true }).map(String).find(f => f.endsWith('jogo.json')), old = w.read(file); w.put('a/1', 'do A'); await a.sync('j', null); const won = w.read(file);
  w.put(file, old); w.put('b/1', 'do B'); await b.sync('j', null); w.put(file, won);
  for (const body of ['do B', 'do B, mais']) { w.put('b/1', body); const r = await b.sync('j', null, { auto: true }); assert.equal(r.status, 'conflict'); assert.match(r.detail, /ao mesmo tempo/); assert.equal(w.read('b/1'), body); assert.equal(await count(b), 2); }
  assert.equal((await a.sync('j', null)).status, 'synced');
});
test('ao abrir o jogo: disco cheio ou troca parada não fazem esquecer que o save era antigo', async t => {
  const w = place(t), a = await steamPc(t, w, 'A'); a.save('um'); await a.connect(); a.save('dois'); await a.s.after('steam:10');
  a.save('um'); await fullDisk(1, () => a.s.playing('steam:10')).catch(() => {}); a.save('um jogado'); await fullDisk(1, () => a.s.after('steam:10')).catch(() => {}); assert.equal(await drive(w, a.s), 2); await a.s.after('steam:10'); assert.equal(await drive(w, a.s), 2); assert.equal((await a.s.view('steam:10')).slots[0].status, 'conflict'); await a.s.run('steam:10', 'cloud');
  await a.s.sync.persist(s => { s.links['steam:10'].trade = { folder: a.at('Docs/Nuvem'), copy: null, before: [], files: [] }; }); a.save('um'); await a.s.sync.photo('steam:10', '7'); a.save('um jogado de novo'); await a.s.after('steam:10'); assert.equal(await drive(w, a.s), 2);
});

/** Partidas num PC em que o próprio jogo mexe na pasta enquanto está aberto. `open` e `close`: o que ele faz. */
async function matches(t, { mirror, open, close, n = 12, every = 2 }) {
  const w = place(t), p = { busy: false }, a = await steamPc(t, w, 'A', { running: async () => p.busy ? 'o jogo' : null }), asks = []; a.save('s0'); close(a, true); if (mirror) await a.connect(); else await a.s.sync.connect('steam:10', 'J', a.at('Docs/Nuvem'), null);
  const play = async (i, from, wait) => {
    await a.s.before('steam:10').catch(e => asks.push('antes de abrir: ' + e.message)); if (from) a.save(from); p.busy = true; if (i % 3) open(a); await a.s.playing('steam:10'); if (!(i % 3)) { open(a); await a.s.sync.check('steam:10'); }
    if (from || i % every === 0) a.save('s' + i); p.busy = false; if (!wait) close(a); await a.s.after('steam:10'); if (wait) { close(a); await a.s.after('steam:10'); } const r = a.s.sync.result('steam:10'); if (r.status !== 'synced') asks.push(r.detail); return r;
  };
  for (let i = 1; i <= n; i++) await play(i); return { w, a, asks, play, p };
}
const LOCK = { open: a => a.put('Docs/Nuvem/lock.tmp', 'aberto'), close: a => fs.rmSync(a.at('Docs/Nuvem/lock.tmp'), { force: true }) }, CONFIG = { open: a => a.put('Docs/Nuvem/cfg', 'aberto=1'), close: a => a.put('Docs/Nuvem/cfg', 'aberto=0') };
test('ao abrir o jogo: arquivo de trava ou configuração que muda e volta não parece save antigo', async t => {
  for (const mirror of [true, false]) for (const [what, act] of Object.entries({ LOCK, CONFIG })) for (const every of [1, 2, 5]) {
    const { asks, w, a } = await matches(t, { mirror, ...act, every }); assert.deepEqual(asks, [], `${what} ${mirror ? 'cópia' : 'normal'} ${every}`); assert.equal(await drive(w, a.s), 1 + Math.min(9, Math.floor(12 / every))); }
  // A trava que só some depois do envio pergunta uma vez, e a resposta vale para as próximas.
  const { asks, play, a } = await matches(t, { mirror: true, ...LOCK, n: 0 }); for (let i = 1; i < 8; i++) if ((await play(i, '', true)).status !== 'synced') await a.s.run('steam:10', 'local'); assert.ok(asks.length <= 1, asks.join());
});
test('ao abrir o jogo: a Steam devolvendo o mesmo save velho pergunta toda vez, mesmo num jogo com trava', async t => {
  for (const mirror of [true, false]) {
    const { a, w, play, asks } = await matches(t, { mirror, ...LOCK, n: 8 }); assert.deepEqual(asks, []); const sent = (await a.s.versions('steam:10'))[0].number;
    // Uma versão antiga por cima da atual, três vezes; a pessoa fica com a da nuvem.
    for (let i = 20; i < 23; i++) { const r = await play(i, 's2'); assert.equal(r.status, 'conflict', 'volta ' + i); assert.match(r.detail, /Ao abrir o jogo/); assert.equal((await a.s.versions('steam:10'))[0].number, sent); await a.s.run('steam:10', 'cloud'); assert.equal(a.now(), 's8'); }
  }
  // Um save que este PC nunca tinha visto: na primeira vez pode ser novo. Recusado pela pessoa, é velho em todas as outras, mesmo que a pasta saia sempre do mesmo ponto.
  for (const mirror of [true, false]) {
    const w = place(t), a = await steamPc(t, w, 'A'); a.save('bom'); if (mirror) await a.connect(); else await a.s.sync.connect('steam:10', 'J', a.at('Docs/Nuvem'), null); a.save('bom, dois'); await a.s.after('steam:10');
    const store = a.s.sync.o.store, off = () => new Proxy({}, { get: () => async () => { throw new CloudOffline(); } }); a.s.sync.o.store = off; a.save('estranho'); await a.s.playing('steam:10'); await a.s.after('steam:10'); a.s.sync.o.store = store; await a.s.run('steam:10', 'cloud'); assert.equal(a.now(), 'bom, dois');
    for (let i = 0; i < 3; i++) { a.save('estranho'); await a.s.playing('steam:10'); a.save('estranho, jogado ' + i); await a.s.after('steam:10'); assert.equal(a.s.sync.result('steam:10').status, 'conflict', 'volta ' + i); assert.equal(await drive(w, a.s), 2); await a.s.run('steam:10', 'cloud'); assert.equal(a.now(), 'bom, dois'); }
  }
  { // O save de antes voltou bem depois de fechar: não foi o jogo que desfez, então o outro continua suspeito.
    const w = place(t), a = await steamPc(t, w, 'A'); a.save('bom'); await a.connect(); const store = a.s.sync.o.store; a.s.sync.o.store = () => new Proxy({}, { get: () => async () => { throw new CloudOffline(); } }); a.save('estranho'); await a.s.playing('steam:10'); await a.s.after('steam:10'); a.s.sync.o.store = store;
    const now = Date.now; Date.now = () => now() + 10 * 60_000; try { a.save('bom'); await a.s.sync.check('steam:10'); } finally { Date.now = now; } a.save('estranho'); await a.s.playing('steam:10'); a.save('estranho, jogado'); await a.s.after('steam:10'); assert.equal(a.s.sync.result('steam:10').status, 'conflict'); assert.equal(await drive(w, a.s), 1); }
});
test('envio: o save que muda entre a primeira conferência e o envio é pesado de novo', async t => {
  const cases = { velho: [a => a.save('um'), /voltado a ser igual/], branco: [a => a.put('Docs/Nuvem/1.sav', Buffer.alloc(20)), /branco/], sumiu: [a => fs.unlinkSync(a.at('Docs/Nuvem/1.sav')), /vazia/] };
  for (const [name, [spoil, says]] of Object.entries(cases)) {
    let armed = 0; const w = place(t), a = await steamPc(t, w, 'A', { running: async () => { if (armed && !--armed) spoil(a); return null; } }); a.save('um'); await a.connect(); a.save('dois'); await a.s.after('steam:10'); a.save('três');
    // A segunda pergunta "o jogo está aberto?" vem logo antes de enviar, depois da primeira pesagem.
    armed = 2; await a.s.sync.sync('steam:10', null, { auto: true }); assert.equal(armed, 0); assert.equal(await drive(w, a.s), 2, name); const r = a.s.sync.result('steam:10'); assert.ok(['conflict', 'empty'].includes(r.status), name); assert.match(r.detail, says);
  }
});
test('ao abrir o jogo: save que sumiu pergunta mesmo se o jogo já criou outro arquivo, e troca de nome do save não', async t => {
  const { a, w, asks, p } = await matches(t, { mirror: true, ...LOCK, n: 2 }); assert.deepEqual(asks, []); const n = await drive(w, a.s);
  // O jogo grava cada save com outro nome.
  fs.renameSync(a.at('Docs/Nuvem/1.sav'), a.at('Docs/Nuvem/novo.sav')); await a.s.after('steam:10'); LOCK.open(a); await a.s.playing('steam:10'); LOCK.close(a); await a.s.after('steam:10'); assert.equal(a.s.sync.result('steam:10').status, 'synced'); assert.equal(await drive(w, a.s), n + 1);
  fs.unlinkSync(a.at('Docs/Nuvem/novo.sav')); LOCK.open(a); p.busy = true; await a.s.playing('steam:10'); p.busy = false; a.save('do zero'); LOCK.close(a); await a.s.after('steam:10'); assert.equal(a.s.sync.result('steam:10').status, 'conflict'); assert.match(a.s.sync.result('steam:10').detail, /tinha sumido/); assert.equal(await drive(w, a.s), n + 1);
});
test('ao abrir o jogo: a foto é tirada mesmo com uma troca parada', async t => {
  const w = place(t), a = await steamPc(t, w, 'A'); a.save('um'); await a.connect(); await a.s.sync.persist(s => { s.links['steam:10'].trade = { folder: a.at('Docs/Nuvem'), copy: null, before: [], files: [] }; });
  a.save('dois'); await a.s.sync.photo('steam:10', '7'); const l = (await a.s.sync.links())['steam:10']; assert.equal(l.photos?.length, 1); assert.equal(l.past.length, 1);
});
test('dúvida pendente: aparece sem internet, antes da primeira conferência e com a sincronização automática desligada', async t => {
  const w = place(t); let acc = '7'; const a = await steamPc(t, w, 'A', { steamAccount: () => acc }); a.save('um'); await a.connect(); await a.s.run('steam:10', 'mirror-off').catch(() => {}); a.save('dois'); await a.s.after('steam:10'); eight(a);
  const look = async s => { const slot = (await s.view('steam:10')).slots[0], e = (await s.overview()).entries[0]; return [slot.status, e.status, (await s.badges())['steam:10'], slot.detail === e.detail && slot.detail]; };
  assert.deepEqual((await look(a.s)).slice(0, 2), ['synced', 'synced']);
  a.s.sync.o.store = () => new Proxy({}, { get: () => async () => { throw new CloudOffline(); } }); acc = '8'; a.save('da outra conta'); a.s.o.auto = () => false; await a.s.after('steam:10');
  let [slot, entry, badge, text] = await look(a.s); assert.deepEqual([slot, entry, badge], ['conflict', 'conflict', 'alert']); assert.match(text, /conta da Steam em uso não é a mesma/);
  const again = service(t, { at: a.at, put: a.put }, { deviceName: 'A', steamAccount: () => acc, fixture: w.at('drive'), auto: () => false, idle: () => false }).s; await again.enter(); await again.refreshSteam();
  [slot, entry, badge, text] = await look(again); assert.deepEqual([slot, entry, badge], ['conflict', 'conflict', 'alert'], 'launcher reaberto');
  // A conta voltou: a dúvida continua, mas o texto não fala mais da conta "em uso".
  acc = '7'; [slot, , , text] = await look(again); assert.equal(slot, 'conflict'); assert.match(text, /foi usado com outra conta/); assert.doesNotMatch(text, /em uso/);
  assert.equal((await again.run('steam:10', 'cloud')).status, 'synced'); assert.deepEqual((await look(again)).slice(0, 2), ['synced', 'synced']);
});
test('dúvida pendente: duas juntas aparecem no mesmo texto, sem frase que já não vale', async t => {
  const w = place(t); let acc = '7'; const a = await steamPc(t, w, 'A', { steamAccount: () => acc }), all = tag => { for (let i = 0; i < 6; i++) a.put(`Docs/Nuvem/${i}.sav`, tag + i); }; all('um'); await a.connect(); all('dois'); await a.s.after('steam:10'); eight(a);
  // Outra conta e, junto, um save que encolheu.
  acc = '8'; for (let i = 2; i < 6; i++) fs.unlinkSync(a.at(`Docs/Nuvem/${i}.sav`)); await a.s.after('steam:10'); let r = a.s.sync.result('steam:10'); assert.equal(r.status, 'conflict'); assert.match(r.detail, /conta da Steam em uso.*Sumiram muitos arquivos do save \(de 6 para 2\)/); assert.equal(r.detail.match(/Nada foi enviado/g).length, 1);
  // Voltou a conta e o save cresceu: as duas continuam, contadas como foram.
  acc = '7'; all('três'); a.put('Docs/Nuvem/6.sav', 'mais'); await a.s.after('steam:10'); r = a.s.sync.result('steam:10'); assert.match(r.detail, /outra conta.*tinha encolhido/); assert.doesNotMatch(r.detail, /em uso|de 6 para 2/); assert.equal(await drive(w, a.s), 2);
  assert.equal((await a.s.view('steam:10')).slots[0].detail, r.detail); assert.equal((await a.s.run('steam:10', 'local')).status, 'synced'); assert.equal((await a.s.sync.links())['steam:10'].doubt, undefined);
  // Igual à nuvem com a outra conta: nada a perguntar agora, mas a próxima mudança pergunta.
  acc = '8'; await a.s.after('steam:10'); assert.equal((await a.s.view('steam:10')).slots[0].status, 'synced'); acc = '7'; all('quatro'); await a.s.cycle(); assert.equal((await a.s.view('steam:10')).slots[0].status, 'conflict'); assert.equal(await drive(w, a.s), 3);
});
test('nomes que o launcher ignora: vindos de outro aparelho não viram conflito', async t => {
  const w = place(t), a = pc(w, 'A'), b = pc(w, 'B'); w.put('a/1', 'um'); w.put('a/2', 'x'); fs.mkdirSync(w.at('b')); await a.connect('j', 'J', w.at('a'), null); await b.connect('j', 'J', w.at('b'), (await a.links()).j.id);
  const file = 'drive/' + fs.readdirSync(w.at('drive'), { recursive: true }).map(String).find(f => f.endsWith('jogo.json')), add = () => { const g = JSON.parse(w.read(file)); g.atual.arquivos.push({ ...g.atual.arquivos[0], caminho: 'sub/Desktop.ini' }); w.put(file, JSON.stringify(g)); };
  add(); for (const s of [a, b]) { assert.equal((await s.sync('j', null)).status, 'synced'); assert.equal((await s.check('j')).status, 'synced'); }
  // Quem traz não grava o arquivo ignorado, e uma escolha pela nuvem resolve.
  w.put('a/1', 'dois'); await a.sync('j', null); add(); w.put('b/1', 'outro'); assert.equal((await b.sync('j', null)).status, 'conflict'); assert.equal((await b.sync('j', 'cloud')).status, 'synced'); assert.equal((await b.sync('j', null)).status, 'synced'); assert.equal(w.read('b/1'), 'dois'); assert.ok(!w.has('b/sub/Desktop.ini'));
  // O registro do outro aparelho continua inteiro na versão anterior.
  w.put('b/1', 'três'); await b.sync('j', null); assert.ok(JSON.parse(w.read(file)).anteriores[0].arquivos.some(f => f.caminho === 'sub/Desktop.ini'));
});

/** O jogo segura o arquivo: ninguém consegue abri-lo. */
const holding = async (file, work) => { const fp = require('node:fs/promises'), open = fp.open; fp.open = async (f, ...a) => { if (path.resolve(String(f)) === path.resolve(file)) throw Object.assign(new Error('preso'), { code: 'EBUSY' }); return open(f, ...a); }; try { return await work(); } finally { fp.open = open; } };
/** Partidas de um jogo da Steam, com o que muda antes, ao abrir, ao jogar e logo depois de fechar. */
async function game(t, mirror) {
  const w = place(t), p = { busy: false }, a = await steamPc(t, w, 'A', { running: async () => p.busy ? 'o jogo' : null }), put = (n, b) => a.put('Docs/Nuvem/' + n, b), state = () => a.s.sync.result('steam:10');
  a.save('s0'); put('cfg', '0'); put('jogo.log', 'log 0'); if (mirror) await a.connect(); else await a.s.sync.connect('steam:10', 'J', a.at('Docs/Nuvem'), null); await a.s.after('steam:10');
  const net = on => { a.s.sync.o.store = on ? live : () => new Proxy({}, { get: () => async () => { throw new CloudOffline(); } }); }, live = a.s.sync.o.store;
  const play = async ({ pre, open, stuck, end, late } = {}) => {
    await a.s.before('steam:10').catch(() => {}); pre?.(); open?.(); p.busy = true; const go = () => a.s.playing('steam:10'); await (stuck ? holding(a.at('Docs/Nuvem/' + stuck), go) : go()); end?.(); p.busy = false; await a.s.after('steam:10');
    if (late) { late(); await a.s.cycle(); } return state().status; };
  return { a, w, put, play, net, state, count: async () => (await a.s.versions('steam:10'))[0].number, list: () => a.s.versions('steam:10'), link: async () => (await a.s.sync.links())['steam:10'] };
}
test('ao abrir o jogo: um arquivo do save que voltou no tempo pergunta, mesmo com um log novo a cada abertura', async t => {
  for (const mirror of [true, false]) for (const online of [true, false]) {
    const g = await game(t, mirror), log = i => () => g.put('jogo.log', 'aberto em ' + i);
    for (const i of [1, 2, 3, 4]) assert.equal(await g.play({ open: log(i), end: () => g.a.save('s' + i) }), 'synced', 'sem pergunta falsa');
    // Duas vezes seguidas o mesmo save velho: a resposta da primeira não cala a segunda.
    for (const i of [5, 6]) {
      const n = await g.count(); g.net(online); await g.play({ pre: () => g.a.save('s1'), open: log(i), end: () => g.a.save('jogado do velho ' + i) }); g.net(true); await g.a.s.cycle();
      assert.equal(g.state().status, 'conflict'); assert.match(g.state().detail, /versão mais antiga|já tinha sido trocado/); assert.equal(await g.count(), n, 'nada foi por cima'); await g.a.s.run('steam:10', 'local'); assert.equal(await g.play({ open: log(i + 10), end: () => g.a.save('depois ' + i) }), 'synced'); }
    // Com o jogo fechado também: só o arquivo do save volta, o log continua novo.
    const n = await g.count(); g.a.save('s2'); await g.a.s.cycle(); assert.equal(g.state().status, 'conflict'); assert.equal(await g.count(), n);
  }
});
test('ao abrir o jogo: configuração que alterna ou volta sempre ao mesmo valor pergunta no máximo uma vez por valor', async t => {
  for (const mirror of [true, false]) for (const value of [i => i % 2, i => i % 3, () => 0]) {
    const g = await game(t, mirror); let asks = 0;
    for (let i = 1; i < 16; i++) if (await g.play({ open: () => g.put('cfg', String(value(i))), end: () => { g.a.save('s' + i); if (value(1) === value(2)) g.put('cfg', 'fechado ' + i); } }) !== 'synced') { asks++; assert.equal(await g.a.s.run('steam:10', 'local').then(r => r.status), 'synced'); }
    assert.ok(asks <= new Set([1, 2, 3].map(value)).size, asks + ' perguntas'); assert.ok(await g.count() > 14);
  }
});
test('ao abrir o jogo: arquivo preso não esconde a devolução, e o que fica sempre preso não pergunta toda vez', async t => {
  for (const mirror of [true, false]) {
    for (const stuck of ['jogo.log', '1.sav']) {
      const g = await game(t, mirror); for (const i of [1, 2, 3]) assert.equal(await g.play({ stuck, end: () => g.a.save('s' + i) }), 'synced', 'preso sem mudar usa a última leitura');
      const n = await g.count(); await g.play({ pre: () => g.a.save('s1'), stuck, end: () => g.a.save('jogado do velho') }); assert.equal(g.state().status, 'conflict', stuck); assert.equal(await g.count(), n);
      if (stuck === '1.sav') { assert.match(g.state().detail, /prendeu um arquivo/); await g.a.s.run('steam:10', 'local'); assert.equal(await g.play({ stuck, end: () => g.a.save('normal') }), 'synced'); await g.play({ pre: () => g.a.save('s2'), stuck, end: () => g.a.save('do velho outra vez') }); assert.equal(g.state().status, 'conflict', 'a segunda também pergunta'); }
    }
    const g = await game(t, mirror); let asks = 0;
    for (let i = 1; i < 10; i++) if (await g.play({ open: () => g.put('jogo.log', 'aberto agora em ' + i + 'x'.repeat(i)), stuck: 'jogo.log', end: () => g.a.save('s' + i) }) !== 'synced') { asks++; await g.a.s.run('steam:10', 'local'); }
    assert.ok(asks <= 1, asks + ' perguntas');
  }
});
test('ao abrir o jogo: a Steam corrigindo o save logo depois de fechar não ensina que o velho é do jogo', async t => {
  for (const mirror of [true, false]) { const g = await game(t, mirror); for (const i of [1, 2, 3]) await g.play({ end: () => g.a.save('s' + i) });
    await g.play({ pre: () => g.a.save('s1') }); g.a.save('s3'); assert.equal(await g.play(), 'synced'); assert.deepEqual((await g.link()).own ?? [], []);
    const n = await g.count(); await g.play({ pre: () => g.a.save('s1'), end: () => g.a.save('jogado do velho') }); assert.equal(g.state().status, 'conflict'); assert.equal(await g.count(), n); }
});
test('ao abrir o jogo: abrir e fechar sem internet, com um arquivo de trava, não pergunta quando ela volta', async t => {
  for (const mirror of [true, false]) { const g = await game(t, mirror); await g.play({ end: () => g.a.save('s1') }); g.net(false); await g.play({ end: () => g.a.save('sem internet') });
    await g.play({ open: () => g.put('jogo.lock', 'aberto'), end: () => fs.rmSync(g.a.at('Docs/Nuvem/jogo.lock')) }); g.net(true); await g.a.s.cycle(); assert.equal(g.state().status, 'synced', g.state().detail); }
});
test('ao abrir o jogo: save que sumiu pergunta mesmo se sobrou um log, e arquivo que o jogo apaga ao abrir não', async t => {
  for (const mirror of [true, false]) { const g = await game(t, mirror), rm = n => fs.rmSync(g.a.at('Docs/Nuvem/' + n), { force: true });
    for (let i = 1; i < 8; i++) assert.equal(await g.play({ open: () => { g.put('jogo.log', 'aberto em ' + i); rm('sessao.tmp'); }, end: () => { g.a.save('s' + i); g.put('sessao.tmp', 'fim ' + i); } }), 'synced');
    const n = await g.count(); await g.play({ pre: () => rm('1.sav'), open: () => { g.put('jogo.log', 'aberto em 9'); rm('sessao.tmp'); }, end: () => g.a.save('do zero') }); assert.equal(g.state().status, 'conflict'); assert.match(g.state().detail, /tinha sumido/); assert.equal(await g.count(), n); }
});
test('leitura da pasta: um arquivo temporário que some no meio não é a pasta que sumiu', async t => {
  const { look } = load(['cloudFiles.ts']), fp = require('node:fs/promises'), w = place(t), stat = fp.stat; w.put('x/1.sav', 'save'); w.put('x/cfg.tmp', 'meio'); let left = 2;
  fp.stat = async (f, ...a) => { if (String(f).endsWith('cfg.tmp') && left-- > 0) throw Object.assign(new Error('sumiu'), { code: 'ENOENT' }); return stat(f, ...a); };
  try {
    let r = await look(w.at('x')); assert.equal(r.error, undefined); assert.equal(r.files.length, 2);
    left = 99; r = await look(w.at('x')); assert.ok(r.error && !r.missing); left = 99; r = await look(w.at('x'), true, true); assert.deepEqual(r.files.map(f => f.caminho), ['1.sav'], 'com o jogo abrindo, os outros valem');
  } finally { fp.stat = stat; }
  assert.equal((await look(w.at('nada'))).missing, true, 'a pasta que sumiu de verdade continua ausente');
});
test('rede de segurança: mudança sem explicação guarda a versão que sai, avisa e não gasta as vagas', async t => {
  for (const mirror of [true, false]) { const g = await game(t, mirror), stars = async () => (await g.list()).filter(v => v.forever).map(v => v.number);
    for (let i = 1; i < 14; i++) await g.play({ open: () => g.put('jogo.log', 'aberto em ' + i), end: () => g.a.save('s' + i) });
    // Um log que muda em toda abertura só chama atenção na primeira.
    assert.ok((await stars()).length <= 1, 'uso normal'); const good = await g.count();
    await g.play({ pre: () => g.a.save('nunca visto'), end: () => g.a.save('jogado dele') }); assert.equal(g.state().status, 'synced', g.state().detail); assert.match(g.state().detail, new RegExp(`a versão ${good}, de antes, ficou guardada`)); await g.a.s.view('steam:10', true); assert.match(g.state().detail, /ficou guardada/, 'o aviso não some na conferência seguinte');
    for (let i = 0; i < 12; i++) await g.play({ end: () => g.a.save('mais ' + i) }); assert.ok((await stars()).includes(good), 'continua lá depois da fila das 10'); assert.doesNotMatch(g.state().detail, /guardada/);
    assert.equal((await g.list()).find(v => v.number === good).reason, 'guardada');
    // Um save desconhecido que a própria Steam desfez uma vez passa por coisa do jogo: na segunda, a versão boa fica guardada.
    await g.play({ pre: () => g.a.save('de fora'), end: () => g.a.save('mais 11') }); const kept = await g.count(); await g.play({ pre: () => g.a.save('de fora'), end: () => g.a.save('jogado do de fora') }); assert.ok((await stars()).includes(kept), 'a segunda também guarda: ' + g.state().detail);
    // Muitas seguidas ficam só com as três últimas, e a pessoa pode assumir uma delas.
    let asks = 0; for (let i = 0; i < 6; i++) { await g.play(); g.a.save('estranho ' + i); const l = await g.link(); l.trip = undefined; await g.a.s.cycle(); if (g.state().status !== 'synced') { asks++; assert.match(g.state().detail, /mudou várias vezes/); const r = await g.a.s.run('steam:10', 'local'); assert.equal(r.status, 'synced', r.detail); } assert.ok((await g.list()).filter(v => v.reason === 'guardada').length <= 3); } assert.equal(asks, 1, 'pergunta antes de soltar a primeira, e só uma vez');
    const own = (await stars())[0]; await g.a.s.sync.forever('steam:10', own, true); for (let i = 0; i < 6; i++) { g.a.save('outro ' + i); const l = await g.link(); l.trip = undefined; await g.a.s.cycle(); } assert.ok((await stars()).includes(own)); assert.ok((await g.list()).filter(v => v.reason === 'guardada').length <= 3);
  }
});

/** Sequências sorteadas de partidas, escolhas, quedas, disco cheio, trocas de conta e de modo em dois PCs. A cada passo:
 *  1. uma versão que foi sozinha continua o progresso da anterior, ou repete uma escolha já feita; 2. ela nunca é mistura de dois saves;
 *  3. todo progresso está numa versão, numa cópia, numa pasta ou foi continuado, a não ser que a pessoa ou a Steam o tenha trocado. */
async function shuffle(t, seed, steps, plot) {
  let x = seed * 7919 + 1; const rnd = () => { x = x + 0x6D2B79F5 | 0; let r = Math.imul(x ^ x >>> 15, 1 | x); r = r + Math.imul(r ^ r >>> 7, 61 | r) ^ r; return ((r ^ r >>> 14) >>> 0) / 2 ** 32; }, dice = n => Math.floor(rnd() * n), any = list => list[dice(list.length)], chance = p => rnd() < p;
  const w = place(t), names = ['1.sav', '2.sav', '3.sav'], bySha = new Map(), parent = new Map(), steam = {}, excused = new Set(), chosen = new Set(), log = []; let made = 0, last = 0;
  const tagOf = list => { const tags = new Set(list); return list.length === 3 && tags.size === 1 && !tags.has(undefined) ? list[0] : null; }, comes = (a, b) => { for (let n = a; n; n = parent.get(n)) if (n === b) return true; return false; };
  const write = (dir, tag, only = names) => { for (const n of only) { const body = tag + ':' + n; bySha.set(sha(body), tag); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, n), body); } };
  const folder = dir => { let list = []; try { list = fs.readdirSync(dir).filter(n => names.includes(n)).map(n => bySha.get(sha(fs.readFileSync(path.join(dir, n))))); } catch {} return tagOf(list); };
  const fresh = from => { const tag = 't' + ++made; parent.set(tag, from); return tag; };
  const pcs = [];
  for (const n of ['A', 'B']) { const p = { n, acc: '7', offline: false, met: new Set(['t1']) }; Object.assign(p, await steamPc(t, w, n, { steamAccount: () => p.acc, running: async () => { p.asked?.(); return p.open ? 'o jogo' : null; } })); p.dir = p.at('Docs/Nuvem'); pcs.push(p); }
  const wire = p => { const store = p.s.sync.o.store; p.s.sync.o.store = () => p.offline ? new Proxy(store(), { get: (o, k) => p.offline === true || ['upload', 'write'].includes(k) ? async () => { throw new CloudOffline(); } : typeof o[k] === 'function' ? o[k].bind(o) : o[k] }) : store(); };
  const [A, B] = pcs; steam['7'] = fresh(null); write(A.dir, 't1'); write(B.dir, 't1');
  if (seed % 2) { await A.connect(); await B.connect((await B.s.options('steam:10', 'steam:10')).games[0].id); } else { await A.s.sync.connect('steam:10', 'J', A.dir, null); await B.s.sync.connect('steam:10', 'J', B.dir, (await A.s.sync.links())['steam:10'].id); }
  wire(A); wire(B);
  const file = 'drive/' + fs.readdirSync(w.at('drive'), { recursive: true }).map(String).find(f => f.endsWith('jogo.json')), record = () => { const g = JSON.parse(w.read(file)); return [g.atual, ...g.anteriores]; }, tagged = v => tagOf(v.arquivos.filter(f => names.includes(f.caminho)).map(f => bySha.get(f.sha256)));
  const present = () => { const out = new Set([...record().map(tagged), ...Object.values(steam)]); for (const p of pcs) { out.add(folder(p.dir)); const root = p.at('nuvem/copias/steam_10'); if (fs.existsSync(root)) for (const c of fs.readdirSync(root)) out.add(folder(path.join(root, c))); } return [...out].filter(Boolean); };
  const lost = () => { const here = present(); return [...parent.keys()].filter(tag => !here.some(h => comes(h, tag))); }, forgive = () => lost().forEach(tag => excused.add(tag));
  last = record()[0].numero;
  /** Confere a regra depois de cada passo. `person`: o passo foi uma escolha dela. */
  const verify = person => {
    const list = record(), news = list.filter(v => v.numero > last).sort((a, b) => a.numero - b.numero), at = n => list.find(v => v.numero === n);
    for (const v of news) { if (person) continue; const tag = tagged(v), before = at(v.numero - 1);
      // A pessoa viu o aviso e ficou com a mistura: dali em diante ela é o save.
      if (before && !tagged(before)) continue;
      assert.ok(tag, 'um save misturado foi enviado sozinho'); assert.ok(!before || comes(tag, tagged(before)) || chosen.has(tag + '>' + tagged(before)), `a versão ${v.numero} (${tag}) foi sozinha por cima de ${before && tagged(before)}`); }
    last = Math.max(last, list[0].numero); if (person) return;
    const gone = lost().filter(tag => !excused.has(tag)); assert.deepEqual(gone, [], 'progresso perdido');
  };
  const reopen = async p => { const own = { at: p.at, put: p.put }; p.s.stop(); const { s, seen } = service(t, own, { deviceName: p.n, steamAccount: () => p.acc, fixture: w.at('drive'), steamWait: 60, running: async () => { p.asked?.(); return p.open ? 'o jogo' : null; } }); p.s = s; p.seen = seen;
    // Ao entrar, o launcher faz uma volta de fundo: aqui ela é um passo próprio, para a conta de cada passo ficar certa.
    seen.idle = false; await s.enter(); await new Promise(r => setTimeout(r, 10)); seen.idle = true; wire(p); };
  /** Um passo, às vezes com queda de energia ou disco cheio no meio. */
  const step = async (p, name, work, person = false) => {
    const kind = plot ? p.fall ? 'queda' : '' : chance(.12) ? 'queda' : chance(.06) ? 'disco' : ''; p.trouble = kind; log.push(`${p.n}${p.acc} ${name}${p.offline ? ' (sem internet)' : ''}${kind && ' + ' + kind}`); for (const acc of ['7', '8']) p.put(`steam/userdata/${acc}/config/localconfig.vdf`, `"UserLocalConfigStore"{"Software"{"Valve"{"Steam"{"apps"{"10"{"cloud"{"last_sync_state" "synchronized"}}}}}}}`);
    const fp = require('node:fs/promises'), rename = fp.rename; let value;
    if (kind === 'queda') {
      let left = p.fall || 1 + dice(7), fell; p.fall = 0; const halt = new Promise(r => { fell = r; }); let down = false;
      fp.rename = async (a, b) => { if (down || --left < 0) { down = true; fell('caiu'); return new Promise(() => {}); } return rename(a, b); };
      try { value = await Promise.race([work().catch(() => {}), halt]); } finally { fp.rename = rename; }
      // Vale também a queda numa gravação de fundo, que o passo não esperou.
      if (down) { await reopen(p); if (!plot && chance(.5) && fs.existsSync(p.dir) && fs.readdirSync(p.dir).length && !folder(p.dir)) { log.push(p.n + ' mexe em um arquivo'); fs.writeFileSync(path.join(p.dir, any(names)), 'jogado pela metade'); forgive(); } }
    } else value = await (kind === 'disco' ? fullDisk(1 + dice(4), work) : work()).catch(err => err);
    verify(person); return value;
  };
  const choose = async (p, choice) => {
    const pair = folder(p.dir) + '>' + tagged(record()[0]), from = last, r = await step(p, 'escolhe ' + choice, () => p.s.run('steam:10', choice), true);
    if (choice !== 'cloud' && last > from) chosen.add(pair); if (choice === 'local-anyway') forgive(); verify(false); return r;
  };
  const play = async (p, back) => {
    if (!plot) p.offline = chance(.2);
    const r = await step(p, 'vai abrir', () => p.s.before('steam:10').then(() => 'ok')); if (r?.message === CONFLICT) { if (chance(.5)) { await choose(p, any(['local', 'cloud'])); return; } await p.s.skipOnce('steam:10'); await step(p, 'abre assim mesmo', () => p.s.before('steam:10')); }
    p.open = true; const how = plot ? 0 : dice(10); let from = folder(p.dir);
    // Quem entra com outra conta tem o próprio save, que não vem do que está aqui.
    const owner = (await p.s.sync.links())['steam:10'].account, other = owner && owner !== p.acc; steam[p.acc] ??= fresh(null);
    // Um save que nunca passou por este PC nem pelo Drive não dá para reconhecer: fora do sorteio, a não ser que continue o da nuvem.
    const news = steam[p.acc], cloud = tagged(record()[0]);
    if (back) from = back; else if (how < 7 && (other || p.met.has(news) || comes(news, cloud) || record().some(v => tagged(v) === news))) from = news; else if (how === 7) from = any(record().map(tagged).filter(Boolean)) ?? from; else if (how === 8 && chance(.3)) from = '';
    if (from) write(p.dir, from); else if (from === '') { fs.rmSync(p.dir, { recursive: true, force: true }); fs.mkdirSync(p.dir, { recursive: true }); } forgive(); log.push(p.n + ' Steam deixou ' + (from || (from === '' ? 'vazio' : 'mistura')));
    // Em parte dos sorteios, o jogo deixa um arquivo de trava só enquanto está aberto.
    const lock = path.join(p.dir, 'jogo.lock'); if (seed % 3 === 0) fs.writeFileSync(lock, 'aberto');
    // Em outros, um log novo a cada abertura (às vezes preso pelo jogo) e uma configuração que alterna entre dois valores.
    const turn = p.turn = (p.turn ?? 0) + 1; if (seed % 4 > 1) fs.writeFileSync(path.join(p.dir, 'jogo.log'), 'aberto em ' + p.n + turn); if (seed % 4 === 3) fs.writeFileSync(path.join(p.dir, 'jogo.cfg'), 'valor ' + turn % 2);
    const stuck = seed % 8 === 2 ? 'jogo.log' : seed % 8 === 6 && !plot && chance(.3) ? '1.sav' : null;
    await (stuck ? holding(path.join(p.dir, stuck), () => step(p, 'abriu com ' + stuck + ' preso', () => p.s.playing('steam:10'))) : step(p, 'abriu', () => p.s.playing('steam:10'))); if (!plot && chance(.3)) p.offline = !p.offline;
    if (from === null) fs.writeFileSync(path.join(p.dir, any(names)), 'jogado ' + ++made); else { const tag = fresh(from || null); write(p.dir, tag); steam[p.acc] = tag; log.push(p.n + ' jogou ' + tag); } forgive();
    fs.rmSync(lock, { force: true }); p.open = false; const last = folder(p.dir); await step(p, 'fechou', () => p.s.after('steam:10'));
    // Uma queda ou o disco cheio bem ao fechar podem impedir o launcher de anotar o que viu.
    if (!p.trouble) p.met.add(last);
    // Às vezes a Steam corrige o save logo depois de fechar.
    if (!plot && seed % 4 > 1 && from && chance(.15) && p.met.has(from)) { write(p.dir, from); forgive(); await step(p, 'Steam trocou logo depois por ' + from, () => p.s.cycle()); }
  };
  try {
    if (plot) await plot({ A, B, own: p => steam[p.acc] = fresh(null), play, choose, step, write, folder, fresh, forgive, tagged, record, dice, chance, log, file, w, status: p => p.s.sync.result('steam:10').status });
    for (let i = 0; i < steps; i++) {
      const p = any(pcs), what = dice(20); if (what > 7) p.offline = chance(.1);
      if (what < 8) await play(p);
      else if (what < 10) await step(p, 'volta dos 5 min', () => p.s.cycle());
      else if (what < 11) await step(p, 'sincronizar agora', () => p.s.run('steam:10', null));
      else if (what < 14) { if (['conflict', 'strange', 'empty'].includes(p.s.sync.result('steam:10').status)) await choose(p, any(['local', 'local', 'cloud', 'cloud', 'local-anyway'])); }
      else if (what < 15) {
        // Voltar uma versão é escolha da pessoa: o que valia antes segue a fila normal das 10 versões e das 10 cópias.
        const was = [folder(p.dir), tagged(record()[0])]; await step(p, 'volta versão', () => p.s.restore('steam:10', any(record()).numero), true);
        for (const tag of was) for (let n = tag; n; n = parent.get(n)) if (!comes(tagged(record()[0]), n)) excused.add(n);
        forgive(); verify(false); }
      else if (what < 17) await step(p, 'muda o modo', () => p.s.run('steam:10', chance(.5) ? 'mirror-on' : 'mirror-off'));
      else if (what < 19) { A.acc = A.acc === '7' ? '8' : '7'; log.push('A troca para a conta ' + A.acc); }
      else await step(p, 'reabre o launcher', () => reopen(p));
    }
  } catch (err) { throw new Error(`sorteio ${seed}: ${err.message}\n${log.slice(-25).join('\n')}`, { cause: err }); }
  return last;
}
test('sorteio: nenhum progresso sai sem a pessoa escolher, e nada misturado é enviado', async t => {
  // De fábrica, só alguns inícios que já pegaram quebras de propósito; antes de publicar, a rodada longa: SAVES_SHUFFLE=11,40,60.
  if (!process.env.SAVES_SHUFFLE) { for (const [seed, steps] of [[8, 40], [6, 40], [2043, 60], [3012, 60], [3043, 60]]) await shuffle(t, seed, steps); return; }
  const [from, many, steps] = process.env.SAVES_SHUFFLE.split(',').map(Number); let sent = 0;
  for (let seed = from; seed < from + many; seed++) sent += await shuffle(t, seed, steps);
  assert.ok(many < 10 || sent > many * 3, 'o sorteio precisa enviar de verdade');
});

const cycle = (x, p, name = 'volta dos 5 min') => x.step(p, name, () => p.s.cycle()), mirror = (x, p, on) => x.step(p, on ? 'modo cópia' : 'modo normal', () => p.s.run('steam:10', on ? 'mirror-on' : 'mirror-off'));
/** O que vem depois de cada história: partidas e voltas, sem a pessoa responder nada. Nenhuma pode enviar por cima. */
const goOn = async (x, p) => { await cycle(x, p); await x.play(p); await cycle(x, p); };
const apart = async x => { await x.play(x.A); x.B.offline = true; const old = x.folder(x.B.dir); await x.play(x.B, old); x.B.offline = false; };
/** A volta de uma versão cai com só parte dos arquivos trocada. */
const torn = async (x, p) => {
  for (let left = 2; left < 7; left++) { p.fall = left; await x.step(p, 'volta versão', () => p.s.restore('steam:10', 1), true); if (!x.folder(p.dir)) return; await x.step(p, 'reabre', () => p.s.run('steam:10', 'cloud'), true); }
  assert.fail('a pasta precisa ficar misturada');
};
/** Histórias dirigidas, uma por perigo, com a mesma conferência a cada passo. */
const PLOTS = {
  'outra conta joga': async x => { await x.play(x.A); x.A.acc = '8'; await x.play(x.A, x.own(x.A)); await goOn(x, x.A); },
  'outra conta mexe fora do launcher': async x => { await x.play(x.A); x.A.acc = '8'; x.write(x.A.dir, x.fresh(null)); x.forgive(); await cycle(x, x.A); await cycle(x, x.A); },
  'outra conta joga sem internet e a primeira volta': async x => { await x.play(x.A); x.A.acc = '8'; x.A.offline = true; await x.play(x.A, x.own(x.A)); x.A.offline = false; x.A.acc = '7'; await cycle(x, x.A); await x.play(x.A, x.folder(x.A.dir)); },
  'outra conta muda o modo': async x => { await x.play(x.A); x.A.acc = '8'; await x.play(x.A, x.own(x.A)); for (const on of [false, true, false]) await mirror(x, x.A, on); await goOn(x, x.A); },
  'modo muda e depois entra outra conta': async x => { await x.play(x.A); await mirror(x, x.A, true); x.A.offline = true; await mirror(x, x.A, false); x.A.offline = false; x.A.acc = '8'; await x.play(x.A, x.own(x.A)); await goOn(x, x.A); },
  'outra conta igual à nuvem, e o save muda fora do launcher': async x => { await x.play(x.A); x.A.acc = '8'; await x.step(x.A, 'fechou sem jogar', () => x.A.s.after('steam:10')); await cycle(x, x.A); x.write(x.A.dir, x.fresh(null)); x.forgive(); x.A.acc = '7'; await goOn(x, x.A); },
  'foto com outra conta não muda a base': async x => { x.B.offline = true; await x.play(x.A); x.B.offline = false; x.B.acc = '8'; const now = x.tagged(x.record()[0]); x.write(x.B.dir, now); x.forgive(); x.B.open = true; await x.step(x.B, 'abriu', () => x.B.s.playing('steam:10')); x.B.open = false; x.B.acc = '7'; x.write(x.B.dir, x.fresh(null)); x.forgive(); await goOn(x, x.B); },
  'versão velha na pasta com o jogo fechado': async x => { const old = x.folder(x.A.dir); await x.play(x.A); await x.play(x.A); x.write(x.A.dir, old); x.forgive(); await cycle(x, x.A); await cycle(x, x.A); },
  'versão velha ao abrir, sem internet': async x => { const old = x.folder(x.A.dir); await x.play(x.A); x.A.offline = true; await x.play(x.A, old); x.A.offline = false; await goOn(x, x.A); },
  'versão velha que este PC nunca viu': async x => { await x.play(x.A); const old = x.folder(x.A.dir); await x.play(x.A); await x.choose(x.B, 'cloud'); x.B.offline = true; await x.play(x.B, old); x.B.offline = false; await goOn(x, x.B); },
  'save some e outro começa do zero': async x => { await x.play(x.A); fs.rmSync(x.A.dir, { recursive: true }); fs.mkdirSync(x.A.dir); x.forgive(); await cycle(x, x.A); x.write(x.A.dir, x.fresh(null)); await cycle(x, x.A); await cycle(x, x.A); },
  'save some antes de abrir, sem internet': async x => { await x.play(x.A); fs.rmSync(x.A.dir, { recursive: true }); fs.mkdirSync(x.A.dir); x.forgive(); x.A.offline = x.A.open = true; await x.step(x.A, 'abriu', () => x.A.s.playing('steam:10')); x.write(x.A.dir, x.fresh(null)); x.A.offline = x.A.open = false; await cycle(x, x.A); await cycle(x, x.A); },
  'save muda entre a conferência e o envio': async x => { const old = x.folder(x.A.dir); await x.play(x.A); x.write(x.A.dir, x.fresh(x.folder(x.A.dir))); let n = 0; x.A.asked = () => { if (++n === 2) { x.write(x.A.dir, old); x.forgive(); } }; await x.step(x.A, 'sincroniza', () => x.A.s.sync.sync('steam:10', null, { auto: true })); x.A.asked = undefined; await cycle(x, x.A); },
  'dois PCs enviam no mesmo instante': async x => { await x.play(x.B); await cycle(x, x.A); if (x.folder(x.A.dir) !== x.folder(x.B.dir)) await x.choose(x.A, 'cloud'); const base = x.folder(x.B.dir), old = x.w.read(x.file); x.write(x.A.dir, x.fresh(base)); await x.step(x.A, 'envia', () => x.A.s.sync.sync('steam:10', null)); const won = x.w.read(x.file); x.w.put(x.file, old); x.write(x.B.dir, x.fresh(base)); await x.B.s.sync.sync('steam:10', null); x.w.put(x.file, won); x.write(x.B.dir, x.fresh(x.folder(x.B.dir))); await cycle(x, x.B); await cycle(x, x.B); },
  'troca cai no meio e o save muda': async x => { await x.play(x.A); await x.play(x.A); for (const left of [1, 2]) { await torn(x, x.A); fs.writeFileSync(path.join(x.A.dir, '1.sav'), 'jogado pela metade ' + left); x.forgive(); await cycle(x, x.A); await cycle(x, x.A); await x.choose(x.A, 'cloud'); } },
  'troca cai no meio e ninguém mexe': async x => { await x.play(x.A); await x.play(x.A); for (const left of [1, 2]) { await torn(x, x.A); await cycle(x, x.A); await cycle(x, x.A); } },
  'volta de versão que não chega à nuvem': async x => { await x.play(x.A); await x.play(x.A); x.A.offline = 'envio'; await x.step(x.A, 'volta versão', () => x.A.s.restore('steam:10', 1), true); x.forgive(); x.A.offline = false; x.write(x.A.dir, x.fresh(x.folder(x.A.dir))); await cycle(x, x.A); await cycle(x, x.A); },
  'o que perde a escolha continua guardado depois de muitos envios': async x => { await apart(x); await x.choose(x.B, 'local'); for (let i = 0; i < 12; i++) { x.write(x.B.dir, x.fresh(x.folder(x.B.dir))); await x.step(x.B, 'envia', () => x.B.s.sync.sync('steam:10', null)); } x.write(x.A.dir, x.folder(x.B.dir)); await cycle(x, x.B); },
};
test('histórias dirigidas: uma por perigo, sem envio por cima nem progresso perdido', async t => {
  for (const [name, plot] of Object.entries(PLOTS)) for (const seed of [3, 6]) await shuffle(t, seed, 0, plot).catch(err => { throw new Error(name + ': ' + err.message, { cause: err }); });
});
test('rede de segurança: com as 20 da pessoa cheias ainda guarda e avisa, e marca feita na 1.8.1 é da pessoa', async t => {
  const g = await game(t, true), stars = async mine => (await g.list()).filter(v => v.forever && (v.reason !== 'guardada') === mine).map(v => v.number);
  for (let i = 1; i <= 21; i++) { await g.play({ end: () => g.a.save('p' + i) }); if (i <= 20) await g.a.s.sync.forever('steam:10', await g.count(), true); }
  const good = await g.count(); await g.play({ pre: () => g.a.save('nunca visto'), end: () => g.a.save('dele') }); assert.match(g.state().detail, /ficou guardada/);
  for (let i = 0; i < 12; i++) await g.play({ end: () => g.a.save('n' + i) }); assert.deepEqual(await stars(false), [good]); assert.equal((await stars(true)).length, 20);
  // A 1.8.1 só mexe em paraSempre, e a nota do launcher ficava para trás.
  const h = await game(t, true), file = 'drive/' + fs.readdirSync(h.w.at('drive'), { recursive: true }).map(String).find(f => f.endsWith('jogo.json')), old = (n, on) => { const r = JSON.parse(h.w.read(file)); r.anteriores.find(v => v.numero === n).paraSempre = on; h.w.put(file, JSON.stringify(r)); };
  const odd = async i => { h.a.save('estranho ' + i); const l = await h.link(); delete l.trip; l.habit = []; await h.a.s.cycle(); if (h.state().status !== 'synced') await h.a.s.run('steam:10', 'local'); };
  for (let i = 0; i < 6; i++) await odd(i); const free = JSON.parse(h.w.read(file)).anteriores.find(v => !v.paraSempre).numero; assert.ok(JSON.parse(h.w.read(file)).anteriores.every(v => v.paraSempre || !v.nota));
  old(free, true); for (let i = 6; i < 20; i++) await odd(i); assert.ok((await h.list()).some(v => v.number === free && v.forever));
});
test('modo cópia: dois PCs revezando, com um log diferente em cada um, perguntam no máximo uma vez', async t => {
  const w = place(t), open = {}, pcs = []; for (const n of ['A', 'B']) { const p = await steamPc(t, w, n, { running: async () => open[n] ? 'o jogo' : null }); p.n = n; p.save('0'); p.put('Docs/Nuvem/jogo.log', 'l'); p.put('Docs/Nuvem/opt', 'o'); pcs.push(p); }
  const [a, b] = pcs; await a.connect(); await b.connect((await a.s.sync.links())['steam:10'].id); let cur = '0', asks = 0;
  const turn = async (p, i, from = cur) => { p.save(from); p.put('Docs/Nuvem/jogo.log', p.n + i); open[p.n] = true; await p.s.playing('steam:10'); p.save(cur = 'j' + i); open[p.n] = false; await p.s.after('steam:10'); return p.s.sync.result('steam:10').status; };
  for (let i = 1; i <= 12; i++) if (await turn(pcs[(i + 1) % 2], i) !== 'synced') { asks++; await pcs[(i + 1) % 2].s.run('steam:10', 'local'); } assert.ok(asks <= 1, asks + ' perguntas');
  // Só outro arquivo chegou: o save que ficou para trás, ou é outro, continua perguntando.
  for (const from of ['j11', 'j2', 'estranho']) { b.put('Docs/Nuvem/opt', 'o' + from); await turn(b, 'b' + from, cur); if (b.s.sync.result('steam:10').status !== 'synced') await b.s.run('steam:10', 'local'); const n = await drive(w, a.s), top = (await a.s.versions('steam:10'))[0].number; a.put('Docs/Nuvem/opt', 'o' + from); assert.equal(await turn(a, 'a' + from, from), 'conflict', from); assert.equal((await a.s.versions('steam:10'))[0].number, top); await a.s.run('steam:10', 'cloud'); cur = a.now(); assert.ok(n); }
});
test('ao abrir o jogo: save que a Steam trouxe e depois sumiu pergunta sempre, mesmo já respondido e com um log na pasta', async t => {
  const w = place(t), open = {}, pcs = []; for (const n of ['A', 'B']) { const p = await steamPc(t, w, n, { running: async () => open[n] ? 'o jogo' : null }); p.n = n; p.save('0'); p.put('Docs/Nuvem/jogo.log', 'l'); pcs.push(p); }
  const [a, b] = pcs; await a.connect(); await b.connect((await a.s.sync.links())['steam:10'].id); let i = 0, cur = '0';
  const turn = async (p, from) => { if (from) p.save(from); else fs.rmSync(p.at('Docs/Nuvem/1.sav')); p.put('Docs/Nuvem/jogo.log', p.n + ++i); open[p.n] = true; await p.s.playing('steam:10'); p.save(cur = 'j' + i); open[p.n] = false; await p.s.after('steam:10'); return p.s.sync.result('steam:10').status; };
  for (let k = 0; k < 3; k++) { for (const p of [a, b]) if (await turn(p, cur) !== 'synced') await p.s.run('steam:10', 'local'); const n = (await a.s.versions('steam:10'))[0].number; assert.equal(await turn(b, ''), 'conflict', 'volta ' + k); assert.equal((await a.s.versions('steam:10'))[0].number, n); await b.s.run('steam:10', 'local'); }
});
/** Dois PCs em modo cópia no mesmo jogo da Steam. `open`: o que o jogo faz ao abrir. */
async function duo(t, files) {
  const w = place(t), busy = {}, pcs = []; for (const n of ['A', 'B']) { const p = await steamPc(t, w, n, { running: async () => busy[n] ? 'o jogo' : null }); p.n = n; for (const [f, b] of Object.entries(files)) p.put('Docs/Nuvem/' + f, b); pcs.push(p); }
  const [a, b] = pcs; await a.connect(); await b.connect((await a.s.sync.links())['steam:10'].id);
  const turn = async (p, { open, end } = {}) => { open?.(p); busy[p.n] = true; await p.s.playing('steam:10'); end?.(p); busy[p.n] = false; await p.s.after('steam:10'); return p.s.sync.result('steam:10').status; };
  return { a, b, w, turn, put: (p, f, x) => p.put('Docs/Nuvem/' + f, x), rm: (p, f) => fs.rmSync(p.at('Docs/Nuvem/' + f), { force: true }), top: async () => (await a.s.versions('steam:10'))[0].number };
}
test('modo cópia: save que o jogo carimba em toda abertura não passa por log, mesmo se outro arquivo veio do outro PC', async t => {
  for (const file of ['mundo.sav', 'undertale.ini', 'jogador.txt', 'catalog.dat', 'captains-log.sav']) {
    const g = await duo(t, { 'perfil.dat': 'p0', [file]: 'm0' }); let k = 0;
    // O PC A abre várias vezes sozinho: o arquivo muda ao abrir e fica no costume.
    for (; k < 3; k++) { const s = await g.turn(g.a, { open: p => g.put(p, file, 'mundo A carimbo ' + k), end: p => { g.put(p, file, 'mundo A ' + k); g.put(p, 'perfil.dat', 'pA' + k); } }); assert.equal(s, 'synced'); }
    // O B joga e avança os dois arquivos. A Steam só leva o perfil: o mundo do A ficou para trás.
    await g.b.s.run('steam:10', 'cloud'); assert.equal(await g.turn(g.b, { end: p => { g.put(p, file, 'mundo B'); g.put(p, 'perfil.dat', 'pB'); } }), 'synced');
    const n = await g.top(), s = await g.turn(g.a, { open: p => { g.put(p, 'perfil.dat', 'pB'); g.put(p, file, 'mundo A carimbo 9'); }, end: p => g.put(p, file, 'mundo A 9') });
    assert.equal(s, 'conflict', file); assert.equal(await g.top(), n, 'o mundo do B não foi trocado');
  }
});
test('save que some: quem apaga para começar de novo responde uma vez por vez que apaga, e um temporário do jogo não repete', async t => {
  for (const mirror of [true, false]) { const g = await game(t, mirror); for (const i of [1, 2]) await g.play({ end: () => g.a.save('s' + i) });
    for (let k = 0; k < 2; k++) { assert.equal(await g.play({ pre: () => fs.rmSync(g.a.at('Docs/Nuvem/1.sav')), open: () => g.put('jogo.log', 'novo' + k), end: () => g.a.save('do zero ' + k) }), 'conflict'); await g.a.s.run('steam:10', 'local'); for (let i = 0; i < 4; i++) assert.equal(await g.play({ open: () => g.put('jogo.log', k + 'log' + i), end: () => g.a.save('do zero ' + k + i) }), 'synced', 'jogar o novo não pergunta'); } }
  const g = await duo(t, { '1.sav': '0', 'jogo.log': 'l', 'sessao.tmp': 't' }); let asks = 0, cur = { '1.sav': '0' };
  for (let i = 0; i < 12; i++) { const p = i % 2 ? g.b : g.a; if (await g.turn(p, { open: () => { for (const [f, x] of Object.entries(cur)) g.put(p, f, x); g.put(p, 'jogo.log', p.n + i); g.rm(p, 'sessao.tmp'); }, end: () => { cur = { '1.sav': 'j' + i }; g.put(p, '1.sav', 'j' + i); g.put(p, 'sessao.tmp', 'fim' + i); } }) !== 'synced') { asks++; await p.s.run('steam:10', 'local'); } }
  assert.ok(asks <= 3, asks + ' perguntas');
});
test('save antigo: um sim de antes não vale depois que a pessoa volta de propósito para a versão trocada', async t => {
  for (const log of [true, false]) for (const open of [true, false]) { const g = await game(t, false); let k = 0; const start = () => log && g.put('jogo.log', 'aberto ' + k++), back = async () => { if (open) return g.play({ pre: () => g.a.save('s1'), open: start }); g.a.save('s1'); if (log) start(); await g.a.s.cycle(); return g.state().status; };
    for (const i of [1, 2]) await g.play({ end: () => g.a.save('s' + i) }); const good = await g.count();
    assert.equal(await back(), 'conflict'); await g.a.s.run('steam:10', 'local'); await g.a.s.restore('steam:10', good); assert.equal(g.a.now(), 's2'); const n = await g.count();
    assert.equal(await back(), 'conflict', `log ${log}, ao abrir ${open}`); assert.equal(await g.count(), n); }
});
test('ao abrir o jogo: save que sumiu pergunta mesmo quando a última troca só mexeu no log ou na configuração', async t => {
  for (const extra of ['jogo.log', 'jogo.cfg']) { const g = await game(t, false); let k = 0; const touch = () => { g.put(extra, 'aberto ' + k++); };
    for (const i of [1, 2]) await g.play({ open: touch, end: () => g.a.save('s' + i) }); const n = await g.count();
    // A pessoa fica com o da nuvem, e só o arquivo extra era diferente.
    touch(); await g.a.s.run('steam:10', 'cloud'); const l = await g.link(); l.habit = ['1.sav', extra]; l.grew = extra === 'jogo.log' ? ['1.sav'] : [extra];
    if (extra === 'jogo.log') { touch(); await g.a.s.run('steam:10', 'cloud'); }
    assert.equal(await g.play({ pre: () => fs.rmSync(g.a.at('Docs/Nuvem/1.sav')), open: touch, end: () => g.a.save('do zero') }), 'conflict', extra); assert.equal(await g.count(), n, extra);
  }
});
test('ao abrir o jogo: autosave que o jogo troca e arquivo que ele sempre apaga não repetem pergunta', async t => {
  const g = await game(t, false); let asks = 0;
  // Cada abertura apaga o autosave mais velho, mas os outros continuam lá.
  for (let i = 0; i < 12; i++) if (await g.play({ pre: () => fs.rmSync(g.a.at('Docs/Nuvem/auto' + (i - 2) + '.sav'), { force: true }), end: () => { g.a.save('s' + i); g.put('auto' + i + '.sav', 'a' + i); } }) !== 'synced') { asks++; assert.match(g.state().detail, /mudou várias vezes/); await g.a.s.run('steam:10', 'local'); } assert.ok(asks <= 1, 'só a pergunta do mês'); asks = 0;
  // O único arquivo de um tipo some em toda abertura: a pessoa responde no começo, e depois chega.
  for (let i = 0; i < 8; i++) if (await g.play({ pre: () => fs.rmSync(g.a.at('Docs/Nuvem/sessao.dat'), { force: true }), end: () => { g.a.save('x' + i); g.put('sessao.dat', 'd' + i); } }) !== 'synced') { asks++; await g.a.s.run('steam:10', 'local'); } assert.ok(asks <= 2, asks + ' perguntas');
});
test('rede de segurança: relógio errado do PC não cala a pergunta das três vagas, e ela não repete no mesmo mês', async t => {
  const g = await game(t, true); let k = 0, asks = 0;
  const odd = async () => { g.a.save('estranho ' + k++); const l = await g.link(); delete l.trip; l.habit = []; await g.a.s.cycle(); if (g.state().status !== 'synced') { asks++; assert.match(g.state().detail, /mudou várias vezes/); await g.a.s.run('steam:10', 'local'); } };
  for (let i = 0; i < 8; i++) await odd(); assert.equal(asks, 1);
  const real = Date.now, year = 365 * 86_400_000;
  // Respondida com o relógio um ano adiantado, e depois acertado: volta a perguntar, em vez de calar por um ano.
  (await g.link()).eased = real() + year; for (let i = 0; i < 3; i++) await odd(); assert.equal(asks, 2, 'adiantado');
  (await g.link()).eased = real() - year; for (let i = 0; i < 3; i++) await odd(); assert.equal(asks, 3, 'atrasado: uma a mais, e só');
});
test('rede de segurança: aviso só na primeira de uma sequência, e a versão do launcher vira da pessoa ao guardar', async t => {
  const g = await game(t, true), told = () => /ficou guardada/.test(g.state().detail), away = async x => { g.a.save(x); const l = await g.link(); delete l.trip; await g.a.s.cycle(); }; await g.play({ end: () => g.a.save('s1') });
  await away('fora 1'); assert.ok(told()); await g.a.s.view('steam:10', true); assert.ok(told()); const first = (await g.count()) - 1;
  await away('fora 2'); assert.ok(!told(), 'a segunda seguida não avisa'); await g.a.s.view('steam:10', true); assert.ok(!told()); assert.equal((await g.list()).filter(v => v.reason === 'guardada').length, 2, 'mas guarda');
  await g.play({ end: () => g.a.save('normal') }); await away('fora 3'); assert.ok(told(), 'depois de uma partida normal, avisa de novo');
  await g.a.s.sync.forever('steam:10', first, true); assert.deepEqual((await g.list()).filter(v => v.number === first).map(v => [v.forever, v.reason]), [[true, 'mudou']]);
});
test('modo cópia: configuração própria de cada PC pergunta uma vez em cada um, e o save que ficou para trás sempre', async t => {
  const g = await duo(t, { '1.sav': '0', 'cfg.ini': 'x' }); let asks = 0, cur = '0', i = 0;
  const go = async p => { const s = await g.turn(p, { open: () => { g.put(p, '1.sav', cur); if (i < 2) g.put(p, 'cfg.ini', 'tela do ' + p.n); }, end: () => { cur = 'j' + i; g.put(p, '1.sav', cur); } }); i++; if (s !== 'synced') { asks++; await p.s.run('steam:10', 'local'); } return s; };
  for (let k = 0; k < 6; k++) for (const p of [g.a, g.b]) await go(p); assert.ok(asks <= 2, asks + ' perguntas');
  // Conteúdo novo no Drive, que não veio: pergunta, mesmo já tendo aceitado aquele arquivo antes.
  for (let k = 0; k < 2; k++) { await g.turn(g.b, { open: () => g.put(g.b, '1.sav', cur), end: () => { cur = 'b' + k; g.put(g.b, '1.sav', cur); g.put(g.b, 'cfg.ini', 'novo ' + k); } }); const n = await g.top(); assert.equal(await go(g.a), 'conflict'); assert.equal((await g.a.s.versions('steam:10')).find(v => v.number === n + 1)?.reason, 'conflito-este'); assert.ok(await go(g.b)); }
});
test('ao abrir o jogo: arquivo que o jogo gasta só de vez em quando pergunta uma vez, e depois a versão fica guardada', async t => {
  const g = await game(t, false); let gone = 0; g.put('corrida.run', 'r0'); await g.a.s.after('steam:10'); if (g.state().status !== 'synced') await g.a.s.run('steam:10', 'local');
  for (let i = 1; i <= 12; i++) if (await g.play({ open: () => i % 2 || fs.rmSync(g.a.at('Docs/Nuvem/corrida.run')), end: () => { g.a.save('s' + i); g.put('corrida.run', 'r' + i); } }) !== 'synced') { if (/tinha sumido/.test(g.state().detail)) gone++; else assert.match(g.state().detail, /mudou várias vezes/); await g.a.s.run('steam:10', 'local'); }
  assert.equal(gone, 1); assert.ok((await g.list()).some(v => v.reason === 'guardada'));
});
test('rede de segurança: se a resposta do envio se perde, o aviso continua', async t => {
  const g = await game(t, true); await g.play({ end: () => g.a.save('s1') }); const sync = g.a.s.sync, live = sync.o.store; let hit = 0; g.a.save('estranho'); const l = await g.link(); delete l.trip; l.habit = [];
  sync.o.store = () => { const o = live(); return new Proxy(o, { get: (_, k) => k === 'write' && !hit ? async (...x) => { await o.write(...x); if (String(x[0]).endsWith('jogo.json')) { hit++; throw new CloudOffline(); } } : typeof o[k] === 'function' ? o[k].bind(o) : o[k] }); };
  await g.a.s.cycle(); sync.o.store = live; await g.a.s.cycle(); assert.equal(hit, 1); assert.equal(g.state().status, 'synced'); assert.match(g.state().detail, /ficou guardada/);
});
test('resposta reaproveitada: só vale se o que sai continua guardado para sempre, e nunca por cima de uma versão que a pessoa trouxe de volta', async t => {
  for (const how of ['guardada', 'sem estrela', 'voltou']) {
    const g = await duo(t, { '1.sav': '0', 'mundo.dat': 'x' }); let cur = '0', i = 0;
    const go = async p => { const s = await g.turn(p, { open: () => { g.put(p, '1.sav', cur); if (i < 2) g.put(p, 'mundo.dat', 'mundo ' + p.n); }, end: () => { cur = 'j' + i; g.put(p, '1.sav', cur); } }); i++; if (s !== 'synced') await p.s.run('steam:10', 'local'); return s; };
    for (let k = 0; k < 3; k++) for (const p of [g.a, g.b]) await go(p);
    if (how === 'sem estrela') for (const v of (await g.a.s.versions('steam:10')).filter(v => v.forever)) await g.a.s.sync.forever('steam:10', v.number, false);
    if (how === 'voltou') { await g.b.s.restore('steam:10', await g.top() - 2); cur = g.b.read('Docs/Nuvem/1.sav'); }
    assert.equal(await go(g.a), how === 'guardada' ? 'synced' : 'conflict', how);
  }
});
test('resposta reaproveitada: a versão que sai fica guardada mesmo se já tem uma nota da pessoa', async t => {
  const g = await game(t, false); g.put('corrida.run', 'r0'); await g.a.s.after('steam:10'); if (g.state().status !== 'synced') await g.a.s.run('steam:10', 'local');
  const spend = i => g.play({ open: () => fs.rmSync(g.a.at('Docs/Nuvem/corrida.run'), { force: true }), end: () => { g.a.save('s' + i); g.put('corrida.run', 'r' + i); } });
  assert.equal(await spend(1), 'conflict'); await g.a.s.run('steam:10', 'local'); await g.play({ end: () => g.a.save('meio') });
  const file = 'drive/' + fs.readdirSync(g.w.at('drive'), { recursive: true }).map(String).find(f => f.endsWith('jogo.json')), rec = JSON.parse(g.w.read(file)), n = rec.atual.numero; rec.atual.nota = 'antes do chefe'; g.w.put(file, JSON.stringify(rec));
  assert.equal(await spend(2), 'synced'); const v = JSON.parse(g.w.read(file)).anteriores.find(x => x.numero === n); assert.deepEqual([v.paraSempre, v.nota], [true, 'antes do chefe']);
  // Sem vaga para sempre: pergunta, em vez de deixar sair sem guardar.
  await g.play({ end: () => g.a.save('meio 2') }); const more = JSON.parse(g.w.read(file)), base = more.anteriores.at(-1), top = more.atual.numero; more.atual.nota = 'outra nota'; more.anteriores = Array.from({ length: 20 }, (_, i) => ({ ...base, numero: 1 + i % (top - 1), paraSempre: true, nota: 'minha' })); g.w.put(file, JSON.stringify(more));
  assert.equal(await spend(3), 'conflict'); assert.equal(await g.count(), top);
});

test('revisão: trocar de pasta não libera o save de outra conta após reabrir', async t => {
  const w = place(t); let account = '7';
  const a = await steamPc(t, w, 'A', { steamAccount: () => account });
  a.save('meu'); await a.connect(); eight(a);
  account = '8'; a.save('da outra conta'); await a.s.after('steam:10');
  account = '7';
  const sync = pc(w, 'novo', { file: a.at('nuvem/saves.json') });
  const id = (await sync.links())['steam:10'].id;
  assert.match(await sync.pending('steam:10'), /conta da Steam/);
  await assert.rejects(sync.swap('steam:10', 'Nova', null), /resolva/i);
  assert.equal((await sync.links())['steam:10'].id, id);
  assert.equal((await sync.sync('steam:10', null)).status, 'conflict');
  assert.equal(await drive(w, a.s), 1);
});

test('revisão: conflito da Steam impede a primeira cópia', async t => {
  const w = place(t), a = await steamPc(t, w, 'A');
  a.save('em conflito'); a.state('conflictingchanges');
  await assert.rejects(a.connect(), /dois saves diferentes/);
  assert.equal((await a.s.sync.links())['steam:10'], undefined);
});

test('revisão: em conflito na Steam, trocar pasta não envia a cópia', async t => {
  const w = place(t), a = await steamPc(t, w, 'A');
  a.save('meu'); await a.connect(); a.save('em conflito'); a.state('conflictingchanges');
  await assert.rejects(a.s.swap('steam:10', null), /dois saves diferentes/);
  assert.equal(await drive(w, a.s), 1);
});

test('revisão: o banco não sugere a pasta de outro código Steam nem de outra conta', async t => {
  const w = place(t), at = { documents: w.at('Docs'), steam: w.at('steam'), home: w.at('eu'), local: w.at('L') };
  w.put('banco.json', JSON.stringify([
    { name: 'Homônimo', steam: 11, saves: ['<winDocuments>/Outro'] },
    { name: 'Corrida', steam: 12, saves: ['<root>/UserData/<storeUserId>/12/remote'] },
  ]));
  w.put('Docs/Outro/1', 'outro jogo'); w.put('steam/UserData/8/12/remote/1', 'outra conta');
  const db = new SaveDatabase(w.at('banco.json'), null);
  const find = (name, steam) => db.folders({ name, steam, account: '7' }, at);
  assert.deepEqual([(await find('Homônimo', 10)).folders.length, (await find('Corrida', 12)).folders.length], [0, 0]);
});

test('revisão: resposta parcial não vale depois de restaurar de propósito com outro progresso intacto', async t => {
  const g = await game(t, true);
  const advance = i => g.play({ end: () => { g.a.save('s' + i); g.put('mundo.sav', 'm' + i); } });
  await advance(1); await advance(2);
  const good = await g.count();
  let round = 2;
  const back = () => g.play({ pre: () => g.put('mundo.sav', 'm1'), open: () => g.put('jogo.log', 'log ' + round), end: () => g.a.save('s' + ++round) });
  assert.equal(await back(), 'conflict'); await g.a.s.run('steam:10', 'local');
  await g.a.s.restore('steam:10', good);
  assert.equal(g.a.read('Docs/Nuvem/mundo.sav'), 'm2');
  const n = await g.count();
  assert.equal(await back(), 'conflict');
  assert.equal(await g.count(), n);
});

test('revisão: cópias com data futura não descartam a única cópia do save que está sendo trocado', async t => {
  const w = place(t), a = pc(w, 'A'), b = pc(w, 'B');
  w.put('a/1', 'antes'); w.put('b/1', 'antes'); await a.connect('j', 'J', w.at('a'), null);
  await b.connect('j', 'J', w.at('b'), (await a.links()).j.id);
  w.put('b/1', 'depois'); await b.sync('j', null);
  for (let i = 10; i < 20; i++) w.put('pc-A/copias/j/2099-01-' + i + '_00-00-00-000-antes-de-baixar/1', 'outra');
  assert.equal((await a.sync('j', null)).status, 'synced');
  const dirs = fs.readdirSync(a.copies('j'));
  assert.equal(dirs.length, 10);
  assert.ok(dirs.some(d => w.read('pc-A/copias/j/' + d + '/1') === 'antes'));
});

test('revisão: releitura detecta mudança de mesmo tamanho no meio do arquivo', async t => {
  const { hashFile } = load(['cloudFiles.ts']), w = place(t), file = w.at('partida');
  const size = 512 * 1024;
  w.put('partida', Buffer.alloc(size, 1));
  let changed = false;
  await assert.rejects(hashFile(file, () => {
    if (changed) return;
    changed = true; w.put('partida', Buffer.alloc(size, 2));
    fs.utimesSync(file, 1000000, 1000000);
  }), /mudou enquanto era lido/);
  assert.ok(changed);
});

test('revisão: arquivo preso de mesmo tamanho e data, substituído pela Steam, não usa a leitura antiga', async t => {
  const g = await game(t, true), file = g.a.at('Docs/Nuvem/1.sav');
  const write = x => { g.a.save(x); fs.utimesSync(file, 1000000, 1000000); };
  await g.play({ end: () => write('s1') }); await g.play({ end: () => write('s2') });
  const n = await g.count();
  const r = await g.play({ pre: () => { fs.renameSync(file, g.a.at('fora')); write('s1'); }, stuck: '1.sav', end: () => g.a.save('jogado do antigo') });
  assert.equal(r, 'conflict');
  assert.equal(await g.count(), n);
});

test('revisão: depois da terceira vaga, preserva a primeira e a última com estrelas dos dois PCs', async t => {
  const g = await duo(t, { '1.sav': 'início' }), key = 'steam:10';
  const change = async (p, i) => { p.save('fora ' + i); await p.s.cycle(); return p.s.sync.result(key); };
  const safe = async () => (await g.a.s.versions(key)).filter(v => v.reason === 'guardada').map(v => v.number);
  for (let i = 1; i <= 3; i++) assert.equal((await change(g.a, i)).status, 'synced');
  assert.deepEqual(await safe(), [3, 2, 1]);
  assert.equal((await change(g.a, 4)).status, 'conflict');
  await g.a.s.run(key, 'local');
  await g.b.s.run(key, 'cloud');
  const second = await change(g.b, 5);
  t.diagnostic('Segundo PC após a resposta do primeiro: ' + second.status);
  if (second.status === 'conflict') {
    assert.match(second.detail, /mudou várias vezes/);
    await g.b.s.run(key, 'local');
  }
  await g.a.s.forever(key, 2, true);
  for (let i = 6; i <= 10; i++) assert.equal((await change(g.b, i)).status, 'synced');
  const kept = await safe();
  assert.deepEqual([kept.length, kept.at(-1), kept[0]], [3, 1, (await g.top()) - 1]);
  assert.ok((await g.b.s.versions(key)).find(v => v.number === 2)?.forever);
  await g.b.s.forever(key, 2, false);
  assert.equal((await g.a.s.versions(key)).find(v => v.number === 2)?.forever, false);
});

test('revisão: a Steam já trouxe este arquivo, mesmo com nome de log ele não pode ficar para trás', async t => {
  const g = await duo(t, { '1.sav': '0', 'mundo.log': '0' });
  const set = (p, i) => { p.save('s' + i); g.put(p, 'mundo.log', 'm' + i); };
  await g.turn(g.a, { end: p => set(p, 1) });
  await g.turn(g.b, { open: p => set(p, 1), end: p => set(p, 2) });
  const link = (await g.b.s.sync.links())['steam:10'];
  assert.ok(link.steamed.includes('mundo.log'));
  assert.ok(link.habit.includes('mundo.log'));
  await g.turn(g.a, { open: p => set(p, 2), end: p => set(p, 3) });
  const n = await g.top();
  const verdict = await g.turn(g.b, { open: p => { p.save('s3'); g.put(p, 'mundo.log', 'incompleto'); }, end: p => p.save('s4') });
  assert.equal(verdict, 'conflict');
  assert.equal(await g.top(), n);
});

test('revisão: marca de conflito da Steam segura o envio, até a lista dela confirmar o save daqui', async t => {
  const w = place(t), a = await steamPc(t, w, 'A'), mark = a.at('steam/userdata/7/config/localconfig.vdf'), past = s => { const at = Date.now() / 1000 - s; return [at, at]; };
  const list = (body, state = 1) => a.put('steam/userdata/7/10/remotecache.vdf', `"10"{"ChangeNumber" "4" "Nuvem/1.sav"{"root" "2" "size" "${body.length}" "sha" "${crypto.createHash('sha1').update(body).digest('hex')}" "syncstate" "${state}"}}`);
  a.save('um'); await a.connect(); a.save('dois'); a.state('conflictingchanges');
  // A lista é de antes da marca, é de outro save ou ainda não foi confirmada: o conflito vale.
  list('dois'); fs.utimesSync(a.at('steam/userdata/7/10/remotecache.vdf'), ...past(60)); await a.s.cycle(); assert.equal(await drive(w, a.s), 1);
  fs.utimesSync(mark, ...past(600)); list('nove'); await a.s.cycle(); assert.equal(await drive(w, a.s), 1);
  list('dois', 3); await a.s.cycle(); assert.equal(await drive(w, a.s), 1); await assert.rejects(a.s.run('steam:10', null), /dois saves diferentes/);
  // Escolheu na Steam, e a marca ficou para trás: a cópia volta a andar.
  list('dois'); await a.s.cycle(); assert.equal(await drive(w, a.s), 2); assert.equal(a.s.sync.result('steam:10').status, 'synced');
});

test('revisão: save que reaparece durante o download não pode ser sobrescrito sem cópia', async t => {
  const w = place(t), store = new FolderStore(w.at('drive')), a = pc(w, 'A', { store: () => store });
  w.put('a/1', 'nuvem'); await a.connect('j', 'J', w.at('a'), null);
  fs.renameSync(w.at('a'), w.at('fora'));
  const download = store.download.bind(store);
  store.download = async (...args) => { const ok = await download(...args); w.put('a/1', 'progresso'); return ok; };
  await assert.rejects(a.restore('j', 1), /save mudou/);
  assert.equal(w.read('a/1'), 'progresso');
});
test('revisão: ao desfazer uma troca com erro, preserva o progresso escrito depois da primeira troca', async t => {
  const w = place(t), a = pc(w, 'A'), fp = require('node:fs/promises'), real = fp.rename;
  four(w, 'velho'); await a.connect('j', 'J', w.at('a'), null); four(w, 'novo'); await a.sync('j', null);
  let n = 0;
  fp.rename = async (from, to) => {
    if (String(from).endsWith('.gms-tmp') && ++n === 2) { w.put('a/1', 'progresso'); throw Object.assign(new Error('preso'), { code: 'EBUSY' }); }
    return real(from, to);
  };
  try { await assert.rejects(a.restore('j', 1), /Windows não deixou/); } finally { fp.rename = real; }
  assert.equal(read4(w), 'progresso,novo,novo,novo');
  assert.equal((await pc(w, 'A').sync('j', null, { auto: true })).status, 'conflict');
  assert.equal(await count(a), 2);
});

test('revisão: dentro de userdata não indica a conta inteira nem outro jogo da mesma conta', async t => {
  const w = place(t), at = { steam: w.at('steam'), home: w.at('eu'), local: w.at('L') };
  w.put('steam/userdata/7/11/remote/1', 'outro jogo');
  w.put('steam/userdata/7/12/remote/1', 'certo');
  w.put('banco.json', JSON.stringify([{ name: 'Corrida', steam: 12, saves: [
    '<root>/userdata/<storeUserId>/*', '<root>/userdata/<storeUserId>/11/remote', '<root>/userdata/<storeUserId>/<storeGameId>/remote'
  ] }]));
  const hit = await new SaveDatabase(w.at('banco.json'), null).folders({ name: 'Corrida', steam: 12, account: '7' }, at);
  assert.deepEqual(hit.folders, [w.at('steam/userdata/7/12/remote')]);
});
test('conflito na Steam: a lista dela só libera a pasta que ela confirma, na primeira ligação e ao trocar', async t => {
  const w = place(t), a = await steamPc(t, w, 'A'), mark = a.at('steam/userdata/7/config/localconfig.vdf'), old = () => { const at = Date.now() / 1000 - 600; fs.utimesSync(mark, at, at); };
  const list = (...names) => a.put('steam/userdata/7/10/remotecache.vdf', `"10"{"ChangeNumber" "4" ${names.map(([n, body, state = 1]) => `"${n}"{"root" "2" "size" "${body.length}" "sha" "${crypto.createHash('sha1').update(body).digest('hex')}" "syncstate" "${state}"}`).join(' ')}}`);
  const link = async folder => a.s.connect((await a.s.picked('steam:10', 'steam:10', folder)).token, null);
  a.save('um'); a.put('Outra/1.sav', 'outro save'); a.state('conflictingchanges'); old(); list(['Nuvem/1.sav', 'um']);
  // A pessoa apontou outra pasta: a lista não diz nada sobre ela.
  await assert.rejects(link(a.at('Outra')), /dois saves diferentes/); assert.deepEqual(await a.s.sync.links(), {});
  // Um arquivo sem confirmar, que sumiu ou fora do alcance do launcher: o conflito vale.
  for (const more of [['Nuvem/2.sav', 'dois', 3], ['Nuvem/2.sav', 'dois'], ['%Estranho%../../2.sav', 'dois']]) { list(['Nuvem/1.sav', 'um'], more); await assert.rejects(link(a.at('Docs/Nuvem')), /dois saves diferentes/); }
  list(['Nuvem/1.sav', 'um']); assert.equal((await link(a.at('Docs/Nuvem'))).status, 'synced');
  // Trocar a pasta do Drive segue a mesma regra.
  a.save('mudou aqui'); await assert.rejects(a.s.swap('steam:10', null), /feche e abra a Steam/); assert.equal(await drive(w, a.s), 1);
  list(['Nuvem/1.sav', 'mudou aqui']); assert.equal((await a.s.swap('steam:10', null)).status, 'synced');
});
test('rede de segurança: com a Steam demorando a confirmar nada é enviado, e a versão boa fica guardada quando ela confirma', async t => {
  const g = await game(t, true), mark = g.a.at('steam/userdata/7/config/localconfig.vdf'); for (const i of [1, 2]) await g.play({ end: () => g.a.save('s' + i) }); const good = await g.count();
  // PC lento: a anotação da Steam continua a de antes da partida.
  const at = Date.now() / 1000 - 60; fs.utimesSync(mark, at, at); await g.play({ pre: () => g.a.save('nunca visto'), end: () => g.a.save('jogado dele') }); for (let i = 0; i < 3; i++) await g.play({ end: () => g.a.save('mais ' + i) });
  assert.equal(await g.count(), good, 'nada sai antes da Steam'); assert.notEqual(g.state().status, 'synced');
  g.a.state('synchronized'); await g.a.s.cycle(); assert.equal(await g.count(), good + 1); assert.equal((await g.list()).find(v => v.number === good).reason, 'guardada');
});
test('rede de segurança: relógio do PC que volta depois de uma partida não deixa a versão boa sem guardar nem prende a cópia', async t => {
  const real = Date.now; t.after(() => { Date.now = real; });
  for (const back of [0, 3_600_000]) for (const mirror of [true, false]) {
    const g = await game(t, mirror); await g.play({ end: () => g.a.save('s1') });
    // Fechou com o relógio uma hora à frente (ou, sem erro nenhum, há uma hora). Depois ele foi acertado.
    Date.now = () => real() + (back || -3_600_000); await g.play({ end: () => g.a.save('s2') }); Date.now = real; g.a.state('synchronized'); await g.a.s.cycle(); const good = await g.count();
    g.a.save('estranho'); await g.a.s.cycle(); assert.equal(await g.count(), good + 1, `cópia parada: ${back} ${mirror}`); assert.equal((await g.list()).find(v => v.number === good).reason, 'guardada', `sem guardar: ${back} ${mirror}`);
  }
});
test('gravação do launcher: o Windows prendendo o arquivo por um instante não perde a anotação, e preso de vez é erro', async t => {
  const w = place(t), a = pc(w, 'A'), fp = require('node:fs/promises'), real = fp.rename; w.put('a/1', 'um'); await a.connect('j', 'J', w.at('a'), null); w.put('a/1', 'dois'); let left = 2, hits = 0;
  const busy = code => { fp.rename = async (x, y) => { if (/saves\.json$|jogo\.json$/.test(String(y)) && left-- > 0) { hits++; throw Object.assign(new Error('preso'), { code }); } return real(x, y); }; };
  try {
    for (const code of ['EPERM', 'EACCES', 'EBUSY']) { left = 2; hits = 0; busy(code); w.put('a/1', code); assert.equal((await a.sync('j', null)).status, 'synced', code); assert.equal(hits, 2); }
    left = Infinity; w.put('a/1', 'preso'); assert.equal((await a.sync('j', null)).status, 'error');
  } finally { fp.rename = real; }
  assert.equal((await a.sync('j', null)).status, 'synced');
});
