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
    write: false, external: ['electron', 'electron-updater']}).outputFiles[0].text;
  new Function('module', 'require', source)(mod, name => name === 'electron' ? {} : require(name));
  return mod.exports;
}
const { configurePortableProfile } = load('portableProfile');
const { InstallerCache, githubRepository } = load('updateRuntime');
const { Releases, newer } = load('releases');

async function temporary(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'launcher-distribution-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 }));
  return dir;
}

test('O perfil portátil usa o diretório do exe externo antes do ready', async t => {
  const dir = await temporary(t);
  const env = { PORTABLE_EXECUTABLE_DIR: dir, PORTABLE_EXECUTABLE_FILE: path.join(dir, 'Launcher.exe') };
  const changes = [];
  const app = { isPackaged: true, setPath: (...args) => changes.push(args) };
  assert.equal(configurePortableProfile(app, true, env, 'win32'), false);
  assert.equal(configurePortableProfile(app, false, {...env, PORTABLE_EXECUTABLE_FILE: path.join(dir, 'outro', 'launcher.exe')}, 'win32'), false);
  assert.equal(configurePortableProfile({...app, isPackaged: false}, false, env, 'win32'), false);
  assert.equal(configurePortableProfile(app, false, env, 'win32'), true);
  assert.deepEqual(changes, [['userData', path.join(dir, 'dados')], ['sessionData', path.join(dir, 'dados')]]);
  assert.equal((await fs.stat(path.join(dir, 'dados'))).isDirectory(), true);
});

test('Só aceita releases estáveis e repositório HTTPS no GitHub', () => {
  assert.equal(newer('1.10.0', '1.2.0'), true);
  for (const version of ['1.2.0', '1.0.9', '2.0.0-rc.1', '2.0.0/../../../tmp']) assert.equal(newer(version, '1.2.0'), false);
  assert.equal(githubRepository('git+https://github.com/dono/repositorio.git'), 'dono/repositorio');
  assert.equal(githubRepository({url: 'https://github.com/dono/repositorio/'}), 'dono/repositorio');
  for (const url of ['https://github.com.evil.com/dono/repo', 'https://github.com/dono/..',
    'https://github.com/dono/repo?token=1', 'https://github.com/dono/repo/releases']) assert.equal(githubRepository(url), undefined);
});

function fixture(patch = {}) {
  let checked = 0;
  const calls = [];
  const source = { portable: false, installed: '1.2.0', lastCheck: async () => checked,
    saveCheck: async time => { checked = time; calls.push('save'); }, offered: async () => '1.10.0',
    check: async () => { calls.push('check'); return '1.10.0'; },
    download: async version => { calls.push(`download:${version}`); }, previous: async () => '1.1.0',
    busy: async () => false, apply: async version => { calls.push(`apply:${version}`); },
    viewRelease: async version => { calls.push(`release:${version}`); }, ...patch };
  return {source, calls};
}

test('Baixa em segundo plano, reaproveita a oferta e limita consultas entre aberturas', async () => {
  let now = 100000000;
  const {source, calls} = fixture();
  const releases = new Releases(source, () => now);
  const task = releases.start();
  assert.equal(releases.start(), task);
  await task;
  assert.deepEqual(calls, ['save', 'check', 'download:1.10.0']);
  assert.deepEqual(releases.state(), {phase: 'ready', version: '1.10.0', previous: '1.1.0'});
  const reopened = new Releases(source, () => now);
  await reopened.start();
  assert.equal(reopened.state().phase, 'ready');
  assert.equal(calls.length, 3);
  now += 6 * 60 * 60 * 1000;
  await new Releases(source, () => now).start();
  assert.equal(calls.filter(value => value === 'check').length, 2);
});

test('Falha da rede respeita o intervalo e preserva a opção de voltar', async () => {
  let attempts = 0;
  const {source} = fixture({offered: async () => undefined, check: async () => { attempts++; throw new Error('rede'); }});
  const first = new Releases(source, () => 100000000);
  await first.start();
  assert.deepEqual(first.state(), {phase: 'error', previous: '1.1.0'});
  await new Releases(source, () => 100000000).start();
  assert.equal(attempts, 1);
});

test('Instalar e reverter exigem ação válida e nenhum jogo em execução', async () => {
  let running = true;
  const {source, calls} = fixture({busy: async () => running});
  const releases = new Releases(source, () => 100000000);
  await releases.start();
  await assert.rejects(releases.command('install'), /Feche o jogo/);
  await assert.rejects(releases.command('rollback'), /Feche o jogo/);
  await assert.rejects(releases.command({file: 'C:\\teste.exe'}), /indisponível/);
  assert.equal(releases.applying, false);
  running = false;
  const applied = releases.command('rollback');
  await assert.rejects(releases.command('install'), /indisponível/);
  await applied;
  assert.deepEqual(calls.filter(value => value.startsWith('apply:')), ['apply:1.1.0']);
});

test('Portátil só oferece a página da release e nunca baixa nem aplica instalação', async () => {
  const {source, calls} = fixture({portable: true});
  const releases = new Releases(source, () => 100000000);
  await releases.start();
  assert.deepEqual(releases.state(), {phase: 'release', version: '1.10.0'});
  await assert.rejects(releases.command('install'), /indisponível/);
  await assert.rejects(releases.command('rollback'), /indisponível/);
  await releases.command('release');
  assert.deepEqual(calls, ['save', 'check', 'release:1.10.0']);
});

test('Cache escolhe a versão anterior e recusa arquivo danificado ou ligado fora dele', async t => {
  const dir = await temporary(t);
  const cache = new InstallerCache(path.join(dir, 'updates'));
  const fixture = Buffer.from('instalador fictício');
  const validHash = createHash('sha512').update(fixture).digest('base64');
  const dummy = path.join(dir, 'instalador.exe');
  await fs.writeFile(dummy, fixture);
  await assert.rejects(cache.store('1.1.0', dummy, Buffer.alloc(64).toString('base64')), /inválido/);
  assert.equal(await cache.available('1.1.0'), undefined);
  await cache.store('1.1.0', dummy, validHash);
  await cache.store('1.2.0', dummy, validHash);
  assert.equal(await cache.previous('1.3.0'), '1.2.0');
  const exe = await cache.available('1.2.0', true);
  await fs.writeFile(exe, 'alterado');
  assert.equal(await cache.available('1.2.0', true), undefined);
  await fs.link(dummy, path.join(cache.folder, '1.1.0-atrelado.exe'));
  await assert.rejects(cache.store('1.4.0', dummy, validHash), /inválido/);
  const junction = path.join(dir, 'alias');
  await fs.symlink(cache.folder, junction, 'junction');
  await assert.rejects(new InstallerCache(junction).available('1.2.0'), /inválida/);
});

test('O executável portátil empacotado grava catalog.json ao lado do exe',
  {skip: process.platform !== 'win32' || process.env.TEST_DISTRIBUTION !== '1', timeout: 180000}, async t => {
    const dir = await temporary(t);
    const pkg = require('../package.json');
    const base = `${pkg.build.productName}-${pkg.version}`;
    const exe = path.join(dir, `${base}-Portatil.exe`);
    const installer = `${base}-Instalador.exe`;
    const metadata = await fs.readFile(path.join('release', 'latest.yml'), 'utf8');
    // A versão do manifesto e a do app precisam coincidir, inclusive após trocar de versão.
    assert.ok(metadata.split(/\r?\n/).includes(`version: ${pkg.version}`));
    assert.ok(metadata.split(/\r?\n/).includes(`path: ${installer}`));
    assert.ok(metadata.split(/\r?\n/).includes(`  - url: ${installer}`));
    const installerBytes = await fs.readFile(path.join('release', installer));
    assert.ok(metadata.includes(`sha512: ${createHash('sha512').update(installerBytes).digest('base64')}`));
    await fs.access(path.join('release', `${installer}.blockmap`));
    const resources = path.join('release', 'win-unpacked', 'resources');
    const asar = path.join(resources, 'app.asar');
    const {listPackage, extractFile} = await import('@electron/asar');
    const packaged = JSON.parse(extractFile(asar, 'package.json'));
    assert.equal(packaged.version, pkg.version);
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
    await fs.copyFile(path.join('release', path.basename(exe)), exe);
    // Usa o stub NSIS real numa pasta nova, sem abrir janela nem ler o perfil do usuário.
    await promisify(execFile)(exe, ['--portable-smoke'], {windowsHide: true, timeout: 150000});
    const catalog = JSON.parse(await fs.readFile(path.join(dir, 'dados', 'catalog.json'), 'utf8'));
    assert.equal(catalog.version, 1);
  });

test('Procurar agora ignora o intervalo de seis horas e não repete enquanto baixa', async () => {
  const {source, calls} = fixture({offered: async () => undefined, check: async () => { calls.push('check'); return '1.2.0'; }});
  const releases = new Releases(source, () => 100000000);
  await releases.start();
  assert.equal(releases.state().phase, 'current');
  await releases.start();
  assert.equal(calls.filter(c => c === 'check').length, 1);
  await releases.command('check');
  assert.equal(calls.filter(c => c === 'check').length, 2);
  assert.equal(releases.applying, false);
});
