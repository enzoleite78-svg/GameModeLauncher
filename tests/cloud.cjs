// Nuvem de saves (v1.7): Steam Cloud, motor, Google Drive de mentira, banco de pastas e serviço. Nada sai para a internet.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const crypto = require('node:crypto');
const { load, world } = require('./cloud-kit.cjs');
const { SteamCloud, readAppInfo, CloudSync, decide, FolderStore, DriveStore, GoogleLogin, googleKey, CloudOffline, LoginExpired, writeZip, readZip, extract,
  parseManifest, resolveRule, SaveDatabase, emulatorPlaces, CloudService, matchPlace, CONFLICT, CatalogStore, AccountSync, join, joinEntries, pick } = load(['catalog', 'accountData', 'steamCloud', 'cloudSync', 'cloudStore', 'zip', 'ludusavi', 'cloudPlaces', 'cloudService']);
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
  assert.deepEqual(await db.folders({ name: 'qualquer', steam: 555 }, at), [w.at('Docs/My Games/Castelo Azul')]);
  assert.deepEqual(await db.folders({ name: 'outro jogo', steam: 0, dir: w.at('jogo') }, at), [w.at('L/Local/Outro/123/saves')]);
  assert.deepEqual(await resolveRule('<winDocuments>/../x', at, { steam: 0 }), []);
  assert.deepEqual(await resolveRule('<winDocuments>/My Games/*', at, { steam: 0 }), []);
  assert.equal(await new SaveDatabase(w.at('nada.json'), null).ready(), false);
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
  await assert.rejects(s.options('steam:10', 'steam:10'), /nuvem da Steam/); await assert.rejects(s.view('steam:99'), /inválido/); await assert.rejects(s.run('__proto__', null), /não está/);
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
