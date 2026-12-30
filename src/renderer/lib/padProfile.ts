// Contas da tela "Controle" dos emuladores: nome de cada botão, troca e "seguir a letra". O que vale para o emulador sai de padMap().
import { physicalLabel, type Family } from '../../shared/controllers';
import type { PadTarget } from '../../shared/gameplay';
import { PAD_TARGETS, hasLetters, padMap, padSticks, turnFace, type EmulatorPadsConfig, type PadControl, type PadInput, type PadProfile, type PadTargetId } from '../../shared/emulatorPads';

export const familyNames: Record<Family, string> = { xbox: 'Xbox', playstation: 'PlayStation', nintendo: 'Nintendo', generic: 'Outro' };
export const controlsOf = (target: PadTargetId) => PAD_TARGETS[target].controls as PadControl[];
export const isStick = (input: string) => (padSticks as readonly string[]).includes(input);

type Buttons = Record<string, PadInput | ''>;
const standardIndex: Partial<Record<PadInput, number>> = { south: 0, east: 1, west: 2, north: 3, l1: 4, r1: 5, select: 8, start: 9 };
const arrows: Partial<Record<PadInput, string>> = { up: '↑', down: '↓', left: '←', right: '→', l3: 'L3', r3: 'R3', lstick: 'Analógico esquerdo', rstick: 'Analógico direito' };
/** O que está escrito no botão, em cada tipo de controle. */
export function padLabel(family: Family, input: PadInput) {
  const index = standardIndex[input];
  if (index !== undefined) return physicalLabel(family, index);
  if (input === 'l2' || input === 'r2') return (family === 'playstation' ? ['L2', 'R2'] : family === 'nintendo' ? ['ZL', 'ZR'] : ['LT', 'RT'])[input === 'l2' ? 0 : 1];
  if (input === 'guide') return family === 'playstation' ? 'PS' : family === 'nintendo' ? 'Home' : 'Guide';
  return arrows[input]!;
}
const spoken: Partial<Record<PadInput, string>> = { up: 'Direcional para cima', down: 'Direcional para baixo', left: 'Direcional para a esquerda', right: 'Direcional para a direita', l3: 'Apertar o analógico esquerdo', r3: 'Apertar o analógico direito', select: 'Selecionar', start: 'Iniciar' };
export const padName = (family: Family, input: PadInput | '') => input ? spoken[input] ?? padLabel(family, input) : 'Sem função';

const captured: Partial<Record<PadTarget, PadInput>> = { A: 'south', B: 'east', X: 'west', Y: 'north', LB: 'l1', RB: 'r1', LT: 'l2', RT: 'r2', L3: 'l3', R3: 'r3', Back: 'select', Start: 'start', Up: 'up', Down: 'down', Left: 'left', Right: 'right' };
/** Botão apertado → lugar dele no controle. O Nintendo lido como Xbox avisa a letra, não o lugar. */
export function pressedInput(hit: PadTarget, byLetter: boolean): PadInput | undefined {
  const input = captured[hit];
  return input && byLetter ? turnFace(input) : input;
}
/** Botões que dá para escolher. O Guide fica de fora: ele abre o menu do launcher. */
export const choices: readonly PadInput[] = ['south', 'east', 'west', 'north', 'l1', 'r1', 'l2', 'r2', 'l3', 'r3', 'up', 'down', 'left', 'right', 'select', 'start'];

const profileOf = (config: EmulatorPadsConfig, target: PadTargetId, family: Family): PadProfile => config.profiles[target]?.[family] ?? {};
/** Sem as trocas da pessoa, só o padrão ou as letras. */
function baseMap(config: EmulatorPadsConfig, target: PadTargetId, family: Family, letters = profileOf(config, target, family).letters): Buttons {
  return padMap({ ...config, profiles: { ...config.profiles, [target]: { ...config.profiles[target], [family]: letters === undefined ? {} : { letters } } } }, target, family);
}
export const lettersOn = (config: EmulatorPadsConfig, target: PadTargetId, family: Family) => hasLetters(family) && (profileOf(config, target, family).letters ?? config.letters[family] ?? false);
/** Só aparece quando muda alguma coisa: no 3DS, por exemplo, o controle Nintendo já segue a letra. */
export const lettersMatter = (config: EmulatorPadsConfig, target: PadTargetId, family: Family) => hasLetters(family) &&
  JSON.stringify(baseMap(config, target, family, true)) !== JSON.stringify(baseMap(config, target, family, false));

function profileFrom(letters: boolean | undefined, base: Buttons, map: Buttons): PadProfile | null {
  const own = Object.fromEntries(Object.entries(map).filter(([id, input]) => input !== base[id]));
  const profile: PadProfile = { ...(letters !== undefined && { letters }), ...(Object.keys(own).length && { map: own }) };
  return Object.keys(profile).length ? profile : null;
}
/** Troca um botão. Quem usava o botão novo fica com o antigo, para nada sumir nem repetir. */
export function assignInput(config: EmulatorPadsConfig, target: PadTargetId, family: Family, id: string, input: PadInput | ''): { profile: PadProfile | null; swapped?: string } {
  const now = padMap(config, target, family), other = input ? controlsOf(target).find(c => c.id !== id && now[c.id] === input) : undefined;
  const map = { ...now, [id]: input, ...(other && { [other.id]: now[id] }) };
  return { profile: profileFrom(profileOf(config, target, family).letters, baseMap(config, target, family), map), swapped: other?.label };
}
/** Liga ou desliga as letras. As trocas nos botões com letra saem, e também as que ficariam repetidas. */
export function followLetters(config: EmulatorPadsConfig, target: PadTargetId, family: Family, on: boolean): PadProfile | null {
  const letters = on === (config.letters[family] ?? false) ? undefined : on, base = baseMap(config, target, family, letters), map = { ...padMap(config, target, family) };
  for (const c of controlsOf(target)) if (c.letter) map[c.id] = base[c.id];
  for (let again = true; again;) {
    again = false;
    for (const [id, input] of Object.entries(map)) if (input && input !== base[id] && Object.entries(map).some(([x, i]) => x !== id && i === input)) { map[id] = base[id]; again = true; }
  }
  return profileFrom(letters, base, map);
}
export const changedCount = (config: EmulatorPadsConfig, target: PadTargetId, family: Family) => Object.keys(profileOf(config, target, family).map ?? {}).length + (profileOf(config, target, family).letters === undefined ? 0 : 1);
