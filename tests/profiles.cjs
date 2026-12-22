const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');
function load(entry) {
  const mod = {};
  const source = buildSync({ entryPoints: ['src/main/' + entry + '.ts'], bundle: true, platform: 'node', write: false, external: ['electron'] }).outputFiles[0].text;
  new Function('module', 'require', source)(mod, name => name === 'electron' ? {} : require(name));
  return mod.exports;
}
const { Profiles } = load('profiles');
const { CatalogStore } = load('catalog');
const { Music, MUSIC_LIMIT } = load('music');
const { currentUser, steamAccounts } = load('steam');
const temp = t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-perfis-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test('perfil principal continua na pasta original e o novo começa sem dados pessoais', async t => {
  const base = temp(t);
  const first = new Profiles(base);
  assert.equal(first.dir(), base);
  const secret = { systems: { snes: { dirs: ['D:\\ROMs'], recursive: true, emulator: null, alt: null } }, emulators: [], games: [],
    play: { r000000000001: { sessions: [] } }, meta: {} };
  const id = await first.create({ name: '  Ana  ', steam: 'none' }, secret);
  await first.select(id);
  assert.equal(first.activeId, 'principal', 'a troca só vale na próxima abertura');
  const next = new Profiles(base);
  assert.equal(next.activeId, id);
  assert.equal(next.dir(), path.join(base, 'perfis', id));
  assert.deepEqual(next.active, { id, name: 'Ana', steam: 'none' });
  const catalog = new CatalogStore(next.dir());
  await catalog.load();
  const saved = catalog.backupState();
  assert.deepEqual(saved.retro.systems.snes.dirs, ['D:\\ROMs']);
  assert.deepEqual(saved.retro.play, {});
  assert.equal(saved.encryptedSteamKey, undefined);
  assert.equal(catalog.snapshot().onboardingDone, false);
});

test('nomes repetidos, ids fora do formato e remoções perigosas são recusados', async t => {
  const base = temp(t);
  const profiles = new Profiles(base);
  const id = await profiles.create({ name: 'Ana', steam: 'auto' });
  await assert.rejects(profiles.create({ name: 'ANA', steam: 'auto' }), /Já existe/);
  await assert.rejects(profiles.create({ name: ' ', steam: 'auto' }));
  await assert.rejects(profiles.create({ name: 'X', steam: '../..' }));
  assert.throws(() => profiles.select('../fora'));
  assert.throws(() => profiles.remove('principal', async () => {}));
  const trashed = [];
  await profiles.remove(id, async dir => { trashed.push(dir); });
  assert.deepEqual(trashed, [path.join(base, 'perfis', id)]);
  assert.equal(profiles.list.length, 1);
});

test('pasta ausente volta ao principal e lista ilegível não é sobrescrita', async t => {
  const base = temp(t);
  const profiles = new Profiles(base);
  const id = await profiles.create({ name: 'Ana', steam: 'auto' });
  await profiles.select(id);
  fs.rmdirSync(path.join(base, 'perfis', id));
  assert.equal(new Profiles(base).activeId, 'principal');
  fs.writeFileSync(path.join(base, 'perfis.json'), '{');
  const broken = new Profiles(base);
  assert.equal(broken.activeId, 'principal');
  await assert.rejects(broken.create({ name: 'Bia', steam: 'auto' }), /ilegível/);
  assert.equal(fs.readFileSync(path.join(base, 'perfis.json'), 'utf8'), '{');
});

test('conta Steam do perfil: última, fixa ou nenhuma', async t => {
  const dir = temp(t);
  fs.mkdirSync(path.join(dir, 'config'));
  fs.writeFileSync(path.join(dir, 'config', 'loginusers.vdf'), `"users" {
    "76561197960265729" { "PersonaName" "Um" "MostRecent" "1" "Timestamp" "20" }
    "76561197960265730" { "PersonaName" "Dois" "MostRecent" "0" "Timestamp" "10" } }`);
  assert.equal((await currentUser(dir)).name, 'Um');
  assert.equal((await currentUser(dir, '76561197960265730')).name, 'Dois');
  assert.equal(await currentUser(dir, '76561197960265731'), null);
  assert.equal(await currentUser(dir, 'none'), null);
  assert.deepEqual((await steamAccounts(dir)).map(a => a.name), ['Um', 'Dois']);
});

test('música: cópia própria, leitura em partes, troca e remoção sem tocar no original', async t => {
  const dir = temp(t);
  const catalog = new CatalogStore(dir);
  await catalog.load();
  const music = new Music(catalog, path.join(dir, 'sounds'));
  const source = path.join(dir, 'Minha música.mp3');
  const bytes = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(2_500_000, 7)]);
  fs.writeFileSync(source, bytes);
  const track = await music.add(source);
  assert.equal(track.name, 'Minha música');
  const url = new URL('gameimg://sound/music/' + track.id);
  const parts = [];
  for (let at = 0; at < bytes.length;) {
    const res = await music.serve(url, `bytes=${at}-`);
    assert.equal(res.status, 206);
    const part = Buffer.from(await res.arrayBuffer());
    assert.equal(res.headers.get('content-range'), `bytes ${at}-${at + part.length - 1}/${bytes.length}`);
    parts.push(part); at += part.length;
  }
  assert.ok(Buffer.concat(parts).equals(bytes));
  assert.equal((await music.serve(url, `bytes=${bytes.length}-`)).status, 416);
  assert.equal((await music.serve(new URL('gameimg://sound/music/00000000'), null)).status, 404);
  const fake = path.join(dir, 'falso.mp3');
  fs.writeFileSync(fake, 'MZ executável');
  await assert.rejects(music.add(fake), /válido/);
  assert.equal(catalog.music.id, track.id);
  await music.add(source);
  assert.equal(fs.readdirSync(path.join(dir, 'sounds')).length, 1);
  await music.remove();
  assert.equal(catalog.music, undefined);
  assert.equal(fs.readdirSync(path.join(dir, 'sounds')).length, 0);
  assert.ok(fs.existsSync(source));
  assert.ok(MUSIC_LIMIT > 0);
});
