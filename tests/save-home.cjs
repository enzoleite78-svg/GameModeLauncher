// Pasta única de saves (v1.5): layouts dos nove emuladores, cópia conferida e desfazer, com arquivos fictícios.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');

function load(entry) {
  const mod = {};
  const source = buildSync({ entryPoints: [`src/main/${entry}.ts`], bundle: true, platform: 'node', write: false }).outputFiles[0].text;
  new Function('module', 'exports', 'require', source)(mod, {}, require);
  return mod.exports;
}
const { SaveHome } = load('saveHome');
const { findLayout, qtEscape, qtUnescape, writeEntries, readEntry } = load('saveLayouts');

function setup(t, preset, exeName = preset + '.exe') {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'save-home-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const at = (...p) => path.join(dir, ...p);
  const put = (file, text, when) => {
    fs.mkdirSync(path.dirname(at(file)), { recursive: true });
    fs.writeFileSync(at(file), text);
    if (when) fs.utimesSync(at(file), when, when);
  };
  const read = file => fs.readFileSync(at(file), 'utf8');
  put(`App/${exeName}`, '');
  fs.mkdirSync(at('Saves'));
  const emu = { id: 'emu-00000001', preset, name: preset, exe: at('App', exeName), args: ['{rom}'], workdir: null, systems: ['x'] };
  const state = { running: false, registry: {}, roms: [], systems: {}, emulators: [emu] };
  const machine = { documents: at('Docs'), roaming: at('Roaming'), local: at('Local'), registry: async (_, v) => state.registry[v] ?? null, env: () => undefined };
  const make = () => new SaveHome({ file: at('save-home.json'), machine, emulators: () => state.emulators, roms: () => state.roms, running: () => state.running,
    systems: () => state.systems, saveSystem: async (id, c) => { state.systems[id] = c; }, forbidden: () => [at('Proibida')], progress: () => {} });
  const home = make();
  const move = async (undo = false, id = emu.id) => { const r = await home.review(id, undo); return { review: r, result: await home.apply(r.token) }; };
  return { at, put, read, emu, state, machine, home, make, move, root: at('Saves') };
}
const OLD = new Date('2026-01-01'), NEW = new Date('2026-06-01'), NEWER = new Date('2026-09-01');
const slash = p => p.replace(/\\/g, '/');

test('PCSX2: copia, confere, muda só as duas pastas e desfaz trazendo o progresso novo', async t => {
  const { at, put, read, home, move, emu, make, root } = setup(t, 'pcsx2', 'pcsx2-qt.exe');
  const ini = '[UI]\r\nTheme = x\r\n[Folders]\r\nBios = E:\\Bios\r\nSavestates = sstates\r\nMemoryCards = memcards\r\n\r\n[EmuCore]\r\nMemoryCards = outra seção\r\n';
  put('Docs/PCSX2/inis/PCSX2.ini', ini);
  put('Docs/PCSX2/memcards/Mcd001.ps2', 'cartão', NEW);
  put('Docs/PCSX2/sstates/SLUS (1).00.p2s', 'estado', NEW);
  await assert.rejects(home.review(emu.id, false), /Escolha a pasta/);
  await home.setRoot(root);
  const { review, result } = await move();
  assert.equal(review.copyFiles, 2);
  assert.deepEqual(result, { copied: 2, replaced: 0, kept: 0, left: 0, unlinked: 0 });
  assert.equal(read('Saves/PCSX2/Memory Cards/Mcd001.ps2'), 'cartão');
  assert.equal(fs.statSync(at('Saves/PCSX2/Memory Cards/Mcd001.ps2')).mtimeMs, NEW.getTime());
  assert.equal(read('Docs/PCSX2/memcards/Mcd001.ps2'), 'cartão', 'o original fica');
  assert.equal(read('Docs/PCSX2/inis/PCSX2.ini'), ini.replace('= sstates', '= ' + at('Saves', 'PCSX2', 'Save States')).replace('= memcards', '= ' + at('Saves', 'PCSX2', 'Memory Cards')));
  assert.equal(read('Docs/PCSX2/inis/PCSX2.ini.launcher-saves-bak'), ini);
  assert.equal((await make().state()).items[0].status, 'moved', 'vale depois de reabrir');
  await assert.rejects(home.review(emu.id, false), /já estão/);
  await assert.rejects(home.setRoot(at('Docs')), /Desfaça/);
  assert.equal(await home.statesDir(emu), at('Saves', 'PCSX2', 'Save States'));

  put('Saves/PCSX2/Memory Cards/Mcd001.ps2', 'progresso novo', NEWER);
  const back = await move(true);
  assert.deepEqual(back.result, { copied: 1, replaced: 1, kept: 0, left: 0, unlinked: 0 });
  assert.equal(read('Docs/PCSX2/memcards/Mcd001.ps2'), 'progresso novo');
  assert.equal(read('Docs/PCSX2/inis/PCSX2.ini'), ini, 'a configuração volta byte a byte');
  assert.equal(read('Saves/PCSX2/Memory Cards/Mcd001.ps2'), 'progresso novo', 'a pasta única continua');
  const kept = fs.readdirSync(at('Saves', 'Versões anteriores'), { recursive: true }).filter(f => f.endsWith('Mcd001.ps2'));
  assert.equal(kept.length, 1);
  assert.equal(fs.readFileSync(at('Saves', 'Versões anteriores', kept[0]), 'utf8'), 'cartão', 'o save substituído foi guardado');
  assert.equal((await home.state()).items[0].status, 'ready');
});

test('versões diferentes: vale a mais nova, sem perder a outra', async t => {
  const { put, read, at, home, move, root } = setup(t, 'pcsx2');
  put('Docs/PCSX2/inis/PCSX2.ini', '[Folders]\nMemoryCards = memcards\nSavestates = sstates\n');
  put('Docs/PCSX2/memcards/a.ps2', 'velho', OLD); put('Saves/PCSX2/Memory Cards/a.ps2', 'recente', NEW);
  put('Docs/PCSX2/memcards/b.ps2', 'recente', NEW); put('Saves/PCSX2/Memory Cards/b.ps2', 'velho', OLD);
  put('Docs/PCSX2/memcards/c.ps2', 'igual', OLD); put('Saves/PCSX2/Memory Cards/c.ps2', 'igual', NEW);
  await home.setRoot(root);
  const { result } = await move();
  assert.deepEqual(result, { copied: 1, replaced: 1, kept: 1, left: 0, unlinked: 0 });
  assert.equal(read('Saves/PCSX2/Memory Cards/a.ps2'), 'recente');
  assert.equal(read('Saves/PCSX2/Memory Cards/b.ps2'), 'recente');
  assert.equal(read('Docs/PCSX2/memcards/a.ps2'), 'velho');
  assert.equal(fs.readdirSync(at('Saves', 'Versões anteriores'), { recursive: true }).filter(f => f.endsWith('b.ps2')).length, 1);
});

test('nada muda com o emulador aberto, revisão vencida, configuração alterada, atalho ou pasta ruim', async t => {
  const { put, read, at, home, move, emu, state, root } = setup(t, 'pcsx2');
  const ini = '[Folders]\nMemoryCards = memcards\nSavestates = sstates\n';
  put('Docs/PCSX2/inis/PCSX2.ini', ini);
  put('Docs/PCSX2/memcards/a.ps2', 'x');
  await assert.rejects(home.setRoot(path.parse(root).root), /disco inteiro/);
  fs.mkdirSync(at('Proibida/dentro'), { recursive: true });
  await assert.rejects(home.setRoot(at('Proibida/dentro')), /do sistema/);
  await assert.rejects(home.setRoot(at('com;ponto')), /mais simples/);
  await home.setRoot(root);
  const r = await home.review(emu.id, false);
  state.running = true;
  await assert.rejects(home.apply(r.token), /Feche o/);
  state.running = false;
  await assert.rejects(home.apply(r.token), /expirou/);
  const again = await home.review(emu.id, false);
  put('Docs/PCSX2/inis/PCSX2.ini', ini + 'x = 1\n');
  await assert.rejects(home.apply(again.token), /mudou desde a revisão/);
  assert.equal(read('Docs/PCSX2/inis/PCSX2.ini'), ini + 'x = 1\n');
  assert.equal((await home.state()).items[0].status, 'ready');
  fs.symlinkSync(at('Proibida'), at('Docs/PCSX2/memcards/atalho'), 'junction');
  await assert.rejects(home.review(emu.id, false), /atalho/);
  fs.unlinkSync(at('Docs/PCSX2/memcards/atalho'));
  await move();
  fs.renameSync(at('Saves'), at('Desconectado'));
  await assert.rejects(home.ensureAvailable(emu), /não está disponível/);
});

test('duas instalações do mesmo emulador não misturam os memory cards', async t => {
  const { put, read, home, move, emu, state, root } = setup(t, 'pcsx2');
  const ini = '[Folders]\nMemoryCards = memcards\nSavestates = sstates\n';
  put('Docs/PCSX2/inis/PCSX2.ini', ini); put('Docs/PCSX2/memcards/Mcd001.ps2', 'um');
  put('App2/portable.ini', ''); put('App2/inis/PCSX2.ini', ini); put('App2/memcards/Mcd001.ps2', 'dois');
  state.emulators.push({ ...emu, id: 'emu-00000002', exe: path.join(path.dirname(path.dirname(emu.exe)), 'App2', 'pcsx2.exe') });
  await home.setRoot(root);
  await move(); await move(false, 'emu-00000002');
  assert.equal(read('Saves/PCSX2/Memory Cards/Mcd001.ps2'), 'um');
  assert.equal(read('Saves/PCSX2 (2)/Memory Cards/Mcd001.ps2'), 'dois');
});

test('DuckStation: continua reconhecido quando regrava o caminho de forma relativa', async t => {
  const { put, read, at, home, move, root } = setup(t, 'duckstation');
  put('Local/DuckStation/settings.ini', '[MemoryCards]\nCard1Type = PerGameTitle\n');
  put('Local/DuckStation/memcards/Jogo_1.mcd', 'ps1');
  await home.setRoot(root);
  await move();
  assert.equal(read('Saves/DuckStation/Memory Cards/Jogo_1.mcd'), 'ps1');
  const file = at('Local/DuckStation/settings.ini');
  fs.writeFileSync(file, read('Local/DuckStation/settings.ini').replaceAll(at(), path.relative(path.dirname(file), at())));
  assert.equal((await home.state()).items[0].status, 'moved');
  await move(true);
  assert.equal(readEntry(read('Local/DuckStation/settings.ini'), 'ini', 'MemoryCards', 'Directory'), null);
});

test('RetroArch: pasta própria com núcleos, ou saves ao lado da ROM na ida e na volta', async t => {
  const { put, read, at, home, move, state, emu, root } = setup(t, 'retroarch');
  put('App/retroarch.cfg', 'savefile_directory = ":\\saves"\r\nsavestates_in_content_dir = "true"\r\nsavestate_directory = "default"\r\n');
  put('App/saves/Snes9x/Jogo.srm', 's');
  put('Roms/Jogo.sfc', 'rom'); put('Roms/Jogo.state1', 'e1', OLD); put('Roms/Snes9x/Jogo.state', 'e0'); put('Roms/Outro.state1', 'não é da estante'); put('Roms/Jogo.txt', 'nota');
  state.roms = [at('Roms/Jogo.sfc')];
  state.systems = { snes: { dirs: [], recursive: true, emulator: emu.id, alt: null, saves: at('App/saves') } };
  await home.setRoot(root);
  const { result } = await move();
  assert.equal(result.copied, 3);
  assert.equal(read('Saves/RetroArch/Saves/Snes9x/Jogo.srm'), 's');
  assert.equal(read('Saves/RetroArch/Save States/Jogo.state1'), 'e1');
  assert.equal(read('Saves/RetroArch/Save States/Snes9x/Jogo.state'), 'e0');
  assert.match(read('App/retroarch.cfg'), /savestates_in_content_dir = "false"\r\n/);
  assert.equal(state.systems.snes.saves, at('Saves/RetroArch/Saves'), 'o backup do launcher acompanha');
  assert.equal(state.systems.snes.states, at('Saves/RetroArch/Save States'));
  put('Saves/RetroArch/Save States/Jogo.state1', 'novo', NEW); put('Saves/RetroArch/Save States/Sumiu.state1', 'sem jogo');
  const back = await move(true);
  assert.equal(back.result.left, 1);
  assert.equal(read('Roms/Jogo.state1'), 'novo');
  assert.equal(state.systems.snes.saves, at('App/saves'));
  assert.equal(state.systems.snes.states, null);
  assert.equal(read('App/retroarch.cfg'), 'savefile_directory = ":\\saves"\r\nsavestates_in_content_dir = "true"\r\nsavestate_directory = "default"\r\n');
});

test('mGBA: cria a configuração quando ainda não existe', async t => {
  const { put, read, at, home, move, state, root } = setup(t, 'mgba');
  fs.mkdirSync(at('Roaming/mGBA'), { recursive: true });
  put('Roms/Jogo.gba', 'rom'); put('Roms/Jogo.sav', 'save'); put('Roms/Jogo.ss1', 'estado');
  state.roms = [at('Roms/Jogo.gba')];
  await home.setRoot(root);
  await move();
  assert.equal(read('Saves/mGBA/Saves/Jogo.sav'), 'save');
  assert.equal(read('Roaming/mGBA/config.ini').split(/\r?\n/)[0], '[ports.qt]');
  assert.equal((await home.state()).items[0].status, 'moved');
});

test('Dolphin: GameCube muda de JAP/Card A para Card A/JPN, e a volta refaz', async t => {
  const { put, read, home, move, at, root } = setup(t, 'dolphin');
  const ini = '[Core]\nGFXBackend = Vulkan\n[General]\nX = 1\n';
  put('Roaming/Dolphin Emulator/Config/Dolphin.ini', ini);
  put('Roaming/Dolphin Emulator/GC/JAP/Card A/01-GAME.gci', 'jp'); put('Roaming/Dolphin Emulator/GC/USA/Card A/01-GAME.gci', 'us');
  put('Roaming/Dolphin Emulator/GC/MemoryCardA.USA.raw', 'raw'); put('Roaming/Dolphin Emulator/GC/SRAM.raw', 'fora');
  put('Roaming/Dolphin Emulator/Wii/title/00010000/data.bin', 'wii');
  await home.setRoot(root);
  await move();
  assert.equal(read('Saves/Dolphin/GameCube/Card A/JPN/01-GAME.gci'), 'jp');
  assert.equal(read('Saves/Dolphin/GameCube/Card A/USA/01-GAME.gci'), 'us');
  assert.equal(read('Saves/Dolphin/GameCube/MemoryCardA.USA.raw'), 'raw');
  assert.equal(read('Saves/Dolphin/Wii/title/00010000/data.bin'), 'wii');
  assert.ok(!fs.existsSync(at('Saves/Dolphin/GameCube/SRAM.raw')));
  const cfg = read('Roaming/Dolphin Emulator/Config/Dolphin.ini');
  assert.equal(readEntry(cfg, 'ini', 'Core', 'GCIFolderAPath'), slash(at('Saves/Dolphin/GameCube/Card A')));
  assert.equal(readEntry(cfg, 'ini', 'General', 'NANDRootPath'), slash(at('Saves/Dolphin/Wii')));
  put('Saves/Dolphin/GameCube/Card A/JPN/01-GAME.gci', 'jp novo', NEWER.getTime() > Date.now() ? undefined : new Date());
  await move(true);
  assert.equal(read('Roaming/Dolphin Emulator/GC/JAP/Card A/01-GAME.gci'), 'jp novo');
  assert.equal(read('Roaming/Dolphin Emulator/Config/Dolphin.ini'), ini);
});

test('Cemu, RPCS3, 3DS e PPSSPP: a pasta inteira vai e a configuração volta como era', async t => {
  for (const [preset, exe, config, before, files, check, extra] of [
    ['cemu', 'Cemu.exe', 'Roaming/Cemu/settings.xml', '<?xml version="1.0"?>\n<content>\n    <mlc_path></mlc_path>\n</content>\n',
      { 'Roaming/Cemu/mlc01/usr/save/00050000/a.bin': 'Saves/Cemu/mlc01/usr/save/00050000/a.bin' }, r => new RegExp(`<mlc_path>${slash(r)}/Cemu/mlc01</mlc_path>`)],
    ['rpcs3', 'rpcs3.exe', 'App/config/vfs.yml', null,
      { 'App/dev_hdd0/home/00000001/savedata/X/DATA': 'Saves/RPCS3/dev_hdd0/home/00000001/savedata/X/DATA' }, r => new RegExp(`^"/dev_hdd0/": "${slash(r)}/RPCS3/dev_hdd0/"$`, 'm'), 'App/config/config.yml'],
    ['rpcs3', 'rpcs3.exe', 'App/config/vfs.yml', '$(EmulatorDir): ""\n/dev_hdd0/: $(EmulatorDir)dev_hdd0/\n/dev_hdd1/: $(EmulatorDir)dev_hdd1/\n',
      { 'App/dev_hdd0/game/X/a': 'Saves/RPCS3/dev_hdd0/game/X/a' }, r => new RegExp(`^/dev_hdd0/: "${slash(r)}/RPCS3/dev_hdd0/"$`, 'm')],
    ['azahar', 'azahar.exe', 'Roaming/Azahar/config/qt-config.ini', '[Data%20Storage]\nuse_custom_storage\\default=true\nuse_custom_storage=false\nsdmc_directory\\default=false\nsdmc_directory=C:\\\\velho/\n\n[Core]\nx=1\n',
      { 'Roaming/Azahar/sdmc/Nintendo 3DS/a': 'Saves/Azahar/sdmc/Nintendo 3DS/a', 'Roaming/Azahar/nand/b': 'Saves/Azahar/nand/b' }, () => /use_custom_storage\\default=false\nuse_custom_storage=true/],
    ['azahar', 'citra-qt.exe', 'Roaming/Citra/config/qt-config.ini', '[Data%20Storage]\nuse_custom_storage=false\n',
      { 'Roaming/Citra/sdmc/a': 'Saves/Citra/sdmc/a' }, () => /sdmc_directory=/],
    ['ppsspp', 'PPSSPPWindows64.exe', 'App/installed.txt', null,
      { 'App/memstick/PSP/SAVEDATA/ULUS/DATA.BIN': 'Saves/PPSSPP/PSP/SAVEDATA/ULUS/DATA.BIN' }, r => new RegExp(`^${slash(r)}/PPSSPP$`)],
  ]) {
    const { put, read, at, home, move, root } = setup(t, preset, exe);
    if (before !== null) put(config, before);
    if (extra) put(extra, '');
    for (const file of Object.keys(files)) put(file, file);
    await home.setRoot(root);
    await move();
    for (const [from, to] of Object.entries(files)) { assert.equal(read(to), from); assert.equal(read(from), from); }
    assert.match(read(config), check(root), preset);
    assert.equal((await home.state()).items[0].status, 'moved', preset);
    await home.folder('emu-00000001');
    await move(true);
    if (before === null) assert.ok(!fs.existsSync(at(config)), preset + ' sem sobras'); else assert.equal(read(config), before, preset);
  }
});

test('argumentos que já escolhem a pasta, emulador sem suporte e acentos do 3DS', async t => {
  const { emu, machine } = setup(t, 'cemu');
  await assert.rejects(findLayout({ ...emu, args: ['-mlc', 'X:/mlc', '{rom}'] }, machine), /argumentos/);
  await assert.rejects(findLayout({ ...emu, preset: 'xemu' }, machine), /ainda não tem suporte/);
  assert.equal(qtEscape('E:\\Coleção\\ébano'), 'E:/Cole\\xe7\\xe3o/\\xe9\\x62\\x61no');
  assert.equal(qtUnescape(qtEscape('E:/Coleção/ébano')), 'E:/Coleção/ébano');
  assert.equal(writeEntries('', 'ini', [{ section: 'A', key: 'b', raw: '1' }]), '[A]\nb = 1\n');
});

test('arquivo do OneDrive listado como atalho entra na cópia; atalho de verdade não', async t => {
  const { realEntry } = load('realPath');
  const { put, at } = setup(t, 'pcsx2');
  put('nuvem/Mcd002.ps2', 'x');
  fs.symlinkSync(at('App'), at('nuvem/link'), 'junction');
  const cloud = name => ({ name, isSymbolicLink: () => true, isFile: () => false, isDirectory: () => false });
  assert.equal((await realEntry(at('nuvem'), cloud('Mcd002.ps2'))).isFile(), true);
  assert.equal((await realEntry(at('nuvem'), cloud('link'))).isSymbolicLink(), true);
});

test('save states sem opção própria entram como atalho, e a volta tira só o atalho', async t => {
  for (const [preset, exe, config, text, states] of [
    ['dolphin', 'Dolphin.exe', 'Roaming/Dolphin Emulator/Config/Dolphin.ini', '[Core]\nX = 1\n', 'Roaming/Dolphin Emulator/StateSaves'],
    ['rpcs3', 'rpcs3.exe', 'App/config/config.yml', '', 'App/savestates'],
    ['azahar', 'azahar.exe', 'Roaming/Azahar/config/qt-config.ini', '[Data%20Storage]\n', 'Roaming/Azahar/states'],
  ]) {
    const { put, read, at, home, move, emu, root } = setup(t, preset, exe);
    const folder = { dolphin: 'Dolphin', rpcs3: 'RPCS3', azahar: 'Azahar' }[preset];
    put(config, text);
    if (preset !== 'azahar') put(states + '/jogo.s01', 'estado');
    await home.setRoot(root);
    const { review, result } = await move();
    assert.deepEqual(review.links, [{ name: 'Save States', target: at(states) }]);
    assert.equal(result.unlinked, 0);
    const link = `Saves/${folder}/Save States`;
    assert.ok(fs.lstatSync(at(link)).isSymbolicLink());
    // Os dois lados são a mesma pasta.
    put(states + '/novo.s02', 'gravado pelo emulador');
    assert.equal(read(link + '/novo.s02'), 'gravado pelo emulador');
    await move(true);
    assert.equal(fs.existsSync(at(link)), false, preset);
    assert.equal(read(states + '/novo.s02'), 'gravado pelo emulador', 'os save states continuam no emulador');
    assert.equal((await home.state()).items[0].status, 'ready');
    // A segunda ida refaz o atalho sem duplicar.
    await home.apply((await home.review(emu.id, false)).token);
    assert.equal(fs.readdirSync(at('Saves', folder)).filter(n => n.startsWith('Save States')).length, 1);
  }
});

test('emuladores só com atalho: cria, abre, tira e nunca toca nos saves', async t => {
  for (const [preset, files, folder, links] of [
    ['ryujinx', { 'Roaming/Ryujinx/bis/user/save/1/0/a': 'x' }, 'Ryujinx', ['Saves']],
    ['xenia', { 'App/content/0/a': 'x' }, 'Xenia', ['Saves']],
    ['xenia', { 'Docs/Xenia/content/0/a': 'x' }, 'Xenia', ['Saves']],
    ['flycast', { 'App/data/vmu_save_A1.bin': 'x' }, 'Flycast', ['VMU e Save States']],
    ['vita3k', { 'App/config.yml': 'pref-path: ../Vita\n', 'Vita/ux0/user/00/savedata/a': 'x' }, 'Vita3K', ['Saves']],
    ['vita3k', { 'Roaming/Vita3K/Vita3K/ux0/user/00/savedata/a': 'x' }, 'Vita3K', ['Saves']],
    ['mesen', { 'App/settings.json': '{"Preferences":{"OverrideSaveDataFolder":true,"SaveDataFolder":"Meus"}}', 'App/Meus/a.sav': 'x', 'App/SaveStates/a.mss': 'y' }, 'Mesen', ['Save States', 'Saves']],
    ['snes9x', { 'App/snes9x.conf': 'Dir:SRAM = .\\Saves   # pasta\n', 'App/Saves/a.srm': 'x' }, 'Snes9x', ['Saves']],
  ]) {
    const { put, at, read, home, emu, root } = setup(t, preset);
    if (preset !== 'vita3k') await assert.rejects(home.link(emu.id, true), /Escolha a pasta/);
    assert.equal((await home.state()).items[0].status, 'unavailable', preset + ' sem saves ainda');
    for (const [file, text] of Object.entries(files)) put(file, text);
    await home.setRoot(root);
    assert.equal((await home.state()).items[0].status, 'linkable', preset);
    assert.equal((await home.link(emu.id, true)).items[0].status, 'linked');
    assert.deepEqual(fs.readdirSync(at('Saves', folder)).sort(), links);
    assert.equal(await home.folder(emu.id), at('Saves', folder));
    const inside = fs.readdirSync(at('Saves', folder), { recursive: true }).length;
    assert.ok(inside > links.length, preset + ' mostra os arquivos');
    await home.link(emu.id, false);
    assert.deepEqual(fs.readdirSync(at('Saves', folder)), []);
    for (const [file, text] of Object.entries(files)) assert.equal(read(file), text, preset + ' intacto');
  }
});

test('xemu lê o HD do xemu.toml; pasta comum no lugar do atalho é preservada', async t => {
  const { put, at, read, home, emu, root } = setup(t, 'xemu');
  put('Xbox/xbox_hdd.qcow2', 'hd');
  put('Roaming/xemu/xemu/xemu.toml', `[sys.files]\nhdd_path = '${at('Xbox/xbox_hdd.qcow2')}'\n`);
  put('Saves/xemu/HD do Xbox/minha.txt', 'da pessoa');
  await home.setRoot(root);
  await home.link(emu.id, true);
  assert.equal(read('Saves/xemu/HD do Xbox (2)/xbox_hdd.qcow2'), 'hd');
  await home.link(emu.id, false);
  assert.equal(read('Saves/xemu/HD do Xbox/minha.txt'), 'da pessoa');
  assert.equal(read('Xbox/xbox_hdd.qcow2'), 'hd');
  // Trocar a pasta única tira os atalhos da antiga.
  await home.link(emu.id, true);
  fs.mkdirSync(at('Outra'));
  await home.setRoot(at('Outra'));
  assert.ok(!fs.existsSync(at('Saves/xemu/HD do Xbox (2)')));
  assert.equal((await home.state()).items[0].status, 'linkable');
});

test('disco que não aceita junção usa um .lnk, e sem nenhum dos dois a mudança dos saves vale assim mesmo', async t => {
  const promises = require('node:fs/promises'), real = promises.symlink;
  promises.symlink = async () => { throw Object.assign(new Error('x'), { code: 'EINVAL' }); };
  t.after(() => { promises.symlink = real; });
  const { put, at, home, move, root } = setup(t, 'dolphin');
  put('Roaming/Dolphin Emulator/Config/Dolphin.ini', '[Core]\n');
  await home.setRoot(root);
  assert.equal((await move()).result.unlinked, 1);
  assert.equal((await home.state()).items[0].status, 'moved');
  await move(true);
  home.options.shortcut = (file, target) => { fs.writeFileSync(file, target); return true; };
  assert.equal((await move()).result.unlinked, 0);
  assert.equal(fs.readFileSync(at('Saves/Dolphin/Save States.lnk'), 'utf8'), at('Roaming/Dolphin Emulator/StateSaves'));
  await move(true);
  assert.ok(!fs.existsSync(at('Saves/Dolphin/Save States.lnk')));
});

test('melonDS: sai de perto da ROM para a pasta única e volta', async t => {
  const { put, read, at, home, move, state, root } = setup(t, 'melonds');
  const toml = 'LimitFPS = true\n\n[Instance0]\nSaveFilePath = ""\nSavestatePath = ""\n\n[Instance0.Firmware]\nUsername = "x"\n';
  put('Local/melonDS/melonDS.toml', toml);
  put('Roms/Jogo.nds', 'rom'); put('Roms/Jogo.sav', 's'); put('Roms/Jogo.ml1', 'e');
  state.roms = [at('Roms/Jogo.nds')];
  await home.setRoot(root);
  await move();
  assert.equal(read('Saves/melonDS/Saves/Jogo.sav'), 's');
  assert.equal(read('Saves/melonDS/Save States/Jogo.ml1'), 'e');
  assert.match(read('Local/melonDS/melonDS.toml'), /SaveFilePath = ".*\/melonDS\/Saves"\n/);
  await move(true);
  assert.equal(read('Local/melonDS/melonDS.toml'), toml);
});
