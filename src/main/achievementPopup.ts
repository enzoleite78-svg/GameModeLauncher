import { BrowserWindow, screen } from 'electron';
import type { Unlock } from './achievements';

// Janela do pop-up de conquistas (v1.1): sem foco, sem mouse e sempre no topo, num dos
// quatro cantos. Um pop-up por vez, ~5 s cada. Os sons são sintetizados aqui mesmo
// (nenhum áudio de terceiros): Steam toca um sino curto; Retrô, um arpejo 8-bit.

export type Corner = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';
export interface PopupOptions {
  corner(): Corner;
  /** Volume de 0 a 1. Zero com "Não perturbe" ou com os sons da interface desligados. */
  volume(): number;
  /** Converte o ícone gameimg:// em data: (a página do pop-up não acessa outros esquemas). */
  icon(url: string): Promise<string | undefined>;
}

const W = 380, H = 96, MARGIN = 24, SHOW_MS = 5200;

export class AchievementPopup {
  private win: BrowserWindow | null = null;
  private queue: Unlock[] = [];
  private showing = false;
  private timer?: NodeJS.Timeout;

  constructor(private readonly options: PopupOptions) {}

  push(unlock: Unlock) {
    // Muitas de uma vez (por exemplo, ao sincronizar offline): mostra no máximo 6.
    if (this.queue.length >= 6) return;
    this.queue.push(unlock);
    if (!this.showing) void this.next();
  }

  private window() {
    if (this.win && !this.win.isDestroyed()) return this.win;
    this.win = new BrowserWindow({
      width: W, height: H, frame: false, transparent: true, resizable: false, movable: false, focusable: false,
      skipTaskbar: true, alwaysOnTop: true, show: false, hasShadow: false,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, autoplayPolicy: 'no-user-gesture-required' },
    });
    this.win.setAlwaysOnTop(true, 'screen-saver');
    this.win.setIgnoreMouseEvents(true);
    this.win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    this.win.webContents.on('will-navigate', e => e.preventDefault());
    return this.win;
  }

  private async next() {
    const unlock = this.queue.shift();
    if (!unlock) { this.showing = false; this.win?.hide(); return; }
    this.showing = true;
    try {
      const icon = unlock.icon ? await this.options.icon(unlock.icon).catch(() => undefined) : undefined;
      const win = this.window();
      const area = screen.getPrimaryDisplay().workArea;
      const corner = this.options.corner();
      win.setBounds({
        x: corner.endsWith('left') ? area.x + MARGIN : area.x + area.width - W - MARGIN,
        y: corner.startsWith('top') ? area.y + MARGIN : area.y + area.height - H - MARGIN,
        width: W, height: H,
      });
      await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(popupHTML(unlock, icon, this.options.volume(), corner)));
      win.showInactive();
    } catch { /* Uma falha não trava a fila. */ }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.next(), SHOW_MS);
  }

  dispose() {
    clearTimeout(this.timer);
    this.queue = [];
    this.showing = false;
    this.win?.destroy();
    this.win = null;
  }
}

const GRADE = {
  bronze: { label: 'Troféu de bronze', color: '#d08a4c' }, silver: { label: 'Troféu de prata', color: '#c7d0dc' },
  gold: { label: 'Troféu de ouro', color: '#f2c94c' }, platinum: { label: 'Troféu de platina', color: '#b9e6ff' },
} as const;

const escape = (text: string) => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function popupHTML(u: Unlock, icon: string | undefined, volume: number, corner: Corner) {
  const retro = u.source === 'retro';
  const ps3 = u.source === 'rpcs3';
  const grade = ps3 ? GRADE[u.grade ?? 'bronze'] : undefined;
  const safeIcon = icon && /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(icon) ? icon : '';
  const label = grade ? grade.label : retro ? `Conquista RetroAchievements${u.points ? ` · ${u.points} pts` : ''}` : 'Conquista desbloqueada';
  const from = corner.endsWith('left') ? '-40px' : '40px';
  // Steam: sino curto em seno. Retrô: arpejo em onda quadrada, como um jogo de 8 bits.
  // PS3: dois toques graves e um brilho em triângulo, diferente dos outros dois.
  const notes = ps3 ? '[[392,.18,"triangle"],[587,.18,"triangle"],[1175,.7,"sine"]]'
    : retro ? '[[523,.07,"square"],[659,.07,"square"],[784,.07,"square"],[1047,.16,"square"]]'
    : '[[880,.5,"sine"],[1320,.6,"sine"]]';
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:">
<style>html,body{margin:0;background:transparent;overflow:hidden;font:14px 'Segoe UI',sans-serif;color:#f2f5fb}
.c{margin:8px;height:80px;box-sizing:border-box;display:flex;align-items:center;gap:14px;padding:0 16px 0 10px;border-radius:16px;
background:${ps3 ? 'linear-gradient(135deg,rgba(14,22,40,.97),rgba(6,8,16,.97))' : retro ? 'linear-gradient(135deg,rgba(40,16,58,.96),rgba(14,12,30,.96))' : 'linear-gradient(135deg,rgba(18,26,44,.96),rgba(10,13,22,.96))'};
border:1px solid ${grade ? grade.color : retro ? 'rgba(250,204,21,.45)' : 'rgba(255,255,255,.16)'};box-shadow:0 10px 30px rgba(0,0,0,.45);
animation:in .42s cubic-bezier(.2,1.3,.4,1) both, out .3s ease-in ${(SHOW_MS - 400) / 1000}s forwards}
@keyframes in{from{opacity:0;transform:translateX(${from}) scale(.96)}}
@keyframes out{to{opacity:0;transform:translateX(${from})}}
.i{width:60px;height:60px;border-radius:${retro ? '6px' : '10px'};flex:none;background:#1f2737 center/cover;${retro ? 'image-rendering:pixelated;' : ''}
display:grid;place-items:center;font-size:28px}
.t{min-width:0}.l{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:${grade ? grade.color : retro ? '#facc15' : '#7dd3fc'};font-weight:700}
.n{font-size:16px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.d{font-size:12.5px;color:#b9c2d3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}</style>
<div class="c"><div class="i"${safeIcon ? ` style="background-image:url('${safeIcon}')"` : ''}>${safeIcon ? '' : '🏆'}</div>
<div class="t"><div class="l">${escape(label)}</div><div class="n">${escape(u.title)}</div>
<div class="d">${escape(u.description || u.game)}</div></div></div>
<script>(()=>{const v=${Math.max(0, Math.min(1, volume))};if(!v)return;const a=new AudioContext(),g=a.createGain();g.gain.value=.25*v;g.connect(a.destination);
let t=a.currentTime+.05;for(const [f,d,w] of ${notes}){const o=a.createOscillator(),e=a.createGain();o.type=w;o.frequency.value=f;
e.gain.setValueAtTime(0,t);e.gain.linearRampToValueAtTime(w==='square'?.35:.6,t+.005);e.gain.exponentialRampToValueAtTime(.0001,t+d);
o.connect(e).connect(g);o.start(t);o.stop(t+d+.02);t+=w==='square'?d*.9:w==='triangle'?d*.8:.12}})()</script>`;
}
