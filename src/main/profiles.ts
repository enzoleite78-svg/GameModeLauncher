// Perfis de pessoas (v1.3). Cada perfil tem a própria pasta de dados, então catálogo, chaves, amigos,
// conquistas, estatísticas e o login do Discord nunca se misturam. O perfil principal continua na pasta
// original do launcher; os outros ficam em `perfis/<id>`. A troca reinicia o launcher.
import { randomBytes } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { PersonProfile, ProfileInput } from '../shared/profiles';
import { cleanProfileName, MAIN_PROFILE, PROFILE_LIMIT, validProfile, validProfileId, validSteamChoice } from '../shared/profiles';
import { validateCatalog } from './catalog';
import type { RetroData } from '../shared/retro';

interface Saved { version: 1; active: string; list: PersonProfile[] }

const main = (): PersonProfile => ({ id: MAIN_PROFILE, name: 'Principal', steam: 'auto' });
const empty = (): Saved => ({ version: 1, active: MAIN_PROFILE, list: [main()] });

function parse(text: string): Saved {
  const raw = JSON.parse(text) as Saved;
  if (raw?.version !== 1 || !Array.isArray(raw.list) || raw.list.length > PROFILE_LIMIT || !raw.list.every(validProfile) ||
    new Set(raw.list.map(p => p.id)).size !== raw.list.length || !raw.list.some(p => p.id === MAIN_PROFILE)) throw new Error('Perfis inválidos.');
  return { version: 1, active: raw.list.some(p => p.id === raw.active) ? raw.active : MAIN_PROFILE,
    list: raw.list.map(({ id, name, steam }) => ({ id, name, steam })) };
}

export class Profiles {
  private data = empty();
  private damaged = false;
  private pending: Promise<unknown> = Promise.resolve();
  /** Perfil desta abertura. Só muda ao reiniciar. */
  readonly activeId: string;

  constructor(readonly base: string) {
    try { this.data = parse(readFileSync(this.file, 'utf8')); }
    catch (err) { this.damaged = (err as NodeJS.ErrnoException).code !== 'ENOENT'; }
    // Uma pasta trocada por atalho ou apagada volta ao principal em vez de abrir um perfil vazio por engano.
    this.activeId = this.usable(this.data.active) ? this.data.active : MAIN_PROFILE;
  }

  private get file() { return path.join(this.base, 'perfis.json'); }
  private usable(id: string) {
    if (id === MAIN_PROFILE) return true;
    try {
      const stat = lstatSync(this.dir(id));
      return stat.isDirectory() && !stat.isSymbolicLink();
    } catch { return false; }
  }

  dir(id = this.activeId) { return id === MAIN_PROFILE ? this.base : path.join(this.base, 'perfis', id); }
  get list() { return structuredClone(this.data.list); }
  get active() { return this.data.list.find(p => p.id === this.activeId) ?? main(); }
  /** Conta Steam escolhida no perfil: a última conectada, uma fixa ou nenhuma. */
  get steam() { return this.active.steam; }

  private change(op: (data: Saved) => Saved | Promise<Saved>) {
    const run = this.pending.then(async () => {
      if (this.damaged) throw new Error('A lista de perfis está ilegível. Nada foi alterado.');
      const next = await op(structuredClone(this.data));
      const temp = this.file + '.tmp';
      await fs.writeFile(temp, JSON.stringify(next), { flush: true });
      await fs.rename(temp, this.file);
      this.data = next;
    });
    this.pending = run.catch(() => {});
    return run;
  }

  /** Cria um perfil vazio. Só pastas de jogos e emuladores podem ser reaproveitadas, nunca histórico ou chaves. */
  async create(input: ProfileInput, retro?: RetroData) {
    const name = cleanProfileName(input.name);
    if (!name || !validSteamChoice(input.steam)) throw new Error('Perfil inválido.');
    const id = 'p' + randomBytes(4).toString('hex');
    await this.change(async data => {
      if (data.list.length >= PROFILE_LIMIT) throw new Error(`O limite é de ${PROFILE_LIMIT} perfis.`);
      this.checkName(data, name);
      const dir = this.dir(id);
      mkdirSync(dir, { recursive: true });
      if (retro) {
        const catalog = validateCatalog({ version: 1, library: null, userData: { favorites: [], progress: {} }, migrated: false,
          retro: { systems: retro.systems, emulators: retro.emulators, games: [], play: {} } });
        await fs.writeFile(path.join(dir, 'catalog.json'), JSON.stringify(catalog), { flag: 'wx' });
      }
      return { ...data, list: [...data.list, { id, name, steam: input.steam }] };
    });
    return id;
  }

  private checkName(data: Saved, name: string, id?: string) {
    if (data.list.some(p => p.id !== id && p.name.toLocaleLowerCase('pt-BR') === name.toLocaleLowerCase('pt-BR')))
      throw new Error('Já existe um perfil com esse nome.');
  }

  edit(id: unknown, input: ProfileInput) {
    const name = cleanProfileName(input?.name);
    if (!validProfileId(id) || !name || !validSteamChoice(input.steam)) throw new Error('Perfil inválido.');
    return this.change(data => {
      if (!data.list.some(p => p.id === id)) throw new Error('Perfil inválido.');
      this.checkName(data, name, id);
      return { ...data, list: data.list.map(p => p.id === id ? { id, name, steam: input.steam } : p) };
    });
  }

  /** Marca o perfil da próxima abertura. Quem chama reinicia o launcher. */
  select(id: unknown) {
    if (!validProfileId(id)) throw new Error('Perfil inválido.');
    return this.change(data => {
      if (!data.list.some(p => p.id === id) || !this.usable(id)) throw new Error('A pasta desse perfil não está acessível.');
      return { ...data, active: id };
    });
  }

  /** O principal e o perfil em uso não podem ser removidos. Os dados vão para a Lixeira. */
  remove(id: unknown, trash: (dir: string) => Promise<void>) {
    if (!validProfileId(id) || id === MAIN_PROFILE || id === this.activeId) throw new Error('Este perfil não pode ser removido agora.');
    return this.change(async data => {
      if (!data.list.some(p => p.id === id)) throw new Error('Perfil inválido.');
      const dir = this.dir(id);
      if (this.usable(id)) await trash(dir);
      else if (existsSync(dir)) throw new Error('A pasta desse perfil não é uma pasta local.');
      return { ...data, active: data.active === id ? MAIN_PROFILE : data.active, list: data.list.filter(p => p.id !== id) };
    });
  }
}
