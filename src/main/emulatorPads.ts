// Controle nos emuladores (v1.9): troca só as linhas de controle da configuração, com o emulador fechado, e sabe devolver
// o que havia antes. Formatos conferidos no código-fonte oficial de cada um. Arquivo que não dá para entender não é tocado.
// Estes arquivos podem ter senhas (RetroAchievements): nada do conteúdo vai para mensagem, registro ou nuvem, e a lembrança
// local guarda só as linhas de controle.
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { Controllers, Family } from '../shared/controllers';
import type { Emulator } from '../shared/retro';
import { PADS_ALONE, PADS_MANUAL, PAD_TARGETS, padMap, padTargetsOf, turnFace, type EmulatorPadsConfig, type EmulatorPadsView, type PadButton, type PadInput, type PadsAction, type PadTargetId } from '../shared/emulatorPads';
import { readJson, writeJson } from './jsonFile';
import { azaharRoot, cemuRoot, decodeConfig, dolphinUser, duckstationRoot, encodeConfig, movedByArgs, pcsx2Root, readEntry, rpcs3Root, writeEntries, type Entry, type Machine, type TextFile } from './saveLayouts';

// ---------- controles ligados ----------

export type PadModel = 'xinput' | 'dualsense' | 'dualsense-edge' | 'ds4' | 'switch-pro';
export interface PadDevice { model: PadModel; /** Número do XInput (0 a 3). -1 nos outros. */ slot: number; family: Family; name: string; /** Informa a letra, não o lugar: Nintendo visto como Xbox. */ letters?: true }
/** Controles que o Windows não mostra como Xbox. */
const MODELS: { vendor: number; products: number[]; model: PadModel; family: Family; name: string }[] = [
  { vendor: 0x054c, products: [0x0ce6], model: 'dualsense', family: 'playstation', name: 'DualSense' },
  { vendor: 0x054c, products: [0x0df2], model: 'dualsense-edge', family: 'playstation', name: 'DualSense Edge' },
  { vendor: 0x054c, products: [0x05c4, 0x09cc, 0x0ba0], model: 'ds4', family: 'playstation', name: 'DualShock 4' },
  { vendor: 0x057e, products: [0x2009], model: 'switch-pro', family: 'nintendo', name: 'Switch Pro' },
];
/** Controle Xbox criado pelo DS4Windows (parece um 360 com fio) ou pela Steam. */
const isVirtual = (d: { path: string; vendor: number; product: number }) => /[&#]ig_/i.test(d.path) &&
  (d.vendor === 0x045e && d.product === 0x028e || d.vendor === 0x28de && d.product === 0x11ff);

/** Os do XInput, com o tipo escolhido em Controles. Escolher Nintendo é o que diz que o controle informa a letra: nem todo 8BitDo faz isso. */
export const xinputPads = (pads: readonly { player: number }[], devices: Controllers['devices']): PadDevice[] => pads.filter(p => p.player <= 4).map(({ player }) => {
  const mine = devices?.['xinput-' + player], family = mine?.family ?? 'xbox';
  return { model: 'xinput', slot: player - 1, family, name: mine?.name || 'Controle ' + player, ...(family === 'nintendo' && { letters: true as const }) };
});
/** Número (XInput) de quem confirmou: quem está com o A apertado ou, já solto, o último que mexeu. -1 = um dos outros controles ou ninguém. */
export function confirmedBy(pads: readonly { player: number; buttons: number }[], last = 0) {
  const player = pads.find(p => p.buttons & 0x1000)?.player ?? last;
  return player >= 1 && player <= 4 ? player - 1 : -1;
}

/**
 * Os controles na ordem dos jogadores: primeiro o que confirmou a abertura do jogo.
 * Com DS4Windows ou Steam Input o mesmo aparelho aparece duas vezes: vale o Xbox virtual, com o tipo do controle de verdade.
 */
export function connectedPads(xinput: PadDevice[], hid: { path: string; vendor: number; product: number }[], confirming = -1): PadDevice[] {
  const seen = new Set<string>(), native: PadDevice[] = [];
  for (const d of hid) {
    const m = MODELS.find(x => x.vendor === d.vendor && x.products.includes(d.product)), device = d.path.toLowerCase().replace(/&col\d+.*$/, '');
    if (!m || seen.has(device)) continue;
    seen.add(device);
    native.push({ model: m.model, slot: -1, family: m.family, name: m.name });
  }
  const doubles = native.splice(0, Math.min(native.length, xinput.length, hid.filter(isVirtual).length));
  const pads = xinput.map((p, i) => doubles.length === xinput.length ? { ...p, family: doubles[i].family, name: doubles[i].name } : p);
  const first = pads.find(p => p.slot === confirming);
  // Ninguém do XInput apertou: quem confirmou foi um dos outros.
  return first ? [first, ...pads.filter(p => p !== first), ...native] : [...native, ...pads];
}

// ---------- o que cada emulador precisa ----------

interface Want extends Entry {
  /** Valores de fábrica, além de "sem a linha". */
  factory?: readonly string[];
  /** Ajuste do analógico: muda uma vez e depois é da pessoa. */
  once?: true;
}
interface IniPlan { file: string; ini: Want[]; create?: boolean; /** O arquivo é mesmo o que se espera? */ known: (text: string) => boolean }
interface WholePlan { file: string; text: string; known: (text: string) => boolean; /** Um arquivo sem controle nenhum conta como de fábrica. */ blank?: (text: string) => boolean; /** Arquivo que só o launcher usa. */ own?: true }
type FilePlan = IniPlan | WholePlan;
interface Plan {
  files: FilePlan[];
  /** Quantos dos controles ligados entraram. */
  used: number;
  /** Marca do que a pessoa já configurou em outros arquivos, que o launcher não muda mas passaria por cima. */
  elsewhere?: string;
  args?: string[];
}
type Player = { pad: PadDevice; map: (target: PadTargetId) => Record<string, PadInput | ''> };
type Adapter = (emu: Emulator, pc: Machine, players: Player[]) => Promise<Plan>;

class Refused extends Error {}
const ONCE = (name: string) => new Refused(`Abra o ${name} uma vez e feche, para ele criar a configuração.`);
const STRANGE = (name: string) => new Refused(`Não reconheci a configuração do ${name}. Nada foi mudado.`);

async function readText(file: string): Promise<TextFile | null> {
  try { return decodeConfig(await fs.readFile(file)); }
  catch (err) { if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null; throw err; }
}
const isDir = (p: string) => fs.stat(p).then(s => s.isDirectory(), () => false);

const KEYS = { up: 'T', down: 'G', left: 'F', right: 'H' };
const DIRS = ['up', 'down', 'left', 'right'] as const;
const TITLE = { up: 'Up', down: 'Down', left: 'Left', right: 'Right' };

/** GameCube e Wii. O XInput é lido direto; os outros, pelo SDL, com o nome que o SDL dá a cada modelo. */
const DOLPHIN_X: Record<PadButton, string> = { south: 'Button A', east: 'Button B', west: 'Button X', north: 'Button Y', up: 'Pad N', down: 'Pad S', left: 'Pad W', right: 'Pad E', l1: 'Shoulder L', r1: 'Shoulder R',
  l2: 'Trigger L', r2: 'Trigger R', l3: 'Thumb L', r3: 'Thumb R', select: 'Back', start: 'Start', guide: 'Guide' };
const DOLPHIN_SDL = { ...DOLPHIN_X, south: 'Button S', east: 'Button E', west: 'Button W', north: 'Button N' };
const SDL_NAME: Partial<Record<PadModel, string>> = { dualsense: 'DualSense Wireless Controller', 'dualsense-edge': 'DualSense Edge Wireless Controller', ds4: 'PS4 Controller', 'switch-pro': 'Nintendo Switch Pro Controller' };
const dolphin: Adapter = async (emu, pc, all) => {
  const dir = path.join(await dolphinUser(emu.exe, pc), 'Config'), players = all.slice(0, 4), gc: Want[] = [], wii: Want[] = [], ports: Want[] = [];
  const now = await readText(path.join(dir, 'WiimoteNew.ini')), core = await readText(path.join(dir, 'Dolphin.ini'));
  players.forEach(({ pad, map }, i) => {
    const n = players.slice(0, i).filter(p => p.pad.model === pad.model).length;
    const device = pad.model === 'xinput' ? `XInput/${pad.slot}/Gamepad` : `SDL/${n}/${SDL_NAME[pad.model]}`;
    const names = pad.model === 'xinput' ? DOLPHIN_X : DOLPHIN_SDL;
    const writer = (list: Want[], section: string, controls: Record<string, PadInput | ''>) => ({
      put: (key: string, id: string, ...factory: string[]) => { const at = controls[id] as PadButton | ''; list.push({ section, key, raw: at ? `\`${names[at]}\`` : null, factory }); },
      stick: (group: string, id: string, keys: string[]) => {
        const side = controls[id] ? controls[id] === 'lstick' ? 'Left' : 'Right' : '';
        DIRS.forEach((d, k) => list.push({ section, key: `${group}/${TITLE[d]}`, raw: side ? `\`${side} ${['Y+', 'Y-', 'X-', 'X+'][k]}\`` : null, factory: [keys[k]] }));
      },
    });
    const g = `GCPad${i + 1}`, G = writer(gc, g, map('gc'));
    gc.push({ section: g, key: 'Device', raw: device, factory: ['DInput/0/Keyboard Mouse'] });
    for (const [key, id, was] of [['A', 'a', 'X'], ['B', 'b', 'Z'], ['X', 'x', 'C'], ['Y', 'y', 'S'], ['Z', 'z', 'D'], ['Start', 'start', 'RETURN']]) G.put('Buttons/' + key, id, was);
    for (const d of DIRS) G.put('D-Pad/' + TITLE[d], d, KEYS[d]);
    for (const [key, id, was] of [['L', 'l', 'Q'], ['R', 'r', 'W'], ['L-Analog', 'l', 'Q'], ['R-Analog', 'r', 'W']]) G.put('Triggers/' + key, id, was);
    G.stick('Main Stick', 'lstick', ['UP', 'DOWN', 'LEFT', 'RIGHT']);
    G.stick('C-Stick', 'rstick', ['I', 'K', 'J', 'L']);
    // De fábrica o alcance é o quadrado do teclado: sem a linha, vale o círculo do analógico.
    for (const s of ['Main Stick', 'C-Stick']) gc.push({ section: g, key: s + '/Calibration', raw: null, once: true });
    gc.push({ section: g, key: 'Rumble/Motor', raw: '`Motor L`|`Motor R`' });
    if (i) {
      const key = `SIDevice${i}`, port = core && readEntry(core.text, 'ini', 'Core', key);
      // Porta com outro acessório (adaptador, GBA) continua como está.
      if (core && [null, '', '0', '6'].includes(port)) ports.push({ section: 'Core', key, raw: '6', factory: ['0', '6'] });
    }
    const w = `Wiimote${i + 1}`, source = now && readEntry(now.text, 'ini', w, 'Source');
    // Controle do Wii de verdade: não mexe.
    if (source && !['0', '1'].includes(source)) return;
    const W = writer(wii, w, map('wii')), clicks = ['Click 0', 'Click 1', 'Click 2', 'Left Click', 'Right Click', 'Middle Click'];
    wii.push({ section: w, key: 'Device', raw: device, factory: ['DInput/0/Keyboard Mouse'] }, { section: w, key: 'Source', raw: '1', factory: ['0', '1'] }, { section: w, key: 'Extension', raw: 'Nunchuk', factory: ['Nunchuk'] });
    for (const [key, id, ...was] of [['A', 'a', ...clicks], ['B', 'b', ...clicks], ['1', 'one', '1'], ['2', 'two', '2'], ['-', 'minus', 'Q'], ['+', 'plus', 'E'], ['Home', 'home', 'RETURN']]) W.put('Buttons/' + key, id, ...was);
    for (const d of DIRS) W.put('D-Pad/' + TITLE[d], d, TITLE[d]);
    W.stick('IR', 'rstick', ['Cursor Y-', 'Cursor Y+', 'Cursor X-', 'Cursor X+']);
    for (const axis of 'XYZ') { W.put('Shake/' + axis, 'shake', ...clicks); W.put('Nunchuk/Shake/' + axis, 'shake', ...clicks); }
    W.put('Nunchuk/Buttons/C', 'c', 'LCONTROL');
    W.put('Nunchuk/Buttons/Z', 'z', 'LSHIFT');
    W.stick('Nunchuk/Stick', 'lstick', ['W', 'S', 'A', 'D']);
    wii.push({ section: w, key: 'Nunchuk/Stick/Calibration', raw: null, once: true }, { section: w, key: 'Rumble/Motor', raw: '`Motor L`|`Motor R`' });
  });
  return { used: players.length, files: [
    { file: path.join(dir, 'GCPadNew.ini'), ini: gc, create: true, known: t => /^\[GCPad1\]/m.test(t) },
    ...wii.length ? [{ file: path.join(dir, 'WiimoteNew.ini'), ini: wii, create: true, known: (t: string) => /^\[Wiimote1\]/m.test(t) }] : [],
    ...ports.length ? [{ file: path.join(dir, 'Dolphin.ini'), ini: ports, known: (t: string) => /^\[Core\]/m.test(t) }] : [],
  ] };
};

/** Número do controle no SDL: o do XInput, e para os outros o primeiro livre. */
function sdlNumbers(players: Player[]) {
  const taken = new Set(players.map(p => p.pad.slot).filter(n => n >= 0));
  return players.map(({ pad }) => { if (pad.slot >= 0) return pad.slot; let n = 0; while (taken.has(n)) n++; taken.add(n); return n; });
}
const PCSX2_NAMES: Record<PadButton, string> = { south: 'FaceSouth', east: 'FaceEast', west: 'FaceWest', north: 'FaceNorth', up: 'DPadUp', down: 'DPadDown', left: 'DPadLeft', right: 'DPadRight', l1: 'LeftShoulder', r1: 'RightShoulder',
  l2: '+LeftTrigger', r2: '+RightTrigger', l3: 'LeftStick', r3: 'RightStick', select: 'Back', start: 'Start', guide: 'Guide' };
/** O DuckStation e o PCSX2 até a 2.2 usam as letras. Com o nome errado o botão fica sem função. */
const LETTER_NAMES: Record<PadButton, string> = { ...PCSX2_NAMES, south: 'A', east: 'B', west: 'X', north: 'Y' };
const PS_KEYS: [string, string, ...string[]][] = [['Up', 'up', 'Up', 'UpArrow'], ['Right', 'right', 'Right', 'RightArrow'], ['Down', 'down', 'Down', 'DownArrow'], ['Left', 'left', 'Left', 'LeftArrow'], ['Triangle', 'triangle', 'I'], ['Circle', 'circle', 'L'],
  ['Cross', 'cross', 'K'], ['Square', 'square', 'J'], ['Select', 'select', 'Backspace'], ['Start', 'start', 'Return', 'Enter'], ['L1', 'l1', 'Q'], ['L2', 'l2', '1'], ['L3', 'l3', '2'], ['R1', 'r1', 'E'], ['R2', 'r2', '3'], ['R3', 'r3', '4']];
/** PCSX2 e DuckStation guardam do mesmo jeito e mudam só alguns nomes. Os dois têm duas portas. */
const sony = (target: PadTargetId, type: string, types: string[], namesOf: (exe: string) => Promise<Record<PadButton, string>>, find: (emu: Emulator, pc: Machine) => Promise<string>, known: (text: string) => boolean): Adapter => async (emu, pc, all) => {
  const names = await namesOf(emu.exe), players = all.slice(0, 2), numbers = sdlNumbers(players), ini: Want[] = [{ section: 'InputSources', key: 'SDL', raw: 'true', factory: ['true'] }];
  players.forEach((p, i) => {
    const section = `Pad${i + 1}`, map = p.map(target), at = (name: string) => `SDL-${numbers[i]}/${name}`;
    ini.push({ section, key: 'Type', raw: type, factory: i ? ['None', type] : types });
    for (const [key, id, ...was] of PS_KEYS) ini.push({ section, key, raw: map[id] ? at(names[map[id] as PadButton]) : null, factory: was.map(k => 'Keyboard/' + k) });
    for (const [letter, id, was] of [['L', 'lstick', 'WSAD'], ['R', 'rstick', 'TGFH']]) {
      const side = map[id] === 'lstick' ? 'Left' : 'Right';
      DIRS.forEach((d, k) => ini.push({ section, key: letter + TITLE[d], raw: map[id] ? at(['-', '+', '-', '+'][k] + side + (k < 2 ? 'Y' : 'X')) : null, factory: ['Keyboard/' + was[k]] }));
    }
    for (const motor of ['LargeMotor', 'SmallMotor']) ini.push({ section, key: motor, raw: at(motor) });
  });
  return { used: players.length, files: [{ file: await find(emu, pc), ini, known }] };
};

const SDL_BUTTON: Record<PadButton, number> = { south: 0, east: 1, west: 2, north: 3, select: 4, guide: 5, start: 6, l3: 7, r3: 8, l1: 9, r1: 10, up: 11, down: 12, left: 13, right: 14, l2: -1, r2: -1 };
/** Só o primeiro controle: o 3DS tem um. "maptype:all" aceita qualquer aparelho, então nenhuma identificação é gravada. */
const azahar: Adapter = async (emu, pc, players) => {
  const { root, name } = await azaharRoot(emu.exe, pc.roaming), file = path.join(root, 'config', 'qt-config.ini'), text = (await readText(file))?.text;
  if (!text) throw ONCE(name);
  // Versões antigas não aceitam "qualquer controle".
  if (name !== 'Azahar' || !text.includes('maptype')) throw new Refused(`Esta versão do ${name} é antiga demais para o launcher configurar o controle. Atualize o Azahar.`);
  const section = 'Controls', prefix = `profiles\\${(Number(readEntry(text, 'ini', section, 'profile')) || 0) + 1}\\`, map = players[0].map('n3ds'), ini: Want[] = [];
  // O SDL deste emulador conta os botões do controle Nintendo pela letra, não pela posição.
  const place = (input: PadInput | '') => players[0].pad.model === 'switch-pro' ? turnFace(input) : input;
  const factory = (key: string) => readEntry(text, 'ini', section, key + '\\default') === 'true' ? [readEntry(text, 'ini', section, key) ?? ''] : [];
  const add = (key: string, bind: string) => {
    const full = prefix + key;
    ini.push({ section, key: full + '\\default', raw: bind ? 'false' : 'true', factory: ['true'] },
      { section, key: full, raw: bind ? `"api:controller,${bind},engine:sdl,guid:0,maptype:all,port:0"` : null, factory: factory(full) });
  };
  for (const [key, id] of Object.entries({ button_a: 'a', button_b: 'b', button_x: 'x', button_y: 'y', button_up: 'up', button_down: 'down', button_left: 'left', button_right: 'right', button_l: 'l', button_r: 'r',
    button_zl: 'zl', button_zr: 'zr', button_select: 'select', button_start: 'start' })) {
    const at = place(map[id]) as PadButton | '';
    add(key, !at ? '' : at === 'l2' || at === 'r2' ? `axis:${at === 'l2' ? 4 : 5},direction:+,threshold:0.5` : 'button:' + SDL_BUTTON[at]);
  }
  for (const [key, id] of [['circle_pad', 'lstick'], ['c_stick', 'rstick']]) { const x = map[id] === 'lstick' ? 0 : 2; add(key, map[id] ? `axis_x:${x},axis_y:${x + 1},deadzone:0.100000` : ''); }
  return { used: 1, files: [{ file, ini, known: t => /^\[Controls\]/m.test(t) && /^profiles\\size=/m.test(t) }] };
};

const XINPUT_BIT: Record<PadButton, number> = { up: 0, down: 1, left: 2, right: 3, start: 4, select: 5, l3: 6, r3: 7, l1: 8, r1: 9, guide: 10, south: 12, east: 13, west: 14, north: 15, l2: 42, r2: 43 };
const CEMU_IDS = { wiiu: ['a', 'b', 'x', 'y', 'l', 'r', 'zl', 'zr', 'plus', 'minus', 'up', 'down', 'left', 'right', 'l3', 'r3'], pro: ['a', 'b', 'x', 'y', 'l', 'r', 'zl', 'zr', 'plus', 'minus', '', 'up', 'down', 'left', 'right', 'l3', 'r3'] };
/** Só controles do tipo Xbox: para os outros o Cemu pede uma identificação que só ele calcula. */
const cemu: Adapter = async (emu, pc, all) => {
  const root = await cemuRoot(emu.exe, pc.roaming), dir = path.join(root, 'controllerProfiles'), players = all.filter(p => p.pad.model === 'xinput').slice(0, 4);
  if (!await isDir(root)) throw ONCE('Cemu');
  // Até a versão 1.26 os perfis eram .txt, em outro formato.
  if ((await fs.readdir(dir).catch(() => [] as string[])).some(f => /^controller\d\.txt$/i.test(f))) throw STRANGE('Cemu');
  if (!players.length) throw new Refused('O Cemu só aceita daqui os controles do tipo Xbox. Ligue o Steam Input ou configure este controle uma vez dentro dele.');
  return { used: players.length, files: players.map(({ pad, map }, i) => {
    const controls = map('wiiu'), ids = i ? CEMU_IDS.pro : CEMU_IDS.wiiu;
    const list = ids.flatMap((id, n) => id && controls[id] ? [[n + 1, XINPUT_BIT[controls[id] as PadButton]]] : []);
    // Cima, baixo, esquerda e direita, nos códigos dele: esquerdo 39 45 44 38, direito 41 47 46 40.
    ['lstick', 'rstick'].forEach((id, s) => { if (controls[id]) (controls[id] === 'lstick' ? [39, 45, 44, 38] : [41, 47, 46, 40]).forEach((code, d) => list.push([ids.length + 1 + s * 4 + d, code])); });
    const zone = (name: string) => `\t\t<${name}>\n\t\t\t<deadzone>0.25</deadzone>\n\t\t\t<range>1</range>\n\t\t</${name}>\n`;
    const text = `<?xml version="1.0" encoding="UTF-8"?>\n<emulated_controller>\n\t<type>Wii U ${i ? 'Pro Controller' : 'GamePad'}</type>\n\t<controller>\n\t\t<api>XInput</api>\n\t\t<uuid>${pad.slot}</uuid>\n\t\t<display_name>Controller ${pad.slot + 1}</display_name>\n`
      + ['axis', 'rotation', 'trigger'].map(zone).join('') + '\t\t<mappings>\n'
      + list.map(([mapping, button]) => `\t\t\t<entry>\n\t\t\t\t<mapping>${mapping}</mapping>\n\t\t\t\t<button>${button}</button>\n\t\t\t</entry>\n`).join('') + '\t\t</mappings>\n\t</controller>\n</emulated_controller>\n';
    return { file: path.join(dir, `controller${i}.xml`), text, known: (t: string) => t.includes('<emulated_controller>'), blank: (t: string) => !t.includes('<controller>') };
  }) };
};

const RPCS3_X: Record<PadButton, string> = { south: 'A', east: 'B', west: 'X', north: 'Y', up: 'Up', down: 'Down', left: 'Left', right: 'Right', l1: 'LB', r1: 'RB', l2: 'LT', r2: 'RT', l3: 'LS', r3: 'RS', select: 'Back', start: 'Start', guide: 'Guide' };
const RPCS3_PS: Record<PadButton, string> = { south: 'Cross', east: 'Circle', west: 'Square', north: 'Triangle', up: 'Up', down: 'Down', left: 'Left', right: 'Right', l1: 'L1', r1: 'R1', l2: 'L2', r2: 'R2', l3: 'L3', r3: 'R3', select: 'Share', start: 'Options', guide: 'PS Button' };
/** O texto de ajuda da opção --input-config, dentro do próprio programa: prova que esta versão a conhece. */
const RPCS3_PROOF = 'to use this input config file';
const proofs = new Map<string, boolean>();
async function hasText(file: string, text: string) {
  const st = await fs.stat(file), key = [file, st.size, st.mtimeMs].join('|'), known = proofs.get(key);
  if (known !== undefined) return known;
  let tail = '', found = false;
  for await (const chunk of createReadStream(file, { highWaterMark: 4 << 20 })) {
    const part: string = tail + (chunk as Buffer).toString('latin1');
    if (found = part.includes(text)) break;
    tail = part.slice(-text.length);
  }
  proofs.set(key, found);
  return found;
}
/** Primeira linha do arquivo que só nós usamos. O RPCS3 a tira quando a pessoa muda esse arquivo por dentro dele. */
const OWN_MARK = '# GameModeLauncher';
/** Um arquivo só nosso, escolhido na linha de comando: os da pessoa não mudam. */
const rpcs3: Adapter = async (emu, pc, all) => {
  const root = path.join(await rpcs3Root(emu.exe, pc.env), 'config', 'input_configs'), dir = path.join(root, 'global');
  if (!emu.args.includes('--no-gui') || emu.args.some(a => a.startsWith('--input-config'))) throw new Refused('Os argumentos deste RPCS3 não deixam o launcher escolher o controle. Volte para os argumentos de fábrica.');
  if (!await hasText(emu.exe, RPCS3_PROOF)) throw new Refused('Esta versão do RPCS3 é antiga demais para o launcher configurar o controle. Atualize o RPCS3.');
  const players = all.filter(p => p.pad.model !== 'switch-pro').slice(0, 4), counts: Record<string, number> = {};
  if (!players.length) throw new Refused('O RPCS3 não aceita daqui o controle do Switch. Ligue o Steam Input ou configure este controle uma vez dentro dele.');
  const lines = [OWN_MARK];
  players.forEach(({ pad, map }, i) => {
    const x = pad.model === 'xinput', handler = x ? 'XInput' : pad.model === 'ds4' ? 'DualShock 4' : 'DualSense', label = x ? 'XInput' : pad.model === 'ds4' ? 'DS4' : 'DualSense';
    const n = x ? pad.slot + 1 : counts[handler] = (counts[handler] ?? 0) + 1, controls = map('ps3'), names = x ? RPCS3_X : RPCS3_PS;
    lines.push(`Player ${i + 1} Input:`, `  Handler: ${handler}`, `  Device: "${label} Pad #${n}"`, '  Config:');
    const put = (key: string, value: string | number) => lines.push(`    ${key}: ${typeof value === 'number' ? value : `"${value}"`}`);
    for (const [name, id] of [['Left', 'lstick'], ['Right', 'rstick']]) for (const [k, d] of DIRS.entries()) put(`${name} Stick ${TITLE[d]}`, controls[id] ? (controls[id] === 'lstick' ? 'LS ' : 'RS ') + ['Y+', 'Y-', 'X-', 'X+'][k] : '');
    for (const [key, id] of [['Start', 'start'], ['Select', 'select'], ['Square', 'square'], ['Cross', 'cross'], ['Circle', 'circle'], ['Triangle', 'triangle'], ['Left', 'left'], ['Down', 'down'], ['Right', 'right'], ['Up', 'up'],
      ['R1', 'r1'], ['R2', 'r2'], ['R3', 'r3'], ['L1', 'l1'], ['L2', 'l2'], ['L3', 'l3']]) put(key, controls[id] ? names[controls[id] as PadButton] : '');
    put('PS Button', `${names.start}&${names.select}`);
    put('Left Stick Deadzone', x ? 7849 : 40); put('Right Stick Deadzone', x ? 8689 : 40);
    put('Left Trigger Threshold', x ? 30 : 0); put('Right Trigger Threshold', x ? 30 : 0);
  });
  // Já escolheu um controle no próprio RPCS3, para todos os jogos ou para algum?
  const mine = (await readText(path.join(dir, 'Default.yml')))?.text ?? '', active = (await readText(path.join(root, 'active_input_configurations.yml')))?.text ?? '';
  const games = (await fs.readdir(root, { withFileTypes: true }).catch(() => [])).filter(d => d.isDirectory() && d.name !== 'global').map(d => d.name);
  const other = [...mine.matchAll(/^\s+Handler:\s*"?([^"\r\n]*?)"?\s*$/gm)].some(m => !['', 'Keyboard', 'Null'].includes(m[1])) || [...active.matchAll(/^\s+[^:\r\n]+:\s*"?([^"\r\n]*?)"?\s*$/gm)].some(m => !['', 'Default'].includes(m[1])) || games.length > 0;
  const texts = other ? await Promise.all(games.map(async g => [g, ...await Promise.all((await fs.readdir(path.join(root, g))).filter(f => /\.yml$/i.test(f)).map(async f => f + (await readText(path.join(root, g, f)))?.text))])) : [];
  const elsewhere = other ? createHash('sha1').update(JSON.stringify([mine, active, texts])).digest('hex') : undefined;
  return { used: players.length, elsewhere, args: ['--input-config', 'launcher'], files: [{ file: path.join(dir, 'launcher.yml'), text: lines.join('\n') + '\n', known: t => /^Player 1 Input:/m.test(t), own: true }] };
};

const ADAPTERS: Record<string, { players: number; make: Adapter }> = {
  dolphin: { players: 4, make: dolphin }, azahar: { players: 1, make: azahar }, cemu: { players: 4, make: cemu }, rpcs3: { players: 4, make: rpcs3 },
  pcsx2: { players: 2, make: sony('ps2', 'DualShock2', ['DualShock2'], async exe => await hasText(exe, 'FaceSouth') ? PCSX2_NAMES : LETTER_NAMES, async (emu, pc) => path.join(await pcsx2Root(emu.exe, pc.documents), 'inis', 'PCSX2.ini'), t => readEntry(t, 'ini', 'UI', 'SettingsVersion') === '1') },
  duckstation: { players: 2, make: sony('ps1', 'AnalogController', ['AnalogController', 'DigitalController'], async () => LETTER_NAMES, async (emu, pc) => path.join(await duckstationRoot(emu.exe, pc), 'settings.ini'),
    t => /^\[Main\]/m.test(t) && /^\[Pad1\]/m.test(t)) },
};

/** O emulador pode regravar o mesmo valor de outro jeito: sem as crases no Dolphin, com as partes em outra ordem no Azahar. */
const SAME: Record<string, (raw: string) => string> = { dolphin: raw => raw.replace(/[`\s]/g, '').toLowerCase(), azahar: raw => raw.replace(/"/g, '').split(',').sort().join(',') };
const equalIn = (emu: Emulator) => { const same = SAME[emu.preset!] ?? ((raw: string) => raw); return (a: string | null, b: string | null) => same(a ?? '') === same(b ?? ''); };

// ---------- aplicar, lembrar e devolver ----------

interface SavedIni { ini: { section: string | null; key: string; before: string | null; after: string | null; once?: true }[] }
interface SavedWhole { before: string | null; after: string }
interface Saved { answer?: 'use' | 'keep'; /** O que já havia em outros arquivos quando a pessoa aceitou (Plan.elsewhere). */ elsewhere?: string; files: Record<string, SavedIni | SavedWhole> }
const tight = (s: string) => s.replace(/\s+/g, '');
/** O Cemu regrava o perfil ao fechar a janela de controles: botões em outra ordem e a vibração desligada escrita. */
const loose = (s: string) => {
  const entry = /<entry>.*?<\/entry>/g, text = tight(s).replace(/<rumble>0<\/rumble>|<motion>false<\/motion>/g, '');
  return text.replace(entry, '') + (text.match(entry) ?? []).sort().join('');
};
const same = (a: string, b: string) => loose(a) === loose(b);
/** O texto com a marca do começo, para voltar byte a byte. */
const whole = (f: TextFile) => (f.bom ? '\uFEFF' : '') + f.text;
const nameOf = (e: { section: string | null; key: string }) => e.section + '\n' + e.key;

async function replaceFile(file: string, text: string, like?: TextFile | null) {
  const temp = file + '.launcher-tmp';
  await fs.mkdir(path.dirname(file), { recursive: true });
  try {
    await fs.writeFile(temp, like ? encodeConfig({ ...like, text }) : text, { flush: true });
    await fs.rename(temp, file);
  } catch (err) { await fs.rm(temp, { force: true }).catch(() => {}); throw err; }
}
/** Chave repetida na mesma seção, ou escrita com outras maiúsculas (para o emulador é a mesma): trocar e devolver perderia uma delas. */
function repeated(text: string, wants: Want[]) {
  const ours = new Map(wants.map(w => [nameOf(w).toLowerCase(), nameOf(w)])), seen = new Set<string>();
  let section: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    const head = /^\s*\[(.+)\]\s*$/.exec(line);
    if (head) { section = head[1]; continue; }
    const at = line.indexOf('='), id = at > 0 ? nameOf({ section, key: line.slice(0, at).trim() }) : '';
    const name = ours.get(id.toLowerCase());
    if (!name) continue;
    if (name !== id || seen.has(id)) return true;
    seen.add(id);
  }
  return false;
}

export interface EmulatorPadsOptions {
  /** Pasta deste PC, fora do catálogo e da nuvem. */
  dir: string;
  machine: Machine;
  config: () => EmulatorPadsConfig;
  running: (emu: Emulator) => boolean;
  /** Emulador esperando a volta da configuração de telas (dualScreens.ts). */
  waiting: () => string | null;
}
interface Checked { state: 'new' | 'ours' | 'yours'; /** Seria preciso passar por cima do que a pessoa fez. */ ask: boolean; plan: Plan; writes: { file: string; /** null = tirar o arquivo que nós criamos. */ text: string | null; like: TextFile | null }[]; next: Saved['files'] }

export class EmulatorPads {
  private file: string;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private o: EmulatorPadsOptions) { this.file = path.join(o.dir, 'estado.json'); }

  private all() { return readJson<Record<string, Saved>>(this.file) ?? {}; }
  private saved(emu: Emulator): Saved { const s = this.all()[emu.exe.toLowerCase()]; return { answer: s?.answer, elsewhere: s?.elsewhere, files: s?.files ?? {} }; }
  private keep(emu: Emulator, saved: Saved) { writeJson(this.file, { ...this.all(), [emu.exe.toLowerCase()]: saved }); }
  /** Uma mudança por vez. */
  private turn<T>(work: () => Promise<T>): Promise<T> { const run = this.queue.then(work); this.queue = run.catch(() => {}); return run; }

  /** Compara o que está no emulador com o de fábrica, com o nosso e com o que é preciso agora. Só lê. */
  private async check(emu: Emulator, pads: PadDevice[]): Promise<Checked> {
    if (movedByArgs(emu)) throw new Refused('Os argumentos deste emulador escolhem outra pasta. O launcher não mexe no controle dele.');
    const config = this.o.config(), saved = this.saved(emu);
    const plan = await ADAPTERS[emu.preset!].make(emu, this.o.machine, pads.map(pad => ({ pad, map: target => {
      const map = padMap(config, target, pad.family);
      return pad.letters ? Object.fromEntries(Object.entries(map).map(([id, input]) => [id, turnFace(input)])) : map;
    } })));
    const writes: Checked['writes'] = [], next: Saved['files'] = {}, eq = equalIn(emu);
    const elsewhere = !!plan.elsewhere && plan.elsewhere !== saved.elsewhere;
    let touched = elsewhere, ours = false;
    // Um jogador que saiu: as linhas dele voltam ao que eram.
    for (const [file, was] of Object.entries(saved.files)) if (!plan.files.some(f => f.file === file)) {
      const now = await readText(file);
      const back = 'ini' in was ? now && this.returned(emu, now.text, was) : now && same(now.text, was.after) ? was.before : undefined;
      if (now && back !== undefined && back !== now.text) writes.push({ file, text: back, like: 'ini' in was ? now : null });
    }
    for (const f of plan.files) {
      const now = await readText(f.file), was = saved.files[f.file];
      if (now ? now.text.trim() && !f.known(now.text) : 'ini' in f && !f.create) throw now ? STRANGE(emu.name) : ONCE(emu.name);
      if (!('ini' in f)) {
        const old = was && !('ini' in was) ? was : undefined, mine = !!now && !!old && same(now.text, old.after), equal = !!now && same(now.text, f.text);
        // Sobra nossa de quando a anotação se perdeu.
        const left = !old && f.own && now?.text.startsWith(OWN_MARK);
        if (now?.encoding === 'latin1') throw STRANGE(emu.name);
        ours ||= mine;
        if (now?.text.trim() && !mine && !left && !(old && (equal || whole(now) === old.before)) && !f.blank?.(now.text)) touched = true;
        next[f.file] = { before: mine ? old!.before : now && !left ? whole(now) : null, after: f.text };
        if (!equal) writes.push({ file: f.file, text: f.text, like: null });
        continue;
      }
      const text = now?.text ?? '', old = new Map((was && 'ini' in was ? was.ini : []).map(e => [nameOf(e), e]));
      if (repeated(text, f.ini)) throw STRANGE(emu.name);
      const change: Entry[] = [], record: SavedIni['ini'] = [];
      for (const w of f.ini) {
        const current = readEntry(text, 'ini', w.section, w.key), before = old.get(nameOf(w));
        old.delete(nameOf(w));
        if (w.once && before) { record.push(before); continue; }
        const mine = !!before && eq(current, before.after);
        ours ||= mine && !w.once;
        // Igual ao que gravaríamos, mas feito pela pessoa: também é dela.
        if (!w.once && !mine && !(before && (eq(current, w.raw) || eq(current, before.before))) && current && !w.factory?.some(v => eq(current, v))) touched = true;
        record.push({ section: w.section, key: w.key, before: mine ? before!.before : current, after: w.raw, ...(w.once && { once: true as const }) });
        if (w.raw === null ? current !== null : !eq(current, w.raw)) change.push({ section: w.section, key: w.key, raw: w.raw });
      }
      for (const e of old.values()) if (eq(readEntry(text, 'ini', e.section, e.key), e.after)) change.push({ section: e.section, key: e.key, raw: e.before });
      next[f.file] = { ini: record };
      if (change.length) writes.push({ file: f.file, text: writeEntries(text, 'ini', change), like: now });
    }
    return { state: touched ? 'yours' : ours ? 'ours' : 'new', ask: touched && (elsewhere || writes.length > 0), plan, writes, next };
  }

  /** Devolve as linhas de antes que ainda são as nossas. O que a pessoa mudou depois fica. */
  private returned(emu: Emulator, text: string, was: SavedIni) {
    const eq = equalIn(emu);
    return writeEntries(text, 'ini', was.ini.filter(e => eq(readEntry(text, 'ini', e.section, e.key), e.after)).map(e => ({ section: e.section, key: e.key, raw: e.before })));
  }

  private blocked(emu: Emulator) {
    if (this.o.running(emu)) return `Feche o ${emu.name} para o launcher configurar o controle.`;
    return this.o.waiting() ? 'O launcher ainda está devolvendo a configuração de telas de um emulador. Feche o emulador e tente de novo.' : '';
  }

  /** Com o emulador fechado, logo antes de abrir o jogo. Nunca lança erro: o jogo abre de qualquer jeito. */
  prepare(emu: Emulator, pads: PadDevice[]): Promise<{ args: string[]; ask: boolean; note: string }> {
    const nothing = { args: [], ask: false, note: '' };
    if (!emu.preset || !ADAPTERS[emu.preset] || !pads.length || !this.o.config().on) return Promise.resolve(nothing);
    return this.turn(async () => {
      if (this.saved(emu).answer === 'keep') return nothing;
      try { return { ...nothing, ...await this.write(emu, pads) }; }
      // O texto de um erro do Windows traz o caminho do arquivo: só os nossos passam.
      catch (err) { return { ...nothing, note: err instanceof Refused ? err.message : `Não consegui configurar o controle do ${emu.name}. O jogo abre como estava.` }; }
    });
  }

  private async write(emu: Emulator, pads: PadDevice[]) {
    const wait = this.blocked(emu);
    if (wait) throw new Refused(wait);
    const saved = this.saved(emu), { state, ask, plan, writes, next } = await this.check(emu, pads), done = { files: next, elsewhere: plan.elsewhere };
    // Já está como precisa: não é preciso perguntar, nem anotar como nosso.
    if (state === 'yours' && saved.answer !== 'use') return ask ? { ask } : { args: plan.args ?? [] };
    // O que havia antes vai para o disco primeiro: uma queda no meio não perde nada.
    if (writes.length || JSON.stringify(next) !== JSON.stringify(saved.files)) this.keep(emu, { ...done, elsewhere: saved.answer ? saved.elsewhere : done.elsewhere, answer: saved.answer });
    for (const w of writes) {
      if (this.o.running(emu)) throw new Refused(`O ${emu.name} abriu no meio da configuração. Feche e tente de novo.`);
      if (w.text === null) await fs.rm(w.file); else await replaceFile(w.file, w.text, w.like);
    }
    if (saved.answer) this.keep(emu, done);
    return { args: plan.args ?? [] };
  }

  /** O que a pessoa pediu na tela. */
  act(emu: Emulator, action: PadsAction, pads: PadDevice[]): Promise<void> {
    return this.turn(async () => {
      if (!emu.preset || !ADAPTERS[emu.preset]) throw new Error('O launcher não configura o controle deste emulador.');
      const saved = this.saved(emu);
      if (action === 'keep') { this.keep(emu, { ...saved, answer: 'keep' }); return; }
      const wait = this.blocked(emu);
      if (wait) throw new Error(wait);
      if (action === 'use') {
        this.keep(emu, { ...saved, answer: 'use' });
        // Sem controle ligado a escolha fica valendo para a próxima abertura.
        if (!pads.length) return;
        try { await this.write(emu, pads); }
        catch (err) { throw err instanceof Refused ? new Error(err.message) : new Error(`Não consegui configurar o controle do ${emu.name}. Nada foi perdido.`); }
        return;
      }
      if (!Object.keys(saved.files).length) throw new Error('Não há nada para desfazer.');
      try {
        for (const [file, was] of Object.entries(saved.files)) {
          const now = await readText(file);
          if (!now) continue;
          if ('ini' in was) {
            const text = this.returned(emu, now.text, was);
            // Um arquivo que nós criamos do zero volta a não existir.
            if (text !== now.text) { if (/^(?:\s|\[[^\]\r\n]*\])*$/.test(text) && was.ini.every(e => e.before === null)) await fs.rm(file); else await replaceFile(file, text, now); }
          } else if (same(now.text, was.after)) { if (was.before === null) await fs.rm(file); else await replaceFile(file, was.before); }
        }
      } catch { throw new Error(`Não consegui devolver a configuração do ${emu.name}. A cópia continua guardada; tente de novo.`); }
      this.keep(emu, { files: {}, answer: 'keep' });
    });
  }

  /** Só lê. */
  async view(emu: Emulator, pads: PadDevice[]): Promise<EmulatorPadsView> {
    const base = viewOf(emu);
    if (base.kind !== 'auto') return base;
    return this.turn(async () => {
      const saved = this.saved(emu), kept = saved.answer === 'keep', canUndo = Object.keys(saved.files).length > 0;
      try {
        const { state, ask, plan } = await this.check(emu, pads.length ? pads : [SAMPLE]), left = Math.min(pads.length, base.players) - plan.used;
        return { ...base, state, kept, canUndo, ask: ask && !saved.answer, note: left > 0 ? 'Um dos controles ligados não pode ser configurado daqui neste emulador.' : '' };
      } catch (err) { return { ...base, state: 'blocked' as const, kept, canUndo, note: err instanceof Refused ? err.message : `Não consegui ler a configuração do ${emu.name}.` }; }
    });
  }
}
const SAMPLE: PadDevice = { model: 'xinput', slot: 0, family: 'xbox', name: 'Controle' };

function viewOf(emu: Emulator): EmulatorPadsView {
  const p = emu.preset ?? '', auto = !!ADAPTERS[p], base = { id: emu.id, name: emu.name, targets: padTargetsOf(p), state: null, ask: false, kept: false, canUndo: false, players: ADAPTERS[p]?.players ?? 0 };
  if (auto) return { ...base, kind: 'auto', note: '' };
  return Object.hasOwn(PADS_ALONE, p) ? { ...base, kind: 'alone', note: PADS_ALONE[p] }
    : { ...base, kind: 'manual', note: Object.hasOwn(PADS_MANUAL, p) ? PADS_MANUAL[p] : 'O launcher ainda não conhece este emulador. Configure o controle uma vez dentro dele.' };
}

/** Capturas e testes de tela: nada de emulador é lido nem gravado. O primeiro emulador de cada tipo mostra um estado diferente. */
export class DemoPads {
  private states = new Map<string, Pick<EmulatorPadsView, 'state' | 'ask' | 'kept' | 'canUndo' | 'note'>>();
  static pads: PadDevice[] = [{ model: 'xinput', slot: 0, family: 'xbox', name: 'Controle Xbox' }, { model: 'dualsense', slot: -1, family: 'playstation', name: 'DualSense' }];
  prepare() { return Promise.resolve({ args: [] as string[], ask: false, note: '' }); }
  async act(emu: Emulator, action: PadsAction) {
    this.states.set(emu.id, action === 'use' ? { state: 'ours', ask: false, kept: false, canUndo: true, note: '' }
      : { state: action === 'keep' ? 'yours' : 'new', ask: false, kept: true, canUndo: false, note: '' });
  }
  async view(emu: Emulator): Promise<EmulatorPadsView> {
    const base = viewOf(emu);
    if (base.kind !== 'auto') return base;
    const start = { dolphin: { state: 'yours' as const, ask: true }, pcsx2: { state: 'ours' as const, canUndo: true }, rpcs3: { state: 'blocked' as const, note: 'Esta versão do RPCS3 é antiga demais para o launcher configurar o controle. Atualize o RPCS3.' } }[emu.preset!] ?? { state: 'new' as const };
    return { ...base, ...start, ...this.states.get(emu.id) };
  }
}
