// HDR automático, duas telas, Modo Jogo e botões extras, com telas, programas e controle de mentira.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { load, world } = require('./cloud-kit.cjs');
const { AutoHdr, DualScreens, isSecond, screenKind, PlayMode, modeToken, GameOptions, ExtraButtons, fakePads, hidChannel, ultimate2, g7pro, mayClose, sameProgram, SecondScreen, parseStream, deviceCode, isVirtual } =
  load(['secondScreen', 'native/screens', 'autoHdr', 'dualScreens', 'playMode', 'gameOptions', 'extraButtons', 'extraPads', 'programs']);
const wait = ms => new Promise(r => setTimeout(r, ms));

test('HDR: liga só o que falta, anota antes, espera 10 s e devolve depois de uma queda', () => {
  const w = world(), file = w.at('hdr.json');
  try {
    const screens = [{ path: 'tv', active: true, hdr: false }, { path: 'pc', active: true, hdr: true }, { path: 'velho', active: true, hdr: null }];
    let playing = true, now = 0, noted;
    const io = { screens: () => screens, set: (p, on) => { if (on) noted = JSON.parse(fs.readFileSync(file, 'utf8')).screens; screens.find(s => s.path === p).hdr = on; return true; } };
    const make = () => new AutoHdr({ file, io, playing: () => playing, now: () => now, every: 1e9 });
    const a = make();
    a.start();
    assert.deepEqual(noted, ['tv'], 'anotado antes de mudar');
    assert.deepEqual(screens.map(s => s.hdr), [true, true, null]);
    a.start(); assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).screens, ['tv'], 'abrir de novo não toma as outras telas');
    a.tick(); playing = false; a.tick(); now = 9000; a.tick(); assert.equal(screens[0].hdr, true);
    playing = true; a.tick(); playing = false; a.tick(); now = 12000; a.tick(); assert.equal(screens[0].hdr, true, 'a espera recomeça');
    a.stop();
    const b = make(); b.tick(); now = 23000; screens[0].active = false; b.tick();
    assert.ok(b.pending, 'tela desligada continua anotada');
    screens[0].active = true; b.tick();
    assert.deepEqual(screens.map(s => s.hdr), [false, true, null]); assert.ok(!fs.existsSync(file)); assert.ok(!b.pending);
    const c = new AutoHdr({ file, io: { screens() { throw new Error('driver'); }, set: () => false }, playing: () => false, every: 1e9 });
    c.start(); assert.ok(!c.pending, 'erro não impede o jogo');
  } finally { w.end(); }
});

const SETTINGS = '<?xml version="1.0"?>\n<content>\n    <mlc_path>D:/Saves/mlc01</mlc_path>\n    <open_pad>false</open_pad>\n    <pad_position>\n        <x>1</x>\n        <y>2</y>\n    </pad_position>\n    <pad_size><x>3</x><y>4</y></pad_size>\n    <pad_maximized>true</pad_maximized>\n</content>\n';
const profile = (type, api, extra = '') => `<emulated_controller><type>${type}</type><controller><api>${api}</api><uuid>0</uuid><display_name>Controller 1</display_name></controller>${extra}</emulated_controller>`;
test('Cemu: liga o GamePad no outro monitor, troca o controle e devolve só as nossas linhas', async () => {
  const w = world();
  try {
    w.put('Cemu/portable/settings.xml', SETTINGS);
    const dir = 'Cemu/portable/controllerProfiles/';
    w.put(dir + 'controller0.xml', 'original'); w.put(dir + 'controller1.xml', profile('Wii U GamePad', 'XInput'));
    w.put(dir + 'a.xml', profile('Wii U GamePad', 'Keyboard')); w.put(dir + 'b.xml', profile('Wii U GamePad', 'XInput')); w.put(dir + 'c.xml', profile('Wii U Pro Controller', 'XInput'));
    let open = false;
    const emu = { id: 'c', preset: 'cemu', name: 'Cemu', exe: w.at('Cemu/Cemu.exe') }, d = new DualScreens(w.at('telas'), w.at('Roaming'), () => open);
    assert.equal(screenKind(emu), 'wiiu');
    const rect = { x: 1920, y: 0, width: 1920, height: 1080 };
    await d.apply(emu, 'wiiu', 'two', 1, rect);
    const now = w.read('Cemu/portable/settings.xml');
    assert.match(now, /<open_pad>true<\/open_pad>/); assert.match(now, /<pad_position><x>1960<\/x><y>40<\/y>/); assert.match(now, /<pad_size><x>1280<\/x><y>720<\/y>/);
    assert.match(w.read(dir + 'controller0.xml'), /<uuid>1<\/uuid><display_name>Controller 2</);
    // Enquanto joga: a pasta dos saves mudou no mesmo arquivo e o Cemu regravou a posição.
    w.put('Cemu/portable/settings.xml', now.replace('D:/Saves', 'E:/Outra').replace('1960', '2000'));
    open = true; await d.restore(); assert.ok(d.pending, 'com o Cemu aberto não mexe');
    await assert.rejects(d.apply(emu, 'wiiu', 'one', 0, null), /Feche o Cemu/);
    open = false;
    const later = new DualScreens(w.at('telas'), w.at('Roaming'), () => false);
    await later.restore();
    assert.equal(w.read('Cemu/portable/settings.xml'), SETTINGS.replace('D:/Saves', 'E:/Outra'));
    assert.equal(w.read(dir + 'controller0.xml'), 'original'); assert.equal(d.pending, null);
    await d.apply(emu, 'wiiu', 'one', 0, null);
    assert.equal(w.read('Cemu/portable/settings.xml'), SETTINGS.replace('D:/Saves', 'E:/Outra'), 'uma tela não mexe no que já está certo');
    assert.match(w.read(dir + 'controller0.xml'), /Pro Controller/);
    w.put(dir + 'controller0.xml', 'a pessoa mudou'); await d.restore();
    assert.equal(w.read(dir + 'controller0.xml'), 'a pessoa mudou');
    fs.rmSync(w.at(dir + 'controller0.xml')); await d.apply(emu, 'wiiu', 'one', 0, null); await d.restore(); assert.ok(!w.has(dir + 'controller0.xml'));
    assert.ok(isSecond('wiiu', 'GamePad View - FPS: 60')); assert.ok(!isSecond('wiiu', 'Cemu 2.4 - FPS: 60 [TitleId: 1-2] Jogo'));
    assert.ok(isSecond('3ds', 'Azahar 2126 | Jogo | Janela Secundária')); assert.ok(!isSecond('3ds', 'Azahar 2126 | Jogo'));
  } finally { w.end(); }
});

const INI = (buttons = 'profiles\\1\\button_a="code:65,engine:keyboard"\n') => '[Controls]\nprofile=0\n' + buttons + '\n[Data%20Storage]\nsdmc_directory=D:/x\n\n[Layout]\nlayout_option\\default=true\nlayout_option=0\n\n[UI]\nfullscreen\\default=true\nfullscreen=false\n';
test('Azahar: janelas separadas, qualquer controle, volta igual e respeita o que a pessoa mudou', async () => {
  const w = world(), file = 'Azahar/user/config/qt-config.ini';
  try {
    const emu = { id: 'a', preset: 'azahar', name: 'Azahar', exe: w.at('Azahar/azahar.exe') }, d = new DualScreens(w.at('telas'), w.at('Roaming'), () => false);
    await assert.rejects(d.apply(emu, '3ds', 'two', 0, null), /Abra o Azahar uma vez/);
    w.put(file, INI());
    await d.apply(emu, '3ds', 'two', 0, null);
    const now = w.read(file);
    assert.match(now, /^layout_option=4$/m); assert.match(now, /^layout_option\\default=false$/m);
    assert.match(now, /^profiles\\1\\button_a="api:controller,button:1,engine:sdl,guid:0,maptype:all,port:0"$/m); assert.ok(!now.includes('\r'));
    // O emulador regravou em outra ordem, guardou a tela cheia e a posição da segunda janela.
    w.put(file, now.replace('api:controller,button:1,engine:sdl,guid:0,maptype:all,port:0', 'port:0,button:1,engine:sdl,guid:0,maptype:all,api:controller')
      .replace('fullscreen\\default=true\nfullscreen=false', 'UILayout\\geometrySecondaryWindow=@Bytes\nfullscreen\\default=false\nfullscreen=true').replace('D:/x', 'E:/y'));
    await d.restore();
    const sorted = t => t.split('\n').filter(Boolean).sort();
    assert.deepEqual(sorted(w.read(file)), sorted(INI().replace('D:/x', 'E:/y')));
    const mine = 'profiles\\1\\button_a="api:controller,button:7,engine:sdl,guid:03,port:0"\nprofiles\\1\\button_b="code:66,engine:keyboard"\n';
    w.put(file, INI(mine)); await d.apply(emu, '3ds', 'two', 0, null);
    assert.match(w.read(file), /button_a="api:controller,button:7,engine:sdl,guid:03,port:0,maptype:all"/); assert.match(w.read(file), /button_b="code:66/);
    w.put(file, w.read(file).replace('layout_option=4', 'layout_option=1')); await d.restore();
    assert.match(w.read(file), /^layout_option=1$/m, 'layout mudado no jogo fica'); assert.match(w.read(file), /button:7,engine:sdl,guid:03,port:0"/);
    w.put(file, INI('profiles\\1\\button_a="engine:cemuhookudp,x:1"\n').replace('layout_option=0', 'layout_option=4')); await d.apply(emu, '3ds', 'one', 0, null);
    assert.match(w.read(file), /^layout_option=2$/m); assert.match(w.read(file), /cemuhookudp,x:1/); await d.restore();
    assert.match(w.read(file), /^layout_option=4$/m);
  } finally { w.end(); }
});

const TOML = '[Instance0]\r\nSaveFilePath = "D:/s"\r\n\r\n[Instance0.Window1]\r\nEnabled = false\r\n\r\n[Instance0.Keyboard]\r\nHK_FullscreenToggle = -1\r\nA = 65\r\n\r\n[Instance0.Window0]\r\nEnabled = true\r\nScreenSizing = 1\r\n';
test('melonDS: abre a janela da tela de baixo e devolve só as nossas linhas', async () => {
  const w = world(), file = 'melon/portable/melonDS.toml';
  try {
    const emu = { id: 'm', preset: 'melonds', name: 'melonDS', exe: w.at('melon/melonDS.exe') }, d = new DualScreens(w.at('telas'), w.at('Roaming'), () => false, w.at('Local'));
    assert.equal(screenKind(emu), 'ds');
    await assert.rejects(d.apply(emu, 'ds', 'two', 0, null), /1\.0 ou mais nova/);
    w.put(file, TOML); await d.apply(emu, 'ds', 'two', 0, null);
    const now = w.read(file);
    assert.match(now, /\[Instance0\.Window1\]\r\nEnabled = true\r\nScreenSizing = 5\r\n/); assert.match(now, /\[Instance0\.Window0\]\r\nEnabled = true\r\nScreenSizing = 4\r\n/); assert.match(now, /HK_FullscreenToggle = 16777287/);
    assert.equal(now.match(/^Enabled = /gm).length, 2, 'linha repetida faz o melonDS perder a configuração');
    w.put(file, now.replace('D:/s', 'E:/t').replace('A = 65', 'A = 66')); await d.restore(); assert.equal(w.read(file), TOML.replace('D:/s', 'E:/t').replace('A = 65', 'A = 66'));
    w.put(file, TOML); await d.apply(emu, 'ds', 'two', 0, null); w.put(file, w.read(file).replace('ScreenSizing = 4', 'ScreenSizing = 2')); await d.restore(); assert.match(w.read(file), /ScreenSizing = 2/, 'mudado no jogo fica');
    w.put(file, TOML); await d.apply(emu, 'ds', 'one', 0, null); assert.equal(w.read(file), TOML); assert.equal(d.pending, null);
    assert.ok(isSecond('ds', '[w2] [60/60] melonDS 1.1')); assert.ok(isSecond('ds', '[p1:w2] melonDS')); assert.ok(!isSecond('ds', '[w1] [60/60] melonDS 1.1'));
  } finally { w.end(); }
});
test('Segunda tela: acende só durante o jogo, sobrevive a uma queda e respeita o que mudou', async () => {
  const w = world(), file = w.at('segunda.json'), rect = { x: 1, y: 0, width: 10, height: 10 };
  try {
    let running = false, log = [];
    const list = [{ path: 'tv', name: 'TV', active: true }, { path: 'pc', name: 'PC', active: false }, { path: 'x', name: 'X', active: false }].map(s => ({ ...s, primary: s.path === 'tv', hdr: null, rect }));
    const on = l => { log.push(l.join()); for (const s of list) s.active = l.includes(s.path); return true; };
    const io = { screens: () => list, photograph: () => ({ active: list.filter(s => s.active).map(s => s.path) }), light: async l => { assert.ok(l.length < 2 || fs.existsSync(file) || !log.length, 'anotado antes'); return on(l); }, restore: async s => on(s.active), running: () => running };
    let s = new SecondScreen(file, io);
    assert.deepEqual(await s.light('pc', 'e'), rect); assert.deepEqual(log, ['tv,pc']); assert.ok(s.pending);
    running = true; await s.restore(); assert.ok(s.pending, 'espera o emulador fechar'); running = false;
    s = new SecondScreen(file, io); await s.restore(); assert.deepEqual(log, ['tv,pc', 'tv']); assert.ok(!s.pending);
    await s.light('pc', 'e'); list[2].active = true; await s.restore(); assert.equal(log.at(-1), 'tv,x', 'a que a pessoa ligou fica');
    list[1].active = true; log = []; await s.light('pc', 'e'); await s.restore(); assert.deepEqual(log, [], 'já acesa: não mexe');
    await s.light('pc', 'e'); list[1].active = false; io.light = async () => false; await assert.rejects(s.light('pc', 'e'), /Não consegui acender PC/); assert.ok(!s.pending);
    await assert.rejects(s.light('sumiu', 'e'), /não está mais ligada/);
  } finally { w.end(); }
});
test('Sunshine: qual tela transmite, o código da escolhida e quem está conectado', () => {
  const item = (id, name) => '"device_id": "' + id + '",\n "display_name": "",\n "edid": { "serial_number": 1 },\n "friendly_name": "' + name + '",\n';
  const log = item('{A-1}', 'TV') + item('{B-2}', 'VG27') + 'CLIENT CONNECTED\nCLIENT DISCONNECTED\nCLIENT CONNECTED';
  assert.deepEqual(parseStream('x = 1\noutput_name = {b-2}\n', log, 'TV'), { screen: 'VG27', code: '{a-1}', right: false, connected: true });
  assert.equal(parseStream('output_name = {A-1}', log, 'TV').right, true);
  const twins = log + item('{C-3}', 'TV');
  assert.equal(parseStream('', twins, 'TV', '{c-3}').code, '{c-3}', 'iguais: vale o nosso cálculo'); assert.equal(parseStream('', log, 'Apagada', '{d-4}').code, '{d-4}', 'tela que ele ainda não viu');
  assert.equal(parseStream('', log, 'TV', '{z-9}').code, '{a-1}', 'o que ele anotou vale mais');
  // Conferido com um Sunshine real; aqui, dados inventados e o resultado fixado.
  const at = '\\\\?\\DISPLAY#ABC1234#5&1a2b3c&0&UID4352#{e6f07b5f-ee97-4a90-b076-33f57bf4eaa7}', edid = Buffer.from('00ffffffffffff00', 'hex');
  assert.match(deviceCode(at, edid), /^\{[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\}$/);
  assert.equal(deviceCode(at, edid), deviceCode(at.replace('&0&', '&7&'), edid), 'a parte que muda ao reinstalar o driver não conta'); assert.notEqual(deviceCode(at, edid), deviceCode(at.replace('4352', '4353'), edid)); assert.notEqual(deviceCode(at, edid), deviceCode(at, null));
  assert.deepEqual(parseStream('', log + item('{C-3}', 'TV') + 'CLIENT DISCONNECTED', 'TV'), { screen: '', code: '', right: false, connected: false }, 'dois com o mesmo nome: sem código');
  assert.ok(isVirtual(17, 'x', '')); assert.ok(isVirtual(5, 'VDD by MTT', '')); assert.ok(!isVirtual(5, 'VG27AQ5A', '\\\\?\\display#aus2718#1'));
});

function pc(w, over = {}) {
  const s = { screens: [{ path: 'tv', name: 'TV', active: false, primary: false, hdr: null }, { path: 'pc', name: 'PC', active: true, primary: true, hdr: false }], sound: 'fone', plan: 'normal', open: new Set(['C:\\a.exe', 'C:\\b.exe']), log: [] };
  const audio = () => [{ id: 'fone', name: 'Fone', active: s.sound === 'fone' }, ...s.screens[0].active ? [{ id: 'tv', name: 'TV', active: s.sound === 'tv' }] : []];
  const light = list => { for (const x of s.screens) { x.active = list.includes(x.path); x.hdr = x.active ? x.hdr ?? false : null; } if (!s.screens[0].active && s.sound === 'tv') s.sound = 'fone'; return true; };
  const io = { screens: () => s.screens, hdr: (p, on) => { s.log.push('hdr'); s.screens.find(x => x.path === p).hdr = on; return true; }, photograph: () => ({ active: s.screens.filter(x => x.active).map(x => x.path) }),
    light: async l => { s.log.push('telas'); return light(l); }, restore: async shot => { s.log.push('telas'); return light(shot.active); }, audio, setAudio: id => { s.log.push('som'); if (!audio().some(o => o.id === id)) return false; s.sound = id; return true; },
    plans: async () => ['normal', 'alto'].map(id => ({ id, name: id, active: s.plan === id })), setPlan: async id => { s.log.push('plano'); s.plan = id; return true; },
    programs: () => [...s.open].map(exe => ({ exe, name: exe, window: true })), same: x => x.toLowerCase(), isOpen: e => s.open.has(e), close: async e => { s.log.push('fechar'); s.open.delete(e); return true; }, open: async e => { s.log.push('abrir'); s.open.add(e); return true; },
    takeHdr: () => [], moved() {}, wait: async () => {}, ...over };
  const make = () => new PlayMode({ config: w.at('cfg.json'), state: w.at('estado.json') }, io);
  return { s, make, io, look: () => JSON.stringify([s.screens, s.sound, s.plan, [...s.open].sort()]) };
}
async function choose(m) {
  await m.change({ kind: 'screen', id: modeToken('tv') }); await m.change({ kind: 'hdr', on: true }); await m.change({ kind: 'plan', id: modeToken('alto') });
  await m.change({ kind: 'program', id: modeToken('c:\\a.exe') });
}
test('Modo Jogo: na ordem certa, volta exatamente ao que era, mesmo depois de uma queda', async () => {
  const w = world();
  try {
    const p = pc(w); let m = p.make();
    assert.throws(() => m.enable(), /Escolha antes/);
    await choose(m); p.s.screens[0].active = true; await m.change({ kind: 'audio', id: modeToken('tv') }); p.s.screens[0].active = false;
    const before = p.look(); p.s.log = [];
    assert.deepEqual((await m.toggle()).notes, []);
    assert.deepEqual(p.s.log, ['fechar', 'telas', 'hdr', 'som', 'plano']);
    assert.deepEqual(p.s.screens.map(x => [x.active, x.hdr]), [[true, true], [false, null]]); assert.equal(p.s.sound, 'tv'); assert.equal(p.s.plan, 'alto'); assert.ok(!p.s.open.has('C:\\a.exe'));
    const kept = w.read('estado.json'); await m.enable(); assert.equal(w.read('estado.json'), kept, 'ligar duas vezes não perde o original');
    m = p.make(); assert.ok(m.on, 'continua ligado depois de fechar à força');
    assert.deepEqual((await m.toggle()).notes, []);
    assert.equal(p.look().replace('"hdr":true', '"hdr":null'), before.replace('"hdr":true', '"hdr":null')); assert.ok(!w.has('estado.json')); assert.ok(!m.on);
  } finally { w.end(); }
});
test('Modo Jogo: respeita o que a pessoa mudou e continua quando um passo falha', async () => {
  const w = world();
  try {
    const p = pc(w, { light: async () => false }), m = p.make(); await choose(m);
    const r = await m.enable();
    assert.equal(r.notes.length, 1); assert.match(r.notes[0], /telas/); assert.equal(p.s.plan, 'alto'); assert.ok(!('shot' in JSON.parse(w.read('estado.json'))));
    p.s.plan = 'normal'; p.s.log = []; p.s.open.add('C:\\a.exe');
    await m.disable(); assert.deepEqual(p.s.log, ['hdr'], 'plano mudado e programa reaberto pela pessoa ficam');
    p.s.screens[1].hdr = true; await m.enable(); await m.disable(); assert.equal(p.s.screens[1].hdr, true, 'HDR que já estava ligado fica');
    await assert.rejects(m.change({ kind: 'program', id: 'C:\\a.exe' }), /não está mais/);
    assert.ok((await m.state()).programs.every(x => /^[0-9a-f]{16}$/.test(x.id)));
  } finally { w.end(); }
});
test('Modo Jogo: só oferece programas seguros', () => {
  const ok = (f, company = '') => mayClose(f, company, ['D:\\Jogos\\Hades']);
  assert.ok(ok('C:\\Program Files\\Mozilla Firefox\\firefox.exe', 'Mozilla Corporation')); assert.ok(ok('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'Microsoft Corporation'));
  for (const f of ['C:\\Windows\\System32\\notepad.exe', 'C:\\Steam\\steam.exe', 'C:\\x\\GameModeSync (1).exe', 'C:\\x\\GameModeOn.exe', 'D:\\Jogos\\Hades\\hades.exe', 'C:\\Program Files\\Microsoft Office\\x.exe', 'C:\\x\\explorer.exe'])
    assert.ok(!ok(f), f);
  assert.ok(!ok('C:\\x\\mouse.exe', 'Logitech, Inc.')); assert.ok(ok('C:\\x\\a.exe', 'Intelligent Apps'));
  assert.equal(sameProgram('C:\\U\\Discord\\app-1.0.9\\Discord.exe'), sameProgram('c:\\u\\discord\\app-1.0.10\\discord.exe'));
});

test('G7 Pro: grava só durante o jogo, com cópia antes, e devolve ao fechar ou depois de uma queda', async () => {
  const w = world(), pad = w.at('pad.bin');
  try {
    const bytes = Buffer.alloc(1070, 7); for (const [i, c] of [17, 18, 31, 32].entries()) Buffer.from([1, c, 0, 0, 0, 0]).copy(bytes, 178 + 169 * i);
    Buffer.from([1, 9, 0, 0, 0, 0]).copy(bytes, 178); Buffer.from([1, 9, 10, 0, 0, 0]).copy(bytes, 178 + 169); fs.writeFileSync(pad, bytes);
    const read = () => fs.readFileSync(pad), options = new GameOptions(w.at('op.json')); let on = true;
    const make = () => new ExtraButtons(w.at('controles'), options, fakePads(pad), () => on);
    const e = make(), get = async () => Object.fromEntries((await e.state()).pads[0].buttons.map(b => [b.id, b.target + ':' + b.own]));
    assert.deepEqual(await get(), { L5: ':false', R5: ':false', L4: 'A:false', R4: '?:false' }); assert.equal((await e.state()).pads[0].battery, 72);
    await e.set('g7pro', 'L4', 'LB'); await e.set('g7pro', 'R4', 'Y');
    assert.ok(read().equals(bytes), 'sem jogo aberto nada é gravado');
    e.playing(true); await e.sync();
    assert.equal(read()[179], 5); assert.equal(read()[179 + 169], 12);
    const same = read(); for (const at of [178, 178 + 169]) bytes.copy(same, at, at, at + 6); assert.ok(same.equals(bytes), 'só os bytes desses botões mudam');
    assert.ok(fs.readFileSync(w.at('controles/g7pro-perfil1-original.bin')).equals(bytes));
    await e.set('g7pro', 'L4', ''); assert.equal(read()[179], 17); await e.set('g7pro', 'R4', null); assert.equal(read()[180 + 169], 10, 'a combinação da pessoa voltou');
    assert.equal((await get()).L4, ':true'); e.stop();
    const after = make(); after.playing(false); await after.sync(); after.stop();
    assert.ok(read().equals(bytes)); assert.ok(!w.has('controles/antes.json'));
    on = false; e.playing(true); await e.sync(); assert.ok(read().equals(bytes), 'desligado não grava'); e.playing(false); e.stop();
    await assert.rejects(e.set('g7pro', 'L4', 'F13'), /inválido/); await assert.rejects(e.set('outro', 'L4', 'A'), /inválido/);
    fs.rmSync(pad); on = true; e.playing(true); await assert.rejects(e.set('g7pro', 'L5', 'A'), /não respondeu/); e.stop();
    assert.equal(options.extra('g7pro', 'L5'), undefined);
  } finally { w.end(); }
});
test('Canal HID: só abre a página de configuração, com 64 bytes', async () => {
  let closed = 0; const device = o => ({ writable: true, usagePage: 0xfff0, inputLength: 64, outputLength: 64, close: () => closed++, read: () => [Buffer.from([1])], write: () => true, ...o });
  assert.equal(hidChannel(null, [0xfff0]), null);
  for (const bad of [{ usagePage: 1 }, { writable: false }, { outputLength: 33 }]) assert.equal(hidChannel(device(bad), [0xfff0]), null);
  assert.equal(closed, 3); assert.equal((await hidChannel(device({}), g7pro.pages).receive(5))[0], 1);
});

/** Ultimate 2 de mentira: responde como o projeto aberto descreve e confere o CRC. */
function fakeU2(d) {
  const queue = [], crc = b => { let c = 0xffff; for (const x of b) { c ^= x; for (let i = 0; i < 8; i++) c = c & 1 ? c >> 1 ^ 0xa001 : c >> 1; } return c; };
  return { async send(m) {
    if (m[2] === 0x21) { const r = Buffer.alloc(64); r[0] = 2; r[1] = 4; r[4] = 0x21; r[5] = 1; r[18] = 55; queue.push(r); return; }
    const cmd = m.readUInt16LE(2), n = m.readUInt16LE(6), at = m.readUInt32LE(14), r = Buffer.alloc(64); r[0] = 2; r[1] = 4; r[2] = 4; r.writeUInt16LE(cmd, 4);
    if (cmd <= 2) assert.equal(m.readUInt16LE(8), crc(m.subarray(18, 18 + n)));
    if (cmd === 2) { r.writeUInt16LE(n, 6); d.copy(r, 18, at, at + n); }
    if (cmd === 1) { r.writeUInt16LE(n, 6); m.copy(d, at, 18, 18 + n); }
    queue.push(r);
  }, receive: async () => queue.shift() ?? null, close() {} };
}
test('Ultimate 2: perfil de fábrica fica travado, prepara um e grava os quatro botões', async () => {
  const d = Buffer.alloc(1592); d.writeUInt16LE(1, 16); const c = fakeU2(d);
  let r = await ultimate2.read(c, 0x6013); assert.equal(r.locked, true); assert.equal(r.battery, 55);
  assert.match(await ultimate2.prepare(c), /perfil 1/);
  r = await ultimate2.read(c, 0x310b); assert.equal(r.locked, false); assert.equal(r.profile, 1); assert.equal(ultimate2.target('PL', r.raw.PL), '');
  await ultimate2.write(c, 1, { PL: ultimate2.build('PL', 'RT'), L4: ultimate2.build('L4', 'Up') });
  r = await ultimate2.read(c, 0x310b); assert.equal(ultimate2.target('PL', r.raw.PL), 'RT'); assert.equal(ultimate2.target('L4', r.raw.L4), 'Up'); assert.equal(ultimate2.target('PR', r.raw.PR), '');
  assert.equal((await ultimate2.copy(c, 1)).length, 1592); await wait(0);
});
