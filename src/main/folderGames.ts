// Jogos de PS3 e Xbox 360 em pasta. Cada pasta reconhecida é um jogo só, e nada dentro dela é lido como outro.
// O RPCS3 recebe o EBOOT.BIN e o Xenia, o default.xex. Jogos de Xbox 360 no formato do console (GOD e Live Arcade)
// não têm extensão: valem pela assinatura do arquivo, e o Xenia também abre por ela.
import fs from 'node:fs/promises';
import path from 'node:path';
import { readTitle } from './wiiu';

export interface FolderTitle {
  dir: string;
  /** Pasta de cima que faz parte do jogo: no Xbox 360, é ela que guarda a pasta com o código. */
  home?: string;
  /** O que o emulador recebe. */
  main: string;
  name?: string;
  region?: string;
  /** Atualização ou dados soltos: some da lista, mas não é um jogo. */
  extra?: boolean;
  /** Programa separado do modo multijogador (default_mp.xex): aparece como um segundo jogo. */
  multi?: string;
  /** Está na própria pasta cadastrada, que costuma ser a coleção: só o que é dele com certeza fica escondido. */
  root?: boolean;
}
const isFile = (p: string) => fs.stat(p).then(s => s.isFile(), () => false), isDir = (p: string) => fs.stat(p).then(s => s.isDirectory(), () => false);
const clean = (s: string) => s.replace(/\0[\s\S]*$/, '').replace(/[™®©]/g, '').replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, 200);
async function bytes(file: string, size: number) {
  const f = await fs.open(file, 'r').catch(() => null);
  if (!f) return Buffer.alloc(0);
  try { const b = Buffer.alloc(size); return b.subarray(0, (await f.read(b, 0, size, 0)).bytesRead); } finally { await f.close(); }
}

/** PARAM.SFO: pares de nome e texto. Um arquivo estranho devolve uma lista vazia. */
export function parseSfo(b: Buffer): Record<string, string> {
  const out: Record<string, string> = {};
  if (b.length < 20 || b.readUInt32LE(0) !== 0x46535000) return out;
  const keys = b.readUInt32LE(8), data = b.readUInt32LE(12), count = Math.min(b.readUInt32LE(16), 200);
  for (let i = 0, at = 20; i < count && at + 16 <= b.length; i++, at += 16) {
    const key = keys + b.readUInt16LE(at), from = data + b.readUInt32LE(at + 12), end = b.indexOf(0, key);
    if (b.readUInt16LE(at + 2) === 0x0204 && end > key && from < b.length) out[b.toString('latin1', key, end)] = clean(b.toString('utf8', from, Math.min(b.length, from + b.readUInt32LE(at + 4))));
  }
  return out;
}

const PS3_REGION: Record<string, string> = { U: 'USA', E: 'Europe', J: 'Japan', A: 'Asia', K: 'Korea' };
/** Disco (PS3_GAME) ou o formato do disco rígido (USRDIR e PARAM.SFO na própria pasta). */
async function readPs3(dir: string): Promise<FolderTitle | null> {
  for (const inner of ['PS3_GAME', '']) {
    const main = path.join(dir, inner, 'USRDIR', 'EBOOT.BIN');
    if (!await isFile(main)) continue;
    const sfo = parseSfo(await bytes(path.join(dir, inner, 'PARAM.SFO'), 64 * 1024));
    if (!inner && !sfo.CATEGORY) return null;
    return { dir, main, name: sfo.TITLE || undefined, region: /^B[CL]/.test(sfo.TITLE_ID ?? '') ? PS3_REGION[sfo.TITLE_ID[2]] : undefined, ...(sfo.CATEGORY === 'GD' && { extra: true }) };
  }
  return null;
}
/** Pasta com o código do jogo → tipo do conteúdo → arquivo sem extensão. 00007000 = disco (GOD), 000D0000 = Live Arcade. */
const PACKAGE = /^(?:00007000|000d0000)$/i;
async function readX360(dir: string): Promise<FolderTitle | null> {
  const main = path.join(dir, 'default.xex'), multi = path.join(dir, 'default_mp.xex');
  if (await isFile(main)) return { dir, main, ...(await isFile(multi) && { multi }) };
  if (!/^[0-9a-f]{8}$/i.test(path.basename(dir)) || PACKAGE.test(path.basename(dir))) return null;
  for (const type of ['00007000', '000D0000']) for (const name of (await fs.readdir(path.join(dir, type)).catch(() => [] as string[])).filter(n => /^[0-9a-z]{8,64}$/i.test(n)).slice(0, 20)) {
    const file = path.join(dir, type, name), head = await bytes(file, 0x1800);
    if (head.length < 0x1800 || !/^(?:CON |LIVE|PIRS)$/.test(head.toString('latin1', 0, 4)) || head.readUInt32BE(0x344) !== parseInt(type, 16)) continue;
    // O disco fica nos pedaços da pasta ao lado: sem ela o jogo não abre.
    if (type === '00007000' && !await isDir(file + '.data')) continue;
    const text = (at: number) => clean(Buffer.from(head.subarray(at, at + 0x80)).swap16().toString('utf16le'));
    return { dir, home: path.dirname(dir), main: file, name: text(0x1691) || text(0x411) || undefined };
  }
  return null;
}
/** Consoles com jogo em pasta. null = pasta comum. */
const READERS: Record<string, (dir: string) => Promise<FolderTitle | null>> = { wiiu: readTitle, ps3: readPs3, x360: readX360 };
/** O que é parte do jogo na pasta dele. O resto pode ser outro jogo, guardado ao lado do PS3_GAME ou do default.xex. */
interface Inner { dirs: RegExp; files: RegExp }
const INNER: Record<string, Inner> = { ps3: { dirs: /^(?:PS3_.*|USRDIR|TROPDIR|LICDIR|PKGDIR|INSDIR)$/i, files: /\.bin$/i }, x360: { dirs: /^$/, files: /\.xex$/i } };
/** `inner` falta no Wii U: lá, nada é procurado dentro de uma pasta de jogo. */
export interface TitleFinder { found: FolderTitle[]; read: (dir: string) => Promise<FolderTitle | null>; inner?: Inner; /** A pasta lida é a de um jogo só (um compactado aberto), e não uma coleção. */ single?: boolean }
export const titleFinder = (system: string): TitleFinder | undefined => Object.hasOwn(READERS, system) ? { found: [], read: READERS[system], inner: INNER[system] } : undefined;
/** O que o jogo ocupa na pasta dele: o PS3_GAME, ou só o default.xex. */
export const ownEntry = (t: FolderTitle) => path.join(t.dir, path.relative(t.dir, t.main).split(path.sep)[0]);
/** Um arquivo de dentro de um jogo reconhecido: nunca é outro jogo. */
export const innerFile = ({ found, inner }: TitleFinder, file: string) => !!inner && found.some(t => {
  const rel = path.relative(t.root ? ownEntry(t) : t.dir, file);
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel) && (!!t.home || !!t.root || inner.files.test(rel) || rel.split(path.sep).slice(0, -1).some(d => inner.dirs.test(d)));
});
