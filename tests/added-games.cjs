const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { buildSync } = require('esbuild');
function load(file) {
  const mod = {};
  new Function('module', 'require', buildSync({ entryPoints: ['src/' + file + '.ts'], bundle: true, platform: 'node', write: false, external: ['electron', 'koffi'] }).outputFiles[0].text)(mod, require);
  return mod.exports;
}
const { LocalGames, parseArguments } = load('main/localGames');
const { parseEpicCatalog, parseEpicLibrary, parseGalaxy, storeImage, OwnedStores } = load('main/ownedStores');
const { StoreArt, matchSteam } = load('main/storeArt');
const { ImageCache } = load('main/imageCache');
const { launchExternal, processGame } = load('main/stores');
const { externalId, storeOf } = load('shared/stores');
const { validBacklogs, emptyBacklog } = load('shared/backlog');
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('imagem')]);
const temp = t => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-added-'))); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

function setup(t) {
  const dir = temp(t), at = (...p) => path.join(dir, ...p);
  const put = (file, body = 'x') => { fs.mkdirSync(path.dirname(at(file)), { recursive: true }); fs.writeFileSync(at(file), body); return at(file); };
  const links = new Map();
  const state = { known: [], shared: [at('Downloads')], changed: 0 };
  const make = () => new LocalGames({ dir: at('data'), menus: [at('Menu')], shared: () => state.shared, known: () => state.known, changed: () => state.changed++,
    readShortcut: file => { const l = links.get(file); if (!l) throw new Error('x'); return l; } });
  const link = (name, target, extra) => { const f = put('Menu/' + name + '.lnk'); links.set(f, { target, ...extra }); return f; };
  return { at, put, link, state, make, games: make() };
}

test('lista só programas que podem ser jogos, sem caminhos e sem repetir os conhecidos', async t => {
  const { at, put, link, state, games } = setup(t);
  put('Jogos/Aventura/aventura.exe'); put('Jogos/Aventura/unins000.exe'); put('Emu/retroarch.exe'); put('Steam/x/y.exe');
  link('Pasta/Aventura', at('Jogos/Aventura/aventura.exe'), { args: '-modo "tela cheia"', cwd: at('Jogos') });
  link('Aventura cópia', at('Jogos/Aventura/aventura.exe'), { args: '-modo "tela cheia"', cwd: at('Jogos') });
  link('Desinstalar Aventura', at('Jogos/Aventura/aventura.exe'));
  link('Limpeza', at('Jogos/Aventura/unins000.exe'));
  link('Sumido', at('Jogos/nada.exe')); link('Documento', at('Jogos/a.txt')); link('RetroArch', at('Emu/retroarch.exe')); link('Y', at('Steam/x/y.exe'));
  state.known = [at('Emu/retroarch.exe'), at('Steam')];
  const list = await games.candidates();
  assert.equal(list.length, 1);
  assert.deepEqual(Object.keys(list[0]).sort(), ['name', 'token']);
  await assert.rejects(games.add('inventado', 'X'), /expirou/);
  await assert.rejects(games.add(list[0].token, '  '), /nome/);
  const id = await games.add(list[0].token, 'Aventura');
  assert.ok(externalId(id)); assert.equal(storeOf(id), 'Fora da Steam');
  assert.ok(validBacklogs({ [id]: emptyBacklog() }));
  const entry = (await games.entries()).get(id);
  assert.deepEqual([entry.args, entry.cwd, entry.only], [['-modo', 'tela cheia'], at('Jogos'), undefined]);
  assert.equal((await games.candidates()).length, 0, 'já adicionado');
  assert.equal(state.changed, 1);
});

test('arquivo escolhido: nome pela pasta, jogo solto em Downloads vale só pelo próprio .exe', async t => {
  const { at, put, games } = setup(t);
  const c = await games.picked(put('Jogos/Castelo Azul/bin/x64/game.exe'));
  assert.equal(c.name, 'Castelo Azul');
  await assert.rejects(games.picked(put('Jogos/leia.txt')), /\.exe/);
  const loose = await games.add((await games.picked(put('Downloads/Mini.exe'))).token, 'Mini');
  const entries = await games.entries();
  assert.equal(entries.get(loose).only, true);
  assert.equal(processGame(entries, at('Downloads/mini.EXE')), loose);
  assert.equal(processGame(entries, at('Downloads/outro.exe')), undefined);
  const id = await games.add(c.token, c.name);
  assert.equal(processGame(await games.entries(), at('Jogos/Castelo Azul/bin/x64/sub/jogo.exe')), id);
});

test('editar, capa, remover e adicionar de novo preservam o id e nunca tocam nos arquivos do jogo', async t => {
  const { at, put, games, make } = setup(t);
  const exe = put('Jogos/A/a1b2.exe', 'jogo'), id = await games.add((await games.picked(exe)).token, 'A');
  await games.save(id, 'Jogo A', '-x "um dois"');
  assert.deepEqual(await games.details(id), { name: 'Jogo A', file: 'a1b2.exe', args: '-x "um dois"', cover: false, found: true });
  await assert.rejects(games.save('local:x', 'n', ''), /inválido/);
  assert.throws(() => parseArguments('a\nb'), /inválidos/);
  const image = put('capa.png', PNG);
  await assert.rejects(games.setCover(id, put('capa.txt', 'texto')), /imagem/);
  await games.setCover(id, image);
  const first = games.coverFile(id);
  assert.deepEqual(fs.readFileSync(first), PNG);
  await games.setCover(id, image);
  assert.equal(fs.existsSync(first), false); assert.ok(fs.existsSync(image));
  await games.setCover(id, null);
  assert.equal(games.coverFile(id), undefined);
  const moved = put('Outro/a1b2.exe', 'jogo');
  await games.relocate(id, moved);
  await games.remove(id);
  assert.equal((await games.entries()).size, 0);
  assert.equal(games.nameOf(id), 'Jogo A');
  assert.equal(fs.readFileSync(moved, 'utf8'), 'jogo');
  // Outra abertura do launcher lê o mesmo arquivo; o jogo removido volta com o mesmo id.
  const again = make();
  const token = (await again.picked(moved)).token;
  assert.equal(await again.add(token, 'De volta'), id);
  fs.writeFileSync(at('data/local-games.json'), '{ruim');
  await assert.rejects(make().candidates());
  await assert.rejects(make().add(token, 'x'));
  assert.equal(fs.readFileSync(at('data/local-games.json'), 'utf8'), '{ruim', 'lista ilegível não é sobrescrita');
});

test('abrir: argumentos separados, sem shell, e só o Windows pede administrador', async t => {
  const { at, put, games } = setup(t);
  const id = await games.add((await games.picked(put('Jogos/A/jogo-a.exe'))).token, 'A');
  await games.save(id, 'A', '-a "b c"');
  const entry = (await games.entries()).get(id);
  const fake = event => (...call) => { fake.call = call; const c = new EventEmitter(); c.unref = () => {}; setImmediate(() => c.emit(...event)); return c; };
  await launchExternal(entry, assert.fail, fake(['spawn']));
  assert.deepEqual(fake.call.slice(0, 2), [entry.exe, ['-a', 'b c']]);
  assert.equal(fake.call[2].shell, false);
  let asked;
  await launchExternal(entry, assert.fail, fake(['error', Object.assign(new Error(), { code: 'EACCES' })]), async e => { asked = e; });
  assert.equal(asked, entry);
  await assert.rejects(launchExternal(entry, assert.fail, fake(['error', Object.assign(new Error(), { code: 'ENOENT' })]), assert.fail));
  fs.rmSync(entry.exe);
  await assert.rejects(launchExternal(entry, assert.fail, fake(['spawn'])), /indisponível/);
});

const item = (over = {}) => ({ id: 'cat1', namespace: 'ns1', title: 'Órbita', categories: [{ path: 'games' }, { path: 'applications' }],
  releaseInfo: [{ appId: 'Orbit', platform: ['Windows'] }], keyImages: [{ type: 'DieselGameBoxTall', url: 'https://cdn1.epicgames.com/a/b.jpg' }], ...over });
test('Epic: só jogos do Windows, sem DLC nem ferramentas, com instalação por endereço fixo', () => {
  const encode = list => Buffer.from(JSON.stringify(list)).toString('base64');
  const games = parseEpicCatalog(encode([item(), item({ id: 'dlc', releaseInfo: [{ appId: 'Dlc' }], mainGameItem: { namespace: 'ns1' } }),
    item({ categories: [{ path: 'engines' }] }), item({ releaseInfo: [{ appId: 'Mac', platform: ['Mac'] }] }), item({ releaseInfo: [{ appId: 'x/../y' }] }), null, {},
    item({ id: 'cat2', title: 'Sem capa', releaseInfo: [{ appId: 'Two' }], keyImages: [{ type: 'DieselGameBoxTall', url: 'https://mal.example/a.jpg' }] })]));
  assert.deepEqual(games.map(g => g.id), ['epic:Orbit', 'epic:Two']);
  assert.equal(games[0].install, 'com.epicgames.launcher://apps/ns1%3Acat1%3AOrbit?action=install');
  assert.match(games[0].cover, /^https:\/\/cdn1\.epicgames\.com\/a\/b\.jpg\?/);
  assert.equal(games[1].cover, undefined);
  assert.deepEqual(parseEpicCatalog('%%%'), []);
  assert.equal(storeImage('https://epicgames.com.mal.example/a.jpg'), undefined);
  assert.equal(storeImage('http://images.gog.com/a.webp'), 'https://images.gog.com/a.webp');
});

test('Epic nova: biblioteca da conta mais recente, só jogos do Windows que são dela', async t => {
  const own = (itemId, appName, over = {}) => ({ owned: true, title: 'Da biblioteca', appId: { itemId, appName }, ...over });
  const items = new Map([['cat1', item({ releaseInfo: [{ appId: 'Orbit', platform: ['Windows'] }, { appId: 'OrbitCel', platform: ['Android'] }] })],
    ['dlc', item({ id: 'dlc', mainGameItem: { id: 'cat1' } })]]);
  const list = parseEpicLibrary({ items: [own('cat1', 'Orbit'), own('cat1', 'OrbitCel'), own('dlc', 'Orbit'), own('sumiu', 'X'), own('cat1', 'Orbit', { owned: false }), null] }, items);
  assert.deepEqual(list.map(g => [g.id, g.name]), [['epic:Orbit', 'Órbita']]);
  assert.deepEqual(parseEpicLibrary({}, items), []);
  const home = temp(t), prod = path.join(home, 'cache', 'prod');
  const put = (account, app, at) => { const f = path.join(prod, 'account', account, 'library-cache.json'); fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify({ items: [own('cat1', app)] })); fs.utimesSync(f, at, at); };
  put('velha', 'OrbitCel', 1000); put('nova', 'Orbit', 2000);
  fs.writeFileSync(path.join(prod, 'catalog-cache.json'), JSON.stringify({ items: { cat1: { item: items.get('cat1') } } }));
  const stores = new OwnedStores(undefined, home, home);
  assert.deepEqual([...(await stores.list(true, false)).keys()], ['epic:Orbit']);
  assert.equal((await stores.list(false, true)).size, 0);
});

test('GOG: lê uma cópia do banco do Galaxy, sem DLC, e relê só quando muda', async t => {
  const { DatabaseSync } = require('node:sqlite');
  const dir = temp(t), folder = path.join(dir, 'GOG.com', 'Galaxy', 'storage'), file = path.join(folder, 'galaxy-2.0.db'), tmp = path.join(dir, 'tmp');
  fs.mkdirSync(folder, { recursive: true }); fs.mkdirSync(tmp);
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE GamePieceTypes(id INTEGER, type TEXT); CREATE TABLE GamePieces(releaseKey TEXT, gamePieceTypeId INTEGER, value TEXT);
    CREATE TABLE ProductPurchaseDates(gameReleaseKey TEXT); INSERT INTO GamePieceTypes VALUES (1,'title'),(2,'originalImages'),(3,'summary');
    INSERT INTO ProductPurchaseDates VALUES ('gog_10'),('gog_11'),('steam_5');
    INSERT INTO GamePieces VALUES ('gog_10',1,'{"title":"Jardim"}'),('gog_10',2,'{"verticalCover":"https://images.gog.com/c.webp"}'),('gog_11',1,'{"title":"Trilha"}'),('steam_5',1,'{"title":"Outro"}'),('gog_12',1,'{"title":"Não comprado"}')`);
  db.close();
  const before = fs.readFileSync(file), stores = new OwnedStores(dir, tmp);
  const list = await stores.list(true, true);
  assert.deepEqual([...list.values()], [{ id: 'gog:10', name: 'Jardim', cover: 'https://images.gog.com/c.webp', install: 'goggalaxy://openGameView/10' },
    { id: 'gog:11', name: 'Trilha', cover: undefined, install: 'goggalaxy://openGameView/11' }]);
  assert.deepEqual(fs.readdirSync(tmp), []); assert.deepEqual(fs.readdirSync(folder), ['galaxy-2.0.db']); assert.deepEqual(fs.readFileSync(file), before);
  assert.equal((await stores.list(true, false)).size, 0);
  const more = new DatabaseSync(file);
  more.exec("CREATE TABLE ReleaseProperties(releaseKey TEXT, isDlc INTEGER, isVisibleInLibrary INTEGER); INSERT INTO ReleaseProperties VALUES ('gog_11',1,1)");
  more.close(); fs.utimesSync(file, 9e8, 9e8);
  assert.deepEqual([...(await stores.list(false, true)).keys()], ['gog:10']);
  // Arquivo estragado: vale a última leitura boa.
  fs.writeFileSync(file, 'ruim');
  assert.equal((await stores.list(false, true)).size, 1);
  assert.equal(parseGalaxy([{ releaseKey: 'gog_x', type: 'title', value: '{}' }, { releaseKey: 'gog_1', type: 'title', value: '{' }]).length, 0);
});

test('capa pela Steam só com nome idêntico, uma consulta por nome', async t => {
  const dir = temp(t), items = [{ type: 'app', id: 7, name: 'Hollow Knight: Silksong' }, { type: 'app', id: 8, name: 'HOLLOW KNIGHT™' }];
  assert.equal(matchSteam({ items }, 'Hollow Knight'), 8);
  assert.equal(matchSteam({ items }, 'Hollow'), 0);
  let calls = 0, changed = 0;
  const cache = new ImageCache(path.join(dir, 'imgcache'));
  const options = { file: path.join(dir, 'a.json'), cache, online: true, pause: 0, changed: () => changed++, local: () => undefined,
    remote: id => id === 'epic:A' ? 'https://cdn1.epicgames.com/a.jpg' : 'https://mal.example/a.jpg',
    request: async url => { calls++; return String(url).includes('storesearch') ? new Response(JSON.stringify({ items })) : new Response(PNG); } };
  const art = new StoreArt(options);
  assert.equal(await art.app('Hollow Knight'), undefined);
  await art.app('hollow  knight'); await art.app('Nada');
  for (let i = 0; i < 100 && !changed; i++) await new Promise(r => setTimeout(r, 10));
  assert.equal(await art.app('Hollow Knight'), 8); assert.equal(await art.app('Nada'), undefined);
  assert.equal(calls, 2);
  assert.equal(await new StoreArt(options).app('Hollow Knight'), 8, 'guardado em disco');
  assert.equal(await new StoreArt({ ...options, online: false, file: path.join(dir, 'b.json') }).app('X'), undefined);
  const get = id => art.serve(new URL(`gameimg://store/${encodeURIComponent(id)}/cover`));
  assert.equal((await get('epic:A')).headers.get('content-type'), 'image/png');
  await get('epic:A'); assert.equal(calls, 3);
  assert.equal((await get('epic:B')).status, 404);
  assert.equal(await art.serve(new URL('gameimg://steam/1/capsule')), null);
});
