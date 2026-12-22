// Conquistas no RetroArch (v1.2, C4). Revisão primeiro, gravação só depois da confirmação, com o
// RetroArch fechado, cópia retroarch.cfg.launcher-bak e troca atômica. Só três chaves mudam; todas as
// outras linhas ficam byte a byte como estavam. A senha nunca passa pelo launcher: o RetroArch pede
// uma vez e guarda o token dele.
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { noLinks } from './realPath';
import { readLimited } from './retroArt';
import type { CheevosChange, CheevosReview } from '../shared/retro';

const CFG_LIMIT = 4 * 1024 ** 2;
const USERNAME = /^[a-z0-9_-]{1,64}$/i;
const TTL = 10 * 60_000;

/** Linha `chave = "valor"` do retroarch.cfg. */
const line = (key: string) => new RegExp(`^(\\s*${key}\\s*=\\s*)"([^"\\r\\n]*)"(.*)$`);

export function mask(username: string | null) {
  return username ? '••••' + username.slice(Math.max(1, username.length - 4)) : null;
}

/**
 * Calcula o novo conteúdo. Só troca o valor entre aspas das chaves pedidas e acrescenta no fim as
 * ausentes, com a mesma quebra de linha do arquivo.
 */
export function planCheevos(text: string, wanted: { username?: string; hardcore: boolean }) {
  const values: [string, string][] = [['cheevos_enable', 'true']];
  if (wanted.username) {
    if (!USERNAME.test(wanted.username)) throw new Error('Usuário do RetroAchievements inválido.');
    values.push(['cheevos_username', wanted.username]);
  }
  values.push(['cheevos_hardcore_mode_enable', wanted.hardcore ? 'true' : 'false']);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  // Cada linha guarda a própria quebra original (o arquivo pode misturar \r\n e \n).
  const rows = [...text.matchAll(/([^\r\n]*)(\r?\n|$)/g)].map(m => ({ content: m[1], end: m[2] }))
    .filter((r, i, all) => r.content || r.end || i < all.length - 1);
  const changes: { key: string; before: string | null; after: string }[] = [];
  for (const [key, value] of values) {
    const re = line(key);
    let before: string | null = null;
    let found = false;
    for (const row of rows) {
      const m = row.content.match(re);
      if (!m) continue;
      // A última ocorrência vale no RetroArch; todas recebem o mesmo valor.
      before = m[2];
      found = true;
      row.content = m[1] + '"' + value + '"' + m[3];
    }
    if (!found) {
      const last = rows[rows.length - 1];
      if (last && !last.end) last.end = eol;
      rows.push({ content: key + ' = "' + value + '"', end: eol });
    }
    if (before !== value) changes.push({ key, before, after: value });
  }
  const out = rows.map(r => r.content + r.end).join('');
  return { text: out, changes };
}

/** retroarch.cfg ao lado do .exe (portátil e instalação padrão) ou em %APPDATA%\RetroArch. */
export async function findConfig(exe: string, appData = process.env.APPDATA) {
  const candidates = [path.join(path.dirname(exe), 'retroarch.cfg')];
  if (appData) candidates.push(path.join(appData, 'RetroArch', 'retroarch.cfg'));
  for (const file of candidates) {
    try {
      if (!await noLinks(file)) continue;
      if ((await fs.lstat(file)).isFile()) return file;
    } catch { /* próximo */ }
  }
  return null;
}

const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

interface Pending { file: string; hash: string; text: string; at: number }

export class RetroArchCheevos {
  private pending = new Map<string, Pending>();

  constructor(private readonly options: {
    exe: (emulatorId: unknown) => string | undefined;
    username: () => Promise<string | null>;
    /** RetroArch aberto (qualquer retroarch.exe). */
    running: () => boolean;
    appData?: string;
    now?: () => number;
  }) {}

  private now() { return this.options.now?.() ?? Date.now(); }

  /** Mostra o que vai mudar. Nada é gravado aqui. */
  async review(emulatorId: unknown, hardcore: unknown): Promise<CheevosReview> {
    const exe = this.options.exe(emulatorId);
    if (!exe) throw new Error('Escolha um RetroArch cadastrado.');
    const file = await findConfig(exe, this.options.appData ?? process.env.APPDATA);
    if (!file) throw new Error('retroarch.cfg não encontrado. Abra o RetroArch uma vez e feche para ele criar o arquivo.');
    const bytes = await readLimited(file, CFG_LIMIT);
    if (bytes.includes(0)) throw new Error('O retroarch.cfg não parece um arquivo de texto.');
    const username = await this.options.username();
    const plan = planCheevos(bytes.toString('utf8'), { username: username ?? undefined, hardcore: hardcore === true });
    for (const [token, p] of this.pending) if (this.now() - p.at > TTL) this.pending.delete(token);
    const token = randomUUID();
    if (plan.changes.length) this.pending.set(token, { file, hash: sha(bytes), text: plan.text, at: this.now() });
    const changes: CheevosChange[] = plan.changes.map(c => c.key === 'cheevos_username'
      ? { ...c, before: mask(c.before), after: mask(c.after)! } : c);
    return { token: plan.changes.length ? token : null, file, changes, hasUsername: !!username, running: this.options.running() };
  }

  /** Grava a revisão confirmada. Recusa se o RetroArch abriu ou o arquivo mudou desde a revisão. */
  async apply(token: unknown) {
    const p = typeof token === 'string' ? this.pending.get(token) : undefined;
    if (!p || this.now() - p.at > TTL) throw new Error('A revisão expirou. Revise de novo.');
    if (this.options.running()) throw new Error('Feche o RetroArch antes de ligar as conquistas.');
    if (!await noLinks(p.file)) throw new Error('O retroarch.cfg mudou de lugar. Revise de novo.');
    const current = await readLimited(p.file, CFG_LIMIT);
    if (sha(current) !== p.hash) { this.pending.delete(token as string); throw new Error('O retroarch.cfg mudou desde a revisão. Revise de novo.'); }
    const dir = path.dirname(p.file);
    const backup = p.file + '.launcher-bak';
    const temp = path.join(dir, `.retroarch.cfg.${randomUUID()}.tmp`);
    try {
      // Cópia do estado anterior; um atalho no lugar da cópia é recusado.
      if (!await noLinks(backup).catch(() => true)) throw new Error('A cópia de segurança é um atalho.');
      await fs.writeFile(temp, current, { flag: 'wx' });
      await fs.rename(temp, backup);
      await fs.writeFile(temp, p.text, { flag: 'wx' });
      await fs.rename(temp, p.file);
    } finally { await fs.unlink(temp).catch(() => {}); }
    this.pending.delete(token as string);
    return { backup };
  }
}
