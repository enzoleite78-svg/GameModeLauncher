// Aba Detalhes: site do usuário numa WebContentsView isolada (sessão própria, sem Node, sem preload,
// permissões e downloads negados, navegação presa à mesma origem).
import { session, shell, WebContentsView, type BrowserWindow } from 'electron';
import { guideURL } from '../shared/backlog';

export interface DetailsState { loading: boolean; error: boolean; canBack: boolean; canForward: boolean; title: string }
export interface Rect { x: number; y: number; width: number; height: number }

const PARTITION = 'persist:details';
let prepared = false;

function prepareSession() {
  if (prepared) return;
  prepared = true;
  const ses = session.fromPartition(PARTITION);
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  ses.setDevicePermissionHandler(() => false);
  ses.on('will-download', event => event.preventDefault());
}

export function validRect(r: unknown): r is Rect {
  const v = r as Rect;
  return !!v && ['x', 'y', 'width', 'height'].every(k => Number.isFinite(v[k as keyof Rect])) &&
    v.width > 0 && v.height > 0 && v.width < 20000 && v.height < 20000;
}

export class DetailsView {
  private view: WebContentsView | null = null;
  private origin = '';
  private url = '';
  private attached = false;
  private failed = false;

  constructor(private win: () => BrowserWindow | null, private send: (s: DetailsState) => void) {}

  private state(extra: Partial<DetailsState> = {}) {
    const wc = this.view?.webContents;
    if (!wc) return;
    this.send({ loading: wc.isLoading(), error: false, canBack: wc.navigationHistory.canGoBack(),
      canForward: wc.navigationHistory.canGoForward(), title: wc.getTitle(), ...extra });
  }

  private external(url: string) {
    const safe = guideURL(url);
    if (safe) void shell.openExternal(safe).catch(() => {});
  }

  private sameOrigin(url: string) {
    try { return new URL(url).origin === this.origin; } catch { return false; }
  }

  private create() {
    prepareSession();
    const view = new WebContentsView({ webPreferences: {
      partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true,
      allowRunningInsecureContent: false, spellcheck: false, autoplayPolicy: 'document-user-activation-required',
    } });
    view.setBackgroundColor('#07090d');
    const wc = view.webContents;
    wc.setWindowOpenHandler(({ url }) => {
      if (this.sameOrigin(url)) void wc.loadURL(url).catch(() => {});
      else this.external(url);
      return { action: 'deny' };
    });
    const guard = (event: Electron.Event, url: string) => {
      if (this.sameOrigin(url)) return;
      event.preventDefault();
      this.external(url);
    };
    wc.on('will-navigate', guard);
    wc.on('will-redirect', guard);
    // O launcher fica com o foco (controle e teclado); só um clique do mouse leva o foco para o site.
    let clicked = 0;
    const keep = () => { if (Date.now() - clicked > 800 && !this.win()?.webContents.isFocused()) this.win()?.webContents.focus(); };
    for (const ev of ['dom-ready', 'did-stop-loading', 'focus'] as const) wc.on(ev as 'focus', () => { setTimeout(keep, 0); setTimeout(keep, 150); });
    wc.on('before-mouse-event', (_e, mouse) => { if (mouse.type === 'mouseDown') clicked = Date.now(); });
    wc.on('did-start-loading', () => { this.failed = false; this.state({ loading: true }); });
    wc.on('did-stop-loading', () => this.state());
    wc.on('page-title-updated', () => this.state());
    wc.on('did-navigate', () => this.state());
    wc.on('did-navigate-in-page', () => this.state());
    wc.on('did-fail-load', (_e, code, _desc, _url, isMainFrame) => {
      if (isMainFrame && code !== -3) { this.failed = true; this.state({ loading: false, error: true }); }
    });
    wc.on('before-input-event', (event, input) => {
      // Esc sai da aba mesmo com o foco dentro do site.
      if (input.type === 'keyDown' && input.key === 'Escape') {
        event.preventDefault();
        this.win()?.webContents.send('details:exit');
        this.win()?.webContents.focus();
      }
    });
    wc.on('render-process-gone', () => { this.failed = true; this.state({ loading: false, error: true }); });
    this.view = view;
    return view;
  }

  show(url: string, rect: Rect) {
    const win = this.win();
    if (!win) return;
    const view = this.view ?? this.create();
    if (!this.attached) {
      win.contentView.addChildView(view);
      this.attached = true;
    }
    view.setBounds({ x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) });
    if (url !== this.url) {
      this.url = url;
      this.origin = new URL(url).origin;
      view.webContents.navigationHistory.clear();
      void view.webContents.loadURL(url).catch(() => {});
    } else if (this.failed) view.webContents.reload();
    else this.state();
    win.webContents.focus();
  }

  hide() {
    const win = this.win();
    if (this.view && this.attached && win && !win.isDestroyed()) win.contentView.removeChildView(this.view);
    this.attached = false;
    if (win && !win.isDestroyed()) win.webContents.focus();
  }

  command(cmd: unknown, amount?: unknown) {
    const wc = this.view?.webContents;
    if (!wc || !this.attached) return;
    if (cmd === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
    else if (cmd === 'forward' && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
    else if (cmd === 'reload') {
      if (wc.getURL()) wc.reload(); else void wc.loadURL(this.url).catch(() => {});
    } else if (cmd === 'scroll' && typeof amount === 'number' && Number.isFinite(amount)) {
      // Rola o elemento rolável sob o centro da vista (ou a página), num mundo isolado do site.
      const delta = Math.round(Math.max(-2000, Math.min(2000, amount)));
      void wc.executeJavaScriptInIsolatedWorld(1001, [{ code: `(() => {
        let el = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
        const fits = e => e && e.scrollHeight > e.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(e).overflowY);
        while (el && !fits(el)) el = el.parentElement;
        (el || document.scrollingElement || document.documentElement).scrollBy({ top: ${delta}, behavior: 'instant' });
      })()` }]).catch(() => {});
    }
  }

  /** Endereço trocado nas Configurações: descartar o histórico antigo. */
  reset() {
    this.hide();
    this.view?.webContents.close();
    this.view = null;
    this.url = '';
    this.failed = false;
  }
}
