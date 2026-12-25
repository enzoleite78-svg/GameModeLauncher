// Sem a área de trabalho, uma interface morta deixaria a pessoa diante de uma tela parada. Recarrega uma vez; se cair de
// novo, fecha o launcher, e a área de trabalho volta.
interface Watched {
  on(event: 'unresponsive' | 'responsive', cb: () => void): unknown;
  webContents: { on(event: 'render-process-gone', cb: (event: unknown, details: { reason: string }) => void): unknown; reload(): void; forcefullyCrashRenderer(): void };
}
interface Options {
  active(): boolean; playing(): boolean; quit(): void; log(text: string): void;
  /** Uma pergunta que qualquer interface viva responde, mesmo minimizada. */
  ask(): Promise<unknown>;
  patience?: number; every?: number; stable?: number;
}
const MISSES = 6;

/** Devolve como parar, para quando a janela fecha. */
export function watchInterface(win: Watched, o: Options) {
  let fallen = false, timer: ReturnType<typeof setTimeout> | undefined, forget: ReturnType<typeof setTimeout> | undefined;
  let waiting = false, missed = 0, turn = 0, answered = false;
  const calm = () => { clearTimeout(timer); timer = undefined; };
  const fresh = () => { waiting = false; missed = 0; turn++; };
  win.webContents.on('render-process-gone', (_, { reason }) => {
    calm(); fresh();
    o.log(`Interface encerrada (${reason})`);
    if (reason === 'clean-exit' || !o.active()) return;
    if (fallen) { o.quit(); return; }
    fallen = true;
    // Dez minutos sem cair de novo: a próxima queda volta a ser a primeira.
    clearTimeout(forget);
    forget = setTimeout(() => { fallen = false; }, o.stable ?? 600_000);
    forget.unref();
    // Fora do evento: recarregar dentro dele não é aceito.
    setImmediate(() => { try { win.webContents.reload(); } catch { o.quit(); } });
  });
  // Uma lentidão curta passa sozinha. Só depois de um minuto inteiro sem resposta ela conta como queda.
  win.on('unresponsive', () => { timer ??= setTimeout(() => { timer = undefined; if (o.active()) win.webContents.forcefullyCrashRenderer(); }, o.patience ?? 60_000); });
  win.on('responsive', calm);
  // O Windows só nota a parada com mouse ou teclado. Com o controle, é preciso perguntar. Conta perguntas, não horas:
  // ao retomar da suspensão passa uma só.
  const beat = setInterval(() => {
    if (!o.active() || o.playing()) { fresh(); return; }
    if (waiting) {
      // Antes da primeira resposta, a interface ainda está abrindo: esse prazo é do guardião.
      if (answered && ++missed >= MISSES) { fresh(); win.webContents.forcefullyCrashRenderer(); }
      return;
    }
    waiting = true;
    const mine = turn, done = () => { if (mine === turn) { waiting = false; missed = 0; } };
    o.ask().then(() => { answered = true; done(); }, done);
  }, o.every ?? 10_000);
  beat.unref();
  return () => { clearInterval(beat); clearTimeout(forget); calm(); };
}
