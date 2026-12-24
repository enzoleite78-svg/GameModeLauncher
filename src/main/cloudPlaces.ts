// Pastas de saves de cada emulador para a nuvem (v1.7). Parte do que saveLayouts.ts já sabe, só que mais fechado:
// a nuvem leva a pasta dos saves, nunca o HD virtual inteiro com jogos instalados.
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Emulator } from '../shared/retro';
import { findLayout, findLinks, type Machine } from './saveLayouts';

export interface EmulatorPlace { slug: string; label: string; folder: string }
const isDir = (p: string) => fs.stat(p).then(s => s.isDirectory(), () => false);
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

export async function emulatorPlaces(emu: Emulator, pc: Machine): Promise<{ places: EmulatorPlace[]; note?: string }> {
  const out: EmulatorPlace[] = [];
  const add = async (slug: string, label: string, folder: string | null) => { if (folder && await isDir(folder) && !out.some(p => p.slug === slug)) out.push({ slug, label, folder: path.resolve(folder) }); };
  // O disco do Xbox é um arquivo só, com tudo dentro: grande demais para a nuvem.
  if (emu.preset === 'xemu') return { places: [], note: 'O xemu guarda os saves dentro do HD virtual, que é grande demais para a nuvem.' };
  let note: string | undefined;
  try {
    const only = await findLinks(emu, pc);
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
      else if (DEEP[emu.preset!]) for (const [slug, label, ...parts] of DEEP[emu.preset!]) await add(slug, label, path.join(layout.places[0].from!, ...parts));
      else for (const p of layout.places) {
        if (p.from) await add(p.kind, p.label, p.from);
        else if (p.kind === 'saves') note = `O ${emu.name} guarda os saves ao lado dos jogos. Em Consoles, Emuladores e Jogos, use "Guardar saves na minha pasta" para a nuvem poder cuidar deles.`;
      }
      for (const l of layout.links ?? []) if (l.name === 'Save States') await add('states', 'Save states', l.target);
    }
  } catch (err) { note = err instanceof Error ? err.message : undefined; }
  if (!out.length && !note) note = 'Ainda não encontrei a pasta de saves. Abra um jogo e salve uma vez.';
  return { places: out, note: out.length ? undefined : note };
}
