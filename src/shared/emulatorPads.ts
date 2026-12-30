// Controle nos emuladores (v1.9). Aqui fica só o que a pessoa escolheu, em ações ("o A do GameCube é o botão de baixo"):
// isso vai para a conta. Número do controle, identificação, pasta e cópia do que havia antes ficam no PC (src/main/emulatorPads.ts).
import { families, type Family } from './controllers';

/** Botões do controle pela POSIÇÃO: "south" é o de baixo em qualquer marca. */
export const padButtons = ['south', 'east', 'west', 'north', 'up', 'down', 'left', 'right', 'l1', 'r1', 'l2', 'r2', 'l3', 'r3', 'select', 'start', 'guide'] as const;
export type PadButton = typeof padButtons[number];
export const padSticks = ['lstick', 'rstick'] as const;
export type PadStick = typeof padSticks[number];
export type PadInput = PadButton | PadStick;

export interface PadControl {
  id: string;
  /** Nome no console. */
  label: string;
  /** Padrão, pela posição. */
  at: PadInput;
  /** Letra impressa no botão do console, para "Seguir a letra". */
  letter?: 'A' | 'B' | 'X' | 'Y';
}
const c = (id: string, at: PadInput, label = id, letter?: PadControl['letter']): PadControl => ({ id, label, at, ...(letter && { letter }) });
const cross = [c('up', 'up', 'Cima'), c('down', 'down', 'Baixo'), c('left', 'left', 'Esquerda'), c('right', 'right', 'Direita')];
const playstation = [c('cross', 'south', 'X'), c('circle', 'east', 'Círculo'), c('square', 'west', 'Quadrado'), c('triangle', 'north', 'Triângulo'), ...cross,
  c('l1', 'l1', 'L1'), c('r1', 'r1', 'R1'), c('l2', 'l2', 'L2'), c('r2', 'r2', 'R2'), c('l3', 'l3', 'L3'), c('r3', 'r3', 'R3'), c('select', 'select', 'Select'), c('start', 'start', 'Start'),
  c('lstick', 'lstick', 'Analógico esquerdo'), c('rstick', 'rstick', 'Analógico direito')];
const nintendo = [c('a', 'east', 'A', 'A'), c('b', 'south', 'B', 'B'), c('x', 'north', 'X', 'X'), c('y', 'west', 'Y', 'Y'), ...cross, c('l', 'l1', 'L'), c('r', 'r1', 'R'), c('zl', 'l2', 'ZL'), c('zr', 'r2', 'ZR')];

export interface PadTargetInfo { name: string; preset: string; controls: PadControl[] }
/** Cada console que o launcher sabe configurar. O Dolphin tem dois. */
export const PAD_TARGETS = {
  gc: { name: 'GameCube', preset: 'dolphin', controls: [c('a', 'south', 'A', 'A'), c('b', 'west', 'B', 'B'), c('x', 'east', 'X', 'X'), c('y', 'north', 'Y', 'Y'), c('z', 'r1', 'Z'), c('start', 'start', 'Start'), ...cross,
    c('l', 'l2', 'L'), c('r', 'r2', 'R'), c('lstick', 'lstick', 'Analógico'), c('rstick', 'rstick', 'Analógico C')] },
  wii: { name: 'Wii', preset: 'dolphin', controls: [c('a', 'south', 'A'), c('b', 'r2', 'B (gatilho)'), c('one', 'west', '1'), c('two', 'north', '2'), c('minus', 'select', 'Menos'), c('plus', 'start', 'Mais'), c('home', 'l3', 'Home'), ...cross,
    c('c', 'l1', 'C (Nunchuk)'), c('z', 'l2', 'Z (Nunchuk)'), c('shake', 'east', 'Balançar'), c('lstick', 'lstick', 'Analógico do Nunchuk'), c('rstick', 'rstick', 'Apontar para a tela')] },
  ps2: { name: 'PlayStation 2', preset: 'pcsx2', controls: playstation },
  ps1: { name: 'PlayStation', preset: 'duckstation', controls: playstation },
  ps3: { name: 'PlayStation 3', preset: 'rpcs3', controls: playstation },
  n3ds: { name: 'Nintendo 3DS', preset: 'azahar', controls: [...nintendo, c('select', 'select', 'Select'), c('start', 'start', 'Start'), c('lstick', 'lstick', 'Circle Pad'), c('rstick', 'rstick', 'C-Stick')] },
  wiiu: { name: 'Wii U', preset: 'cemu', controls: [...nintendo, c('minus', 'select', 'Menos'), c('plus', 'start', 'Mais'), c('l3', 'l3', 'Apertar o analógico esquerdo'), c('r3', 'r3', 'Apertar o analógico direito'),
    c('lstick', 'lstick', 'Analógico esquerdo'), c('rstick', 'rstick', 'Analógico direito')] },
} satisfies Record<string, PadTargetInfo>;
export type PadTargetId = keyof typeof PAD_TARGETS;
export const padTargetsOf = (preset: string | null) => (Object.keys(PAD_TARGETS) as PadTargetId[]).filter(t => PAD_TARGETS[t].preset === preset);

/** Emuladores que já reconhecem o controle sem ajuda. Nada é gravado neles. */
export const PADS_ALONE: Record<string, string> = {
  retroarch: 'O RetroArch reconhece o controle sozinho.', xemu: 'O xemu reconhece o controle sozinho.', xenia: 'O Xenia reconhece o controle sozinho.',
  vita3k: 'O Vita3K reconhece o controle sozinho.', flycast: 'O Flycast reconhece o controle sozinho.',
  ppsspp: 'O PPSSPP reconhece sozinho o primeiro controle do tipo Xbox.', mesen: 'O Mesen reconhece sozinho os controles do tipo Xbox.', mgba: 'O mGBA reconhece sozinho os controles do tipo Xbox.',
};
/** Os que o launcher não configura, com o motivo que a tela mostra. */
export const PADS_MANUAL: Record<string, string> = {
  ryujinx: 'O Ryujinx guarda o controle por um código que só ele consegue ler. Escolha o controle uma vez dentro dele.',
  melonds: 'O melonDS guarda cada botão por um número que muda de um controle para outro. Configure uma vez dentro dele.',
  snes9x: 'O Snes9x guarda cada botão por um número que muda de um controle para outro. Configure uma vez dentro dele.',
};

/** Escolhas de um tipo de controle em um console. Botão ausente segue o padrão; '' deixa sem função. */
export interface PadProfile { letters?: boolean; map?: Record<string, PadInput | ''> }
export interface EmulatorPadsConfig {
  /** Configurar os emuladores sozinho ao abrir um jogo. */
  on: boolean;
  /** "Seguir a letra" em todos os consoles, por tipo de controle. */
  letters: Partial<Record<Family, boolean>>;
  profiles: Record<string, Partial<Record<Family, PadProfile>>>;
}
export const emptyEmulatorPads: EmulatorPadsConfig = { on: true, letters: {}, profiles: {} };

const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const key = /^[a-z][a-z0-9]{0,23}$/, entries = (v: Record<string, unknown>) => Object.entries(v);
/** Confere a forma, não os nomes: um console ou campo de uma versão mais nova continua na conta em vez de virar erro. */
export function validEmulatorPads(v: unknown): v is EmulatorPadsConfig {
  return plain(v) && typeof v.on === 'boolean' &&
    plain(v.letters) && entries(v.letters).length <= 12 && entries(v.letters).every(([k, x]) => key.test(k) && typeof x === 'boolean') &&
    plain(v.profiles) && entries(v.profiles).length <= 60 && entries(v.profiles).every(([t, all]) => key.test(t) && plain(all) && entries(all).length <= 12 && entries(all).every(([f, p]) =>
      key.test(f) && plain(p) && (p.letters === undefined || typeof p.letters === 'boolean') &&
      (p.map === undefined || plain(p.map) && entries(p.map).length <= 60 && entries(p.map).every(([b, i]) => key.test(b) && (i === '' || typeof i === 'string' && key.test(i))))));
}

/** O controle PlayStation não tem letras: nele vale sempre a posição. */
export const hasLetters = (family: Family) => family !== 'playstation';
const LETTERS: Record<'xbox' | 'nintendo', Record<NonNullable<PadControl['letter']>, PadButton>> = {
  xbox: { A: 'south', B: 'east', X: 'west', Y: 'north' }, nintendo: { A: 'east', B: 'south', X: 'north', Y: 'west' },
};
const isStick = (i: string): i is PadStick => (padSticks as readonly string[]).includes(i);
/** Um analógico só troca com o outro; os botões, entre si. */
export const fitsControl = (control: PadControl, input: string): input is PadInput => isStick(control.at) ? isStick(input) : (padButtons as readonly string[]).includes(input);

/** Botão do console → botão do controle, já com as escolhas da pessoa. */
export function padMap(config: EmulatorPadsConfig, target: PadTargetId, family: Family): Record<string, PadInput | ''> {
  const mine = config.profiles[target]?.[family], letters = hasLetters(family) && (mine?.letters ?? config.letters[family] ?? false);
  return Object.fromEntries((PAD_TARGETS[target].controls as PadControl[]).map(control => {
    const own = mine?.map?.[control.id];
    return [control.id, own === '' || own !== undefined && fitsControl(control, own) ? own
      : letters && control.letter ? LETTERS[family === 'nintendo' ? 'nintendo' : 'xbox'][control.letter] : control.at];
  }));
}

const FACES: Partial<Record<PadInput, PadButton>> = { south: 'east', east: 'south', west: 'north', north: 'west' };
/** Lugar do botão ↔ letra do Xbox que o controle Nintendo informa quando o Windows o vê como Xbox (controllers.ts, deviceProfile). */
export const turnFace = <T extends PadInput | ''>(input: T): T => (FACES[input as PadInput] ?? input) as T;

/** Pedido da tela, conferido: devolve a mudança a fazer na configuração. */
export function padsChange(raw: unknown): (config: EmulatorPadsConfig) => EmulatorPadsConfig {
  const bad = () => new Error('Configuração de controle inválida.');
  if (!plain(raw)) throw bad();
  const { on, family, letters, target, profile } = raw;
  if (typeof on === 'boolean') return config => ({ ...config, on });
  if (!(families as readonly unknown[]).includes(family)) throw bad();
  const f = family as Family;
  if (target === undefined) {
    if (typeof letters !== 'boolean') throw bad();
    return config => ({ ...config, letters: { ...config.letters, [f]: letters } });
  }
  if (typeof target !== 'string' || !Object.hasOwn(PAD_TARGETS, target) || profile !== null && !plain(profile)) throw bad();
  let clean: PadProfile | null = null;
  if (profile) {
    const controls = PAD_TARGETS[target as PadTargetId].controls as PadControl[], map = profile.map ?? {};
    if (profile.letters !== undefined && typeof profile.letters !== 'boolean' || !plain(map)) throw bad();
    if (!entries(map).every(([id, input]) => { const control = controls.find(x => x.id === id); return control && typeof input === 'string' && (input === '' || fitsControl(control, input)); })) throw bad();
    clean = { ...(profile.letters !== undefined && { letters: profile.letters }), ...(entries(map).length && { map: { ...map } as PadProfile['map'] }) };
  }
  return config => {
    const mine = { ...config.profiles[target] };
    if (clean && Object.keys(clean).length) mine[f] = clean; else delete mine[f];
    const profiles = { ...config.profiles, [target]: mine };
    if (!Object.keys(mine).length) delete profiles[target];
    return { ...config, profiles };
  };
}

// ---------- O que a tela usa ----------
// window.api.retroPads(id?)              → PadsView   com o id de um emulador, só ele vem na lista
// window.api.retroPadsSet(PadsChange)    → PadsView   grava uma escolha; vale na próxima abertura de cada emulador
// window.api.retroPadsDo(id, PadsAction) → PadsView   use = configurar agora; keep = deixar como a pessoa fez; undo = devolver o que havia antes
// window.api.onRetroPads(cb)             → recebe um PadsView quando algo muda por conta própria (ao abrir um jogo)

/** Controle ligado agora, na ordem dos jogadores. */
export interface PadInUse { player: number; name: string; family: Family }
/** auto: o launcher cuida. alone: o emulador reconhece sozinho. manual: só por dentro do emulador. */
export type PadsKind = 'auto' | 'alone' | 'manual';
/** new: ainda como veio de fábrica. ours: configurado pelo launcher. yours: a pessoa mexeu dentro do emulador. blocked: não dá para mexer agora (o motivo está em note). */
export type PadsState = 'new' | 'ours' | 'yours' | 'blocked';
export interface EmulatorPadsView {
  id: string;
  name: string;
  kind: PadsKind;
  targets: PadTargetId[];
  state: PadsState | null;
  /** Falta perguntar: "Este emulador já tem um controle configurado. Quer que o launcher cuide disso?" (use ou keep). */
  ask: boolean;
  /** A pessoa escolheu deixar como está. */
  kept: boolean;
  canUndo: boolean;
  /** Quantos jogadores o launcher configura. */
  players: number;
  note: string;
}
export interface PadsView { config: EmulatorPadsConfig; pads: PadInUse[]; emulators: EmulatorPadsView[] }
export type PadsAction = 'use' | 'keep' | 'undo';
export type PadsChange =
  | { on: boolean }
  /** Seguir a letra em todos os consoles. */
  | { family: Family; letters: boolean }
  /** Perfil de um console para um tipo de controle. null volta ao padrão. */
  | { family: Family; target: PadTargetId; profile: PadProfile | null };
