// Modo Jogo (v1.8): um botão que fecha os programas marcados, acende só as telas escolhidas e troca HDR, som e energia.
// Antes de cada passo, o que existia vai para o disco. Desligar desfaz só o que ele mudou, mesmo depois de uma queda.
import { createHash } from 'node:crypto';
import type { PowerPlan } from '../shared/system';
import type { ModeOption, PlayModeChange, PlayModeState } from '../shared/gameplay';
import type { AudioOutput } from './native/audio';
import type { Screen, ScreenShot } from './native/screens';
import type { Program } from './programs';
import { dropFile, readJson, writeJson } from './jsonFile';

export interface PlayModeIO {
  screens(): Screen[]; hdr(path: string, on: boolean): boolean;
  photograph(): ScreenShot | null; light(paths: string[]): Promise<boolean>; restore(shot: ScreenShot): Promise<boolean>;
  audio(): AudioOutput[]; setAudio(id: string): boolean;
  plans(): Promise<PowerPlan[]>; setPlan(id: string): Promise<boolean>;
  programs(): Program[]; same(exe: string): string; isOpen(exe: string): boolean; close(exe: string): Promise<boolean>; open(exe: string): Promise<boolean>;
  /** Telas que o HDR automático estava usando: passam a ser do modo. */
  takeHdr(): string[];
  /** As telas mudaram: a janela do launcher precisa se acertar. */
  moved(): void;
  wait(ms: number): Promise<void>;
}
interface Named { id: string; name: string }
interface Config { programs: Named[]; screens: Named[]; hdr: boolean; audio: Named | null; plan: Named | null }
interface Saved { closed?: Named[]; shot?: ScreenShot; hdr?: string[]; audio?: { before: string; ours: string }; plan?: { before: string; ours: string } }

export const modeToken = (id: string) => createHash('sha256').update(id).digest('hex').slice(0, 16);
const isNamed = (v: unknown): v is Named => !!v && typeof (v as Named).id === 'string' && typeof (v as Named).name === 'string';
const list = (v: unknown) => Array.isArray(v) ? v.filter(isNamed).slice(0, 60) : [];

export class PlayMode {
  private config: Config;
  private saved: Saved | null;
  private working = false;
  private notes: string[] = [];
  constructor(private files: { config: string; state: string }, private io: PlayModeIO) {
    const c = readJson<Partial<Config>>(files.config) ?? {};
    this.config = { programs: list(c.programs), screens: list(c.screens), hdr: c.hdr === true, audio: isNamed(c.audio) ? c.audio : null, plan: isNamed(c.plan) ? c.plan : null };
    this.saved = readJson<Saved>(files.state);
  }
  get on() { return !!this.saved; }
  get busy() { return this.working; }
  private get empty() { const c = this.config; return !c.programs.length && !c.screens.length && !c.hdr && !c.audio && !c.plan; }
  private note(patch: Saved) { const next = { ...this.saved, ...patch }; writeJson(this.files.state, next); this.saved = next; }

  /** Tudo o que dá para escolher agora, mais o que já estava escolhido e não está ligado. A tela recebe códigos, nunca caminhos. */
  async state(brief = false): Promise<PlayModeState> {
    const c = this.config, base = { on: this.on, busy: this.busy, empty: this.empty, hdr: c.hdr, notes: this.notes };
    if (brief) return { ...base, programs: [], screens: [], audio: [], plans: [] };
    const join = (now: (Named & { active: boolean })[], chosen: Named[], key = (id: string) => id): ModeOption[] => {
      const picked = new Set(chosen.map(x => key(x.id))), here = new Set(now.map(x => key(x.id)));
      return [...now, ...chosen.filter(x => !here.has(key(x.id))).map(x => ({ ...x, active: false }))]
        .map(x => ({ id: modeToken(key(x.id)), name: x.name, active: x.active, chosen: picked.has(key(x.id)) }));
    };
    return { ...base,
      programs: join(this.io.programs().map(p => ({ id: p.exe, name: p.name, active: true })), c.programs, this.io.same),
      screens: join(this.io.screens().map(s => ({ id: s.path, name: s.name, active: s.active })), c.screens),
      audio: join(this.io.audio(), c.audio ? [c.audio] : []),
      plans: join(await this.io.plans(), c.plan ? [c.plan] : []) };
  }

  async change(change: PlayModeChange): Promise<PlayModeState> {
    const next = structuredClone(this.config);
    const pick = (now: Named[], old: Named[], id: string, key = (x: string) => x) => {
      const found = [...old, ...now].find(x => modeToken(key(x.id)) === id);
      if (!found) throw new Error('Esta opção não está mais disponível.');
      return { id: found.id, name: found.name };
    };
    const flip = (chosen: Named[], one: Named, key = (x: string) => x) => chosen.some(x => key(x.id) === key(one.id)) ? chosen.filter(x => key(x.id) !== key(one.id)) : [...chosen, one];
    if (change?.kind === 'program') next.programs = flip(next.programs, pick(this.io.programs().map(p => ({ id: p.exe, name: p.name })), next.programs, change.id, this.io.same), this.io.same);
    else if (change?.kind === 'screen') next.screens = flip(next.screens, pick(this.io.screens().map(s => ({ id: s.path, name: s.name })), next.screens, change.id));
    else if (change?.kind === 'audio') next.audio = change.id === null ? null : pick(this.io.audio(), next.audio ? [next.audio] : [], change.id);
    else if (change?.kind === 'plan') next.plan = change.id === null ? null : pick(await this.io.plans(), next.plan ? [next.plan] : [], change.id);
    else if (change?.kind === 'hdr') next.hdr = change.on === true;
    else throw new Error('Opção inválida.');
    writeJson(this.files.config, next);
    this.config = next;
    return this.state();
  }

  private async exclusive(work: () => Promise<void>) {
    if (this.working) throw new Error('O Modo Jogo ainda está trabalhando.');
    this.working = true; this.notes = [];
    try { await work(); } finally { this.working = false; }
    return this.state(true);
  }
  private async step(problem: string, work: () => boolean | Promise<boolean>) {
    try { if (!await work()) this.notes.push(problem); } catch { this.notes.push(problem); }
  }

  /** Ligar com ele já ligado não repete nada: o que estava antes continua sendo o original. */
  enable() {
    if (this.on) return this.state(true);
    if (this.empty) throw new Error('Escolha antes o que o Modo Jogo deve fazer, em Configurações → Modo Jogo.');
    return this.exclusive(async () => {
      const c = structuredClone(this.config);
      this.readSound();
      this.note({});
      const open = c.programs.filter(p => this.io.isOpen(p.id));
      if (open.length) {
        this.note({ closed: open });
        await Promise.all(open.map(p => this.step(`Não consegui fechar: ${p.name}.`, () => this.io.close(p.id))));
      }
      if (c.screens.length) await this.step('As telas escolhidas não estão ligadas ou o Windows recusou. Elas ficaram como estavam.', async () => {
        const shot = this.io.photograph(), here = new Set(this.io.screens().map(s => s.path)), wanted = c.screens.map(s => s.id).filter(p => here.has(p));
        if (!shot || !wanted.length) return false;
        if (wanted.length === shot.active.length && wanted.every(p => shot.active.includes(p))) return true;
        this.note({ shot });
        const done = await this.io.light(wanted);
        if (!done) { const { shot: _, ...rest } = this.saved!; writeJson(this.files.state, rest); this.saved = rest; }
        this.io.moved();
        // Sem uma saída escolhida, o som continua onde estava, se ela ainda existir.
        const before = this.soundBefore;
        if (done && before && !c.audio) {
          this.note({ audio: { before, ours: before } });
          if (this.io.audio().some(o => o.id === before && !o.active)) this.io.setAudio(before);
        }
        return done;
      });
      if (c.hdr) await this.step('Nenhuma tela acesa aceitou o HDR.', async () => {
        const mine = this.io.takeHdr();
        if (mine.length) this.note({ hdr: mine });
        for (let i = 0; i < 2; i++) {
          // Logo depois de acender, a TV pode ainda não aceitar.
          if (i) await this.io.wait(1000);
          const now = this.io.screens().filter(s => s.active), off = now.filter(s => s.hdr === false).map(s => s.path);
          if (off.length) { this.note({ hdr: [...new Set([...this.saved?.hdr ?? [], ...off])] }); for (const p of off) this.io.hdr(p, true); }
          if (this.io.screens().some(s => s.active && s.hdr)) return true;
        }
        return false;
      });
      if (c.audio) await this.step(`A saída de som "${c.audio.name}" não está ligada.`, async () => {
        const ours = c.audio!.id;
        // O som da TV só aparece um pouco depois da imagem.
        for (let i = 0; i < 8 && !this.io.audio().some(o => o.id === ours); i++) await this.io.wait(500);
        const before = this.soundBefore;
        if (before === ours && this.io.audio().some(o => o.active && o.id === ours)) return true;
        if (before && before !== ours) this.note({ audio: { before, ours } });
        return this.io.setAudio(ours);
      });
      if (c.plan) await this.step(`O plano de energia "${c.plan.name}" não pôde ser ligado.`, async () => {
        const ours = c.plan!.id, before = (await this.io.plans()).find(p => p.active)?.id;
        if (before === ours) return true;
        if (before) this.note({ plan: { before, ours } });
        return this.io.setPlan(ours);
      });
    });
  }
  /** O Windows troca o som sozinho quando as telas mudam: vale o que tocava antes. */
  private soundBefore?: string;
  private readSound() { try { this.soundBefore = this.io.audio().find(o => o.active)?.id; } catch { this.soundBefore = undefined; } }

  disable() {
    if (!this.on) return this.state(true);
    return this.exclusive(async () => {
      const s = this.saved!;
      if (s.hdr?.length) await this.step('O HDR não pôde ser desligado em uma das telas.', () => {
        const now = this.io.screens();
        return s.hdr!.map(p => { const x = now.find(y => y.path === p && y.active); return !x || x.hdr !== true || this.io.hdr(p, false); }).every(Boolean);
      });
      if (s.shot) { await this.step('As telas não voltaram exatamente como estavam.', () => this.io.restore(s.shot!)); this.io.moved(); }
      if (s.audio) await this.step('A saída de som de antes não está ligada.', async () => {
        const find = (id: string) => this.io.audio().find(o => o.id === id);
        // Se a pessoa escolheu outra saída durante o modo, a escolha dela fica. Uma saída que sumiu não conta como escolha.
        if (find(s.audio!.before)?.active) return true;
        if (!s.shot && find(s.audio!.ours) && !find(s.audio!.ours)!.active) return true;
        for (let i = 0; i < 8 && !find(s.audio!.before); i++) await this.io.wait(500);
        return this.io.setAudio(s.audio!.before);
      });
      if (s.plan) await this.step('O plano de energia de antes não pôde voltar.', async () => {
        const now = (await this.io.plans()).find(p => p.active)?.id;
        return now !== s.plan!.ours || this.io.setPlan(s.plan!.before);
      });
      for (const p of s.closed ?? []) if (!this.io.isOpen(p.id)) await this.step(`Não consegui reabrir: ${p.name}.`, () => this.io.open(p.id));
      dropFile(this.files.state);
      this.saved = null;
    });
  }
  toggle() { return this.on ? this.disable() : this.enable(); }
}
