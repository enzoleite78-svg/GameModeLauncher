// Modo Retrô (v0.5): validação, argumentos e catálogo. Os testes do scanner e do lançamento
// (etapas 3, 4 e 7) também ficam neste arquivo, cada um com pastas temporárias próprias.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');

const load = (entry, external = []) => {
  const mod = {};
  new Function('module', 'require', buildSync({ entryPoints: [entry], bundle: true, platform: 'node', write: false, external })
    .outputFiles[0].text)(mod, id => id === 'electron' ? {} : require(id));
  return mod.exports;
};
const R = load('src/shared/retro.ts');
const { CatalogStore } = load('src/main/catalog.ts');
const tmp = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-retro-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

const emu = (over = {}) => ({ id: 'emu-abcd1234', preset: 'dolphin', name: 'Dolphin', exe: 'C:\\Emu\\Dolphin\\Dolphin.exe',
  args: ['-b', '-e', '{rom}'], workdir: null, systems: ['gc', 'wii'], ...over });
const game = (over = {}) => ({ id: 'r0123456789ab', system: 'gc', title: 'Jogo', tags: [], path: 'E:\\Jogos\\GC\\Jogo.iso',
  files: ['E:\\Jogos\\GC\\Jogo.iso'], size: 10, mtime: 1, added: 1, missing: false, kind: 'rom', emulator: null, hidden: false,
  cover: null, ...over });

test('retrô: sistemas e presets coerentes', () => {
  assert.equal(new Set(R.SYSTEMS.map(s => s.id)).size, R.SYSTEMS.length);
  assert.equal(R.SYSTEMS.at(-1).id, 'ports', 'Ports e Recomps é a última prateleira');
  for (const s of R.SYSTEMS) assert.ok(s.exts.every(e => /^\.[a-z0-9]+$/.test(e)), s.id);
  for (const p of R.EMULATOR_PRESETS) {
    assert.ok(R.validArgs(p.args, p.id), p.id);
    assert.ok(p.systems.every(R.validSystem), p.id);
  }
  for (const id of Object.keys(R.RETROARCH_CORES)) assert.ok(R.validSystem(id), id);
});

test('1.9: todos os emuladores pedem tela cheia e os já cadastrados ganham uma única vez', async t => {
  for (const p of R.EMULATOR_PRESETS) assert.ok(p.args.some(a => /^-(f|F)$|full-?screen/i.test(a)), p.id);
  const dir = tmp(t), now = id => R.presetById(id).args, { argsVersion, ...old } = R.emptyRetro();
  const add = (n, preset, args) => emu({ id: 'emu-0000000' + n, preset, args });
  const saved = { ...old, emulators: [emu(), add(1, 'rpcs3', ['--no-gui', '{rom}']), add(2, 'flycast', ['{rom}']),
    add(3, 'dolphin', ['-e', '{rom}']), add(4, null, ['{rom}']), add(5, 'mgba', ['{rom}'])] };
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ version: 1, library: null, migrated: true,
    userData: { favorites: [], progress: {} }, retro: saved }));
  const open = async () => { const db = new CatalogStore(dir); await db.load(); return db; };
  const db = await open();
  assert.deepEqual(db.retro.emulators.map(e => e.args), [now('dolphin'), now('rpcs3'), now('flycast'), ['-e', '{rom}'], ['{rom}'], ['{rom}']]);
  // Quem volta para janela de propósito, depois da troca, continua em janela.
  await db.saveEmulator(emu());
  const again = await open();
  assert.deepEqual(again.retro.emulators[0].args, ['-b', '-e', '{rom}']);
  assert.deepEqual(again.retro.emulators[1].args, now('rpcs3'));
  assert.equal(R.validRetro({ ...R.emptyRetro(), argsVersion: 'x' }), false);
});

test('retrô: caminhos, argumentos e títulos', () => {
  for (const ok of ['C:\\Jogos\\a b.iso', 'e:/Roms/x.nes', '\\\\nas\\jogos\\x.iso']) assert.equal(R.absPath(ok), true, ok);
  for (const bad of ['jogos\\x.iso', 'C:\\a\\..\\b', 'C:\\a\nb', 'C:\\a|b', '', null, 'x'.repeat(2000)]) assert.equal(R.absPath(bad), false, String(bad));
  assert.equal(R.validArgs(['{rom}'], null), true);
  assert.equal(R.validArgs(['--file={rom}'], null), true);
  assert.equal(R.validArgs([], null), false, 'sem {rom}');
  assert.equal(R.validArgs(['{rom}', '{rom}'], null), false, '{rom} duplicado');
  assert.equal(R.validArgs(['-a\nb', '{rom}'], null), false, 'quebra de linha');
  assert.equal(R.validArgs(['-L', '{core}', '{rom}'], null), false, '{core} só no RetroArch');
  assert.equal(R.validArgs(['-L', '{core}', '{rom}'], 'retroarch'), true);
  assert.deepEqual(R.splitArgs('-b -e "{rom}"  --x "a b" ""'), ['-b', '-e', '{rom}', '--x', 'a b', '']);
  const rom = 'E:\\Meus Jogos\\Zelda "Ed".iso';
  assert.deepEqual(R.buildArgs(['-e', '{rom}'], rom), ['-e', rom], 'caminho chega inteiro, num só argumento');
  assert.deepEqual(R.buildArgs(['--file={rom}'], 'C:\\a b.n64'), ['--file=C:\\a b.n64']);
  assert.deepEqual(R.buildArgs(['-L', '{core}', '{rom}'], 'C:\\x.sfc', 'C:\\RA\\cores\\snes9x_libretro.dll'),
    ['-L', 'C:\\RA\\cores\\snes9x_libretro.dll', 'C:\\x.sfc']);
  assert.throws(() => R.buildArgs(['{core}', '{rom}'], 'C:\\x'));
  assert.equal(R.joinArgs(['-e', 'C:\\a b.iso']), '-e "C:\\a b.iso"');
  assert.deepEqual(R.parseTitle('Super Mario World (USA) (Rev 1) [!].sfc'), { title: 'Super Mario World', tags: ['USA', 'Rev 1', '!'] });
  assert.deepEqual(R.parseTitle('Metroid_Fusion.gba'), { title: 'Metroid Fusion', tags: [] });
  assert.equal(R.parseTitle('(Beta).nes').title, '(Beta)');
});

test('retrô: pontas que não são do título saem; títulos com ponto ficam', () => {
  for (const [file, title] of [['Vale da Torre Azul.side.iso', 'Vale da Torre Azul'], ['CorridaMaluca.ini.iso', 'CorridaMaluca'], ['Novo VALE BROS.side.iso', 'Novo VALE BROS'], ['Vale [ABCE01].side.iso', 'Vale'],
    ['Vale (USA).nkit.iso', 'Vale'], ['Vale.nkit.iso', 'Vale'], ['Vale.wbfs.zip', 'Vale'], ['Vale.iso.part1.rar', 'Vale'], ['Vale.GBA.zip', 'Vale'],
    ['Dr. Vale.iso', 'Dr. Vale'], ['Vale Vol. 2.iso', 'Vale Vol. 2'], ['Vale Vol.2.zip', 'Vale Vol.2'], ['V.A.L.E.R..iso', 'V.A.L.E.R.'], ['Super Vale Bros..zip', 'Super Vale Bros.'], ['Vale v1.3.1.gba', 'Vale v1.3.1'],
    ['Vale - B Side.iso', 'Vale - B Side'], ['Other.side.iso', 'Other.side'], ['The Dark.Side.iso', 'The Dark.Side'], ['.ini.iso', '.ini'], ['Mr. Bin.iso', 'Mr. Bin']]) assert.equal(R.parseTitle(file).title, title, file);
});

test('retrô: validação de emulador, jogo e dados completos', () => {
  assert.equal(R.validEmulator(emu()), true);
  for (const bad of [{ id: 'emu-X' }, { exe: 'C:\\x\\dolphin.bat' }, { exe: 'dolphin.exe' }, { systems: [] }, { systems: ['ps9'] },
    { systems: ['gc', 'gc'] }, { preset: 'nada' }, { args: ['-e'] }, { name: '' }])
    assert.equal(R.validEmulator(emu(bad)), false, JSON.stringify(bad));
  assert.equal(R.validRetroGame(game()), true);
  assert.equal(R.validRetroGame(game({ files: ['E:\\outro.iso'] })), false, 'files inclui path');
  assert.equal(R.validRetroGame(game({ kind: 'port' })), false, 'port precisa estar em ports');
  assert.equal(R.validRetroGame(game({ kind: 'port', system: 'ports', origin: 'n64', path: 'E:\\P\\x.exe', files: ['E:\\P\\x.exe'], args: [] })), true);
  assert.equal(R.validRetroGame(game({ kind: 'port', system: 'ports', origin: 'n64', path: 'E:\\P\\x.exe', files: ['E:\\P\\x.exe'], args: ['{rom}'] })), false);
  const data = { systems: { gc: { dirs: ['E:\\Jogos\\GC'], recursive: true, emulator: 'emu-abcd1234', alt: null } },
    emulators: [emu()], games: [game({ emulator: 'emu-abcd1234' })], play: { r0123456789ab: { favorite: true, sessions: [] } } };
  assert.equal(R.validRetro(data), true);
  assert.equal(R.validRetro({ ...data, emulators: [] }), false, 'referência a emulador inexistente');
  assert.equal(R.validRetro({ ...data, systems: { xx: data.systems.gc } }), false);
  assert.equal(R.validRetro({ ...data, systems: { gc: { ...data.systems.gc, dirs: ['E:\\a', 'e:\\A'] } } }), false, 'pasta repetida');
  assert.equal(R.validRetro({ ...data, games: [game(), game()] }), false, 'id repetido');
});

test('retrô: catálogo grava, remove emulador limpando referências e recusa dado inválido', async t => {
  const dir = tmp(t);
  const db = new CatalogStore(dir);
  await db.load();
  await db.saveEmulator(emu());
  await db.saveRetroSystem('gc', { dirs: ['E:\\Jogos\\GC'], recursive: false, emulator: 'emu-abcd1234', alt: 'emu-abcd1234' });
  await db.saveRetroGames([game({ emulator: 'emu-abcd1234' })]);
  await db.setRetroFavorite('r0123456789ab', true);
  await db.recordRetroSession('r0123456789ab', { start: 1000, end: 61000, durationMs: 60000 });
  await assert.rejects(db.saveRetroSystem('gc', { dirs: ['relativo'], recursive: true, emulator: null, alt: null }));
  await assert.rejects(db.saveRetroSystem('gc', { dirs: [], recursive: true, emulator: 'emu-zzzzzzzz', alt: null }), /inválida/);
  await assert.rejects(db.patchRetroGame('r000000000000', { hidden: true }));
  await db.patchRetroGame('r0123456789ab', { hidden: true });

  const again = new CatalogStore(dir);
  await again.load();
  const r = again.retro;
  assert.equal(r.games[0].hidden, true);
  assert.equal(r.play.r0123456789ab.favorite, true);
  assert.equal(r.play.r0123456789ab.sessions[0].durationMs, 60000);
  assert.equal(again.retroSystem('gc').recursive, false);
  assert.deepEqual(again.retroSystem('snes'), R.emptySystem());

  await again.removeEmulator('emu-abcd1234');
  assert.equal(again.retro.emulators.length, 0);
  assert.deepEqual([again.retroSystem('gc').emulator, again.retroSystem('gc').alt, again.retro.games[0].emulator], [null, null, null]);
  assert.deepEqual(again.retroSystem('gc').dirs, ['E:\\Jogos\\GC'], 'pastas continuam');

  // catálogo com retrô inválido abre em somente leitura (não sobrescreve o arquivo)
  const file = path.join(dir, 'catalog.json');
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  raw.retro.games[0].path = '..\\fora';
  fs.writeFileSync(file, JSON.stringify(raw));
  const broken = new CatalogStore(dir);
  await broken.load();
  assert.equal(broken.snapshot().readOnly, true);
  await assert.rejects(broken.setRetroFavorite('r0123456789ab', false), /somente leitura/);
});

// ---- Etapa 3: scanner ----
const S = load('src/main/retroScan.ts', ['electron']);
const write = (file, text = 'x') => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const cfg = (dirs, recursive = true) => ({ dirs, recursive, emulator: null, alt: null });
const scan = (system, config, previous = [], cache = new Map(), opts = {}) => S.scanSystem(system, config, previous, cache, { stableMs: 30, ...opts });

test('scanner: agrupa .cue/.bin, .m3u com discos e "Disc N"; ignora auxiliares; acha capa', async t => {
  const dir = tmp(t);
  write(path.join(dir, 'Jogo (USA).cue'), 'FILE "Jogo (USA) (Track 1).bin" BINARY\n  TRACK 01 MODE2/2352\nFILE "Jogo (USA) (Track 2).bin" BINARY\nFILE "..\\fora.bin" BINARY');
  write(path.join(dir, 'Jogo (USA) (Track 1).bin'));
  write(path.join(dir, 'Jogo (USA) (Track 2).bin'));
  write(path.join(dir, 'covers', 'Jogo (USA).png'));
  write(path.join(dir, 'FF', 'Final (Disc 1).cue'), 'FILE "Final (Disc 1).bin" BINARY');
  write(path.join(dir, 'FF', 'Final (Disc 1).bin'));
  write(path.join(dir, 'FF', 'Final (Disc 2).cue'), 'FILE "Final (Disc 2).bin" BINARY');
  write(path.join(dir, 'FF', 'Final (Disc 2).bin'));
  write(path.join(dir, 'FF', 'Final.m3u'), '# discos\nFinal (Disc 1).cue\nFinal (Disc 2).cue\n');
  write(path.join(dir, 'Metal (Disc 2).chd'));
  write(path.join(dir, 'Metal (Disc 1).chd'));
  write(path.join(dir, 'Jogo.sav'));
  write(path.join(dir, 'leia-me.txt'));
  write(path.join(dir, '.oculto.chd'));
  const r = await scan('ps1', cfg([dir]));
  const by = Object.fromEntries(r.games.map(g => [g.title, g]));
  assert.deepEqual(Object.keys(by).sort(), ['Final', 'Jogo', 'Metal']);
  assert.equal(by.Jogo.files.length, 3, '.cue + 2 .bin, sem o arquivo fora da pasta');
  assert.deepEqual(by.Jogo.tags, ['USA']);
  assert.equal(by.Jogo.cover, path.join(dir, 'covers', 'Jogo (USA).png'));
  assert.equal(path.basename(by.Final.path), 'Final.m3u');
  assert.equal(by.Final.files.length, 5, '.m3u + 2 .cue + 2 .bin');
  assert.equal(path.basename(by.Metal.path), 'Metal (Disc 1).chd', 'abre o disco 1');
  assert.equal(by.Metal.files.length, 2);
  assert.equal(r.added.length, 3);
  assert.ok(r.games.every(g => R.validRetroGame(g)), 'tudo válido para o catálogo');
  // sem subpastas: FF/ fica de fora, covers/ continua sendo lida
  const flat = await scan('ps1', cfg([dir], false));
  assert.deepEqual(flat.games.map(g => g.title).sort(), ['Jogo', 'Metal']);
  assert.ok(flat.games.find(g => g.title === 'Jogo').cover);
});

test('scanner: espera arquivo em cópia, mantém id quando some/volta/muda de pasta e tira jogos de pastas removidas', async t => {
  const dir = tmp(t), other = tmp(t);
  const rom = path.join(dir, 'Mario.sfc');
  write(rom, 'a');
  // cresce durante a espera de estabilidade: não entra nesta leitura
  const growing = scan('snes', cfg([dir]), [], new Map(), { stableMs: 300 });
  setTimeout(() => fs.appendFileSync(rom, 'mais bytes'), 80);
  assert.equal((await growing).games.length, 0, 'arquivo em cópia esperado');
  const first = (await scan('snes', cfg([dir]))).games;
  assert.equal(first.length, 1);
  const id = first[0].id;
  assert.equal(id, S.gameIdFor('snes', dir.toUpperCase(), rom), 'id não depende de maiúsculas');

  fs.renameSync(rom, path.join(other, 'Mario.sfc'));
  const gone = await scan('snes', cfg([dir]), first);
  assert.deepEqual([gone.games[0].id, gone.games[0].missing], [id, true], 'sumiu: continua no catálogo');
  assert.equal(gone.added.length, 0);

  const moved = await scan('snes', cfg([dir, other]), gone.games);
  assert.deepEqual([moved.games.length, moved.games[0].id, moved.games[0].missing], [1, id, false], 'relocalizado com o mesmo id');
  assert.equal(moved.games[0].path, path.join(other, 'Mario.sfc'));

  const removed = await scan('snes', cfg([dir]), moved.games.map(g => ({ ...g, hidden: true })));
  assert.equal(removed.games.length, 0, 'pasta tirada da lista: o jogo sai');

  const offline = await scan('snes', cfg([path.join(other, 'desconectado')]), [{ ...moved.games[0], path: path.join(other, 'desconectado', 'Mario.sfc'), files: [path.join(other, 'desconectado', 'Mario.sfc')] }]);
  assert.deepEqual(offline.unreachable, [path.join(other, 'desconectado')]);
  assert.equal(offline.games[0].missing, true, 'disco desconectado: jogo preservado como indisponível');
  assert.ok(fs.existsSync(path.join(other, 'Mario.sfc')), 'nada foi movido ou apagado pelo scanner');
});

test('scanner: leitura incremental não relê listas nem espera arquivos que não mudaram', async t => {
  const dir = tmp(t);
  write(path.join(dir, 'A.cue'), 'FILE "A.bin" BINARY');
  write(path.join(dir, 'A.bin'));
  const cache = new Map(), reads = { count: 0 };
  const one = await scan('ps1', cfg([dir]), [], cache, { reads });
  assert.equal(reads.count, 1);
  const started = Date.now();
  const two = await scan('ps1', cfg([dir]), one.games, cache, { reads, stableMs: 5000 });
  assert.equal(reads.count, 1, '.cue inalterado não é relido');
  assert.ok(Date.now() - started < 2000, 'sem espera de estabilidade quando nada mudou');
  assert.deepEqual(two.games, one.games);
  assert.equal(two.added.length, 0);
});

// ---- Etapa 4: lançamento ----
const { RetroLauncher } = load('src/main/retroLaunch.ts', ['electron']);

/** Emulador falso: o próprio Node rodando um script que grava argv e cwd e sai com o código pedido. */
function fakeEmulator(dir) {
  const script = path.join(dir, 'emu.js');
  fs.writeFileSync(script, `require('fs').writeFileSync(process.env.OUT || require('path').join(__dirname, 'out.json'),
    JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd() }));
    const rom = process.argv[process.argv.length - 1];
    setTimeout(() => process.exit(/crash/.test(rom) ? 3 : 0), 60);`);
  return script;
}

async function launcherFixture(t, romName, extra = {}) {
  const dir = tmp(t);
  const script = fakeEmulator(dir);
  const rom = path.join(dir, 'Meus Jogos', romName);
  write(rom, 'rom');
  const db = new CatalogStore(dir);
  await db.load();
  await db.saveEmulator(emu({ id: 'emu-node0001', preset: null, name: 'Falso', exe: process.execPath, args: [script, '--modo', '{rom}'],
    workdir: dir, systems: ['snes'] }));
  await db.saveRetroSystem('snes', { dirs: [path.join(dir, 'Meus Jogos')], recursive: true, emulator: 'emu-node0001', alt: null });
  await db.saveRetroGames([game({ id: 'r00000000000a', system: 'snes', title: 'Jogo', path: rom, files: [rom] })]);
  const events = [];
  let stopped;
  const done = new Promise(r => { stopped = r; });
  const launcher = new RetroLauncher(db, {
    state: s => events.push(s), running: () => events.push('armou F11'), stopped: () => stopped(),
    alive: extra.alive ?? (async () => false), pollMs: 20,
  });
  return { dir, db, launcher, events, done, rom };
}

test('lançamento: argumentos chegam inteiros (espaços, &, % e aspas simples), cwd do perfil e sessão gravada', async t => {
  const f = await launcherFixture(t, "Mario 'Edição' & Cia (Br) %PATH%.sfc");
  await f.launcher.launch('r00000000000a');
  await f.done;
  const out = JSON.parse(fs.readFileSync(path.join(f.dir, 'out.json'), 'utf8'));
  assert.deepEqual(out.argv, ['--modo', f.rom], 'o caminho do jogo é um argumento só, sem shell');
  assert.equal(path.resolve(out.cwd).toLowerCase(), path.resolve(f.dir).toLowerCase());
  assert.deepEqual(f.events.map(e => e.phase ?? e), ['launching', 'running', 'armou F11', 'stopped']);
  assert.equal(f.events.at(-1).error, undefined);
  const play = f.db.retro.play.r00000000000a;
  assert.equal(play.sessions.length, 1);
  assert.ok(play.sessions[0].durationMs > 0);
});

test('lançamento: fechou logo com erro, emulador relançado, faltas com mensagem clara', async t => {
  const crash = await launcherFixture(t, 'crash.sfc');
  await crash.launcher.launch('r00000000000a');
  await crash.done;
  assert.match(crash.events.at(-1).error, /fechou logo ao abrir \(código 3\)/);
  assert.equal(crash.db.retro.play.r00000000000a, undefined, 'sem sessão quando deu erro');

  // relançamento: o processo original saiu, mas outro com o mesmo exe continua vivo por 3 checagens
  let checks = 0;
  const relaunch = await launcherFixture(t, 'ok.sfc', { alive: async () => ++checks <= 3 });
  await relaunch.launcher.launch('r00000000000a');
  await assert.rejects(relaunch.launcher.launch('r00000000000a'), /Já existe/);
  await relaunch.done;
  assert.equal(checks, 4, 'esperou o processo relançado fechar');

  const f = await launcherFixture(t, 'x.sfc');
  await assert.rejects(f.launcher.command('rzzz'), /Jogo inválido/);
  await assert.rejects(f.launcher.command('r00000000000b'), /não encontrado/);
  await assert.rejects(f.launcher.command('r00000000000a', 'emu-outro001'), /não atende/);
  fs.rmSync(f.rom);
  await assert.rejects(f.launcher.command('r00000000000a'), /arquivo do jogo não foi encontrado/);
  write(f.rom, 'rom');
  await f.db.saveRetroSystem('snes', { ...f.db.retroSystem('snes'), emulator: null });
  await f.db.removeEmulator('emu-node0001');
  await assert.rejects(f.launcher.command('r00000000000a'), /Configure um emulador/);
  // RetroArch: {core} vira cores/<core>_libretro.dll ao lado do exe; sem o core, erro claro
  const ra = path.join(f.dir, 'RA', 'retroarch.exe');
  write(ra, '');
  await f.db.saveEmulator(emu({ id: 'emu-retroarc', preset: 'retroarch', name: 'RetroArch', exe: ra, args: ['-L', '{core}', '{rom}'], systems: ['snes'] }));
  await f.db.saveRetroSystem('snes', { ...f.db.retroSystem('snes'), emulator: 'emu-retroarc' });
  await assert.rejects(f.launcher.command('r00000000000a'), /Core snes9x não encontrado/);
  write(path.join(f.dir, 'RA', 'cores', 'snes9x_libretro.dll'), '');
  const cmd = await f.launcher.command('r00000000000a');
  assert.deepEqual(cmd.args, ['-L', path.join(f.dir, 'RA', 'cores', 'snes9x_libretro.dll'), f.rom]);
  assert.equal(cmd.cwd, path.join(f.dir, 'RA'));
});

// A atualização de jogos não leva consigo os mapas opcionais de personalização.
test('v0.6: catálogo v0.5 abre e preserva dados quando o jogo sai da lista', async t => {
  const dir = tmp(t);
  const retro = { ...R.emptyRetro(), games: [game()] };
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({
    version: 1, library: null, migrated: true, onboardingDone: true,
    userData: { favorites: [], progress: {} }, retro,
  }));
  const db = new CatalogStore(dir);
  await db.load();
  assert.deepEqual(db.retro, retro);
  const { id } = game();
  const meta = { title: 'Título próprio', desc: 'Linha 1\nLinha 2', source: 'manual', locked: ['title', 'desc'], rating: 0 };
  const art = { front: { file: 'front-abc.png', source: 'manual', locked: true, w: 1, h: 2 } };
  const profile = { args: ['-f', '{rom}'], shader: null };
  const versions = { manual: { [id]: '' }, primary: { 'gc|jogo': id } };
  const cfg = { ...R.emptySystem(), artDir: 'E:\\Capas', states: null, saves: 'E:\\Saves',
    bios: null, textures: null, shader: 'C:\\RetroArch\\shaders\\crt.slangp' };
  await db.saveRetroSystem('gc', cfg);
  await Promise.all([db.saveRetroMeta(id, meta), db.saveRetroArt(id, art), db.saveRetroProfile(id, profile),
    db.saveRetroVersions(versions), db.saveRetroGames([])]);
  const again = new CatalogStore(dir);
  await again.load();
  assert.deepEqual(again.retro, { ...R.emptyRetro(), systems: { gc: cfg },
    meta: { [id]: meta }, art: { [id]: art }, profiles: { [id]: profile }, versions });
  assert.ok(fs.existsSync(path.join(dir, 'catalog.json')));
});

test('v0.6: rejeita ids, metadados, caminhos, mídia, argumentos e versões inválidos', async t => {
  const db = new CatalogStore(tmp(t));
  const { id } = game();
  const ref = { file: 'front-a.png', source: 'local', locked: false, w: 10, h: 20 };
  for (const patch of [{ year: 1995.5 }, { rating: Infinity }, { desc: 'a'.repeat(4001) },
    { locked: ['path'] }, { ssId: '100' }, { source: 'outro' }]) {
    await assert.rejects(db.saveRetroMeta(id, { source: 'manual', locked: [], ...patch }));
  }
  for (const patch of [{ file: '../front.png' }, { file: 'C:\\capa.png' }, { file: 'CON.png' },
    { file: 'capa.gif' }, { h: 0 }, { locked: 1 }]) {
    await assert.rejects(db.saveRetroArt(id, { front: { ...ref, ...patch } }));
  }
  await assert.rejects(db.saveRetroArt(id, { video: ref }));
  await assert.rejects(db.saveRetroProfile(id, { args: ['-f'] }));
  await assert.rejects(db.saveRetroProfile(id, { args: ['{rom}', '{rom}'] }));
  await assert.rejects(db.saveRetroVersions({ manual: { 42: 'gc|x' }, primary: {} }));
  await assert.rejects(db.saveRetroVersions({ manual: {}, primary: { 'gc|x': 'inválido' } }));
  for (const patch of [{ saves: 'relativo' }, { bios: 'C:\\a\\..\\x' }, { shader: 'C:\\pasta\\jogo.exe' }]) {
    await assert.rejects(db.saveRetroSystem('gc', { ...R.emptySystem(), ...patch }));
  }
  assert.deepEqual(db.retro, R.emptyRetro());
});

test('v0.6: perfil substitui argumentos do emulador e revalida {core} na execução', async t => {
  const f = await launcherFixture(t, 'jogo com espaço.sfc');
  const id = 'r00000000000a';
  await f.db.saveRetroProfile(id, { args: ['--jogo={rom}', 'opção com espaço'] });
  assert.deepEqual((await f.launcher.command(id)).args, ['--jogo=' + f.rom, 'opção com espaço']);
  await f.db.saveRetroProfile(id, { args: ['-L', '{core}', '{rom}'] });
  await assert.rejects(f.launcher.command(id), /não são compatíveis/);
  await f.db.saveRetroProfile(id, {});
  assert.deepEqual((await f.launcher.command(id)).args, [path.join(f.dir, 'emu.js'), '--modo', f.rom]);

  // "Abrir com" outro emulador: os argumentos próprios do jogo NÃO vão junto (eram do emulador de sempre)
  await f.db.saveEmulator(emu({ id: 'emu-outro001', preset: null, name: 'Outro', exe: process.execPath, args: ['--outro', '{rom}'], systems: ['snes'] }));
  await f.db.saveRetroProfile(id, { args: ['--meu', '{rom}'] });
  assert.deepEqual((await f.launcher.command(id)).args, ['--meu', f.rom], 'emulador de sempre usa o perfil');
  assert.deepEqual((await f.launcher.command(id, 'emu-outro001')).args, ['--outro', f.rom], 'Abrir com usa os do outro');
  assert.deepEqual((await f.launcher.command(id, 'emu-node0001')).args, ['--meu', f.rom], 'escolher o mesmo de sempre mantém o perfil');
  assert.equal(R.displayTitle({ meta: { [id]: { title: 'Editado', source: 'manual', locked: ['title'] } } }, { id, title: 'Arquivo' }), 'Editado');
  assert.equal(R.displayTitle({}, { id, title: 'Arquivo' }), 'Arquivo');
});

// ---- Etapa 7: Ports e Recomps (main/retroPorts.ts) ----
test('ports: filtro de exes, 2 níveis, revisão obrigatória, ignorar e tirar da estante', async t => {
  const P = load('src/main/retroPorts.ts', ['electron']);
  const dir = tmp(t), root = path.join(dir, 'Ports');
  for (const f of ['Zelda64Recomp/Zelda64Recompiled.exe', 'Zelda64Recomp/unins000.exe', 'Zelda64Recomp/tools/helper.exe',
    'Zelda64Recomp/_CommonRedist/vcredist_x64.exe', 'Zelda64Recomp/_CommonRedist/qualquer.exe', 'Zelda64Recomp/a/b/fundo-demais.exe',
    'SoH/soh.exe', 'SoH/UnityCrashHandler64.exe', 'SoH/setup.exe', 'SoH/readme.txt', 'solto.exe']) write(path.join(root, f));
  write(path.join(root, 'Zelda64Recomp/Zelda64Recompiled.exe'), 'x'.repeat(500));

  const exes = (await P.findExes(root)).map(f => path.relative(root, f).replace(/\\/g, '/')).sort();
  assert.deepEqual(exes, ['SoH/soh.exe', 'Zelda64Recomp/tools/helper.exe', 'Zelda64Recomp/Zelda64Recompiled.exe', 'solto.exe'].sort(),
    'sem desinstalador/instalador/redist/crash handler e no máximo 2 níveis abaixo');
  const groups = await P.groupPorts(root, await P.findExes(root));
  const zelda = groups.find(g => g.folder.endsWith('Zelda64Recomp'));
  assert.equal(path.basename(zelda.main), 'Zelda64Recompiled.exe', 'o exe com o nome da pasta vem primeiro');
  assert.equal(groups.find(g => g.title === 'solto').folder, root);

  const db = new CatalogStore(dir);
  await db.load();
  await db.saveRetroSystem('ports', { dirs: [root], recursive: true, emulator: null, alt: null });
  let changed = 0;
  const ports = new P.RetroPorts(db, () => changed++);
  let cands = await ports.candidates();
  assert.equal(cands.length, 3);
  assert.equal(db.retro.games.length, 0, 'nada entra na estante sem revisão');

  const z = cands.find(c => c.title === 'Zelda64Recomp');
  const ok = { title: 'Zelda 64: Recompiled', exe: 0, args: '--fullscreen', origin: 'n64', kind: 'recomp' };
  await assert.rejects(ports.confirm('token-falso', ok), /procure de novo/);
  await assert.rejects(ports.confirm(z.token, { ...ok, origin: 'ports' }), /console de origem/);
  await assert.rejects(ports.confirm(z.token, { ...ok, origin: '' }), /console de origem/);
  await assert.rejects(ports.confirm(z.token, { ...ok, kind: 'rom' }), /port ou recomp/);
  await assert.rejects(ports.confirm(z.token, { ...ok, args: '{rom}' }), /Argumentos inválidos/);
  await assert.rejects(ports.confirm(z.token, { ...ok, exe: 9 }), /executável principal/);
  await assert.rejects(ports.confirm(z.token, { ...ok, title: '  ' }), /título/);
  await ports.confirm(z.token, ok);
  const g = db.retro.games[0];
  assert.equal(g.system, 'ports');
  assert.equal(g.origin, 'n64');
  assert.equal(g.kind, 'recomp');
  assert.deepEqual(g.args, ['--fullscreen']);
  assert.equal(path.basename(g.path), 'Zelda64Recompiled.exe');

  cands = await ports.candidates();
  assert.deepEqual(cands.map(c => c.title).sort(), ['SoH', 'solto'], 'a pasta revisada some (o helper.exe junto)');
  await ports.ignore(cands.find(c => c.title === 'solto').token);
  assert.deepEqual((await ports.candidates()).map(c => c.title), ['SoH']);
  assert.equal(db.retro.ignored.length, 1);

  await ports.remove(g.id);
  assert.equal(db.retro.games.length, 0);
  assert.ok(fs.existsSync(g.path), 'tirar da estante não apaga o jogo');
  assert.deepEqual((await ports.candidates()).map(c => c.title).sort(), ['SoH', 'Zelda64Recomp'], 'volta para a revisão');
  await ports.clearIgnored();
  assert.equal((await ports.candidates()).length, 3);
  assert.ok(changed >= 4);

  // Port guardado na pasta de um console: aparece na estante dele e pode voltar para Ports e Recomps.
  const ps2 = path.join(dir, 'PS2');
  for (const f of ['Corrida/corrida.exe', 'pcsx2.exe', 'Outro.iso']) write(path.join(ps2, f));
  await db.saveEmulator({ id: 'emu-0000000a', preset: 'pcsx2', name: 'PCSX2', exe: path.join(ps2, 'pcsx2.exe'), args: ['{rom}'], workdir: null, systems: ['ps2'] });
  await db.saveRetroSystem('ps2', { dirs: [ps2], recursive: true, emulator: null, alt: null });
  await assert.rejects(ports.candidates('inexistente'), /Console inválido/);
  const [c, ...rest] = await ports.candidates('ps2');
  assert.equal(rest.length, 0, 'o emulador junto das ROMs não é um port');
  assert.deepEqual([c.title, c.origin], ['Corrida', 'ps2']);
  await assert.rejects(ports.confirm(c.token, { ...ok, origin: 'ps2', atOrigin: 'sim' }), /onde o jogo aparece/);
  const id = await ports.confirm(c.token, { title: 'Corrida', exe: 0, args: '', origin: 'ps2', kind: 'port', atOrigin: true });
  const R = load('src/shared/retro.ts'), placed = () => db.retro.games.find(x => x.id === id);
  assert.equal(placed().system, 'ports', 'continua abrindo como programa do Windows');
  assert.equal(R.shelfOf(placed()), 'ps2');
  const again = new CatalogStore(dir); await again.load();
  assert.equal(again.retro.games.find(x => x.id === id).atOrigin, true, 'a escolha fica salva');
  await ports.place(id, false);
  assert.equal(R.shelfOf(placed()), 'ports');
  await assert.rejects(ports.place('r000000000000', true), /não encontrado/);

  // o scanner só marca "missing" nos ports (nunca os cria)
  const S2 = load('src/main/retroScan.ts', ['electron']);
  const port = game({ id: 'r00000000000c', system: 'ports', origin: 'n64', kind: 'port', path: path.join(root, 'sumiu.exe'), files: [path.join(root, 'sumiu.exe')], args: [] });
  const res = await S2.scanSystem('ports', db.retroSystem('ports'), [port], new Map());
  assert.equal(res.games.length, 1);
  assert.equal(res.games[0].missing, true);
});

test('lançamento: port roda o próprio exe com os argumentos e cwd = pasta do exe', async t => {
  const dir = tmp(t);
  const script = fakeEmulator(dir);
  const db = new CatalogStore(dir);
  await db.load();
  const exe = process.execPath;
  await db.saveRetroGames([game({ id: 'r00000000000d', system: 'ports', origin: 'n64', kind: 'port', path: exe, files: [exe], args: [script, '--janela', 'a b'] })]);
  let stopped;
  const done = new Promise(r => { stopped = r; });
  const launcher = new RetroLauncher(db, { state: () => {}, running: () => {}, stopped: () => stopped(), alive: async () => false, pollMs: 20 });
  await launcher.launch('r00000000000d');
  await done;
  const out = JSON.parse(fs.readFileSync(path.join(dir, 'out.json'), 'utf8'));
  assert.deepEqual(out.argv, ['--janela', 'a b']);
  assert.equal(path.resolve(out.cwd).toLowerCase(), path.dirname(exe).toLowerCase());
  assert.equal(db.retro.play.r00000000000d.sessions.length, 1);
});

module.exports = { load, tmp, emu, game };

// ---- Etapa 6: modelos .glb do usuário (main/retroModels.ts) ----
const glb = (size = 64, version = 2) => { const b = Buffer.alloc(size); b.write('glTF', 0, 'latin1'); b.writeUInt32LE(version, 4); b.writeUInt32LE(size, 8); return b; };

test('modelos: bytes mágicos, tamanho, ids aceitos, ajustes, servir e remover', async t => {
  const { RetroModels, glbHeaderOk, validModelOptions } = load('src/main/retroModels.ts', ['electron']);
  const dir = tmp(t), src = path.join(dir, 'src');
  fs.mkdirSync(src);
  let changed = 0;
  const m = new RetroModels(path.join(dir, 'user'), () => changed++);

  assert.equal(glbHeaderOk(glb(), 64), true);
  assert.equal(glbHeaderOk(glb(64, 1), 64), false, 'só glTF 2');
  assert.equal(glbHeaderOk(glb(), 65), false, 'tamanho declarado ≠ arquivo');
  for (const ok of [{}, { girar: 90 }, { escala: 1.5, controle: { girar: -90 } }]) assert.equal(validModelOptions(ok), true, JSON.stringify(ok));
  for (const bad of [null, [], { girar: 999 }, { escala: 0 }, { x: 1 }, { controle: { girar: 'a' } }, { controle: { y: 1 } }])
    assert.equal(validModelOptions(bad), false, JSON.stringify(bad));

  const good = path.join(src, 'n64 meu.glb'), fake = path.join(src, 'falso.glb'), gltf1 = path.join(src, 'v1.glb');
  fs.writeFileSync(good, glb(128));
  fs.writeFileSync(fake, Buffer.from('não é glb, só texto qualquer'));
  fs.writeFileSync(gltf1, glb(64, 1));
  await assert.rejects(m.importFile(fake, 'n64', 'console'), /não é um \.glb válido/);
  await assert.rejects(m.importFile(gltf1, 'n64', 'console'), /não é um \.glb válido/);
  await assert.rejects(m.importFile(good, '../n64', 'console'), /Console inválido/);
  await assert.rejects(m.importFile(good, 'n64', 'tudo'), /Parte inválida/);
  // limite de 64 MB (arquivo de 64 MB + 1 byte criado com truncate)
  const big = path.join(src, 'grande.glb');
  fs.closeSync(fs.openSync(big, 'w')); fs.truncateSync(big, 64 * 1024 * 1024 + 1);
  await assert.rejects(m.importFile(big, 'n64', 'console'), /64 MB/);

  await m.importFile(good, 'n64', 'console');
  await m.importFile(good, 'n64', 'controle');
  assert.ok(fs.existsSync(good), 'o original do usuário fica onde estava');
  assert.deepEqual(fs.readdirSync(path.join(dir, 'user', 'modelos')).sort(), ['n64-controle.glb', 'n64.glb']);
  await m.setOptions('n64', { girar: 90, controle: { girar: 180 } });
  await assert.rejects(m.setOptions('n64', { girar: 'x' }), /Ajustes inválidos/);
  const list = await m.list();
  assert.ok(list.n64.console > 0 && list.n64.controle > 0);
  assert.deepEqual(list.n64.options, { girar: 90, controle: { girar: 180 } });

  const res = await m.serve(new URL('gameimg://model/n64/controle'));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.equal(Buffer.from(await res.arrayBuffer()).length, 128);
  assert.equal((await m.serve(new URL('gameimg://model/xyz'))).status, 404, 'id fora de SYSTEMS');
  assert.equal((await m.serve(new URL('gameimg://model/snes'))).status, 404, 'sem modelo');
  assert.equal(await m.serve(new URL('gameimg://retro/x/cover')), null, 'não é dele');

  fs.writeFileSync(path.join(dir, 'user', 'modelos', 'n64.json'), '{"girar": 9999}');
  assert.deepEqual((await m.list()).n64.options, {}, 'json inválido vira sem ajuste');
  await m.remove('n64', 'console');
  assert.deepEqual(fs.readdirSync(path.join(dir, 'user', 'modelos')), ['n64-controle.glb'], 'remover console leva o .json junto');
  await m.remove('n64', 'controle');
  assert.deepEqual(await m.list(), {});
  assert.ok(fs.existsSync(good));
  assert.ok(changed >= 5);
});

test('continuar: acha o estado pelo nome ou pela sessão, abre com o argumento do emulador e nunca usa o de outro jogo', async t => {
  const { findResume, resumeView } = load('src/main/retroResume.ts', ['electron']);
  const dir = tmp(t), emuDir = path.join(dir, 'PCSX2'), states = path.join(emuDir, 'sstates');
  const known = { documents: path.join(dir, 'doc'), roaming: path.join(dir, 'roam'), local: path.join(dir, 'loc') };
  const g = game({ id: 'r00000000000a', system: 'ps2', title: 'Corrida', path: path.join(dir, 'Corrida.iso'), files: [path.join(dir, 'Corrida.iso')] });
  const pcsx2 = emu({ preset: 'pcsx2', exe: path.join(emuDir, 'pcsx2-qt.exe'), systems: ['ps2'] });
  const put = (name, at) => { write(path.join(states, name), 'estado'); fs.utimesSync(path.join(states, name), at / 1000, at / 1000); return path.join(states, name); };
  assert.equal(await findResume(g, pcsx2, [], null, known), null);
  put('SLUS-00002 (BBBBBBBB).01.p2s', 9_000_000);
  const sessions = [{ steamId64: null, start: 1_000_000, end: 2_000_000, durationMs: 1_000_000 }];
  assert.equal(await findResume(g, pcsx2, sessions, null, known), null, 'estado de outro jogo fica de fora');
  put('SLUS-00001 (AAAAAAAA).01.p2s', 1_500_000);
  const newest = put('SLUS-00001 (AAAAAAAA).02.p2s', 3_000_000);
  const found = await findResume(g, pcsx2, sessions, null, known);
  assert.deepEqual(found, { file: newest, at: 3_000_000, args: ['-statefile', newest] });
  assert.deepEqual(await resumeView(found), { at: 3_000_000, thumb: undefined });
  const gba = game({ id: 'r00000000000b', system: 'gba', path: path.join(dir, 'Aventura.gba'), files: [] });
  write(path.join(dir, 'Aventura.ss1'), 'x');
  assert.equal((await findResume(gba, emu({ preset: 'mgba', exe: path.join(dir, 'mgba.exe') }), [], null, known)).args[0], '-t');
  assert.equal(await findResume(gba, emu({ preset: 'retroarch', exe: path.join(dir, 'retroarch.exe') }), [], null, known), null);
});

test('continuar no RetroArch: usa o estado mais novo do núcleo certo, sem tocar nos arquivos da pessoa', async t => {
  const { findRetroArchResume, resumeView } = load('src/main/retroResume.ts', ['electron']);
  const dir = tmp(t), exe = path.join(dir, 'RA', 'retroarch.exe'), cfg = path.join(dir, 'RA', 'retroarch.cfg');
  const g = game({ id: 'r00000000000a', system: 'snes', path: path.join(dir, 'Roms', 'Aventura.sfc'), files: [] });
  const core = 'snes9x_libretro.dll', find = (c = core) => findRetroArchResume(g, exe, c, path.join(dir, 'roam'));
  const put = (name, at, folder = path.join('RA', 'states', 'Snes9x')) => { const f = path.join(dir, folder, name); write(f, 'estado'); fs.utimesSync(f, at, at); return f; };
  assert.equal(await find(), null, 'sem configuração');
  write(cfg, 'savestate_directory = ":\\states"\n');
  put('Aventura.state1', 1000);
  assert.equal(await find(), null, 'sem o nome do núcleo não dá para saber a pasta');
  write(path.join(dir, 'RA', 'info', 'snes9x_libretro.info'), 'corename = "Snes9x"\n');
  assert.deepEqual((await find()).args, ['-e', '1']);
  put('Aventura.state', 2000);
  const zero = await find();
  assert.deepEqual(zero.args, ['-e', '0']);
  assert.match(zero.entry, /Aventura\.state0\.entry$/);
  put('Aventura 2.state3', 9000); put('Aventura.state5', 9000, path.join('RA', 'states', 'bsnes')); put('Aventura.state.png', 9000); put('Aventura.state7.entry', 9000);
  assert.deepEqual((await find()).args, ['-e', '0'], 'outro jogo, outro núcleo e imagens ficam de fora');
  const auto = put('Aventura.state.auto', 3000);
  assert.equal((await find()).file, auto);
  put('Aventura.state0.entry', 1);
  assert.deepEqual((await find()).args, ['-e', '1'], 'não disputa um .entry que já existe');
  write(auto + '.png', 'imagem');
  assert.match((await resumeView(await find())).thumb, /^data:image\/png/);
  write(cfg, 'cheevos_enable = "true"\ncheevos_hardcore_mode_enable = "true"\n');
  assert.equal(await find(), null, 'hardcore não carrega estados');
  write(cfg, 'savestates_in_content_dir = "true"\nsort_savestates_enable = "false"\n');
  put('Aventura.state2', 5000, 'Roms');
  assert.deepEqual((await find()).args, ['-e', '2']);
  write(cfg, 'sort_savestates_by_content_enable = "true"\nsort_savestates_enable = "true"\n');
  put('Aventura.state4', 5000, path.join('RA', 'states', 'Roms', 'Snes9x'));
  assert.deepEqual((await find()).args, ['-e', '4']);
  assert.equal(await find(null), null);
});

test('retrô: pasta de saves sugerida vem do emulador e só vale quando confirmada', async () => {
  const { RetroService } = load('src/main/retro.ts', ['electron']);
  const systems = { gc: { ...R.emptySystem(), emulator: 'emu-abcd1234' }, wii: { ...R.emptySystem(), emulator: 'emu-abcd1234' }, snes: R.emptySystem() };
  let places = [{ slug: 'gamecube', label: '', folder: 'D:\\D\\GC' }, { slug: 'wii', label: '', folder: 'D:\\D\\Wii' }, { slug: 'states', label: '', folder: 'D:\\D\\StateSaves' }];
  const catalog = { retro: { emulators: [emu()], games: [], systems }, retroSystem: id => systems[id], saveRetroSystem: async (id, cfg) => { systems[id] = cfg; } };
  const s = new RetroService(catalog, () => {}, () => {}, { list: async () => ({}) }, () => ({}), async () => ({ places }));
  assert.deepEqual(await s.folderHints('gc'), { emulator: 'Dolphin', saves: 'D:\\D\\GC', states: 'D:\\D\\StateSaves' });
  assert.equal((await s.folderHints('wii')).saves, 'D:\\D\\Wii');
  assert.equal(await s.folderHints('snes'), null, 'sem emulador não há sugestão');
  assert.equal(systems.wii.saves ?? null, null);
  await s.folder('wii', 'saves', 'use');
  assert.equal(systems.wii.saves, 'D:\\D\\Wii');
  assert.equal(systems.gc.saves ?? null, null);
  places = [];
  await assert.rejects(s.folder('gc', 'saves', 'use'), /Não encontrei/);
  await assert.rejects(s.folder('wii', 'bios', 'use'), /Não encontrei/);
  assert.equal(systems.wii.saves, 'D:\\D\\Wii', 'falha não apaga a escolha');
  // Busca automática: só preenche o vazio, respeita a escolha e o "Esquecer".
  places = [{ slug: 'gamecube', label: '', folder: 'D:\\D\\GC' }, { slug: 'wii', label: '', folder: 'D:\\D\\Outra' }, { slug: 'states', label: '', folder: 'D:\\D\\StateSaves' }];
  assert.deepEqual(await s.fillFolders(), ['Saves', 'Save states']);
  assert.equal(systems.gc.saves, 'D:\\D\\GC'); assert.equal(systems.wii.saves, 'D:\\D\\Wii'); assert.equal(systems.wii.states, 'D:\\D\\StateSaves'); assert.equal(systems.snes.saves ?? null, null);
  await s.folder('gc', 'saves', 'clear');
  assert.deepEqual(await s.fillFolders(), []); assert.equal(systems.gc.saves, null);
  // Trocar de emulador troca a pasta que era do anterior e mantém a escolhida à mão.
  systems.wii.saves = 'D:\\Minha'; systems.wii.states = 'D:\\D\\StateSaves';
  await s.setSystem('wii', { emulator: null });
  assert.equal(systems.wii.saves, 'D:\\Minha'); assert.equal(systems.wii.states, null);
  await s.setSystem('wii', { emulator: 'emu-abcd1234' });
  assert.equal(systems.wii.saves, 'D:\\Minha'); assert.equal(systems.wii.states, 'D:\\D\\StateSaves');
});
