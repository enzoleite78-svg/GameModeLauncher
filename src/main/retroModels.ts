// Modelos 3D (.glb) do próprio usuário para os consoles da estante (v0.5 etapa 6).
//
// Pasta: userData/modelos/  (fora do repositório; nada aqui vai para o Git)
//   <consoleId>.glb            console
//   <consoleId>-controle.glb   controle
//   <consoleId>.json           ajustes { girar, escala, controle: { girar, escala } } — mesmo formato da galeria retro3d/gallery.html
//
// Segurança:
//  - O arquivo vem só do diálogo nativo (a interface manda o id do console e a parte, nunca um caminho).
//  - Antes de copiar: até 64 MB, cabeçalho GLB ("glTF", versão 2, tamanho declarado = tamanho do arquivo).
//  - Cópia atômica: grava em .tmp e renomeia. O arquivo original do usuário nunca é movido nem apagado;
//    "Remover" apaga só a nossa cópia em userData/modelos.
//  - Servido por gameimg://model/<consoleId>[/controle], só para ids de SYSTEMS.
// Quem usa: lib/museum.ts (preloadModels) chama ConsoleModels.loadGLB antes do Museum.open; falhou → console procedural.
import { dialog, type BrowserWindow } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { validSystem } from '../shared/retro';
import type { ModelInfo, ModelOptions, ModelPart } from '../shared/types';

export const MODEL_MAX = 64 * 1024 * 1024;

/** Cabeçalho GLB: magic "glTF" (0x46546C67 LE), versão 2, comprimento total. */
export function glbHeaderOk(head: Buffer, fileSize: number) {
  return head.length >= 12 && head.readUInt32LE(0) === 0x46546c67 && head.readUInt32LE(4) === 2 && head.readUInt32LE(8) === fileSize;
}

const num = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const part = (v: unknown) => v && typeof v === 'object' && !Array.isArray(v) &&
  Object.keys(v).every(k => k === 'girar' || k === 'escala') &&
  ((v as ModelOptions).girar === undefined || num((v as ModelOptions).girar, -360, 360)) &&
  ((v as ModelOptions).escala === undefined || num((v as ModelOptions).escala, .1, 5));

/** Ajustes aceitos: girar −360…360 graus, escala 0,1…5; nada além disso. */
export function validModelOptions(v: unknown): v is ModelOptions {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  if (!part(Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'controle')))) return false;
  const c = (v as ModelOptions).controle;
  return c === undefined || !!part(c);
}

export class RetroModels {
  readonly dir: string;
  constructor(userData: string, private changed: () => void, private readonly enabled = true) {
    this.dir = path.join(userData, 'modelos');
  }

  private file(system: string, which: ModelPart) {
    return path.join(this.dir, system + (which === 'controle' ? '-controle' : '') + '.glb');
  }

  private check(system: unknown, which: unknown): asserts system is string {
    if (!validSystem(system)) throw new Error('Console inválido.');
    if (which !== 'console' && which !== 'controle') throw new Error('Parte inválida.');
  }

  /** O que existe em userData/modelos (mtime vira ?v= na URL para o renderer recarregar após trocar). */
  async list(): Promise<Record<string, ModelInfo>> {
    if (!this.enabled) return {};
    const names = await fs.readdir(this.dir).catch(() => [] as string[]);
    const out: Record<string, ModelInfo> = {};
    for (const n of names) {
      const m = /^([a-z0-9]+?)(-controle)?\.glb$/.exec(n);
      if (!m || !validSystem(m[1])) continue;
      const st = await fs.stat(path.join(this.dir, n)).catch(() => null);
      if (!st?.isFile()) continue;
      const info = out[m[1]] ??= { options: await this.options(m[1]) };
      info[m[2] ? 'controle' : 'console'] = Math.round(st.mtimeMs);
    }
    return out;
  }

  /** Ajustes do .json; inválido ou ausente = {} (o modelo ainda carrega, só sem ajuste). */
  async options(system: string): Promise<ModelOptions> {
    try {
      const v = JSON.parse(await fs.readFile(path.join(this.dir, system + '.json'), 'utf8'));
      return validModelOptions(v) ? v : {};
    } catch { return {}; }
  }

  async setOptions(system: unknown, options: unknown) {
    if (!this.enabled) throw new Error('Indisponível no modo seguro.');
    if (!validSystem(system)) throw new Error('Console inválido.');
    if (!validModelOptions(options)) throw new Error('Ajustes inválidos.');
    await fs.mkdir(this.dir, { recursive: true });
    const target = path.join(this.dir, system + '.json'), tmp = target + '.tmp';
    await fs.writeFile(tmp, JSON.stringify(options));
    await fs.rename(tmp, target);
    this.changed();
  }

  /** Diálogo nativo → valida → copia. Retorna false se o usuário cancelou. */
  async import(win: BrowserWindow, system: unknown, which: unknown) {
    if (!this.enabled) throw new Error('Indisponível no modo seguro.');
    this.check(system, which);
    const r = await dialog.showOpenDialog(win, {
      title: which === 'controle' ? 'Modelo 3D do controle (.glb)' : 'Modelo 3D do console (.glb)',
      properties: ['openFile'], filters: [{ name: 'Modelo glTF binário', extensions: ['glb'] }],
    });
    if (r.canceled || !r.filePaths[0]) return false;
    await this.importFile(r.filePaths[0], system, which as ModelPart);
    return true;
  }

  /** Separado do diálogo para os testes. */
  async importFile(source: string, system: string, which: ModelPart) {
    this.check(system, which);
    const st = await fs.stat(source).catch(() => null);
    if (!st?.isFile()) throw new Error('Arquivo não encontrado.');
    if (st.size > MODEL_MAX) throw new Error('O modelo passa de 64 MB.');
    const fh = await fs.open(source, 'r');
    const head = Buffer.alloc(12);
    try { await fh.read(head, 0, 12, 0); } finally { await fh.close(); }
    if (!glbHeaderOk(head, st.size)) throw new Error('Esse arquivo não é um .glb válido (glTF 2.0 binário).');
    await fs.mkdir(this.dir, { recursive: true });
    const target = this.file(system, which), tmp = target + '.tmp';
    await fs.copyFile(source, tmp);
    await fs.rename(tmp, target);
    this.changed();
  }

  /** Apaga só a nossa cópia (e o .json junto com o console). */
  async remove(system: unknown, which: unknown) {
    if (!this.enabled) throw new Error('Indisponível no modo seguro.');
    this.check(system, which);
    await fs.rm(this.file(system, which as ModelPart), { force: true });
    if (which === 'console') await fs.rm(path.join(this.dir, system + '.json'), { force: true });
    this.changed();
  }

  async serve(url: URL): Promise<Response | null> {
    if (!this.enabled) return null;
    if (url.hostname !== 'model') return null;
    const [, system, extra] = url.pathname.split('/');
    if (!validSystem(system) || (extra !== undefined && extra !== 'controle')) return new Response(null, { status: 404 });
    const bytes = await fs.readFile(this.file(system, extra ? 'controle' : 'console')).catch(() => null);
    if (!bytes || bytes.length > MODEL_MAX || !glbHeaderOk(bytes, bytes.length)) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(bytes), { headers: { 'content-type': 'model/gltf-binary', 'cache-control': 'no-cache', 'access-control-allow-origin': '*' } });
  }
}
