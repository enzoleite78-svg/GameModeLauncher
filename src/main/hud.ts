// Medidor por cima do jogo. Uma janela transparente, sem foco e sem clique, que só existe com o jogo aberto.
// Lê uma vez por segundo o que o nível escolhido mostra; o resto fica parado.
import { BrowserWindow, screen } from 'electron';
import path from 'node:path';
import type { FpsAccess } from '../shared/fps';
import { isMeterKey, meterBounds, meterRows, shownItems, validMeter, type Area, type MeterFrame, type MeterItem, type MeterSettings } from '../shared/meter';
import type { MeterReply } from '../shared/quickPanel';
import type { Settings } from '../shared/settings';
import type { FpsMonitor } from './fps';
import type { FpsAccess as Permission } from './fpsAccess';
import type { PlayingGame } from './performance';
import type { QuickPanelService } from './quickPanel';
import { topWindows, type TopWindow } from './native/windows';

const detailed: readonly MeterItem[] = ['cpuMhz', 'gpu', 'gpuTemp', 'gpuMhz', 'gpuWatts', 'fan', 'vram'];
const HISTORY = 120, LOCATE = 5000;

export interface MeterWindow { contents: Electron.WebContents; send(frame: MeterFrame): void; place(area: Area): void; show(on: boolean): void; close(): void }
interface Options {
  settings(): MeterSettings;
  game(): PlayingGame | undefined;
  /** Processos do jogo: servem para a tela onde ele está e para o FPS. */
  pids(game: PlayingGame): Promise<number[]>;
  sensors: Pick<QuickPanelService, 'meter' | 'closeMeter'>;
  fps: Pick<FpsMonitor, 'start' | 'stop' | 'read'>;
  access(): FpsAccess['state'];
  /** Menu de pausa aberto ou launcher na frente do jogo. */
  hidden(): boolean;
  window(closed: () => void, ready: () => void): MeterWindow;
  /** Área da tela do jogo, em DIP. `last` evita trocar de tela à toa. */
  area(pids: ReadonlySet<number>, last?: Area): Area;
}

export class Hud {
  private view?: MeterWindow;
  private timer?: NodeJS.Timeout;
  private start?: number;
  /** Jogo em que a janela caiu: só tenta de novo no próximo. */
  private lost?: number;
  private ready = false;
  private area?: Area;
  private locatedAt = -Infinity;
  private locating = false;
  private allowed = false;
  private graph: number[] = [];
  private seen?: unknown;
  private last?: MeterFrame;
  private current = new Set<number>();
  constructor(private o: Options) {}

  get contents() { return this.view?.contents; }
  /** Lista já conhecida: o contador de FPS pergunta com frequência e não pode varrer o PC a cada vez. */
  get pids() { return [...this.current]; }
  frame() { return this.last; }

  /** Abre, fecha ou ajusta conforme o jogo e a escolha da pessoa. Pode ser chamado quantas vezes for. */
  sync() {
    const game = this.o.game(), items = shownItems(this.o.settings());
    if (!game || !items.length) { this.close(); return; }
    if (this.lost === game.start) return;
    if (this.view && this.start === game.start) { this.count(); this.tick(); return; }
    this.close();
    this.start = game.start;
    this.allowed = this.o.access() === 'ready';
    let own: MeterWindow | undefined;
    own = this.view = this.o.window(() => { if (this.view === own) { this.close(); this.lost = game.start; } }, () => { if (this.view === own) { this.ready = true; this.tick(); } });
    this.timer = setInterval(() => this.tick(), 1000);
    this.timer.unref?.();
    void this.locate(game);
  }
  /** Depois de ativar ou remover a permissão do FPS. */
  accessChanged() { this.allowed = this.o.access() === 'ready'; if (this.view) this.count(); }
  close() {
    const view = this.view;
    this.view = undefined;
    clearInterval(this.timer);
    if (!view) return;
    this.ready = false;
    this.start = this.area = this.last = this.seen = undefined;
    this.locatedAt = -Infinity;
    this.graph = [];
    this.current.clear();
    this.o.fps.stop();
    this.o.sensors.closeMeter();
    view.close();
  }

  private count() {
    const items = shownItems(this.o.settings()), wanted = this.allowed && (items.includes('fps') || items.includes('graph'));
    // Começa depois da primeira busca, já sabendo os processos do jogo.
    // Um contador que falhou fica indisponível até o próximo jogo.
    if (!wanted) this.o.fps.stop(); else if (this.area && this.o.fps.read().state === 'off') this.o.fps.start();
  }
  private async locate(game: PlayingGame) {
    if (this.locating) return;
    this.locating = true;
    this.locatedAt = Date.now();
    const pids = await this.o.pids(game).catch(() => []);
    this.locating = false;
    if (!this.view || this.start !== game.start) return;
    this.current = new Set(pids);
    this.area = this.o.area(this.current, this.area);
    this.count();
  }
  private tick() {
    const game = this.o.game();
    if (!this.view) return;
    if (!game || game.start !== this.start) { this.close(); return; }
    if (Date.now() - this.locatedAt >= LOCATE) void this.locate(game);
    const s = this.o.settings(), items = shownItems(s), fps = this.o.fps.read();
    const values = this.o.sensors.meter(items.some(id => detailed.includes(id)));
    // A cada leitura nova entram os quadros do último segundo.
    if (fps !== this.seen) { this.seen = fps; this.graph = fps.graph ? [...this.graph, ...fps.graph].slice(-HISTORY) : []; }
    const frame: MeterFrame = { rows: meterRows(items, { ...values, fps, now: new Date() }), corner: s.meterCorner, size: s.meterSize,
      ...items.includes('graph') && this.graph.length > 1 && { graph: this.graph } };
    this.last = frame;
    const on = this.ready && !!this.area && (frame.rows.length > 0 || !!frame.graph) && !this.o.hidden();
    if (on) { this.view.place(meterBounds(frame, this.area!)); this.view.send(frame); }
    this.view.show(on);
  }
}

/** Pedidos da aba Desempenho. Só aceita os ajustes do medidor e as três perguntas da permissão. */
export async function meterCommand(command: object, o: { save(patch: Partial<MeterSettings>): Promise<Settings>; access: Pick<Permission, 'state' | 'enable' | 'disable'>; hud: Pick<Hud, 'sync' | 'accessChanged'> }): Promise<MeterReply & { settings?: Settings; error?: string }> {
  const { meter, fps } = command as { meter?: unknown; fps?: unknown };
  if (meter !== undefined) {
    const list = meter && typeof meter === 'object' ? Object.entries(meter) : [];
    if (!list.length || !list.every(([key, value]) => isMeterKey(key) && validMeter(key, value))) return { error: 'Ajuste do medidor inválido.' };
    const settings = await o.save(meter as Partial<MeterSettings>);
    o.hud.sync();
    return { settings };
  }
  if (fps !== 'state' && fps !== 'enable' && fps !== 'disable') return {};
  const { error, ...fpsAccess } = await o.access[fps]() as Awaited<ReturnType<Permission['enable']>>;
  if (fps !== 'state') o.hud.accessChanged();
  return { fpsAccess, error };
}

/** Janela de verdade. `offscreen` só nas capturas de tela do projeto. */
export function meterWindow(url: string, offscreen: boolean, closed: () => void, ready: () => void): MeterWindow {
  const win = new BrowserWindow({
    width: 120, height: 40, show: false, focusable: false, frame: false, transparent: true, backgroundColor: '#00000000', skipTaskbar: true, resizable: false, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, '../preload/index.cjs'), sandbox: true, contextIsolation: true, offscreen },
  });
  win.setIgnoreMouseEvents(true);
  win.setAlwaysOnTop(true, 'screen-saver');
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.on('render-process-gone', () => { if (!win.isDestroyed()) win.destroy(); });
  win.once('closed', closed);
  win.webContents.once('did-finish-load', ready);
  void win.loadURL(url).catch(() => { if (!win.isDestroyed()) win.destroy(); });
  return {
    contents: win.webContents,
    send: frame => win.webContents.send('quick:hud', frame),
    place(area) { const now = win.getBounds(); if (now.x !== area.x || now.y !== area.y || now.width !== area.width || now.height !== area.height) win.setBounds(area); },
    show(on) { if (offscreen || on === win.isVisible()) return; if (on) win.showInactive(); else win.hide(); },
    close() { if (!win.isDestroyed()) win.destroy(); },
  };
}

/** A maior janela do jogo decide a tela. Com duas do mesmo tamanho (Wii U e 3DS), fica na tela em que já estava. */
export function gameWindow(windows: TopWindow[], areaOf: (w: TopWindow) => Area, last?: Area) {
  const size = (w: TopWindow) => (w.width ?? 0) * (w.height ?? 0), sorted = windows.filter(w => size(w) > 0).sort((a, b) => size(b) - size(a));
  const big = sorted.filter(w => size(w) >= size(sorted[0]) * .9);
  return big.find(w => { const a = areaOf(w); return !!last && a.x === last.x && a.y === last.y; }) ?? big[0];
}
export function gameArea(pids: ReadonlySet<number>, fallback: () => Area, last?: Area): Area {
  const areaOf = (w: TopWindow) => screen.getDisplayNearestPoint(screen.screenToDipPoint({ x: Math.round((w.x ?? 0) + (w.width ?? 0) / 2), y: Math.round((w.y ?? 0) + (w.height ?? 0) / 2) })).bounds;
  const window = gameWindow(topWindows(pids), areaOf, last);
  // Sem janela à vista (abrindo ou minimizado): continua onde estava.
  return window ? areaOf(window) : last ?? fallback();
}
/** Números inventados para as capturas de tela do projeto. */
export const demoMeter = { cpu: 24, ram: 58, battery: { percent: 76, charging: false },
  performance: { cpuMhz: 4280, gpu: 71, vram: { used: 6.4 * 2 ** 30, total: 12 * 2 ** 30 }, gpuTemp: 62, gpuMhz: 2610, gpuWatts: 148, fan: { percent: 38 } },
  fps: { state: 'ready' as const, fps: 118, ms: 8.5, graph: Array.from({ length: 30 }, (_, i) => i === 21 ? 19 : 8 + i % 4 * .4) } };
