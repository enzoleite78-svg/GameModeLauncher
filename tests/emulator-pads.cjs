// Controle nos emuladores (v1.9). Só pastas temporárias, com arquivos no formato real de cada emulador.
process.env.SAVE_HOME_SANDBOX = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');

const load = entry => {
  const mod = {};
  new Function('module', 'require', buildSync({ entryPoints: [entry], bundle: true, platform: 'node', write: false, external: ['electron'] }).outputFiles[0].text)(mod, id => id === 'electron' ? {} : require(id));
  return mod.exports;
};
const S = load('src/shared/emulatorPads.ts'), { EmulatorPads, DemoPads, connectedPads, confirmedBy, xinputPads } = load('src/main/emulatorPads.ts');
const { CatalogStore } = load('src/main/catalog.ts'), { pick, place, joinData } = load('src/main/accountData.ts'), { portable } = load('src/main/backup.ts');
const { DualScreens } = load('src/main/dualScreens.ts');
const { RetroLauncher } = load('src/main/retroLaunch.ts'), { presetById, SYSTEMS } = load('src/shared/retro.ts');

const X = (slot = 0, family = 'xbox') => ({ model: 'xinput', slot, family, name: 'Controle' });
const DS = { model: 'dualsense', slot: -1, family: 'playstation', name: 'DualSense' }, DS4 = { model: 'ds4', slot: -1, family: 'playstation', name: 'DualShock 4' };
const SWITCH = { model: 'switch-pro', slot: -1, family: 'nintendo', name: 'Switch Pro' };

function pc(t, preset, exeText = 'MZ') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-controles-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const at = (...p) => path.join(root, ...p), put = (file, text) => { fs.mkdirSync(path.dirname(at(file)), { recursive: true }); fs.writeFileSync(at(file), text); };
  const read = file => fs.existsSync(at(file)) ? fs.readFileSync(at(file), 'utf8') : null;
  const p = presetById(preset), emu = { id: 'emu-abcd1234', preset, name: p.name, exe: at('Emu', p.exes[0]), args: [...p.args], workdir: null, systems: p.systems };
  put('Emu/' + p.exes[0], exeText);
  const w = { root, at, put, read, emu, open: false, waiting: null, config: structuredClone(S.emptyEmulatorPads), checks: 0, openAfter: Infinity };
  const make = () => new EmulatorPads({ dir: at('preparo'), config: () => w.config, waiting: () => w.waiting, running: () => w.open || ++w.checks > w.openAfter,
    machine: { documents: at('Documents'), roaming: at('Roaming'), local: at('Local'), registry: async () => null, env: () => undefined } });
  w.pads = make(); w.again = () => { w.pads = make(); };
  w.go = (...pads) => w.pads.prepare(emu, pads);
  w.look = (...pads) => w.pads.view(emu, pads);
  return w;
}
const line = (text, section, key) => { let now = ''; for (const l of text.split(/\r?\n/)) { if (/^\[.*\]$/.test(l)) now = l.slice(1, -1); else if (now === section && l.slice(0, l.indexOf('=')).trim() === key) return l.slice(l.indexOf('=') + 1).trim(); } return null; };

// ---------- arquivos de fábrica ----------
const SECRET = 'token-de-mentira-123';
const PCSX2 = ['[UI]', 'SettingsVersion = 1', '', '[Folders]', 'Bios = bios', 'MemoryCards = memcards', '', '[Achievements]', 'Username = pessoa', 'Token = ' + SECRET, '', '[InputSources]', 'Keyboard = true', 'Mouse = true', 'SDL = true', 'XInput = false', '',
  '[Pad1]', 'Type = DualShock2', 'Deadzone = 0', 'AxisScale = 1.33', 'Up = Keyboard/Up', 'Right = Keyboard/Right', 'Down = Keyboard/Down', 'Left = Keyboard/Left', 'Triangle = Keyboard/I', 'Circle = Keyboard/L', 'Cross = Keyboard/K', 'Square = Keyboard/J',
  'Select = Keyboard/Backspace', 'Start = Keyboard/Return', 'L1 = Keyboard/Q', 'L2 = Keyboard/1', 'R1 = Keyboard/E', 'R2 = Keyboard/3', 'L3 = Keyboard/2', 'R3 = Keyboard/4', 'LUp = Keyboard/W', 'LRight = Keyboard/D', 'LDown = Keyboard/S', 'LLeft = Keyboard/A',
  'RUp = Keyboard/T', 'RRight = Keyboard/H', 'RDown = Keyboard/G', 'RLeft = Keyboard/F', '', '[Pad2]', 'Type = None', '', '[Hotkeys]', 'Screenshot = Keyboard/F8', ''].join('\r\n');
const GCPAD = `[GCPad1]
Device = DInput/0/Keyboard Mouse
Buttons/A = \`X\`
Buttons/B = \`Z\`
Buttons/X = \`C\`
Buttons/Y = \`S\`
Buttons/Z = \`D\`
Buttons/Start = \`RETURN\`
Main Stick/Up = \`UP\`
Main Stick/Down = \`DOWN\`
Main Stick/Left = \`LEFT\`
Main Stick/Right = \`RIGHT\`
Main Stick/Modifier = \`Shift\`
Main Stick/Calibration = 100.00 141.42 100.00 141.42 100.00 141.42 100.00 141.42
C-Stick/Up = \`I\`
C-Stick/Down = \`K\`
C-Stick/Left = \`J\`
C-Stick/Right = \`L\`
C-Stick/Calibration = 100.00 141.42 100.00 141.42 100.00 141.42 100.00 141.42
Triggers/L = \`Q\`
Triggers/R = \`W\`
D-Pad/Up = \`T\`
D-Pad/Down = \`G\`
D-Pad/Left = \`F\`
D-Pad/Right = \`H\`
[GCPad2]
Device = DInput/0/Keyboard Mouse
`;
const WIIMOTE = `[Wiimote1]
Device = DInput/0/Keyboard Mouse
Buttons/A = \`Click 0\`
Buttons/B = \`Click 1\`
Buttons/1 = \`1\`
Buttons/2 = \`2\`
Buttons/- = Q
Buttons/+ = E
Buttons/Home = RETURN
D-Pad/Up = UP
D-Pad/Down = DOWN
D-Pad/Left = LEFT
D-Pad/Right = RIGHT
IR/Up = \`Cursor Y-\`
IR/Down = \`Cursor Y+\`
IR/Left = \`Cursor X-\`
IR/Right = \`Cursor X+\`
Shake/X = \`Click 2\`
Shake/Y = \`Click 2\`
Shake/Z = \`Click 2\`
Extension = Nunchuk
Nunchuk/Buttons/C = LCONTROL
Nunchuk/Buttons/Z = LSHIFT
Nunchuk/Stick/Up = W
Nunchuk/Stick/Down = S
Nunchuk/Stick/Left = A
Nunchuk/Stick/Right = D
Nunchuk/Stick/Calibration = 100.00 141.42 100.00 141.42 100.00 141.42 100.00 141.42
Nunchuk/Shake/X = \`Click 2\`
Nunchuk/Shake/Y = \`Click 2\`
Nunchuk/Shake/Z = \`Click 2\`
`;
const DOLPHIN = '[General]\nISOPaths = 0\n[Core]\nCPUThread = True\nSIDevice0 = 6\nSIDevice1 = 0\nSlotA = 8\n';
const QT = ['[Controls]', 'controller_hotkey_maptype\\default=true', 'controller_hotkey_maptype=0', 'profile\\default=true', 'profile=0', 'profiles\\1\\name\\default=true', 'profiles\\1\\name=Default',
  ...Object.entries({ button_a: 65, button_b: 83, button_x: 90, button_y: 88, button_up: 84, button_l: 81, button_zl: 49, button_debug: 79 }).flatMap(([k, n]) => [`profiles\\1\\${k}\\default=true`, `profiles\\1\\${k}="code:${n},engine:keyboard"`]),
  'profiles\\1\\circle_pad\\default=true', 'profiles\\1\\circle_pad="down:code$016777237$1engine$0keyboard,engine:analog_from_button,modifier_scale:0.500000"', 'profiles\\size=1', '', '[Data%20Storage]', 'use_custom_storage\\default=true', 'use_custom_storage=false', '', '[WebService]', 'token=' + SECRET, ''].join('\n');
const D = 'Roaming/Dolphin Emulator/Config/', P = 'Documents/PCSX2/inis/PCSX2.ini', A = 'Roaming/Azahar/config/qt-config.ini';
const dolphinPc = t => { const w = pc(t, 'dolphin'); w.put(D + 'GCPadNew.ini', GCPAD); w.put(D + 'WiimoteNew.ini', WIIMOTE); w.put(D + 'Dolphin.ini', DOLPHIN); return w; };
const pcsx2Pc = (t, exe = 'MZ FaceSouth') => { const w = pc(t, 'pcsx2', exe); w.put(P, PCSX2); return w; };

// ---------- escolhas ----------
test('controles: posição, seguir a letra e escolhas próprias', () => {
  const c = structuredClone(S.emptyEmulatorPads);
  assert.deepEqual([S.padMap(c, 'gc', 'xbox').a, S.padMap(c, 'n3ds', 'xbox').a, S.padMap(c, 'n3ds', 'nintendo').a], ['south', 'east', 'east']);
  const next = S.padsChange({ family: 'xbox', letters: true })(S.padsChange({ family: 'playstation', letters: true })(c));
  assert.equal(S.padMap(next, 'n3ds', 'xbox').a, 'south', 'o A do Xbox é o de baixo');
  assert.equal(S.padMap(next, 'n3ds', 'playstation').a, 'east', 'PlayStation não tem letras');
  assert.equal(S.padMap(S.padsChange({ family: 'nintendo', letters: true })(c), 'gc', 'nintendo').a, 'east');
  assert.equal(S.padMap(next, 'ps2', 'xbox').cross, 'south');
  const own = S.padsChange({ family: 'xbox', target: 'n3ds', profile: { letters: false, map: { a: 'r3', zl: '' } } })(next);
  assert.deepEqual([S.padMap(own, 'n3ds', 'xbox').a, S.padMap(own, 'n3ds', 'xbox').zl, S.padMap(own, 'n3ds', 'xbox').b], ['r3', '', 'south']);
  assert.deepEqual(S.padsChange({ family: 'xbox', target: 'n3ds', profile: null })(own).profiles, {});
  for (const bad of [null, {}, { family: 'x', letters: true }, { family: 'xbox', target: 'toString', profile: null }, { family: 'xbox', target: 'gc', profile: { map: { a: 'lstick' } } }, { family: 'xbox', target: 'gc', profile: { map: { lstick: 'south' } } },
    { family: 'xbox', target: 'gc', profile: { map: { nada: 'south' } } }, { family: 'xbox', target: 'gc', profile: { map: { a: 'C:\\x' } } }]) assert.throws(() => S.padsChange(bad), /inválida/, JSON.stringify(bad));
  assert.equal(S.validEmulatorPads({ on: true, letters: {}, profiles: { switch2: { xbox: { map: { a: 'south' } } } } }), true, 'console de uma versão mais nova');
  assert.equal(S.validEmulatorPads({ on: true, letters: {}, profiles: { gc: { xbox: { map: { a: 'C:\\pasta' } } } } }), false);
  for (const p of ['dolphin', 'pcsx2', 'duckstation', 'azahar', 'cemu', 'rpcs3']) assert.ok(S.padTargetsOf(p).length, p);
  for (const p of Object.keys({ ...S.PADS_ALONE, ...S.PADS_MANUAL })) assert.ok(presetById(p) && !S.padTargetsOf(p).length, p);
});

test('controles: ordem dos jogadores e aparelho duplicado', () => {
  const hid = (vendor, product, p) => ({ vendor, product, path: p }), sony = hid(0x054c, 0x09cc, '\\\\?\\hid#vid_054c&pid_09cc#1'), virtual = hid(0x045e, 0x028e, '\\\\?\\hid#vid_045e&pid_028e&ig_00#2');
  assert.deepEqual(connectedPads([X(0), X(1)], [], 1).map(p => p.slot), [1, 0], 'quem confirmou é o jogador 1');
  assert.deepEqual(connectedPads([], [sony]).map(p => p.model), ['ds4']);
  assert.deepEqual(connectedPads([X(0)], [sony]).map(p => p.model), ['ds4', 'xinput'], 'ninguém do Xbox apertou');
  assert.deepEqual(connectedPads([X(0)], [sony, virtual], 0).map(p => [p.model, p.family]), [['xinput', 'playstation']], 'DS4Windows: um aparelho só');
  assert.deepEqual(connectedPads([X(0)], [sony, hid(0x28de, 0x11ff, '\\\\?\\hid#vid_28de&pid_11ff&ig_00#3')], 0).length, 1, 'Steam Input também');
  assert.equal(connectedPads([], [hid(0x054c, 0x0ce6, 'a&col01#1'), hid(0x054c, 0x0ce6, 'a&col02#1')]).length, 1);
  assert.deepEqual(connectedPads([], [hid(0x046d, 0xc52b, 'mouse')]), []);
});

test('controles: quem confirmou vale mesmo com o botão já solto', () => {
  const p = (player, buttons = 0) => ({ player, buttons });
  assert.equal(confirmedBy([p(1), p(2, 0x1000)], 1), 1, 'com o A apertado');
  assert.equal(confirmedBy([p(1), p(2)], 2), 1, 'soltou: o último que mexeu');
  assert.deepEqual([confirmedBy([p(1)], undefined), confirmedBy([p(1)], 5), confirmedBy([], undefined)], [-1, -1, -1], 'ninguém, ou um controle lido por HID');
});

test('controles: Nintendo visto como Xbox informa a letra, e só quando a pessoa escolheu esse tipo', async t => {
  const [plain] = xinputPads([{ player: 1 }], undefined), [n] = xinputPads([{ player: 1 }, { player: 5 }], { 'xinput-1': { family: 'nintendo', name: 'Meu 8BitDo' } });
  assert.deepEqual([plain.family, plain.letters, n.family, n.letters, n.name], ['xbox', undefined, 'nintendo', true, 'Meu 8BitDo']);
  // Lugar: o Círculo é o da direita, onde o controle Nintendo tem o A.
  const ps2 = pcsx2Pc(t); await ps2.go(n); assert.deepEqual(['Cross', 'Circle', 'Square', 'Triangle', 'L1'].map(k => line(ps2.read(P), 'Pad1', k)), ['FaceEast', 'FaceSouth', 'FaceNorth', 'FaceWest', 'LeftShoulder'].map(x => 'SDL-0/' + x));
  const gc = dolphinPc(t); await gc.go(n); assert.equal(line(gc.read(D + 'GCPadNew.ini'), 'GCPad1', 'Buttons/A'), '`Button B`', 'o A do GameCube é o de baixo, que ali é o B');
  gc.config.letters = { nintendo: true }; await gc.go(n); assert.equal(line(gc.read(D + 'GCPadNew.ini'), 'GCPad1', 'Buttons/A'), '`Button A`', 'seguindo a letra');
  // O 3DS tem o A no mesmo lugar do Nintendo. O Switch Pro de verdade chega ao mesmo resultado sem trocar duas vezes.
  for (const pad of [n, SWITCH]) { const w = pc(t, 'azahar'); w.put(A, QT); await w.go(pad); assert.match(line(w.read(A), 'Controls', 'profiles\\1\\button_a'), /button:0,/); }
  // O que a tela captura e o que o emulador recebe são o mesmo botão.
  const { pressedInput } = load('src/renderer/lib/padProfile.ts');
  for (const [hit, button] of [['A', 'A'], ['B', 'B'], ['X', 'X'], ['Y', 'Y'], ['LB', 'Shoulder L']]) for (const pad of [n, plain]) {
    const w = dolphinPc(t); w.config = S.padsChange({ family: pad.family, target: 'gc', profile: { map: { a: pressedInput(hit, !!pad.letters) } } })(w.config);
    await w.go(pad); assert.equal(line(w.read(D + 'GCPadNew.ini'), 'GCPad1', 'Buttons/A'), '`' + (hit === 'LB' ? button : 'Button ' + button) + '`', pad.family + ' ' + hit);
  }
});

// ---------- PCSX2 e DuckStation ----------
test('controles: PCSX2 de fábrica, nada além das linhas de controle muda, e desfazer devolve byte a byte', async t => {
  const w = pcsx2Pc(t);
  assert.equal((await w.look(X())).state, 'new');
  assert.equal(w.read(P), PCSX2, 'olhar não grava');
  assert.deepEqual(await w.go(X()), { args: [], ask: false, note: '' });
  const text = w.read(P), was = PCSX2.split('\r\n');
  assert.equal(line(text, 'Pad1', 'Cross'), 'SDL-0/FaceSouth');
  assert.deepEqual([line(text, 'Pad1', 'LUp'), line(text, 'Pad1', 'L2'), line(text, 'Pad1', 'LargeMotor'), line(text, 'Pad2', 'Type')], ['SDL-0/-LeftY', 'SDL-0/+LeftTrigger', 'SDL-0/LargeMotor', 'None']);
  assert.ok(!/[^\r]\n/.test(text), 'as quebras de linha continuam iguais');
  const outside = s => s.replace(/\[Pad1\][\s\S]*?(?=\[Pad2\])/, '');
  assert.equal(outside(text), outside(PCSX2));
  assert.ok(text.split('\r\n').includes('AxisScale = 1.33') && was.length < text.split('\r\n').length);
  const state = await w.look(X());
  assert.deepEqual([state.state, state.canUndo, state.ask], ['ours', true, false]);
  assert.ok(!w.read('preparo/estado.json').includes(SECRET), 'a cópia guarda só as linhas de controle');
  const stamp = fs.statSync(w.at(P)).mtimeMs; w.again();
  await w.go(X()); assert.equal(fs.statSync(w.at(P)).mtimeMs, stamp, 'nada a mudar, nada a gravar');
  await w.pads.act(w.emu, 'undo', []);
  assert.equal(w.read(P), PCSX2);
  await w.go(X()); assert.equal(w.read(P), PCSX2, 'quem desfez fica como está');
  await w.pads.act(w.emu, 'use', [X()]); assert.equal(line(w.read(P), 'Pad1', 'Cross'), 'SDL-0/FaceSouth');
});

test('controles: quem configurou à mão é perguntado uma vez, e o que mudar depois é respeitado', async t => {
  const w = pcsx2Pc(t), mine = PCSX2.replace('Cross = Keyboard/K', 'Cross = SDL-0/FaceEast'); w.put(P, mine);
  assert.deepEqual(await w.go(X()), { args: [], ask: true, note: '' });
  assert.equal(w.read(P), mine);
  assert.deepEqual([(await w.look(X())).state, (await w.look(X())).ask], ['yours', true]);
  await w.pads.act(w.emu, 'keep', [X()]);
  assert.equal((await w.go(X())).ask, false); assert.equal((await w.look(X())).ask, false); assert.equal(w.read(P), mine);
  await w.pads.act(w.emu, 'use', [X()]);
  assert.equal(line(w.read(P), 'Pad1', 'Cross'), 'SDL-0/FaceSouth');
  // Mudou dentro do emulador depois de nós.
  w.put(P, w.read(P).replace('Square = SDL-0/FaceWest', 'Square = SDL-0/FaceNorth'));
  assert.equal((await w.go(X())).ask, true);
  await w.pads.act(w.emu, 'undo', []);
  assert.equal(line(w.read(P), 'Pad1', 'Square'), 'SDL-0/FaceNorth', 'a mudança da pessoa fica');
  assert.equal(line(w.read(P), 'Pad1', 'Cross'), 'SDL-0/FaceEast');
});

test('controles: o que a pessoa fez igual ao nosso também é dela', async t => {
  const from = pcsx2Pc(t); await from.go(X()); const mine = from.read(P), w = pcsx2Pc(t); w.put(P, mine);
  assert.deepEqual(await w.go(X()), { args: [], ask: false, note: '' }, 'já funciona: não pergunta');
  assert.deepEqual([(await w.look(X())).state, (await w.look(X())).ask, (await w.look(X())).canUndo], ['yours', false, false]);
  assert.equal((await w.go(X(1))).ask, true, 'com outro número seria preciso trocar'); assert.equal(w.read(P), mine);
});

test('controles: PCSX2 até a 2.2 recebe os nomes que ele conhece', async t => {
  const w = pcsx2Pc(t, 'MZ'); await w.go(X());
  assert.deepEqual(['Cross', 'Circle', 'Up', 'L2'].map(k => line(w.read(P), 'Pad1', k)), ['SDL-0/A', 'SDL-0/B', 'SDL-0/DPadUp', 'SDL-0/+LeftTrigger']);
});

test('controles: só as linhas de controle mudam, em qualquer codificação', async t => {
  const other = b => b.toString('latin1').replace(/\[Pad1\][\s\S]*?(?=\[Pad2\])/, '');
  for (const [name, bytes] of [['marca no começo', Buffer.from('\uFEFF' + PCSX2)], ['acento antigo', Buffer.concat([Buffer.from([0x3b, 0xe1, 13, 10]), Buffer.from(PCSX2)])], ['quebras misturadas', Buffer.from(PCSX2.replace('\r\n', '\n'))], ['sem quebra no fim', Buffer.from(PCSX2.trimEnd())]]) {
    const w = pcsx2Pc(t); w.put(P, bytes); await w.go(X()); const now = fs.readFileSync(w.at(P));
    assert.ok(!now.equals(bytes) && other(now) === other(bytes), name);
    await w.pads.act(w.emu, 'undo', []); assert.ok(fs.readFileSync(w.at(P)).equals(bytes), name);
  }
  const w = pcsx2Pc(t), odd = PCSX2.replace('Cross = Keyboard/K', 'cross = SDL-0/FaceEast'); w.put(P, odd);
  assert.match((await w.go(X())).note, /Não reconheci/); assert.equal(w.read(P), odd, 'outras maiúsculas: não cria uma segunda linha');
  const locked = pcsx2Pc(t); fs.chmodSync(locked.at(P), 0o444); assert.match((await locked.go(X())).note, /abre como estava/); assert.equal(locked.read(P), PCSX2); fs.chmodSync(locked.at(P), 0o666);
  assert.deepEqual(fs.readdirSync(path.dirname(locked.at(P))), ['PCSX2.ini']);
});

test('controles: dois jogadores, troca de aparelho e volta do que saiu', async t => {
  const w = pcsx2Pc(t);
  await w.go(X(1), DS);
  assert.deepEqual([line(w.read(P), 'Pad1', 'Cross'), line(w.read(P), 'Pad2', 'Cross'), line(w.read(P), 'Pad2', 'Type')], ['SDL-1/FaceSouth', 'SDL-0/FaceSouth', 'DualShock2']);
  await w.go(DS);
  assert.deepEqual([line(w.read(P), 'Pad1', 'Cross'), line(w.read(P), 'Pad2', 'Cross'), line(w.read(P), 'Pad2', 'Type')], ['SDL-0/FaceSouth', null, 'None']);
  await w.go(); assert.equal(line(w.read(P), 'Pad1', 'Cross'), 'SDL-0/FaceSouth', 'sem controle, nada muda');
  await w.pads.act(w.emu, 'undo', []); assert.equal(w.read(P), PCSX2);
});

test('controles: aberto, telas pendentes, desligado, ausente e formato estranho não gravam', async t => {
  const w = pcsx2Pc(t), same = () => assert.equal(w.read(P), PCSX2);
  w.open = true; assert.match((await w.go(X())).note, /Feche o PCSX2/); same(); await assert.rejects(w.pads.act(w.emu, 'use', [X()]), /Feche/); w.open = false;
  w.waiting = 'C:\\x.exe'; assert.match((await w.go(X())).note, /telas/); same(); w.waiting = null;
  w.config.on = false; assert.deepEqual(await w.go(X()), { args: [], ask: false, note: '' }); same(); w.config.on = true;
  for (const bad of [PCSX2.replace('SettingsVersion = 1', 'SettingsVersion = 9'), 'qualquer coisa', PCSX2.replace('Cross = Keyboard/K', 'Cross = Keyboard/K\r\nCross = Keyboard/M'), PCSX2 + '\0']) {
    w.put(P, bad); const r = await w.go(X());
    assert.ok(r.note && !r.note.includes(w.root), r.note); assert.equal(w.read(P), bad); assert.equal((await w.look(X())).state, 'blocked');
  }
  fs.rmSync(w.at(P)); assert.match((await w.go(X())).note, /Abra o PCSX2 uma vez/); assert.equal(w.read(P), null);
  const moved = pcsx2Pc(t); moved.emu.args.unshift('-portable'); assert.match((await moved.go(X())).note, /outra pasta/); assert.equal(moved.read(P), PCSX2);
});

test('controles: arquivo protegido não impede o jogo e a mensagem não mostra caminho', async t => {
  const w = pcsx2Pc(t); fs.rmSync(w.at(P)); fs.mkdirSync(w.at(P));
  const r = await w.go(X()); assert.match(r.note, /O jogo abre como estava/); assert.ok(!r.note.includes(w.root));
});

test('controles: DuckStation com os nomes dele e controle digital de fábrica', async t => {
  const w = pc(t, 'duckstation'), file = 'Local/DuckStation/settings.ini';
  w.put(file, `[Main]\nSettingsVersion = 3\n\n[Cheevos]\nToken = ${SECRET}\n\n[Pad1]\nType = DigitalController\nUp = Keyboard/UpArrow\nCross = Keyboard/K\nStart = Keyboard/Enter\n`);
  const before = w.read(file); await w.go(DS);
  assert.deepEqual(['Type', 'Cross', 'Triangle', 'RDown'].map(k => line(w.read(file), 'Pad1', k)), ['AnalogController', 'SDL-0/A', 'SDL-0/Y', 'SDL-0/+RightY']);
  assert.equal(line(w.read(file), 'Cheevos', 'Token'), SECRET);
  await w.pads.act(w.emu, 'undo', []);
  assert.equal(line(w.read(file), 'Pad1', 'Triangle'), null); assert.ok(w.read(file).startsWith(before));
});

// ---------- Dolphin ----------
test('controles: Dolphin no GameCube e no Wii, com volta', async t => {
  const w = dolphinPc(t); await w.go(X(2), DS);
  const gc = w.read(D + 'GCPadNew.ini'), wii = w.read(D + 'WiimoteNew.ini');
  assert.deepEqual(['Device', 'Buttons/A', 'Buttons/B', 'Main Stick/Up', 'Main Stick/Calibration', 'Main Stick/Modifier', 'Triggers/L-Analog'].map(k => line(gc, 'GCPad1', k)), ['XInput/2/Gamepad', '`Button A`', '`Button X`', '`Left Y+`', null, '`Shift`', '`Trigger L`']);
  assert.deepEqual(['Device', 'Buttons/A'].map(k => line(gc, 'GCPad2', k)), ['SDL/0/DualSense Wireless Controller', '`Button S`']);
  assert.deepEqual(['Source', 'Buttons/B', 'Shake/X', 'IR/Up'].map(k => line(wii, 'Wiimote1', k)), ['1', '`Trigger R`', '`Button B`', '`Right Y+`']);
  assert.equal(line(w.read(D + 'Dolphin.ini'), 'Core', 'SIDevice1'), '6');
  // O Dolphin regrava os arquivos ao abrir, sem as crases em alguns valores: continua sendo nosso.
  w.put(D + 'GCPadNew.ini', gc.replace('Buttons/Start = `Start`', 'Buttons/Start = Start')); assert.equal((await w.look(X(2), DS)).state, 'ours');
  await w.go(X(2)); assert.equal(line(w.read(D + 'Dolphin.ini'), 'Core', 'SIDevice1'), '0', 'o segundo jogador saiu');
  await w.pads.act(w.emu, 'undo', []);
  for (const [f, text] of [['GCPadNew.ini', GCPAD], ['WiimoteNew.ini', WIIMOTE], ['Dolphin.ini', DOLPHIN]])
    assert.deepEqual(w.read(D + f).split('\n').filter(l => l && !/^\[Wiimote2\]$/.test(l)).sort(), text.split('\n').filter(Boolean).sort(), f);
});

test('controles: Dolphin nunca aberto, Wii Remote de verdade e porta com adaptador', async t => {
  const fresh = pc(t, 'dolphin'); assert.equal((await fresh.go(X())).note, ''); assert.equal(line(fresh.read(D + 'GCPadNew.ini'), 'GCPad1', 'Buttons/A'), '`Button A`');
  await fresh.pads.act(fresh.emu, 'undo', []); assert.equal(fresh.read(D + 'GCPadNew.ini'), null, 'o arquivo era só nosso');
  const w = dolphinPc(t), real = WIIMOTE.replace('Extension', 'Source = 2\nExtension'); w.put(D + 'WiimoteNew.ini', real); w.put(D + 'Dolphin.ini', DOLPHIN.replace('SIDevice1 = 0', 'SIDevice1 = 12'));
  await w.go(X(0)); assert.equal(w.read(D + 'WiimoteNew.ini'), real); await w.go(X(0), X(1)); assert.equal(line(w.read(D + 'Dolphin.ini'), 'Core', 'SIDevice1'), '12');
});

test('controles: queda no meio da gravação não perde o que havia', async t => {
  const w = dolphinPc(t); w.openAfter = 2; // o emulador aparece depois do primeiro arquivo
  assert.match((await w.go(X())).note, /abriu no meio/);
  assert.notEqual(w.read(D + 'GCPadNew.ini'), GCPAD); assert.equal(w.read(D + 'WiimoteNew.ini'), WIIMOTE);
  w.openAfter = Infinity; w.again(); await w.go(X()); assert.notEqual(w.read(D + 'WiimoteNew.ini'), WIIMOTE);
  await w.pads.act(w.emu, 'undo', []);
  for (const [f, text] of [['GCPadNew.ini', GCPAD], ['WiimoteNew.ini', WIIMOTE]]) assert.deepEqual(w.read(D + f).split('\n').sort(), text.split('\n').sort(), f);
  assert.deepEqual(fs.readdirSync(w.at(D)).filter(f => f.includes('tmp')), []);
});

// ---------- Azahar ----------
test('controles: Azahar aceita qualquer aparelho e não grava identificação', async t => {
  const w = pc(t, 'azahar'); w.put(A, QT); await w.go(X());
  const get = k => line(w.read(A), 'Controls', 'profiles\\1\\' + k);
  assert.equal(get('button_a'), '"api:controller,button:1,engine:sdl,guid:0,maptype:all,port:0"'); assert.equal(get('button_a\\default'), 'false');
  assert.match(get('button_zl'), /axis:4,direction:\+/); assert.match(get('circle_pad'), /axis_x:0,axis_y:1/); assert.equal(get('button_debug'), '"code:79,engine:keyboard"');
  w.put(A, w.read(A).replace('"api:controller,button:1,engine:sdl', '"engine:sdl,button:1,api:controller')); assert.equal((await w.look(X())).state, 'ours', 'ordem trocada pelo emulador');
  await w.go(SWITCH); assert.match(get('button_a'), /button:0,/, 'o SDL dele conta o controle Nintendo pela letra');
  await w.pads.act(w.emu, 'undo', []); assert.deepEqual(w.read(A).split('\n').sort(), QT.split('\n').sort());
  const old = pc(t, 'azahar'); old.put(A, QT.replace(/.*maptype.*\n/g, '')); assert.match((await old.go(X())).note, /antiga demais/);
});

// ---------- Cemu ----------
test('controles: Cemu por controle, com o perfil de antes guardado', async t => {
  const w = pc(t, 'cemu'), C = 'Roaming/Cemu/controllerProfiles/'; assert.match((await w.go(X())).note, /Abra o Cemu uma vez/);
  w.put('Roaming/Cemu/settings.xml', '<content/>'); assert.match((await w.go(DS)).note, /tipo Xbox/);
  await w.go(X(1), DS, X(0));
  const has = (f, m, b) => assert.ok(w.read(C + f).replace(/\s/g, '').includes(`<mapping>${m}</mapping><button>${b}</button>`), `${f} ${m} ${b}`);
  assert.match(w.read(C + 'controller0.xml'), /Wii U GamePad[\s\S]*<uuid>1<\/uuid>/); has('controller0.xml', 1, 13); has('controller0.xml', 7, 42); has('controller0.xml', 17, 39); has('controller0.xml', 24, 40);
  assert.match(w.read(C + 'controller1.xml'), /Pro Controller[\s\S]*<uuid>0<\/uuid>/); has('controller1.xml', 12, 0); has('controller1.xml', 18, 39);
  await w.go(X(1)); assert.equal(w.read(C + 'controller1.xml'), null, 'o segundo jogador saiu');
  await w.pads.act(w.emu, 'undo', []); assert.equal(w.read(C + 'controller0.xml'), null);
  const mine = '<?xml version="1.0"?>\n<emulated_controller>\n<type>Wii U GamePad</type>\n<controller><api>Keyboard</api><uuid>keyboard</uuid></controller>\n</emulated_controller>\n', y = pc(t, 'cemu');
  y.put(C + 'controller0.xml', mine); assert.equal((await y.go(X())).ask, true); assert.equal(y.read(C + 'controller0.xml'), mine);
  await y.pads.act(y.emu, 'use', [X()]); assert.notEqual(y.read(C + 'controller0.xml'), mine); await y.pads.act(y.emu, 'undo', []); assert.equal(y.read(C + 'controller0.xml'), mine);
});

const rewritten = text => { const all = text.match(/\t\t\t<entry>[\s\S]*?<\/entry>\n/g); return text.replace(/\t\t\t<entry>[\s\S]*<\/entry>\n/, all.reverse().join('')).replace('\t\t<axis>', '\t\t<rumble>0</rumble>\n\t\t<axis>'); };
test('controles: o Cemu regravar o perfil não vira mudança da pessoa', async t => {
  const w = pc(t, 'cemu'), C = 'Roaming/Cemu/controllerProfiles/controller0.xml'; w.put('Roaming/Cemu/settings.xml', '<content/>'); await w.go(X());
  w.put(C, rewritten(w.read(C))); assert.deepEqual([(await w.go(X())).ask, (await w.look(X())).state], [false, 'ours']);
  await w.go(X(2)); assert.match(w.read(C), /<uuid>2</);
  w.put(C, rewritten(w.read(C)).replace('<button>13<', '<button>12<')); assert.equal((await w.go(X())).ask, true, 'botão trocado por dentro');
  const bom = pc(t, 'cemu'), mine = '\uFEFF<emulated_controller><type>x</type><controller></controller></emulated_controller>'; bom.put('Roaming/Cemu/settings.xml', '<content/>'); bom.put(C, mine);
  await bom.pads.act(bom.emu, 'use', [X()]); assert.notEqual(bom.read(C), mine); await bom.pads.act(bom.emu, 'undo', []); assert.equal(bom.read(C), mine);
  await bom.pads.act(bom.emu, 'use', [X()]); bom.put(C, '\uFEFF' + bom.read(C)); await bom.pads.act(bom.emu, 'undo', []); assert.equal(bom.read(C), mine, 'a marca não dobra');
});

test('controles: com as duas telas do Cemu, cada um devolve o seu, mesmo com queda no meio', async t => {
  const w = pc(t, 'cemu'), C = 'Roaming/Cemu/controllerProfiles/', settings = '<content>\n<open_pad>false</open_pad>\n</content>\n'; w.put('Roaming/Cemu/settings.xml', settings);
  w.put(C + 'meu.xml', '<emulated_controller><type>Wii U GamePad</type><controller><api>XInput</api><uuid>0</uuid></controller></emulated_controller>');
  const screens = () => new DualScreens(w.at('telas'), w.at('Roaming'), () => w.open); let two = screens();
  await w.go(X()); const ours = w.read(C + 'controller0.xml'); await two.apply(w.emu, 'wiiu', 'two', 0, null); assert.notEqual(w.read(C + 'controller0.xml'), ours);
  // O launcher caiu com o jogo aberto; ao voltar, os controles esperam as telas.
  two = screens(); w.again(); w.waiting = two.pending; assert.ok(w.waiting); assert.match((await w.go(X(1))).note, /telas/);
  await two.restore(); w.waiting = two.pending; assert.equal(w.waiting, null); assert.equal(w.read(C + 'controller0.xml'), ours); assert.equal(w.read('Roaming/Cemu/settings.xml'), settings);
  assert.deepEqual(await w.go(X(1)), { args: [], ask: false, note: '' }); await w.pads.act(w.emu, 'undo', []); assert.equal(w.read(C + 'controller0.xml'), null);
});

test('controles: com as duas telas do Azahar, as linhas de controle voltam às nossas', async t => {
  const w = pc(t, 'azahar'), two = new DualScreens(w.at('telas'), w.at('Roaming'), () => false); w.put(A, QT); await w.go(X()); const ours = w.read(A);
  await two.apply(w.emu, '3ds', 'two', 0, null); assert.notEqual(w.read(A), ours); await two.restore();
  assert.deepEqual(w.read(A).split('\n').filter(Boolean).sort(), [...ours.split('\n').filter(Boolean), ...w.read(A).split('\n').filter(l => l === '[Layout]')].sort()); assert.equal((await w.look(X())).state, 'ours');
});

// ---------- RPCS3 ----------
test('controles: controle escolhido dentro do RPCS3 depois do nosso é respeitado', async t => {
  const G = 'Emu/config/input_configs/', args = ['--input-config', 'launcher'], make = async () => { const w = pc(t, 'rpcs3', 'to use this input config file'); assert.deepEqual((await w.go(X())).args, args); return w; };
  const own = 'Player 1 Input:\n  Handler: DualSense\n  Device: "DualSense Pad #1"\n';
  for (const file of ['global/Default.yml', 'BLUS00000/Default.yml']) {
    const w = await make(); w.put(G + file, own); assert.deepEqual(await w.go(X()), { args: [], ask: true, note: '' }, file);
    await w.pads.act(w.emu, 'use', [X()]); assert.deepEqual(await w.go(X()), { args, ask: false, note: '' }, 'aceito uma vez, não pergunta de novo');
    w.put(G + file, own.replace('#1', '#2')); assert.equal((await w.go(X())).ask, true, 'mudou outra vez');
  }
  // Mexeu no nosso arquivo pela janela do RPCS3, que o regrava sem a primeira linha.
  const w = await make(), edited = w.read(G + 'global/launcher.yml').replace(/^#.*\n/, '').replace('Cross: "A"', 'Cross: B'); w.put(G + 'global/launcher.yml', edited);
  assert.deepEqual(await w.go(X()), { args: [], ask: true, note: '' }); assert.equal(w.read(G + 'global/launcher.yml'), edited);
  await w.pads.act(w.emu, 'use', [X()]); assert.deepEqual((await w.go(X())).args, args); await w.pads.act(w.emu, 'undo', []); assert.equal(w.read(G + 'global/launcher.yml'), edited);
});

test('controles: RPCS3 usa um arquivo só nosso e recusa versão que não conhece a opção', async t => {
  const G = 'Emu/config/input_configs/global/', old = pc(t, 'rpcs3'); const r = await old.go(X());
  assert.match(r.note, /antiga demais/); assert.deepEqual(r.args, []); assert.equal(old.read(G + 'launcher.yml'), null);
  const w = pc(t, 'rpcs3', 'MZ' + 'x'.repeat(5000) + 'Forces the emulator to use this input config file for CLI-booted game.'); w.put(G + 'Default.yml', 'Player 1 Input:\n  Handler: Keyboard\n  Device: Keyboard\n');
  assert.deepEqual((await w.go(X(1), DS, DS4)).args, ['--input-config', 'launcher']);
  const text = w.read(G + 'launcher.yml');
  assert.match(text, /Player 1 Input:\n {2}Handler: XInput\n {2}Device: "XInput Pad #2"/); assert.match(text, /Player 2 Input:\n {2}Handler: DualSense\n {2}Device: "DualSense Pad #1"/); assert.match(text, /Handler: DualShock 4\n {2}Device: "DS4 Pad #1"/);
  assert.match(text, / {4}Cross: "A"/); assert.match(text, / {4}Cross: "Cross"/); assert.match(text, / {4}Left Stick Up: "LS Y\+"/);
  await w.pads.act(w.emu, 'undo', []); assert.equal(w.read(G + 'launcher.yml'), null); assert.deepEqual((await w.go(X())).args, []);
  const mine = pc(t, 'rpcs3', 'to use this input config file'); mine.put(G + 'Default.yml', 'Player 1 Input:\n  Handler: DualSense\n  Device: "DualSense Pad #1"\n');
  assert.deepEqual(await mine.go(X()), { args: [], ask: true, note: '' }); assert.equal(mine.read(G + 'launcher.yml'), null);
  await mine.pads.act(mine.emu, 'use', [X()]); assert.deepEqual((await mine.go(X())).args, ['--input-config', 'launcher']);
});

test('controles: os argumentos do RPCS3 entram antes do jogo', async t => {
  const w = pc(t, 'rpcs3'); w.put('jogo.iso', 'x');
  const game = { id: 'r0123456789ab', system: 'ps3', title: 'Jogo', path: w.at('jogo.iso'), files: [w.at('jogo.iso')], kind: 'rom', emulator: null };
  const catalog = { retro: { emulators: [w.emu], games: [game] }, retroSystem: () => ({ emulator: w.emu.id }) };
  const launcher = new RetroLauncher(catalog, { ready: async () => [], extra: () => ['--input-config', 'launcher'] });
  assert.deepEqual((await launcher.command(game.id)).args, ['--input-config', 'launcher', '--no-gui', '--fullscreen', w.at('jogo.iso')]);
});

// ---------- os que não são configurados e a tela de teste ----------
test('controles: emuladores que já funcionam sozinhos e os que não dá, sem gravar nada', async t => {
  for (const [preset, kind] of [['retroarch', 'alone'], ['ppsspp', 'alone'], ['ryujinx', 'manual'], ['melonds', 'manual'], ['snes9x', 'manual']]) {
    const w = pc(t, preset), v = await w.look(X()); assert.deepEqual([v.kind, v.state, v.ask], [kind, null, false]); assert.ok(v.note);
    assert.deepEqual(await w.go(X()), { args: [], ask: false, note: '' }); await assert.rejects(w.pads.act(w.emu, 'use', [X()]), /não configura/); assert.equal(fs.existsSync(w.at('preparo')), false);
  }
  const w = dolphinPc(t), demo = new DemoPads(); assert.equal((await demo.view(w.emu)).ask, true); await demo.act(w.emu, 'use'); assert.equal((await demo.view(w.emu)).state, 'ours');
  assert.equal(w.read(D + 'GCPadNew.ini'), GCPAD);
});

// ---------- catálogo e conta ----------
test('controles: catálogo antigo abre, a escolha fica gravada e a conta junta dois PCs', async t => {
  const w = pcsx2Pc(t), base = { version: 1, library: null, migrated: true, userData: { favorites: [], progress: {} } };
  const open = async name => { const dir = w.at(name); fs.mkdirSync(dir, { recursive: true }); if (!fs.existsSync(path.join(dir, 'catalog.json'))) fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify(base)); const c = new CatalogStore(dir); await c.load(); return c; };
  const a = await open('A'), b = await open('B'); assert.deepEqual(a.emulatorPads, S.emptyEmulatorPads); const start = pick(a.accountState);
  await a.saveEmulatorPads(S.padsChange({ family: 'xbox', target: 'gc', profile: { map: { a: 'east' } } }));
  await b.saveEmulatorPads(S.padsChange({ family: 'nintendo', letters: true }));
  assert.equal((await open('A')).emulatorPads.profiles.gc.xbox.map.a, 'east');
  const all = joinData(start, pick(a.accountState), pick(b.accountState)); assert.deepEqual([all.emulatorPads.profiles.gc.xbox.map.a, all.emulatorPads.letters.nintendo], ['east', true]);
  // Um PC volta ao padrão e o outro muda outra coisa: as duas mudanças valem.
  await a.updateAccount(c => place(c, all)); await b.updateAccount(c => place(c, all));
  await a.saveEmulatorPads(S.padsChange({ family: 'xbox', target: 'gc', profile: null })); await b.saveEmulatorPads(S.padsChange({ on: false }));
  const later = joinData(all, pick(a.accountState), pick(b.accountState)); assert.equal(later.emulatorPads.profiles.gc, undefined); assert.equal(later.emulatorPads.on, false);
  // O que é deste PC não sai dele.
  w.config = a.emulatorPads; await w.go(X()); const sent = JSON.stringify(pick(a.accountState)); for (const no of ['SDL-', 'XInput', 'guid', 'preparo', SECRET, w.root]) assert.ok(!sent.includes(no), no);
  assert.deepEqual(portable(a.backupState()).emulatorPads, a.emulatorPads);
  assert.throws(() => place(a.accountState, { ...all, emulatorPads: { on: 1 } })); await assert.rejects(a.saveEmulatorPads(() => ({ on: 'x' })), /inválida/);
});
