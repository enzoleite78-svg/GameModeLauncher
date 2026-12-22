// Aba Discord (v1.2): o site oficial numa WebContentsView com sessão própria. Sem Node e sem preload.
// Só o microfone (e notificações) é liberado, e só para o Discord. A vista é criada ao abrir a aba
// e destruída ao sair, exceto em chamada: aí continua em segundo plano até o usuário encerrar.
import { dialog, session, shell, WebContentsView, type BrowserWindow, type Session } from 'electron';
import type { Rect } from './detailsView';

export const DISCORD_PARTITION = 'persist:discord';
export const DISCORD_HOME = 'https://discord.com/app';

import type { DiscordState } from '../shared/types';
type DiscordPhase = DiscordState['phase'];

/** Hosts em que a navegação principal pode acontecer. */
export function discordHost(url: string) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
    return /^(?:[a-z0-9-]+\.)*(?:discord\.com|discordapp\.com)$/i.test(u.hostname);
  } catch { return false; }
}

/** Decide uma permissão pedida pelo site. Câmera e tela ficam negadas. */
export function allowPermission(permission: string, origin: string, media?: { mediaTypes?: string[] }) {
  if (!discordHost(origin)) return false;
  if (permission === 'notifications' || permission === 'clipboard-sanitized-write') return true;
  if (permission === 'media') {
    const types = media?.mediaTypes ?? [];
    return types.length > 0 && types.every(t => t === 'audio');
  }
  return false;
}

// O Discord recusa navegadores desconhecidos; o "Electron/x" e o nome do app saem do agente.
export function chromeAgent(agent: string) {
  return agent.replace(/\s(?:Electron|gamemodelauncher|GameModeLauncher)\/\S+/gi, '');
}

let prepared: Session | undefined;
function prepareSession(onMic: () => void) {
  if (prepared) return prepared;
  const ses = session.fromPartition(DISCORD_PARTITION);
  ses.setUserAgent(chromeAgent(ses.getUserAgent()));
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const ok = allowPermission(permission, details.requestingUrl ?? wc.getURL(), details as { mediaTypes?: string[] });
    if (ok && permission === 'media') onMic();
    callback(ok);
  });
  ses.setPermissionCheckHandler((_wc, permission, origin, details) =>
    allowPermission(permission, origin, details as { mediaTypes?: string[] }));
  ses.setDevicePermissionHandler(() => false);
  ses.setDisplayMediaRequestHandler((_request, callback) => callback({}));
  ses.on('will-download', event => event.preventDefault());
  prepared = ses;
  return ses;
}

// Teclas especiais do teclado virtual aceitas dentro do site. O resto é texto, um caractere por vez.
const siteKeys: Record<string, string> = { Backspace: 'Backspace', Enter: 'Enter', Tab: 'Tab', Escape: 'Escape', Left: 'Left', Right: 'Right', Up: 'Up', Down: 'Down' };

// Roda num mundo isolado do site e só responde "um campo de texto recebeu um clique". Não lê o que há nele.
const watchField = `new Promise(resolve => {
  const editable = () => {
    let el = document.activeElement;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
    if (!el) return false;
    if (el.isContentEditable || el.tagName === 'TEXTAREA') return true;
    return el.tagName === 'INPUT' && /^(text|search|email|password|tel|url|number)$/.test(el.type) && !el.readOnly && !el.disabled;
  };
  const check = event => {
    const target = event.target;
    // O foco do clique só está pronto depois dos tratadores do próprio site.
    setTimeout(() => {
      const el = document.activeElement;
      if (editable() && el && target instanceof Node && (el.contains(target) || target.contains(el) || (target.closest && target.closest('label')))) {
        removeEventListener('pointerup', check, true);
        resolve(true);
      }
    }, 60);
  };
  addEventListener('pointerup', check, true);
})`;

export class DiscordView {
  /** Clique feito pelo controle: só ele chama o teclado virtual. */
  padClick: () => boolean = () => false;
  private typing = false;
  private watch = 0;

  private view: WebContentsView | null = null;
  private attached = false;
  private wanted = false;
  /** O microfone foi liberado nesta vista: sinal de chamada de voz. */
  private mic = false;
  private audibleAt = 0;
  private phase: DiscordPhase = 'closed';

  constructor(private win: () => BrowserWindow | null, private send: (s: DiscordState) => void,
    private now: () => number = Date.now) {}

  /** Em chamada: microfone liberado ou áudio tocando no último minuto. */
  get inCall() {
    const wc = this.view?.webContents;
    if (!wc || wc.isDestroyed()) return false;
    return this.mic || wc.isCurrentlyAudible() || this.now() - this.audibleAt < 60_000;
  }

  /** O usuário está usando o Discord (teclado e modo mouse dentro do site). */
  private engaged = false;
  get focused() {
    const wc = this.view?.webContents;
    return !!wc && !wc.isDestroyed() && this.attached && this.engaged;
  }

  state(): DiscordState {
    const wc = this.view?.webContents;
    return { phase: this.view ? this.phase : 'closed', focused: this.focused, typing: this.typing, call: this.inCall,
      background: !!this.view && !this.attached, title: wc && !wc.isDestroyed() ? wc.getTitle() : '' };
  }

  private update(phase?: DiscordPhase) {
    if (phase) this.phase = phase;
    this.send(this.state());
  }

  private async external(url: string) {
    let target: URL;
    try { target = new URL(url); } catch { return; }
    if (target.protocol !== 'https:' && target.protocol !== 'http:') return;
    const win = this.win();
    const options = { type: 'question' as const, buttons: ['Cancelar', 'Abrir no navegador'], defaultId: 0, cancelId: 0,
      title: 'Link externo', message: 'Abrir este link no navegador do Windows?', detail: target.host };
    const { response } = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
    if (response === 1) await shell.openExternal(target.href).catch(() => {});
  }

  private create() {
    prepareSession(() => { this.mic = true; this.update(); });
    const view = new WebContentsView({ webPreferences: {
      partition: DISCORD_PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true,
      allowRunningInsecureContent: false, spellcheck: true, backgroundThrottling: false,
    } });
    view.setBackgroundColor('#313338');
    const wc = view.webContents;
    wc.setWindowOpenHandler(({ url }) => {
      if (discordHost(url)) void wc.loadURL(url).catch(() => {});
      else void this.external(url);
      return { action: 'deny' };
    });
    // Só a navegação principal fica presa ao Discord. Captcha e login usam subquadros e continuam.
    const guard = (event: Electron.Event, url: string, _inPlace?: boolean, isMainFrame = true) => {
      if (!isMainFrame || discordHost(url)) return;
      event.preventDefault();
      void this.external(url);
    };
    wc.on('will-navigate', (event) => guard(event, event.url, false, event.isMainFrame));
    wc.on('will-redirect', (event) => guard(event, event.url, false, event.isMainFrame));
    wc.on('did-start-loading', () => this.update(this.phase === 'ready' ? 'ready' : 'loading'));
    wc.on('did-stop-loading', () => { this.update('ready'); this.watchFields(wc); });
    wc.on('page-title-updated', () => this.update());
    // Clicar no site também entra; clicar no launcher sai.
    wc.on('focus', () => { this.engaged = true; this.update(); });
    wc.on('blur', () => { this.engaged = false; this.update(); });
    wc.on('audio-state-changed', () => { if (wc.isCurrentlyAudible()) this.audibleAt = this.now(); this.update(); });
    wc.on('did-fail-load', (_e, code, _d, _u, isMainFrame) => { if (isMainFrame && code !== -3) this.update('error'); });
    wc.on('render-process-gone', () => this.update('error'));
    wc.on('before-input-event', (event, input) => {
      // Esc devolve o controle ao launcher. Dentro do Discord, Esc continua fechando menus com Shift+Esc.
      if (input.type === 'keyDown' && input.key === 'Escape' && !input.shift) {
        event.preventDefault();
        this.release();
      }
    });
    this.view = view;
    this.phase = 'loading';
    void wc.loadURL(DISCORD_HOME).catch(() => this.update('error'));
    return view;
  }

  private watchFields(wc: Electron.WebContents) {
    const turn = ++this.watch;
    const again = () => { if (turn === this.watch && !wc.isDestroyed()) this.watchFields(wc); };
    void wc.executeJavaScriptInIsolatedWorld(1003, [{ code: watchField }]).then(() => {
      if (turn !== this.watch) return;
      if (this.attached && !this.typing && this.padClick()) this.openKeyboard();
      again();
    }).catch(() => { /* a página mudou: o próximo carregamento arma de novo */ });
  }

  private openKeyboard() {
    this.typing = true;
    this.engaged = false;
    const win = this.win();
    if (win && !win.isDestroyed()) win.webContents.focus();
    this.update();
  }

  /** Teclado virtual do launcher escrevendo no campo que está com o cursor no site. */
  async key(token: unknown) {
    const wc = this.view?.webContents;
    if (!this.typing || !wc || wc.isDestroyed() || !this.attached || typeof token !== 'string') return false;
    const special = Object.hasOwn(siteKeys, token) ? siteKeys[token] : undefined;
    if (!special) {
      if (token.length > 2 || [...token].length !== 1 || token.charCodeAt(0) < 32) return false;
      await wc.insertText(token);
      return true;
    }
    wc.sendInputEvent({ type: 'keyDown', keyCode: special });
    if (special === 'Enter') wc.sendInputEvent({ type: 'char', keyCode: '\r' });
    wc.sendInputEvent({ type: 'keyUp', keyCode: special });
    return true;
  }

  /** Fecha o teclado e devolve o mouse do controle ao site. */
  endTyping() {
    if (!this.typing) return;
    this.typing = false;
    if (!this.engage()) this.update();
  }

  /** Mostra a vista no espaço reservado pela aba. */
  show(rect: Rect) {
    const win = this.win();
    if (!win) return false;
    this.wanted = true;
    const view = this.view ?? this.create();
    if (!this.attached) {
      win.contentView.addChildView(view);
      this.attached = true;
    }
    view.setBounds({ x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) });
    this.update();
    return true;
  }

  /** Sai da aba: destrói a vista, ou a mantém em segundo plano durante uma chamada. */
  hide() {
    this.wanted = false;
    this.detach();
    if (this.view && !this.inCall) this.destroy();
    else this.update();
  }

  /** Tampa temporária (perfil, notificações): só desanexa. */
  cover() { this.detach(); this.update(); }

  private detach() {
    const win = this.win();
    if (this.view && this.attached && win && !win.isDestroyed()) win.contentView.removeChildView(this.view);
    if (this.attached && win && !win.isDestroyed()) win.webContents.focus();
    this.attached = false;
    this.engaged = false;
    this.typing = false;
  }

  /** Encerra de vez (botão "Encerrar Discord" ou opção desligada). */
  destroy() {
    this.detach();
    const view = this.view;
    this.view = null;
    this.mic = false;
    this.audibleAt = 0;
    if (view && !view.webContents.isDestroyed()) view.webContents.close();
    this.phase = 'closed';
    this.update();
  }

  /** Passa o foco para dentro do Discord (digitar e clicar). */
  engage() {
    const wc = this.view?.webContents;
    if (!wc || wc.isDestroyed() || !this.attached) return false;
    this.engaged = true;
    wc.focus();
    this.update();
    return true;
  }

  /** Devolve o foco ao launcher (Esc, B segurado ou botão). */
  release() {
    this.engaged = false;
    const win = this.win();
    if (win && !win.isDestroyed()) win.webContents.focus();
    this.update();
  }

  command(cmd: unknown, amount?: unknown) {
    const wc = this.view?.webContents;
    if (!wc || wc.isDestroyed() || !this.attached) return;
    if (cmd === 'reload') void wc.loadURL(DISCORD_HOME).catch(() => this.update('error'));
    else if (cmd === 'scroll' && typeof amount === 'number' && Number.isFinite(amount)) {
      const delta = Math.round(Math.max(-2000, Math.min(2000, amount)));
      // Rola a área sob o centro da vista, num mundo isolado do site.
      void wc.executeJavaScriptInIsolatedWorld(1002, [{ code: `(() => {
        let el = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
        const fits = e => e && e.scrollHeight > e.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(e).overflowY);
        while (el && !fits(el)) el = el.parentElement;
        (el || document.scrollingElement || document.documentElement).scrollBy({ top: ${delta}, behavior: 'instant' });
      })()` }]).catch(() => {});
    }
  }

  get open() { return !!this.view; }
  get visible() { return this.attached && this.wanted; }
}
