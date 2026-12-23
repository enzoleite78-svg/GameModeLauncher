const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');

function load(entry) {
  const mod = {};
  const source = buildSync({entryPoints: [`src/main/${entry}.ts`], bundle: true, platform: 'node',
    write: false, external: ['electron']}).outputFiles[0].text;
  new Function('module', 'require', source)(mod, name => name === 'electron' ? {} : require(name));
  return mod.exports;
}
const { InstallerCache, findHub, publishedVersion } = load('updateRuntime');
const { Releases, newer } = load('releases');

async function temporary(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'launcher-distribution-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 }));
  return dir;
}

test('Só aceita releases estáveis', () => {
  assert.equal(newer('1.10.0', '1.2.0'), true);
  for (const version of ['1.2.0', '1.0.9', '2.0.0-rc.1', '2.0.0/../../../tmp']) assert.equal(newer(version, '1.2.0'), false);
});

function fixture(patch = {}) {
  let checked = 0, tag, told;
  const calls = [];
  const source = { installed: '1.2.0', lastCheck: async () => checked,
    saveCheck: async time => { checked = time; calls.push('save'); }, offered: async () => tag,
    check: async () => { calls.push('check'); return tag = '1.10.0'; },
    firstTime: async version => told !== version && !!(told = version), previous: async () => '1.1.0',
    busy: async () => false, openHub: async () => { calls.push('hub'); return true; }, rollback: async version => { calls.push(`rollback:${version}`); }, ...patch };
  return {source, calls};
}

test('Avisa uma vez por versão, sem baixar nada, e limita consultas entre aberturas', async () => {
  let now = 100000000;
  const {source, calls} = fixture(), told = [];
  const open = () => new Releases(source, v => told.push(v), () => now);
  const releases = open(), task = releases.start();
  assert.equal(releases.start(), task);
  await task;
  assert.deepEqual(calls, ['save', 'check']);
  assert.deepEqual(releases.state(), {phase: 'available', version: '1.10.0', previous: '1.1.0'});
  const again = open(); await again.start();
  assert.equal(again.state().phase, 'available', 'lembra sem perguntar de novo');
  assert.equal(calls.length, 2);
  now += 6 * 60 * 60 * 1000;
  await open().start();
  assert.equal(calls.filter(value => value === 'check').length, 2);
  assert.deepEqual(told, ['1.10.0']);
});

test('Falha da rede respeita o intervalo e preserva a opção de voltar', async () => {
  let attempts = 0;
  const {source} = fixture({check: async () => { attempts++; throw new Error('rede'); }});
  const first = new Releases(source, undefined, () => 100000000);
  await first.start();
  assert.deepEqual(first.state(), {phase: 'error', previous: '1.1.0'});
  await new Releases(source, undefined, () => 100000000).start();
  assert.equal(attempts, 1);
});

test('Abrir o Hub e reverter exigem ação válida e nenhum jogo em execução', async () => {
  let running = true;
  const {source, calls} = fixture({busy: async () => running});
  const releases = new Releases(source, undefined, () => 100000000);
  await assert.rejects(releases.command('hub'), /indisponível/);
  await releases.start();
  await assert.rejects(releases.command('hub'), /Feche o jogo/);
  await assert.rejects(releases.command('rollback'), /Feche o jogo/);
  await assert.rejects(releases.command({file: 'C:\\teste.exe'}), /indisponível/);
  await assert.rejects(releases.command('install'), /indisponível/);
  assert.equal(releases.applying, false);
  running = false;
  const applied = releases.command('rollback');
  await assert.rejects(releases.command('hub'), /indisponível/);
  assert.equal(await applied, true);
  assert.deepEqual(calls.filter(value => value.includes('roll')), ['rollback:1.1.0']);
  // Sem o Hub no PC, a página abre e o launcher continua funcionando.
  const none = new Releases(fixture({openHub: async () => false}).source, undefined, () => 100000000);
  await none.start(); assert.equal(await none.command('hub'), false); assert.equal(none.applying, false); assert.equal(none.state().phase, 'available');
});

test('Cache escolhe a versão anterior e recusa instalador alterado, atrelado ou em pasta ligada', async t => {
  const dir = await temporary(t), cache = new InstallerCache(path.join(dir, 'updates')), bytes = Buffer.from('instalador fictício');
  await cache.prepare();
  const put = async (version, sum = createHash('sha512').update(bytes).digest('hex')) => { await fs.writeFile(path.join(cache.folder, version + '.exe'), bytes); await fs.writeFile(path.join(cache.folder, version + '.sha512'), sum); };
  await put('1.0.0', 'curto'); assert.equal(await cache.available('1.0.0'), undefined);
  await put('1.1.0'); await put('1.2.0'); await put('1.3.0');
  assert.equal(await cache.previous('1.3.0'), '1.2.0');
  const exe = await cache.available('1.2.0', true);
  await fs.writeFile(exe, 'alterado');
  assert.equal(await cache.available('1.2.0', true), undefined);
  await fs.link(path.join(cache.folder, '1.1.0.exe'), path.join(dir, 'atrelado.exe'));
  assert.equal(await cache.available('1.1.0'), undefined);
  const junction = path.join(dir, 'alias');
  await fs.symlink(cache.folder, junction, 'junction');
  await assert.rejects(new InstallerCache(junction).available('1.3.0'), /inválida/);
});

test('Consulta o depósito do Hub e só aceita release com o instalador', async () => {
  let asked; const answer = (body, ok = true) => async url => { asked = url; return { ok, json: async () => body }; };
  const good = { tag_name: 'v1.9.0', assets: [{ name: 'App-1.9.0-Instalador.exe' }] };
  assert.equal(await publishedVersion('dono/App-Arquivos', 'App', answer(good)), '1.9.0');
  assert.equal(asked, 'https://api.github.com/repos/dono/App-Arquivos/releases/latest');
  for (const bad of [{ ...good, assets: [] }, { ...good, tag_name: 'v2.0.0-beta' }, {}]) await assert.rejects(publishedVersion('d/A', 'App', answer(bad)));
  await assert.rejects(publishedVersion('d/A', 'App', answer(good, false)));
});

test('Acha o GameModeHub pelo caminho que ele anotou, e só ele', {skip: process.platform !== 'win32'}, async t => {
  // O caminho real: em CI a pasta temporária pode ser um atalho.
  const dir = await fs.realpath(await temporary(t)), note = path.join(dir, 'GameModeHubCentral', 'hub.txt'), hub = path.join(dir, 'GameModeHub (1).exe'), other = path.join(dir, 'outro.exe');
  assert.equal(await findHub(dir), undefined);
  await fs.mkdir(path.dirname(note)); await fs.copyFile(process.execPath, hub); await fs.copyFile(process.execPath, other);
  await fs.writeFile(note, hub + '\r\n'); assert.equal(await findHub(dir), hub);
  await fs.writeFile(note, other); assert.equal(await findHub(dir), undefined);
  await fs.writeFile(hub, 'texto'); await fs.writeFile(note, hub); assert.equal(await findHub(dir), undefined);
});

test('Só sai o instalador, sem atualizador próprio, e o app empacotado abre e grava o catálogo',
  {skip: process.platform !== 'win32' || process.env.TEST_DISTRIBUTION !== '1', timeout: 180000}, async t => {
    const dir = await temporary(t);
    const pkg = require('../package.json');
    const base = `${pkg.build.productName}-${pkg.version}`;
    const out = process.env.LAUNCHER_SAIDA || 'release', exe = path.join(out, 'win-unpacked', `${pkg.build.productName}.exe`);
    // Só o GameModeHub instala: nada de portátil, manifesto ou atualizador dentro do app.
    assert.deepEqual((await fs.readdir(out)).filter(f => f.endsWith('.exe') && f.includes(pkg.version)), [`${base}-Instalador.exe`]);
    for (const gone of ['app-update.yml', 'elevate.exe']) await assert.rejects(fs.access(path.join(out, 'win-unpacked', 'resources', gone)));
    await assert.rejects(fs.access(path.join(out, `${base}-Instalador.exe.blockmap`)));
    const resources = path.join(out, 'win-unpacked', 'resources');
    const asar = path.join(resources, 'app.asar');
    const {listPackage, extractFile} = await import('@electron/asar');
    const packaged = JSON.parse(extractFile(asar, 'package.json'));
    assert.equal(packaged.version, pkg.version);
    assert.ok(!packaged.dependencies['electron-updater']);
    assert.equal(packaged.productName, pkg.build.productName);
    assert.equal(packaged.repository, pkg.repository);
    assert.equal(packaged.license, pkg.license);
    assert.ok(listPackage(asar).every(file => !/\.glb$|[/\\]retro3d[/\\]/i.test(file)));
    // O instalador publicado entra no Google sem pedir arquivo. A falha não mostra a chave.
    assert.ok(/[\w-]{10,}\.apps\.googleusercontent\.com/.test(extractFile(asar, path.join('dist', 'main', 'index.cjs')).toString()), 'sem a chave do Google');
    // Confere os documentos por inteiro para detectar cópias antigas, sem depender da caixa do nome.
    for (const file of ['README.md', 'LICENSE']) {
      assert.deepEqual(await fs.readFile(path.join(resources, file)), await fs.readFile(file));
    }
    assert.match(await fs.readFile(path.join(resources, 'README.md'), 'utf8'), /\bBoxShelf\b/i);
    // Numa pasta nova, sem abrir janela nem ler o perfil do usuário.
    await promisify(execFile)(exe, ['--smoke', '--user-data-dir=' + dir], {windowsHide: true, timeout: 150000});
    const catalog = JSON.parse(await fs.readFile(path.join(dir, 'catalog.json'), 'utf8'));
    assert.equal(catalog.version, 1);
  });

test('Procurar agora ignora o intervalo de seis horas e não repete enquanto baixa', async () => {
  const {source, calls} = fixture({check: async () => { calls.push('check'); return '1.2.0'; }});
  const releases = new Releases(source, undefined, () => 100000000);
  await releases.start();
  assert.equal(releases.state().phase, 'current');
  await releases.start();
  assert.equal(calls.filter(c => c === 'check').length, 1);
  await releases.command('check');
  assert.equal(calls.filter(c => c === 'check').length, 2);
  assert.equal(releases.applying, false);
});
