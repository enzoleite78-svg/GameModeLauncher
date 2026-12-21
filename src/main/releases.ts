import type { UpdateState } from '../shared/updates';

const sixHours = 6 * 60 * 60 * 1000;
const versionParts = (value: unknown) => typeof value === 'string' &&
  /^(?:0|[1-9][0-9]{0,5})\.(?:0|[1-9][0-9]{0,5})\.(?:0|[1-9][0-9]{0,5})$/.test(value) ? value.split('.').map(Number) : null;
export const stableVersion = (value: unknown): value is string => versionParts(value) !== null;

// A etapa usa apenas releases estáveis e compara os números sem ordem lexicográfica.
export function newer(candidate: unknown, installed: string): candidate is string {
  const a = versionParts(candidate), b = versionParts(installed);
  if (!a || !b) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

export interface UpdateSource {
  portable: boolean;
  installed: string;
  lastCheck(): Promise<number>;
  saveCheck(time: number): Promise<void>;
  offered(): Promise<string | undefined>;
  check(): Promise<string | undefined>;
  download(version: string): Promise<void>;
  previous(): Promise<string | undefined>;
  busy(): Promise<boolean>;
  apply(version: string): void | Promise<void>;
  viewRelease(version: string): Promise<void>;
}

export class Releases {
  private current: UpdateState = { phase: 'idle' };
  private task?: Promise<void>;
  applying = false;

  constructor(private readonly source?: UpdateSource, private readonly now = Date.now) {}
  state(): UpdateState {
    return this.source ? { ...this.current } : { phase: 'unavailable' };
  }

  // O instante é salvo antes da rede para manter o limite mesmo quando ela falha.
  // `force` ignora o intervalo de seis horas (botão "Procurar agora").
  start(force = false) {
    const source = this.source;
    if (!source || this.task) return this.task;
    let cached: UpdateState | undefined;
    this.task = (async () => {
      const previous = source.portable ? undefined : await source.previous();
      const now = this.now(), checked = await source.lastCheck();
      const offered = await source.offered();
      if (newer(offered, source.installed)) cached = { phase: source.portable ? 'release' : 'ready', version: offered, previous };
      this.current = { phase: 'idle', previous };
      if (!force && checked > 0 && checked <= now && now - checked < sixHours) {
        if (cached) this.current = cached;
        return;
      }
      await source.saveCheck(now);
      this.current = { phase: 'checking', previous };
      const version = await source.check();
      if (!newer(version, source.installed)) {
        this.current = { phase: 'current', previous };
      } else if (source.portable) {
        this.current = { phase: 'release', version };
      } else {
        this.current = { phase: 'downloading', version, previous };
        await source.download(version);
        this.current = { phase: 'ready', version, previous };
      }
    })().catch(() => { this.current = cached ?? { phase: 'error', previous: this.current.previous }; })
      .finally(() => { this.task = undefined; });
    return this.task;
  }

  async command(action: unknown) {
    const source = this.source;
    if (!source || this.applying) throw new Error('Atualização indisponível.');
    if (action === 'check') {
      // Consulta manual, inclusive com a atualização automática desligada.
      if (!['checking', 'downloading', 'ready', 'release'].includes(this.current.phase)) await this.start(true);
      return;
    }
    if (action === 'release' && this.current.phase === 'release' && this.current.version) {
      return source.viewRelease(this.current.version);
    }
    const version = action === 'install' && this.current.phase === 'ready' ? this.current.version :
      action === 'rollback' ? this.current.previous : undefined;
    if (source.portable || !version) throw new Error('Atualização indisponível.');
    this.applying = true;
    try {
      if (await source.busy()) throw new Error('Feche o jogo antes de atualizar.');
      await source.apply(version);
    } catch (error) {
      this.applying = false;
      throw error;
    }
  }
}
