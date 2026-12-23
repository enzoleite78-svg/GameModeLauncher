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
  installed: string;
  lastCheck(): Promise<number>;
  saveCheck(time: number): Promise<void>;
  /** A última versão vista no GitHub. */
  offered(): Promise<string | undefined>;
  check(): Promise<string | undefined>;
  /** Verdadeiro só na primeira vez que esta versão aparece. */
  firstTime(version: string): Promise<boolean>;
  previous(): Promise<string | undefined>;
  busy(): Promise<boolean>;
  /** Falso quando o GameModeHub não está neste PC: a página dele foi aberta e o launcher continua. */
  openHub(): Promise<boolean>;
  rollback(version: string): Promise<void>;
}

// O launcher só avisa. Quem baixa e instala é o GameModeHub (decisão do dono, v1.8).
export class Releases {
  private current: UpdateState = { phase: 'idle' };
  private task?: Promise<void>;
  applying = false;

  constructor(private readonly source?: UpdateSource, private readonly tell: (version: string) => void = () => {}, private readonly now = Date.now) {}
  state(): UpdateState {
    return this.source ? { ...this.current } : { phase: 'unavailable' };
  }

  // O instante é salvo antes da rede para manter o limite mesmo quando ela falha.
  // `force` ignora o intervalo de seis horas (botão "Procurar agora").
  start(force = false) {
    const source = this.source;
    if (!source || this.task) return this.task;
    let known: UpdateState | undefined;
    this.task = (async () => {
      const previous = await source.previous();
      const now = this.now(), checked = await source.lastCheck();
      const offered = await source.offered();
      if (newer(offered, source.installed)) known = { phase: 'available', version: offered, previous };
      this.current = { phase: 'idle', previous };
      if (!force && checked > 0 && checked <= now && now - checked < sixHours) {
        if (known) this.current = known;
        return;
      }
      await source.saveCheck(now);
      this.current = { phase: 'checking', previous };
      const version = await source.check();
      if (!newer(version, source.installed)) { this.current = { phase: 'current', previous }; return; }
      this.current = known = { phase: 'available', version, previous };
      if (!force && await source.firstTime(version)) this.tell(version);
    })().catch(() => { this.current = known ?? { phase: 'error', previous: this.current.previous }; })
      .finally(() => { this.task = undefined; });
    return this.task;
  }

  /** Falso = o GameModeHub não está neste PC. */
  async command(action: unknown): Promise<boolean> {
    const source = this.source;
    if (!source || this.applying) throw new Error('Atualização indisponível.');
    if (action === 'check') {
      // Consulta manual, inclusive com a atualização automática desligada.
      if (this.current.phase !== 'checking') await this.start(true);
      return true;
    }
    const version = action === 'hub' && this.current.phase === 'available' ? this.current.version :
      action === 'rollback' ? this.current.previous : undefined;
    if (!version) throw new Error('Atualização indisponível.');
    this.applying = true;
    let leaving = false;
    try {
      if (await source.busy()) throw new Error('Feche o jogo antes de atualizar.');
      if (action === 'hub') leaving = await source.openHub();
      else { await source.rollback(version); leaving = true; }
      return leaving;
    } finally { this.applying = leaving; }
  }
}
