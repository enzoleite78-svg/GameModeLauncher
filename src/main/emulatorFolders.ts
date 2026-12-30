// Pastas de saves dos emuladores em um lugar só (v1.9): situação de cada uma, "Arrumar tudo" e a conferência da pasta
// que a pessoa mostra. Só lê o disco e guarda referências: nenhum save é movido, copiado ou apagado aqui.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { overlap } from './cloudFiles';
import { expectedPlaces, hasGames, installed, knownEmulator, type FoundPlaces } from './cloudPlaces';
import type { CloudService } from './cloudService';
import { noLinks, realEntry } from './realPath';
import type { RetroService } from './retro';
import { absPath, presetById, systemById, type Emulator, type SystemConfig } from '../shared/retro';
import type { EmulatorFolder, EmulatorFolders, EmulatorFoldersFix, EmulatorFoldersView, FolderCloud, FolderOption, FolderPick } from '../shared/emulatorFolders';

export interface EmulatorFoldersOptions {
  emulators: () => Emulator[];
  systems: () => Record<string, SystemConfig>;
  places: (emu: Emulator) => Promise<FoundPlaces>;
  retro: Pick<RetroService, 'repairFolders' | 'adoptFolder'>;
  cloud: () => Pick<CloudService, 'state' | 'plan' | 'place' | 'emulatorLinks'> & Partial<Pick<CloudService, 'unplace'>> | undefined;
  forbidden: () => string[];
}

/** Como reconhecer a pasta certa: os últimos trechos do caminho e o que há dentro dela. `own`: nada parecido em outro emulador. */
interface Shape { tail: string[]; has: RegExp; own?: boolean; deep?: boolean }
const HEX8 = /^[0-9a-f]{8}$/i;
const SHAPES: Record<string, Record<string, Shape>> = {
  pcsx2: { saves: { tail: ['memcards'], has: /\.ps2$/i, own: true }, states: { tail: ['sstates'], has: /\.p2s$/i, own: true } },
  duckstation: { saves: { tail: ['memcards'], has: /\.mcd$/i, own: true }, states: { tail: ['savestates'], has: /\.sav$/i } },
  retroarch: { saves: { tail: ['saves'], has: /\.(?:srm|sav|rtc|eep|fla|sra|mcr|dsv)$/i, deep: true }, states: { tail: ['states'], has: /\.state(?:\d+|\.auto)?$/i, own: true, deep: true } },
  melonds: { saves: { tail: ['saves'], has: /\.sav$/i }, states: { tail: ['save states'], has: /\.ml\d$/i, own: true } },
  mgba: { saves: { tail: ['saves'], has: /\.(?:sav|srm)$/i }, states: { tail: ['save states'], has: /\.ss\d$/i, own: true } },
  dolphin: { gamecube: { tail: ['User', 'GC'], has: /^(?:USA|EUR|JAP|MemoryCard[AB].*\.raw)$/i, own: true }, wii: { tail: ['User', 'Wii', 'title', '00010000'], has: HEX8 }, states: { tail: ['User', 'StateSaves'], has: /\.s\d\d$/i, own: true } },
  cemu: { saves: { tail: ['mlc01', 'usr', 'save', '00050000'], has: HEX8 } },
  rpcs3: { saves: { tail: ['dev_hdd0', 'home', '00000001', 'savedata'], has: /^[A-Z]{4}\d{5}/ }, states: { tail: ['savestates'], has: /\.savestat/i, own: true, deep: true } },
  azahar: { saves: { tail: ['sdmc', 'Nintendo 3DS', '0'.repeat(32), '0'.repeat(32), 'title', '00040000'], has: HEX8 }, states: { tail: ['states'], has: /\.cst$/i, own: true } },
  ppsspp: { saves: { tail: ['memstick', 'PSP', 'SAVEDATA'], has: /^[A-Z]{4}\d{5}/ }, states: { tail: ['memstick', 'PSP', 'PPSSPP_STATE'], has: /\.ppst$/i, own: true } },
  ryujinx: { saves: { tail: ['bis', 'user', 'save'], has: /^[0-9a-f]{16}$/i } },
  xenia: { saves: { tail: ['content'], has: /^(?:[0-9A-F]{16}|[0-9A-F]{8})$/i } },
  flycast: { saves: { tail: ['data'], has: /vmu.*\.bin$/i, own: true } },
  vita3k: { saves: { tail: ['ux0', 'user', '00', 'savedata'], has: /^PC[A-Z]{2}\d{5}/ } },
  mesen: { saves: { tail: ['Saves'], has: /\.(?:sav|srm)$/i }, states: { tail: ['SaveStates'], has: /\.mss$/i, own: true } },
  snes9x: { saves: { tail: ['Saves'], has: /\.srm$/i }, states: { tail: ['Saves'], has: /\.(?:0\d\d|oops)$/i } },
};
const ANY_SAVE = /\.(?:srm|sav|mcr|mcd|ps2|gci|eep|fla|sra|dsv|dat)$/i;
const shapeOf = (emu: Emulator, slug: string): Shape => SHAPES[emu.preset ?? '']?.[slug] ?? { tail: ['saves'], has: ANY_SAVE, deep: true };

const isDir = (p: string) => fs.stat(p).then(s => s.isDirectory(), () => false);
const same = (a: string, b: string) => !path.relative(a.toLowerCase(), b.toLowerCase());
/** `dir` é `up` ou fica dentro dela. */
const under = (up: string, dir: string) => { const rel = path.relative(up.toLowerCase(), dir.toLowerCase()); return !/^\.\.(?:[\\/]|$)/.test(rel) && !path.isAbsolute(rel); };
/** Os primeiros nomes de uma pasta. Vazio também quando ela não abre. */
async function names(dir: string, max = 3000) {
  const out: string[] = [];
  try { for await (const e of await fs.opendir(dir)) { out.push(e.name); if (out.length >= max) break; } } catch { /* não abriu */ }
  return out;
}
async function subfolders(dir: string, max: number) {
  const out: string[] = [];
  let seen = 0;
  try { for await (const e of await fs.opendir(dir)) { if (++seen > 3000 || out.length >= max) break; if ((await realEntry(dir, e)).isDirectory()) out.push(path.join(dir, e.name)); } } catch { /* não abriu */ }
  return out;
}
/** Uma subpasta por jogo só conta quando o nome da pasta também bate: senão "em cima" passaria pela certa. */
async function holds(dir: string, shape: Shape) {
  if ((await names(dir)).some(n => shape.has.test(n))) return true;
  if (shape.deep && path.basename(dir).toLowerCase() === shape.tail[shape.tail.length - 1].toLowerCase()) for (const d of await subfolders(dir, 40)) if ((await names(d, 500)).some(n => shape.has.test(n))) return true;
  return false;
}
/** "PCSX2 › memcards": sem os códigos, que não dizem nada a quem lê. */
export function shortName(folder: string) {
  const parts = path.resolve(folder).split(path.sep).slice(1).filter(p => p && !/^[0-9a-f]{6,}$/i.test(p) && !/^\d+$/.test(p));
  return parts.slice(-2).join(' › ') || folder;
}
/** Conta sem ler o conteúdo, com limite: a tela não pode esperar por uma pasta enorme. */
export async function countSaves(dir: string, shape: Shape, max = 4000): Promise<{ saves: number; newest: number; more?: boolean }> {
  let saves = 0, newest = 0, seen = 0;
  const end = Date.now() + 1500;
  /** `inside`: já dentro de um save em pasta: só a data interessa. */
  const walk = async (at: string, depth: number, inside: boolean): Promise<void> => {
    let handle;
    try { handle = await fs.opendir(at); } catch { return; }
    for await (const e of handle) {
      if (++seen > max || Date.now() > end) return;
      const full = path.join(at, e.name), kind = await realEntry(at, e), hit = !inside && shape.has.test(e.name);
      if (hit) saves++;
      if (kind.isDirectory()) { if (depth < 6) await walk(full, depth + 1, inside || hit); }
      else if (kind.isFile()) newest = Math.max(newest, await fs.stat(full).then(s => s.mtimeMs, () => 0));
    }
  };
  await walk(dir, 0, false);
  return { saves, newest: saves ? Math.floor(newest) : 0, ...((seen > max || Date.now() > end) && { more: true }) };
}

const FORGOTTEN = 'Você mandou esquecer as pastas deste emulador.';

export class EmulatorFolderService {
  private tokens = new Map<string, { id: string; slug: string; folder: string; at: number; knowing: boolean }>();
  constructor(private readonly o: EmulatorFoldersOptions) {}

  /** Consoles que usam este emulador como padrão. */
  private served(emu: Emulator) { return Object.entries(this.o.systems()).filter(([id, c]) => (c.emulator ?? c.alt) === emu.id && emu.systems.includes(id)); }
  /** "Esquecer pasta" em todos os consoles dele: o launcher não procura nem propõe nada. */
  private forgotten(emu: Emulator) { const list = this.served(emu); return list.length > 0 && list.every(([, c]) => c.ownFolders); }
  private find(id: unknown) {
    const emu = this.o.emulators().find(e => e.id === id);
    if (!emu) throw new Error('Emulador inválido.');
    return emu;
  }

  async state(): Promise<EmulatorFoldersView> {
    const cloud = this.o.cloud(), account = await cloud?.state() ?? null, emulators: EmulatorFolders[] = [];
    for (const emu of this.o.emulators()) emulators.push(await this.one(emu, account?.state === 'connected'));
    return { account, emulators, todo: emulators.some(e => e.state === 'todo') };
  }

  private async one(emu: Emulator, connected: boolean): Promise<EmulatorFolders> {
    const base = { id: emu.id, name: emu.name };
    if (this.forgotten(emu)) return { ...base, state: 'forgotten', folders: [], note: FORGOTTEN };
    if (!await installed(emu)) return { ...base, state: 'alert', folders: [], note: 'O programa não está mais onde estava. Se ele fica em outro disco, ligue o disco. Senão, adicione o emulador de novo.' };
    const known = knownEmulator(emu), found = await this.o.places(emu), links = await this.o.cloud()?.emulatorLinks(emu.id) ?? [], folders: EmulatorFolder[] = [];
    const expected = expectedPlaces(known).filter(p => !found.merged?.includes(p.slug));
    // Ligada antes com outro nome (um emulador que ainda não era reconhecido): continua na lista.
    const extra = links.filter(l => l.by === 'launcher' && !expected.some(p => p.slug === l.slug));
    if (!expected.length && !extra.length) return { ...base, state: 'ok', folders, note: found.note };
    for (const p of [...expected, ...extra]) {
      const link = links.find(l => l.slug === p.slug), auto = found.places.find(x => x.slug === p.slug), folder = (link?.mine ? link.folder : auto?.folder) ?? (link?.folder && await isDir(link.folder) ? link.folder : undefined), label = auto?.label ?? p.label;
      const pending = found.pending?.some(x => x.slug === p.slug), beside = found.beside?.includes(p.slug);
      let by: 'robot' | 'person' | null = null;
      const row: EmulatorFolder = { slug: p.slug, label, key: `emu:${emu.id}:${p.slug}`, state: folder ? 'ok' : beside ? 'beside' : pending ? 'new' : 'missing', cloud: 'none', saves: 0, newest: 0, need: '', choose: false };
      if (folder) {
        Object.assign(row, { name: shortName(folder), ...await countSaves(folder, shapeOf(known, p.slug)) });
        row.cloud = !link || link.by === 'none' ? 'off' : link.by === 'sync-app' ? link.abandoned ? 'sync-gone' : 'sync-app' : link.stopped ? 'old' : 'on';
        by = await this.astray(emu, p.slug, folder); if (by) row.state = 'moved';
      } else if (link?.by === 'launcher') row.cloud = 'old';
      const inside = folder && row.cloud === 'off' ? extra.find(l => l.at && under(l.at, folder)) : undefined;
      if (inside) row.cloud = 'on';
      row.need = inside ? `Já vai para a nuvem junto com “${inside.label}”.` : row.cloud === 'old' ? folder ? 'A nuvem parou: ela ainda olha a pasta antiga. Ligue de novo com a certa.' : 'A nuvem parou: a pasta ligada não existe mais.' : by ? by === 'person' ? 'A pasta que você escolheu não existe mais. Escolha de novo.' : 'A pasta mudou de lugar. Use "Arrumar tudo".' : row.state === 'beside' ? 'Os saves ficam ao lado dos jogos. Use "Guardar saves na minha pasta" para a nuvem poder cuidar deles.'
        : row.state === 'new' ? 'Aparece sozinha quando você usar pela primeira vez.' : row.state === 'missing' ? p.slug === 'states' ? 'Ainda não achei. Se você não usa save states, não falta nada.' : found.note ?? 'Não achei a pasta. Mostre onde ela fica.'
        : ({ old: '', 'sync-app': 'O GameModeSync já cuida desta pasta.', 'sync-gone': 'O GameModeSync cuidava desta pasta, mas não está mais neste PC.', off: connected ? 'Ainda fora da nuvem.' : '', on: '', none: '' } satisfies Record<FolderCloud, string>)[row.cloud];
      row.choose = expected.includes(p) && (row.state === 'missing' || by === 'person');
      folders.push(row);
    }
    const main = folders.filter(f => f.slug !== 'states'), empty = await this.unfilled(emu, folders, found);
    const state = main.some(f => f.state === 'missing' || f.state === 'beside') || folders.some(f => f.state === 'moved' && f.choose || f.cloud === 'old' || f.cloud === 'sync-gone') ? 'alert' as const
      : empty || folders.some(f => f.state === 'moved' || connected && f.cloud === 'off') ? 'todo' as const : main.some(f => f.state === 'new') ? 'wait' as const : 'ok' as const;
    return { ...base, state, folders };
  }
  private stored(emu: Emulator, slug: string) {
    return this.served(emu).filter(([id, c]) => !c.ownFolders && (slug !== 'wii' || id === 'wii') && (slug !== 'gamecube' || id === 'gc')).map(([, c]) => ({ folder: slug === 'states' ? c.states : c.saves, by: slug === 'states' ? c.folderBy?.states : c.folderBy?.saves }));
  }
  /** Um console aponta para uma pasta que não existe mais, com o disco dela ligado. */
  private async astray(emu: Emulator, slug: string, folder: string) {
    for (const { folder: old, by } of this.stored(emu, slug)) if (old && !same(old, folder) && (by === 'auto' || !await isDir(old) && await isDir(path.parse(old).root))) return by === 'person' ? 'person' as const : 'robot' as const;
    return null;
  }
  private async unfilled(emu: Emulator, folders: EmulatorFolder[], found: FoundPlaces) {
    return folders.some(f => found.places.some(p => p.slug === f.slug) && this.stored(emu, f.slug).some(x => !x.folder));
  }

  /** "Arrumar tudo": preenche as pastas de cada console e propõe a nuvem numa lista só. Ligar continua sendo da pessoa. */
  async fix(): Promise<EmulatorFoldersFix> {
    const { filled, moved } = await this.o.retro.repairFolders(undefined, true), label = (ids: string[]) => ids.map(id => systemById(id)?.name ?? id);
    const view = await this.state(), cloud = this.o.cloud(), out: EmulatorFoldersFix = { view, filled: label(filled), moved: label(moved), plan: null };
    const ids: string[] = [];
    for (const e of this.o.emulators()) if (!this.forgotten(e) && await installed(e)) ids.push(e.id);
    if (cloud && view.account?.state === 'connected' && ids.length) try {
      const plan = await cloud.plan(ids), covered = new Set(view.emulators.flatMap(e => e.folders.filter(f => f.cloud === 'on').map(f => f.key)));
      out.plan = { ...plan, places: plan.places.filter(p => !covered.has(p.key)) };
    } catch { out.cloudError = 'As pastas estão certas, mas não consegui ler a nuvem agora. Confira a internet.'; }
    return out;
  }

  // ---------- pasta mostrada pela pessoa ----------
  private async option(id: string, slug: string, folder: string, knowing = false): Promise<FolderOption> {
    for (const [t, x] of this.tokens) if (Date.now() - x.at > 600_000) this.tokens.delete(t);
    const token = randomUUID(), { saves, newest } = await countSaves(folder, shapeOf(knownEmulator(this.find(id)), slug));
    this.tokens.set(token, { id, slug, folder, at: Date.now(), knowing });
    return { token, name: shortName(folder), saves, newest };
  }
  async use(token: unknown): Promise<FolderPick> {
    const x = typeof token === 'string' ? this.tokens.get(token) : undefined;
    if (!x || Date.now() - x.at > 600_000) throw new Error('Essa escolha expirou. Escolha a pasta de novo.');
    this.tokens.delete(token as string);
    if (!await isDir(x.folder)) throw new Error('A pasta não existe mais.');
    return this.accept(this.find(x.id), x.slug, x.folder, false, x.knowing);
  }
  private async accept(emu: Emulator, slug: string, folder: string, adjusted: boolean, knowing = false): Promise<FolderPick> {
    if (!absPath(folder)) throw new Error('Esse caminho não é aceito.');
    const found = await this.o.places(emu), auto = found.places.find(p => p.slug === slug);
    // A que o emulador já informa não precisa ser anotada na nuvem: ela é achada sozinha.
    if (!(auto && same(auto.folder, folder))) await this.o.cloud()?.place(emu.id, slug, folder, knowing);
    else await this.o.cloud()?.unplace?.(emu.id, slug);
    const { kept } = await this.o.retro.adoptFolder(emu.id, slug, folder), other = kept.map(id => systemById(id)?.name ?? id);
    const label = auto?.label ?? expectedPlaces(knownEmulator(emu)).find(p => p.slug === slug)!.label;
    return { status: 'done', label, name: shortName(folder), saves: (await countSaves(folder, shapeOf(knownEmulator(emu), slug))).saves, adjusted, view: await this.state(),
      ...(kept.length && { kept: other, note: `${other.join(', ')}: ${kept.length > 1 ? 'continuam' : 'continua'} com a pasta que já ${kept.length > 1 ? 'tinham' : 'tinha'}. Para trocar, mude nas opções do console.` }) };
  }

  /** A pessoa pode saber mais que o launcher (uma configuração só de um jogo, por exemplo): insistir é com ela, menos no que faria estrago. */
  private async insist(emu: Emulator, slug: string, at: string) {
    if (at === path.parse(at).root || under(at, path.dirname(emu.exe)) || await this.refused(at) || await this.roms(emu, at) || await this.foreign(knownEmulator(emu), at) || !(await names(at, 1)).length) return {};
    return { anyway: await this.option(emu.id, slug, at, true) };
  }
  /** `picked` vem do seletor do Windows, nunca da interface. */
  async choose(id: unknown, slug: unknown, picked: string): Promise<FolderPick> {
    const emu = this.find(id), known = knownEmulator(emu), place = expectedPlaces(known).find(p => p.slug === slug);
    if (!place) throw new Error('Pasta inválida.');
    const at = path.resolve(picked), wrong = (why: string, more: Partial<Extract<FolderPick, { status: 'wrong' }>> = {}): FolderPick => ({ status: 'wrong', why, ...more });
    if (!await isDir(at)) return wrong('A pasta não existe.');
    const found = await this.o.places(emu), auto = found.places.find(p => p.slug === place.slug), app = path.dirname(emu.exe);
    if (auto) {
      if (same(auto.folder, at)) return this.accept(emu, place.slug, auto.folder, false);
      // Escrita de outro jeito, ou por um atalho que a nuvem não aceita: vale a que a pessoa mostrou.
      if (same(await fs.realpath(auto.folder), await fs.realpath(at)) && !await this.refused(at)) return this.accept(emu, place.slug, at, false);
      if (overlap(auto.folder, at) || overlap(app, at)) return this.accept(emu, place.slug, auto.folder, true);
      return wrong(`O ${emu.name} está configurado para guardar em outra pasta, e é nela que os saves novos entram.`, { suggestion: await this.option(emu.id, place.slug, auto.folder), ...await this.insist(emu, place.slug, at) });
    }
    if (found.beside?.includes(place.slug)) return wrong(`O ${emu.name} guarda os saves ao lado dos jogos. Use "Guardar saves na minha pasta": a pasta passa a ser só deles.`, await this.insist(emu, place.slug, at));
    const shape = shapeOf(known, place.slug), good: string[] = [];
    const root = at === path.parse(at).root, alien = root ? null : await this.foreign(known, at);
    if (alien) return wrong(`Essa pasta parece ser do ${alien}, e não do ${emu.name}.`);
    for (const dir of root ? [] : await this.near(at, shape)) if (!good.some(g => same(g, dir)) && await holds(dir, shape) && !await this.refused(dir)) { good.push(dir); if (same(dir, at)) break; }
    // O programa junto: mandar essa pasta para a nuvem levaria o emulador inteiro.
    const program = under(at, app);
    const whole = good.findIndex(g => same(g, app)); if (whole >= 0) good.splice(whole, 1);
    // Entre várias, uma com os jogos dentro nem é oferecida: eles iriam juntos para a nuvem.
    if (good.length > 1) for (const d of [...good]) if (await this.roms(emu, d)) good.splice(good.indexOf(d), 1);
    const own = good.find(g => same(g, at));
    if (own || good.length === 1) {
      const dir = own ?? good[0];
      if (await this.roms(emu, dir)) return wrong('Essa pasta tem os jogos junto com os saves. Escolha uma pasta só dos saves.');
      const other = await this.foreign(known, dir);
      if (other) return wrong(`Essa pasta parece ser do ${other}, e não do ${emu.name}.`);
      const problem = await this.accept(emu, place.slug, dir, !same(dir, at)).catch(err => err instanceof Error ? err.message : 'Não foi possível usar essa pasta.');
      return typeof problem === 'string' ? wrong(problem) : problem;
    }
    if (good.length) return { status: 'pick', options: await Promise.all(good.slice(0, 8).map(d => this.option(emu.id, place.slug, d))) };
    if (root) return wrong('Escolha a pasta de saves, não o disco inteiro.');
    const refused = await this.refused(at), inside = await names(at, 5);
    if (refused) return wrong(refused);
    if (await this.roms(emu, at)) return wrong('Essa pasta tem os jogos, e não os saves.');
    if (!inside.length) return wrong('Essa pasta está vazia. Abra um jogo, salve uma vez e escolha de novo.');
    const pending = found.pending?.find(p => p.slug === place.slug);
    if (pending) return wrong(`O ${emu.name} vai guardar em “${shortName(pending.folder)}”, que nasce no primeiro save. Abra um jogo e salve uma vez: o launcher acha sozinho.`);
    if (program) return wrong(`Essa é a pasta do programa. Escolha a pasta de saves do ${emu.name}, dentro dela.`);
    return wrong(`Não reconheci saves do ${emu.name} nessa pasta.`, { anyway: await this.option(emu.id, place.slug, at) });
  }
  /** A própria pasta, o que está logo abaixo dela e até duas acima, seguindo o caminho de costume deste emulador. */
  private async near(at: string, { tail }: Shape) {
    const ends = tail.map((_, i) => tail.slice(i)), out = [at], tails = (base: string) => ends.map(e => path.join(base, ...e));
    out.push(...tails(at));
    for (const d of await subfolders(at, 100)) out.push(d, ...tails(d));
    // Subindo, só vale um lugar com o nome certo: ao lado pode haver outro emulador.
    for (let up = path.dirname(at), n = 0; n < 2 && up !== path.dirname(up); up = path.dirname(up), n++) {
      if (path.basename(up).toLowerCase() === tail[tail.length - 1].toLowerCase()) out.push(up);
      out.push(...tails(up));
    }
    const real: string[] = [];
    for (const d of out) if (!real.some(r => same(r, d)) && await isDir(d)) real.push(d);
    return real;
  }
  private async refused(dir: string) {
    if (!await noLinks(dir).catch(() => false)) return 'Essa pasta é um atalho. Escolha a pasta verdadeira.';
    const list = this.o.forbidden();
    if (list.some(f => same(f, dir))) return 'Essa pasta é grande demais. Escolha a pasta de saves.';
    return list.some(f => /[\\/]windows$/i.test(f) && overlap(f, dir)) ? 'Essa pasta é do Windows.' : null;
  }
  private roms(emu: Emulator, dir: string) { return hasGames(emu, dir); }
  private async foreign(emu: Emulator, dir: string) {
    const list = await names(dir), mine = Object.values(SHAPES[emu.preset ?? ''] ?? {});
    if (mine.some(s => list.some(n => s.has.test(n)))) return null;
    for (const [preset, shapes] of Object.entries(SHAPES)) if (preset !== emu.preset && Object.values(shapes).some(s => s.own && list.some(n => s.has.test(n)))) return presetById(preset)!.name;
    return null;
  }
}
