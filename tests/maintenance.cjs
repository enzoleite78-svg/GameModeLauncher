const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { buildSync } = require('esbuild');

function load(name, globals = {}) {
  const mod = {};
  const source = buildSync({ entryPoints: [`src/main/${name}.ts`], bundle: true, platform: 'node',
    external: ['electron', 'koffi'], write: false }).outputFiles[0].text;
  new Function('module', 'require', ...Object.keys(globals), source)(mod, id => id === 'electron' ? {} : require(id), ...Object.values(globals));
  return mod.exports;
}

const { DiagnosticLog, redact } = load('diagnosticLog');
const { diagnosticText, gpuLabel, RestoreRequest, saveResetBackup } = load('maintenance');
const { CatalogStore } = load('catalog');
const { chooseSafeMode } = load('safeBoot');

async function temporary(t) {
  const folder = await fs.mkdtemp(path.join(tmpdir(), 'launcher-maintenance-'));
  t.after(() => fs.rm(folder, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }));
  return folder;
}

test('Modo seguro explícito e captura não consultam o leiaute físico', () => {
  let attempts = 0;
  const held = () => { attempts++; return true; };
  assert.equal(chooseSafeMode(['--safe'], held), true);
  assert.equal(chooseSafeMode(['--capture=.captures'], held), false);
  assert.equal(chooseSafeMode(['--capture=.captures', '--safe'], held), true);
  assert.equal(chooseSafeMode(['--smoke'], held), false);
  assert.equal(attempts, 0);
  assert.equal(chooseSafeMode([], held), true);
  assert.equal(chooseSafeMode([], () => false), false);
  assert.equal(attempts, 1);
});

test('Redige chaves, senhas, tokens, y=, e-mails e o diretório do usuário', () => {
  const home = path.join(path.parse(process.cwd()).root, 'Users', 'Pessoa Teste');
  const forward = home.replace(/\\/g, '/');
  const inputs = [
    'https://exemplo.invalid/?y=falso-y&key=falso-key&keep=ok',
    'Authorization: Bearer falso-bearer',
    'token=falso-token refresh_token=falso-refresh x-webapi-key=falso-steam gridKey=falso-grid',
    'password="senha fictícia" senha=outra-falsa',
    JSON.stringify({ key: 'falso-escapado " e complemento', password: 'falso-parte\\falsa' }),
    'ACCESS_TOKEN%3Dfalso-encoded e rémi+fake@exemplo.test',
    'contato%40exemplo.test e 0123456789abcdef0123456789abcdef',
    `${home.toUpperCase()}${path.sep}Documents e file:///${encodeURI(forward)}/Games`,
    JSON.stringify(home + path.sep + 'Downloads'),
  ];
  const result = redact(inputs.join('\n'), [home]);
  for (const value of ['falso-', 'senha fictícia', 'outra-falsa', 'complemento', 'exemplo.test', '0123456789', 'pessoa', 'fake@']) {
    assert.ok(!result.toLowerCase().includes(value), result);
  }
  assert.match(result, /keep=ok/);
  assert.equal(result.match(/%USERPROFILE%/g).length, 3);
  assert.equal(redact(result, [home]), result);
});

test('A fila limita a pasta a cinco logs de até 1 MiB e redige antes de gravar e exportar', async t => {
  const root = await temporary(t);
  const folder = path.join(root, 'logs');
  const limit = 1024 * 1024;
  await fs.mkdir(folder);
  // Preenche os cinco nomes conhecidos sem precisar gravar milhares de linhas durante o teste.
  for (let i = 0; i <= 4; i++) await fs.writeFile(path.join(folder, i ? `launcher.log.${i}` : 'launcher.log'), 'x'.repeat(limit));
  const log = new DiagnosticLog(folder, [root]);
  await Promise.all([log.write(`password=falsa-gravacao ${root}${path.sep}conta`), log.write('token=falso-token')]);
  const names = await fs.readdir(folder);
  assert.deepEqual(names.sort(), ['launcher.log', 'launcher.log.1', 'launcher.log.2', 'launcher.log.3', 'launcher.log.4']);
  for (const name of names) assert.ok((await fs.stat(path.join(folder, name))).size <= limit);
  const current = await fs.readFile(path.join(folder, 'launcher.log'), 'utf8');
  assert.match(current, /%USERPROFILE%/);
  assert.doesNotMatch(current, /falsa-gravacao|falso-token/);
  await fs.writeFile(path.join(folder, 'launcher.log.1'), 'contato=pessoa@exemplo.test&y=falso-legado\n');
  const exported = await log.export();
  assert.doesNotMatch(exported, /pessoa@|falso-legado/);
  assert.match(exported, /y=\[redigido\]/);
});

test('O diagnóstico exporta as quatro respostas sim/não e o log redigido', () => {
  const gpu = gpuLabel({ gpuDevice: [{ vendorId: 0x10de, deviceId: 0x1234, active: true }] }, []);
  assert.equal(gpu, '10de:1234');
  const result = diagnosticText({ version: '0.1.0', electron: '45.8.1', windows: 'Windows de teste', gpu, pc: 2, retro: 3, safe: true,
    providers: { 'Steam Web API': true, SteamGridDB: false, ScreenScraper: false, RetroAchievements: true } },
  'Authorization: Basic falso-token', []);
  assert.match(result, /Steam Web API: sim\nSteamGridDB: não\nScreenScraper: não\nRetroAchievements: sim/);
  assert.match(result, /Jogos Retrô: 3/);
  assert.doesNotMatch(result, /falso-token/);
});

test('A confirmação de restauração é vinculada à área, descartável e expira', () => {
  let now = 100;
  const request = new RestoreRequest(() => now);
  assert.throws(() => request.prepare('../retro'), /Área/);
  const first = request.prepare('appearance');
  const second = request.prepare('controls');
  assert.throws(() => request.use(first), /inválida/);
  assert.equal(request.use(second), 'controls');
  assert.throws(() => request.use(second), /inválida/);
  const expired = request.prepare('quick');
  now += 120_000;
  assert.throws(() => request.use(expired), /expirada/);
  const cancelled = request.prepare('retro');
  request.cancel();
  assert.throws(() => request.use(cancelled), /inválida/);
});

test('Cada restauração tem cópia anterior, é persistente e não toca nos dados das outras áreas', async t => {
  const root = await temporary(t);
  const roms = path.join(root, 'Roms');
  const shader = path.join(root, 'crt.slangp');
  const game = 'r123456789abc';
  const seed = { version: 1, library: null, userData: { favorites: [], progress: {} }, migrated: true,
    homeMotion: false, encryptedSteamKey: 'exemplo-criptografado',
    settings: { textScale: 130, sound: false, quickInterval: 5, mouseSpeed: 32 },
    retro: { systems: { snes: { dirs: [roms], recursive: false, emulator: null, alt: null, shader, saves: root, saveKeep: 7 } }, games: [], emulators: [],
      play: { [game]: { favorite: true, sessions: [] } }, profiles: { [game]: { shader } }, regionOrder: ['Europe', 'USA', 'Brazil', 'World', 'Japan'] } };
  await fs.writeFile(path.join(root, 'catalog.json'), JSON.stringify(seed));
  const catalog = new CatalogStore(root);
  await catalog.load();
  assert.equal(catalog.snapshot().readOnly, false);
  const restore = area => catalog.restoreDefaults(area, data => saveResetBackup(root, area, data));
  const change = catalog.saveSettings({ textScale: 115 });
  await restore('appearance');
  await change;
  assert.equal(catalog.settings.textScale, 100);
  assert.equal(catalog.snapshot().homeMotion, true);
  assert.equal(catalog.settings.quickInterval, 5);
  await catalog.saveEmulatorPads(c => ({ ...c, on: false }));
  await restore('controls');
  assert.equal(catalog.emulatorPads.on, true);
  assert.equal(catalog.settings.mouseSpeed, 16);
  await restore('quick');
  assert.equal(catalog.settings.quickInterval, 2);
  await restore('retro');
  const reopened = new CatalogStore(root);
  await reopened.load();
  assert.equal(reopened.settings.sound, false);
  assert.equal(reopened.encryptedSteamKey, 'exemplo-criptografado');
  assert.equal(reopened.retro.profiles, undefined);
  assert.equal(reopened.retro.regionOrder, undefined);
  assert.equal(reopened.retro.play[game].favorite, true);
  assert.deepEqual(reopened.retro.systems.snes, { dirs: [roms], recursive: false, emulator: null, alt: null, saves: root, saveKeep: 7 });
  const folder = path.join(root, 'restore-points', 'settings');
  const records = await Promise.all((await fs.readdir(folder)).map(async name => JSON.parse(await fs.readFile(path.join(folder, name), 'utf8'))));
  assert.equal(records.length, 4);
  assert.equal(records.find(record => record.area === 'appearance').previous.settings.textScale, 115);
  assert.equal(records.find(record => record.area === 'controls').previous.emulatorPads.on, false);
  assert.equal(records.find(record => record.area === 'retro').previous.retro.shaders.snes, shader);
  assert.ok(records.every(record => !JSON.stringify(record).includes('exemplo-criptografado')));
});

test('Falha ao criar a cópia anterior deixa a configuração e o catálogo intactos', async t => {
  const root = await temporary(t);
  const catalog = new CatalogStore(root);
  await catalog.saveSettings({ textScale: 130 });
  await fs.writeFile(path.join(root, 'restore-points'), 'obstrução');
  const before = await fs.readFile(path.join(root, 'catalog.json'), 'utf8');
  await assert.rejects(catalog.restoreDefaults('appearance', previous => saveResetBackup(root, 'appearance', previous)));
  assert.equal(catalog.settings.textScale, 130);
  assert.equal(await fs.readFile(path.join(root, 'catalog.json'), 'utf8'), before);
});
