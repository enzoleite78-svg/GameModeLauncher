// Pastas de saves de cada emulador para a nuvem (v1.7). Parte do que saveLayouts.ts já sabe, só que mais fechado:
// a nuvem leva a pasta dos saves, nunca o HD virtual inteiro com jogos instalados.
import fs from 'node:fs/promises';
import path from 'node:path';
import { EMULATOR_PRESETS, systemById, type Emulator } from '../shared/retro';
import { cemuRoot, findLayout, findLinks, movedByArgs, type Machine } from './saveLayouts';

export interface EmulatorPlace { slug: string; label: string; folder: string; /** Mostrada pela pessoa, e não pelo emulador. */ mine?: boolean }
export interface FoundPlaces {
  places: EmulatorPlace[]; note?: string;
  /** O emulador já diz onde vai ser, mas a pasta ainda não existe. */
  pending?: EmulatorPlace[];
  /** Lugares que ficam ao lado dos jogos. */
  beside?: string[];
  /** É só o lugar de costume, sem o emulador confirmar: não vale mais que a pasta mostrada pela pessoa. */
  guess?: boolean;
  /** Lugares que dividem a mesma pasta com os saves: não faltam. */
  merged?: string[];
}
/** Um emulador cadastrado como "personalizado" cujo programa é conhecido usa as pastas de costume dele. */
export function knownEmulator<T extends Pick<Emulator, 'preset' | 'name' | 'systems'> & { exe?: string }>(emu: T): T {
  if (emu.preset) return emu;
  const exe = path.basename(emu.exe ?? '').toLowerCase(), preset = EMULATOR_PRESETS.find(p => p.exes.includes(exe));
  return preset ? { ...emu, preset: preset.id } : emu;
}
const isDir = (p: string) => fs.stat(p).then(s => s.isDirectory(), () => false);
/** Com o disco do emulador desligado, a configuração portátil dele some e a de outra instalação passaria pela certa. */
export const installed = (emu: { exe: string }) => fs.stat(emu.exe).then(s => s.isFile(), () => false);
const MIXED = ['.bin', '.img', '.zip', '.7z', '.app'];
/** Há jogos na pasta, ou logo abaixo dela? Extensões que também servem a saves não contam. */
export async function hasGames(emu: Pick<Emulator, 'systems'>, dir: string, depth = 2): Promise<boolean> {
  const exts = new Set(emu.systems.flatMap(s => systemById(s)?.exts ?? []).filter(e => !MIXED.includes(e))), below: string[] = [];
  let seen = 0;
  try {
    for await (const e of await fs.opendir(dir)) {
      if (e.isDirectory()) { if (below.length < 100) below.push(path.join(dir, e.name)); }
      else if (exts.has(path.extname(e.name).toLowerCase())) return true;
      if (++seen >= 3000) break;
    }
  } catch { return false; }
  if (depth) for (const d of below) if (await hasGames(emu, d, depth - 1)) return true;
  return false;
}
const DEEP: Record<string, [slug: string, label: string, ...parts: string[]][]> = {
  cemu: [['saves', 'Saves do Wii U', 'usr', 'save', '00050000']],
  rpcs3: [['saves', 'Saves do PS3', 'home', '00000001', 'savedata']],
  ppsspp: [['saves', 'Saves do PSP', 'PSP', 'SAVEDATA'], ['states', 'Save states', 'PSP', 'PPSSPP_STATE']],
};
const ZERO = '0'.repeat(32);

const STATES = new Set(['pcsx2', 'duckstation', 'retroarch', 'mgba', 'melonds', 'ppsspp', 'dolphin', 'rpcs3', 'azahar', 'citra', 'lime3ds', 'snes9x', 'mesen', 'flycast']);
/** As pastas que cada emulador costuma ter, para avisar quando uma não foi achada. */
export function expectedPlaces(emu: Pick<Emulator, 'preset' | 'systems'>): { slug: string; label: string }[] {
  if (emu.preset === 'xemu') return [];
  const saves = emu.preset !== 'dolphin' ? [{ slug: 'saves', label: 'Saves' }]
    : [...emu.systems.includes('gc') ? [{ slug: 'gamecube', label: 'Saves do GameCube' }] : [], ...emu.systems.includes('wii') ? [{ slug: 'wii', label: 'Saves do Wii' }] : []];
  return [...saves, ...emu.preset && STATES.has(emu.preset) ? [{ slug: 'states', label: 'Save states' }] : []];
}

function shared(dirs: string[]) {
  let common = dirs[0];
  for (const d of dirs) while (path.relative(common, d).startsWith('..')) { const up = path.dirname(common); if (up === common) return null; common = up; }
  return common;
}

/** O RPCS3 aceita outro usuário além do primeiro, que ele sempre cria. Só vale se um único tiver saves. */
async function ps3User(emu: Emulator, disk: string) {
  if (emu.preset !== 'rpcs3') return null;
  const users = (await fs.readdir(path.join(disk, 'home')).catch(() => [] as string[])).filter(n => /^\d{8}$/.test(n)), found: string[] = [];
  for (const u of users) if ((await fs.readdir(path.join(disk, 'home', u, 'savedata')).catch(() => [])).length) found.push(path.join(disk, 'home', u, 'savedata'));
  return found.length === 1 ? found[0] : null;
}

export async function emulatorPlaces(given: Emulator, pc: Machine): Promise<FoundPlaces> {
  const emu = knownEmulator(given), out: EmulatorPlace[] = [], pending: EmulatorPlace[] = [], beside: string[] = [];
  let merged: string[] | undefined, guess = !given.preset && !!emu.preset;
  const add = async (slug: string, label: string, folder: string | null) => { if (!folder || out.some(p => p.slug === slug)) return; (await isDir(folder) ? out : pending).push({ slug, label, folder: path.resolve(folder) }); };
  // O disco do Xbox é um arquivo só, com tudo dentro: grande demais para a nuvem.
  if (emu.preset === 'xemu') return { places: [], note: 'O xemu guarda os saves dentro do HD virtual, que é grande demais para a nuvem.' };
  if (!await installed(emu)) return { places: [], note: `Não encontrei o programa ${emu.name}. O disco dele pode estar desligado.` };
  let note: string | undefined;
  try {
    const only = await findLinks(emu, pc);
    if (only?.merged) merged = ['states'];
    if (only) for (const l of only.links) await add(l.name === 'Save States' ? 'states' : 'saves', l.name, l.target);
    else {
      const layout = await findLayout(emu, pc);
      if (emu.preset === 'dolphin') {
        const cube = shared(layout.places.filter(p => p.sub.startsWith('GameCube')).map(p => p.from!));
        const wii = layout.places.find(p => p.sub === 'Wii')?.from;
        // Só quando os cartões moram numa pasta própria deles.
        if (cube && /^(?:GC|GameCube)$/i.test(path.basename(cube))) await add('gamecube', 'Saves do GameCube', cube);
        if (wii) await add('wii', 'Saves do Wii', path.join(wii, 'title', '00010000'));
      } else if (emu.preset === 'azahar') await add('saves', 'Saves do 3DS', path.join(layout.places[0].from!, 'Nintendo 3DS', ZERO, ZERO, 'title', '00040000'));
      else if (DEEP[emu.preset!]) for (const [slug, label, ...parts] of DEEP[emu.preset!]) await add(slug, label, await ps3User(emu, layout.places[0].from!) ?? path.join(layout.places[0].from!, ...parts));
      else for (const p of layout.places) {
        if (p.from) await add(p.kind, p.label, p.from);
        else beside.push(p.kind);
        if (!p.from && p.kind === 'saves') note = `O ${emu.name} guarda os saves ao lado dos jogos. Em Consoles, Emuladores e Jogos, use "Guardar saves na minha pasta" para a nuvem poder cuidar deles.`;
      }
      for (const l of layout.links ?? []) if (l.name === 'Save States') await add('states', 'Save states', l.target);
    }
  } catch (err) {
    note = err instanceof Error ? err.message : undefined;
    // Um Cemu novo pode não gravar onde fica a memória do Wii U: vale o lugar de costume.
    if (emu.preset === 'cemu' && !movedByArgs(emu)) { const saves = path.join(await cemuRoot(emu.exe, pc.roaming), 'mlc01', 'usr', 'save', '00050000'); if (await isDir(saves)) { guess = true; await add('saves', 'Saves do Wii U', saves); } }
  }
  if (!out.length && !note) note = 'Ainda não encontrei a pasta de saves. Abra um jogo e salve uma vez.';
  const wait = pending.filter(p => !out.some(o => o.slug === p.slug));
  return { places: out, note: out.length ? undefined : note, ...(wait.length && { pending: wait }), ...(beside.length && { beside }), ...(merged && { merged }), ...(guess && { guess }) };
}
