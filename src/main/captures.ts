// Capturas de tela (F11 durante o jogo): arquivos em Imagens/<launcher>/<jogo>/, miniaturas e toast sem foco.
import { app, BrowserWindow, desktopCapturer, nativeImage, screen, shell } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { externalId } from '../shared/stores';
import { gameKey } from '../shared/retro';
import { captureFile, captureName, folderName } from '../shared/settings';
import type { CatalogStore } from './catalog';

export interface CaptureItem { file: string; time: number }

export class Captures {
  private toastWin: BrowserWindow | null = null;
  private toastTimer: NodeJS.Timeout | undefined;
  private busy = false;

  constructor(private catalog: CatalogStore, private thumbs: string, private nameOf: (appId: number) => string | undefined, private sound: () => Promise<{ on: boolean; volume: number; file: string | null }>) {}

  base() {
    return this.catalog.capturesDir ?? path.join(app.getPath('pictures'), app.getName() === 'launcher' ? 'Launcher' : app.getName());
  }

  /** Pasta do jogo pelo nome da Steam (estável mesmo com título manual). */
  dir(appId: number) {
    return path.join(this.base(), folderName(this.nameOf(appId) ?? '', appId));
  }

  // Os ids retrô são resolvidos pelo catálogo e usam o título original da captura F11.
  private targetDir(id: number | string) {
    if (typeof id === 'number' && Number.isSafeInteger(id) && id > 0) return this.dir(id);
    // IDs externos ganham pastas próprias, sem dois-pontos nem dependência do título manual.
    if(externalId(id))return path.join(this.base(),'PC',id.split(':')[0],'jogo-'+id.split(':')[1]);
    const game = gameKey(id) && this.catalog.retro.games.find(g => g.id === id);
    if (!game) throw new Error('Jogo inválido.');
    return this.retroDir(game.title);
  }

  // Somente pastas associadas aos jogos conhecidos entram no backup opcional.
  backupDirectories(ids:(number|string)[]) {
    return ids.flatMap(id=>{try{return [this.targetDir(id)];}catch{return [];}});
  }

  private file(appId: number | string, name: unknown) {
    if (!captureFile(name)) throw new Error('Captura inválida.');
    const dir = this.targetDir(appId);
    const file = path.join(dir, name);
    if (path.dirname(file) !== dir) throw new Error('Captura inválida.');
    return file;
  }

  async list(appId: number | string): Promise<CaptureItem[]> {
    const dir = this.targetDir(appId);
    let names: string[];
    try { names = await fs.readdir(dir); } catch { return []; }
    const items = await Promise.all(names.filter(n => captureFile(n)).map(async file => {
      try {
        const st = await fs.lstat(path.join(dir, file));
        return st.isFile() ? { file, time: st.mtimeMs } : null;
      } catch { return null; }
    }));
    return items.filter((i): i is CaptureItem => !!i).sort((a, b) => b.time - a.time);
  }

  async openFolder(appId: number | string) {
    const dir = this.targetDir(appId);
    await fs.mkdir(dir, { recursive: true });
    const error = await shell.openPath(dir);
    if (error) throw new Error('Não foi possível abrir a pasta.');
  }

  async remove(appId: number, name: string) {
    const file = this.file(appId, name);
    await shell.trashItem(file);
    await fs.rm(this.thumbPath(appId, name), { force: true }).catch(() => {});
  }

  private thumbPath(appId: number | string, name: string) {
    return path.join(this.thumbs, externalId(appId)?appId.replace(':','_'):String(appId), name + '.jpg');
  }

  /** gameimg://capture/<appid>/<arquivo>[?thumb=1] */
  async serve(url: URL): Promise<Response | null> {
    if (url.hostname !== 'capture') return null;
    const [, first, second, third, extra] = url.pathname.split('/');
    if (extra !== undefined || first !== 'retro' && first !== 'pc' && third !== undefined) return new Response(null, { status: 400 });
    const raw = first === 'retro' || first === 'pc' ? third : second;
    let name: string;
    try { name = decodeURIComponent(raw ?? ''); } catch { return new Response(null, { status: 400 }); }
    let appId: number|string;
    try {
      appId = first === 'pc' ? decodeURIComponent(second??'') : first === 'retro' ? second : Number(first);
      if(first==='pc'&&!externalId(appId))return new Response(null,{status:400});
    } catch { return new Response(null,{status:400}); }
    let file: string;
    try { file = this.file(appId, name); } catch { return new Response(null, { status: 400 }); }
    try {
      const st = await fs.lstat(file);
      if (!st.isFile() || st.size > 32 * 1024 ** 2) return new Response(null, { status: 404 });
      if (url.searchParams.get('thumb') !== '1') {
        const type = /\.png$/i.test(name) ? 'image/png' : 'image/jpeg';
        return new Response(new Uint8Array(await fs.readFile(file)), { headers: { 'content-type': type, 'cache-control': 'no-cache' } });
      }
      const thumb = this.thumbPath(appId, name);
      const cached = await fs.stat(thumb).catch(() => null);
      if (!cached || cached.mtimeMs < st.mtimeMs) {
        const image = nativeImage.createFromPath(file);
        if (image.isEmpty()) return new Response(null, { status: 415 });
        const size = image.getSize();
        const small = size.width > 480 ? image.resize({ width: 480, quality: 'good' }) : image;
        await fs.mkdir(path.dirname(thumb), { recursive: true });
        await fs.writeFile(thumb, small.toJPEG(82));
      }
      return new Response(new Uint8Array(await fs.readFile(thumb)), { headers: { 'content-type': 'image/jpeg' } });
    } catch {
      return new Response(null, { status: 404 });
    }
  }

  /** Pasta das capturas de um jogo retrô (v0.5): <base>/Retrô/<título>. Usada pelo F11 e pela galeria. */
  retroDir(title: string) {
    return path.join(this.base(), 'Retrô', folderName(title, 0));
  }

  /**
   * Captura a tela onde está o cursor (onde o jogo roda) e salva em PNG.
   * `target`: appId da Steam ou, no Retrô, o título do jogo ({ retro }).
   */
  async capture(target: number | string | { retro: string }, monitor?: Electron.Display) {
    if (this.busy) return;
    this.busy = true;
    try {
      const display = monitor ?? screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      const { width, height } = display.size;
      const scale = display.scaleFactor;
      const sources = await desktopCapturer.getSources({ types: ['screen'],
        thumbnailSize: { width: Math.round(width * scale), height: Math.round(height * scale) } });
      const source = sources.find(s => s.display_id === String(display.id)) ?? sources[0];
      const image = source?.thumbnail;
      if (!image || image.isEmpty()) throw new Error('vazia');
      const dir = typeof target !== 'object' ? this.targetDir(target) : this.retroDir(target.retro);
      await fs.mkdir(dir, { recursive: true });
      const stem = captureName(new Date());
      let file = path.join(dir, stem + '.png');
      for (let i = 2; await fs.stat(file).then(() => true, () => false); i++) file = path.join(dir, `${stem} (${i}).png`);
      await fs.writeFile(file, image.toPNG());
      this.toast(isBlack(image) ? 'Captura salva, mas saiu preta. Use o modo janela sem bordas no jogo.' : 'Captura salva', !isBlack(image));
    } catch {
      this.toast('Não foi possível salvar a captura.', false);
    } finally {
      this.busy = false;
    }
  }

  /** Janela pequena, sem foco e sempre no topo: não tira o jogo de primeiro plano. */
  private toast(text: string, ok: boolean) {
    if (this.catalog.settings.doNotDisturb) return;
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const w = 340, h = 64;
    if (!this.toastWin || this.toastWin.isDestroyed()) {
      this.toastWin = new BrowserWindow({
        width: w, height: h, frame: false, transparent: true, resizable: false, movable: false, focusable: false,
        skipTaskbar: true, alwaysOnTop: true, show: false, hasShadow: false,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, autoplayPolicy: 'no-user-gesture-required' },
      });
      this.toastWin.setAlwaysOnTop(true, 'screen-saver');
      this.toastWin.setIgnoreMouseEvents(true);
      this.toastWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      this.toastWin.webContents.on('will-navigate', e => e.preventDefault());
    }
    this.toastWin.setBounds({ x: area.x + area.width - w - 24, y: area.y + 24, width: w, height: h });
    void this.sound().then(({ on, volume, file }) => this.toastWin?.loadURL('data:text/html;charset=utf-8,' +
      encodeURIComponent(toastHTML(text, ok, on ? volume / 100 : 0, file))))
      .then(() => this.toastWin?.showInactive()).catch(() => {});
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toastWin?.hide(), ok ? 2200 : 4200);
  }

  dispose() {
    clearTimeout(this.toastTimer);
    this.toastWin?.destroy();
    this.toastWin = null;
  }
}

/** Tela cheia exclusiva costuma devolver um quadro todo preto. */
function isBlack(image: Electron.NativeImage) {
  const small = image.resize({ width: 64 });
  const px = small.toBitmap();
  for (let i = 0; i < px.length; i += 4) if (px[i] > 8 || px[i + 1] > 8 || px[i + 2] > 8) return false;
  return true;
}

function toastHTML(text: string, ok: boolean, volume: number, file: string | null) {
  const safe = text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; media-src data:">
<style>html,body{margin:0;background:transparent;overflow:hidden;font:600 15px 'Segoe UI',sans-serif;color:#f2f5fb}
div{margin:6px;height:52px;box-sizing:border-box;display:flex;align-items:center;gap:12px;padding:0 16px;border-radius:14px;background:rgba(12,15,24,.92);border:1px solid rgba(255,255,255,.14)}
i{width:10px;height:10px;border-radius:50%;background:${ok ? '#4ade80' : '#fbbf24'};flex:none}</style>
<div><i></i><span>${safe}</span></div>
<script>(()=>{const v=${volume};if(!v)return;const f=${JSON.stringify(file)};
if(f){const a=new Audio(f);a.volume=Math.min(1,v);a.play().catch(()=>{});return}const a=new AudioContext(),g=a.createGain();g.gain.value=.22*v;g.connect(a.destination);
const t=a.currentTime;[[1800,.03],[900,.06]].forEach(([f,d],i)=>{const o=a.createOscillator(),e=a.createGain();o.type='triangle';o.frequency.value=f;
e.gain.setValueAtTime(0,t+i*.05);e.gain.linearRampToValueAtTime(.5,t+i*.05+.004);e.gain.exponentialRampToValueAtTime(.0001,t+i*.05+d);
o.connect(e).connect(g);o.start(t+i*.05);o.stop(t+i*.05+d+.02)})})()</script>`;
}
