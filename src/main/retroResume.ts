// "Continuar de onde parou": acha o save state mais novo do jogo e monta o argumento que o emulador aceita.
// Só leitura. O vínculo vem do nome da ROM ou de um estado gravado durante uma sessão deste jogo
// (PCSX2, DuckStation, Dolphin e PPSSPP usam o código do disco no nome, não o nome do arquivo).
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Emulator, RetroGame, RetroResume } from '../shared/retro';
import type { PlaySession } from '../shared/backlog';
import { readEntry, unquote } from './saveLayouts';
import { findConfig } from './retroarchCheevos';
import { readLimited } from './retroArt';
import { zipIndex, zipPage } from './retroManual';

interface Places { exe: string; rom: string; documents: string; roaming: string; local: string }
interface Resumer { file: RegExp; folders: (p: Places) => string[]; args: (file: string) => string[] }
const RESUMERS: Record<string, Resumer> = {
  pcsx2: { file: /^(.+)\.(?:\d{1,2}|resume)\.p2s$/i, folders: p => [path.join(p.exe, 'sstates'), path.join(p.documents, 'PCSX2', 'sstates')], args: f => ['-statefile', f] },
  duckstation: { file: /^(.+)_(?:\d{1,2}|resume)\.sav$/i, folders: p => [p.exe, path.join(p.documents, 'DuckStation'), path.join(p.local, 'DuckStation')].map(d => path.join(d, 'savestates')), args: f => ['-statefile', f] },
  dolphin: { file: /^(.+)\.s\d{2}$/i, folders: p => [path.join(p.exe, 'User'), path.join(p.roaming, 'Dolphin Emulator'), path.join(p.documents, 'Dolphin Emulator')].map(d => path.join(d, 'StateSaves')), args: f => ['--save_state=' + f] },
  ppsspp: { file: /^(.+)_\d{1,2}\.ppst$/i, folders: p => [path.join(p.exe, 'memstick'), path.join(p.documents, 'PPSSPP')].map(d => path.join(d, 'PSP', 'PPSSPP_STATE')), args: f => ['--state=' + f] },
  mgba: { file: /^(.+)\.ss\d$/i, folders: p => [p.rom], args: f => ['-t', f] },
};

export interface FoundState { file: string; at: number; args: string[]; /** RetroArch: cópia temporária que ele lê ao abrir. */ entry?: string }

const names = (core: string) => core.replace(/_libretro\.dll$/i, '');
/**
 * RetroArch: a opção `-e N` abre o arquivo `<jogo>.stateN.entry` da pasta de estados do núcleo (só a partir da 1.21
 * ele aceita também o `.stateN` comum). A cópia com esse nome é criada na hora de abrir e apagada ao fechar.
 * O estado só serve no mesmo núcleo, e o RetroArch separa as pastas pelo nome dele.
 */
export async function findRetroArchResume(game: RetroGame, exe: string, core: string | null, appData = process.env.APPDATA): Promise<FoundState | null> {
  if (game.kind !== 'rom' || !core) return null;
  const app = path.dirname(exe), config = await findConfig(exe, appData);
  if (!config) return null;
  const text = await fs.readFile(config, 'utf8').catch(() => '');
  const get = (key: string) => { const raw = readEntry(text, 'ini', null, key); return raw === null ? null : unquote(raw); };
  // No modo hardcore das conquistas o RetroArch não carrega estados.
  if (get('cheevos_enable') === 'true' && get('cheevos_hardcore_mode_enable') !== 'false') return null;
  const place = (raw: string | null, fallback: string) => raw === null || raw === 'default' ? path.join(app, fallback)
    : raw.startsWith(':') ? path.join(app, raw.slice(1)) : raw.startsWith('~') ? path.join(os.homedir(), raw.slice(1)) : path.resolve(path.dirname(config), raw);
  const own = get('savestate_directory');
  let dir = own === '' || get('savestates_in_content_dir') === 'true' ? path.dirname(game.path) : place(own, 'states');
  if (get('sort_savestates_by_content_enable') === 'true') dir = path.join(dir, path.basename(path.dirname(game.path)));
  if (get('sort_savestates_enable') !== 'false') {
    const info = await fs.readFile(path.join(place(get('libretro_info_path'), 'info'), names(path.basename(core)) + '_libretro.info'), 'utf8').catch(() => '');
    const library = /^\s*corename\s*=\s*"([^"\\/:*?<>|]+)"/m.exec(info)?.[1];
    if (!library) return null;
    dir = path.join(dir, library);
  }
  const stem = path.parse(game.path).name.toLowerCase() + '.state';
  let best: { file: string; at: number; slot: number } | null = null;
  for (const name of await fs.readdir(dir).catch(() => [] as string[])) {
    const slot = name.toLowerCase().startsWith(stem) ? /^(?:\d{0,3}|\.auto)$/i.exec(name.slice(stem.length)) : null;
    if (!slot) continue;
    const file = path.join(dir, name), st = await fs.lstat(file).catch(() => null);
    if (st?.isFile() && st.size && (!best || st.mtimeMs > best.at)) best = { file, at: st.mtimeMs, slot: /^\d+$/.test(slot[0]) ? Number(slot[0]) : 0 };
  }
  if (!best) return null;
  // Mesmo número do estado: salvar de novo no jogo grava no lugar de sempre.
  const base = path.join(dir, path.parse(game.path).name + '.state');
  for (let slot = best.slot; slot < best.slot + 20 && slot <= 999; slot++) {
    const entry = `${base}${slot}.entry`;
    if (!await fs.lstat(entry).catch(() => null)) return { file: best.file, at: best.at, args: ['-e', String(slot)], entry };
  }
  return null;
}

/** O estado mais novo deste jogo no emulador que vai abrir, ou null. */
export async function findResume(game: RetroGame, emu: Emulator | null, sessions: PlaySession[], configured?: string | null | (string | null | undefined)[],
  known = { documents: path.join(os.homedir(), 'Documents'), roaming: process.env.APPDATA ?? '', local: process.env.LOCALAPPDATA ?? '' }): Promise<FoundState | null> {
  const how = emu?.preset ? RESUMERS[emu.preset] : undefined;
  if (!emu || !how || game.kind !== 'rom') return null;
  const folders = [...[configured].flat().filter((d): d is string => !!d), ...how.folders({ exe: path.dirname(emu.exe), rom: path.dirname(game.path), ...known })]
    .filter(path.isAbsolute);
  const states: { file: string; owner: string; at: number }[] = [];
  for (const folder of new Set(folders)) {
    const names = await fs.readdir(folder).catch(() => [] as string[]);
    for (const name of names.filter(n => how.file.test(n)).slice(0, 2000)) {
      const file = path.join(folder, name);
      const st = await fs.lstat(file).catch(() => null);
      if (st?.isFile() && st.size) states.push({ file, owner: how.file.exec(name)![1].toLowerCase(), at: st.mtimeMs });
    }
  }
  const stems = [game.path, ...game.files].map(f => path.parse(f).name.toLowerCase());
  const played = (at: number) => sessions.some(s => at >= s.start && at <= s.end + 5000);
  const owners = new Set(states.filter(s => stems.includes(s.owner) || played(s.at)).map(s => s.owner));
  const newest = states.filter(s => owners.has(s.owner)).sort((a, b) => b.at - a.at)[0];
  return newest ? { file: newest.file, at: newest.at, args: how.args(newest.file) } : null;
}

/** Imagem do momento salvo: dentro do .p2s (PCSX2) ou ao lado do .ppst (PPSSPP). */
async function thumbnail(file: string) {
  try {
    if (/\.ppst$/i.test(file)) return 'data:image/jpeg;base64,' + (await readLimited(file.replace(/ppst$/i, 'jpg'), 2 * 1024 ** 2)).toString('base64');
    if (/\.state(?:\d*|\.auto)$/i.test(file)) return 'data:image/png;base64,' + (await readLimited(file + '.png', 4 * 1024 ** 2)).toString('base64');
    if (!/\.p2s$/i.test(file)) return undefined;
    const handle = await fs.open(file, 'r');
    try {
      const shot = (await zipIndex(handle)).find(p => /^screenshot\.png$/i.test(p.name) && p.size < 4 * 1024 ** 2);
      return shot && 'data:image/png;base64,' + (await zipPage(handle, shot)).toString('base64');
    } finally { await handle.close(); }
  } catch { return undefined; }
}
export async function resumeView(state: FoundState | null): Promise<RetroResume | null> {
  return state && { at: state.at, thumb: await thumbnail(state.file) };
}
