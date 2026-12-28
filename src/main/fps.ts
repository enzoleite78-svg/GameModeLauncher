// Lado do launcher: abre o processo que conta os quadros, diz quais processos são do jogo e guarda a última leitura.
import { createHash } from 'node:crypto';
import { fork, type ChildProcess, type ForkOptions } from 'node:child_process';
import type { FpsReading } from '../shared/fps';
import type { FromWorker, ToWorker } from './fpsWorker';

interface Options {
  /** `fpsWorker.cjs`, ao lado do processo principal. */
  worker: string;
  /** Pasta de dados deste launcher: dá um nome só dele à sessão do Windows, para dois launchers não se atrapalharem. */
  home: string;
  /** Processos do jogo aberto. Um programa de abertura troca de processo: a lista é conferida de novo. */
  pids: () => Promise<number[]> | number[];
  fork?: (file: string, home: string) => ChildProcess;
  poll?: number;
}
/** `detached`: o Windows encerraria este processo junto com o launcher, sem tempo de fechar a sessão. Ele sai sozinho quando o canal cai. */
export const sessionName = (home: string) => 'GameModeLauncher-FPS-' + createHash('sha1').update(home.toLowerCase()).digest('hex').slice(0, 12);
export const openWorker = (file: string, home: string) => fork(file, ['--fps', sessionName(home)], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'], execArgv: [], detached: true, windowsHide: true } as ForkOptions & { windowsHide: boolean });

export class FpsMonitor {
  private child?: ChildProcess;
  private timer?: NodeJS.Timeout;
  private reading: FpsReading = { state: 'off' };
  constructor(private o: Options) {}
  read(): FpsReading { return this.reading; }

  start() {
    if (this.child) return;
    let child: ChildProcess;
    try { child = (this.o.fork ?? openWorker)(this.o.worker, this.o.home); }
    catch { this.reading = { state: 'unavailable' }; return; }
    this.child = child;
    this.reading = { state: 'measuring' };
    // Sem insistir: o que falhou só volta a ser tentado no próximo jogo.
    const lost = () => { if (this.child !== child) return; this.release(); this.reading = { state: 'unavailable' }; };
    child.once('error', lost);
    child.once('exit', lost);
    child.on('message', (message: FromWorker) => {
      if (this.child !== child) return;
      if ('failed' in message) lost();
      else this.reading = 'fps' in message ? { state: 'ready', fps: message.fps, ms: message.ms, graph: message.graph } : { state: 'measuring' };
    });
    const tell = async () => {
      const pids = await Promise.resolve().then(() => this.o.pids()).catch(() => []);
      if (this.child === child) send(child, { pids });
    };
    void tell();
    this.timer = setInterval(() => void tell(), this.o.poll ?? 5000);
    this.timer.unref();
  }
  stop() {
    const child = this.child;
    this.release();
    this.reading = { state: 'off' };
    if (!child) return;
    send(child, { stop: true });
    // Tempo para encerrar a sessão do Windows. Se travar, a próxima abertura encerra a que sobrou.
    const kill = setTimeout(() => child.kill(), 4000);
    kill.unref();
    child.once('exit', () => clearTimeout(kill));
  }
  private release() { clearInterval(this.timer); this.timer = undefined; this.child = undefined; }
}
function send(child: ChildProcess, message: ToWorker) { try { child.send(message, () => {}); } catch { /* o processo já saiu */ } }
