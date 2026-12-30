// O Vita3K instala o .vpk ou .zip que recebe e, se o jogo já estiver instalado, apaga a pasta dele e extrai tudo de novo,
// sem perguntar: iria embora o que foi gravado ali (conferido no código-fonte oficial). Aqui o arquivo só é entregue quando
// há certeza de que o jogo não está lá. Instalado, abre pela identificação. Na dúvida, não abre.
import fs from 'node:fs/promises';
import path from 'node:path';
import { crc32, inflateRawSync } from 'node:zlib';
import { zipIndex } from './archive';
import { decodeConfig, readEntry, unquote, type Machine } from './saveLayouts';

const UNSURE = 'Para não apagar nada, o launcher não vai abri-lo.';
const SFO = 'sce_sys/param.sfo', SMALL = 1024 ** 2;

/** null = não existe. Qualquer outro problema (disco, permissão) não pode virar "não está instalado". */
const look = (p: string) => fs.stat(p).catch(err => { if (['ENOENT', 'ENOTDIR'].includes(err.code)) return null; throw err; });
const isDir = async (p: string) => !!(await look(p))?.isDirectory();

/** Textos do param.sfo, a ficha do jogo. */
function sfo(b: Buffer) {
  if (b.readUInt32LE(0) !== 0x46535000) throw new Error('param.sfo');
  const keys = b.readUInt32LE(8), data = b.readUInt32LE(12), count = b.readUInt32LE(16), out: Record<string, string> = {};
  const text = (at: number, end: number) => b.toString('utf8', at, end).split('\0')[0];
  for (let i = 0; i < count; i++) {
    const at = 20 + i * 16, from = data + b.readUInt32LE(at + 12);
    out[text(keys + b.readUInt16LE(at), data)] = text(from, from + b.readUInt32LE(at + 4));
  }
  return out;
}

/** O jogo dentro do pacote e se vêm junto atualizações ou extras. */
async function packed(rom: string) {
  const file = await fs.open(rom, 'r');
  try {
    const read = async (at: number, size: number) => { const b = Buffer.alloc(size), { bytesRead } = await file.read(b, 0, size, at); return b.subarray(0, bytesRead); };
    const list = await zipIndex(read, (await file.stat()).size), ids = new Set<string>();
    if (!list) throw new Error('zip');
    // Como o Vita3K procura: cada pasta com um param.sfo é um conteúdo.
    let games = 0;
    const roots = new Set(list.filter(e => e.name.includes(SFO)).map(e => e.name.slice(0, e.name.indexOf(SFO))));
    for (const root of roots) {
      const found = list.filter(e => e.name.toLowerCase() === (root + SFO).toLowerCase()), e = found[0];
      if (found.length !== 1 || e.size > SMALL || e.packed > SMALL || ![0, 8].includes(e.method)) throw new Error('param.sfo');
      const head = await read(e.at, 30), raw = await read(e.at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28), e.packed);
      const bytes = e.method ? inflateRawSync(raw, { maxOutputLength: SMALL }) : raw;
      if (crc32(bytes) !== e.crc) throw new Error('param.sfo');
      const { TITLE_ID = '', CATEGORY = '' } = sfo(bytes);
      if (!/^[A-Z0-9]{9}$/i.test(TITLE_ID) || !CATEGORY) throw new Error('param.sfo');
      ids.add(TITLE_ID);
      if (CATEGORY !== 'ac' && !CATEGORY.includes('gp')) games++;
    }
    if (games !== 1 || ids.size !== 1) throw new Error('jogos');
    return { id: [...ids][0], extras: roots.size > 1 };
  } finally { await file.close(); }
}

/** As pastas "ux0" possíveis. A primeira é a que esta cópia do Vita3K usa. */
async function places(exe: string, cwd: string, roaming: string) {
  const app = path.dirname(exe), portable = path.join(app, 'portable'), inside = await isDir(portable);
  const config = path.join(inside ? portable : app, 'config.yml');
  const raw = await look(config) ? readEntry(decodeConfig(await fs.readFile(config)).text, 'yaml', null, 'pref-path')?.trim() ?? '' : '';
  const chosen = raw.startsWith('"') ? unquote(raw).replace(/\\(.)/g, '$1') : unquote(raw);
  const usual = path.join(roaming, 'Vita3K', 'Vita3K'), own = path.join(portable, 'fs'), custom = chosen && path.resolve(cwd, chosen);
  return [...new Set([inside ? own : custom || usual, own, custom, usual])].filter(Boolean).map(p => path.join(p, 'ux0'));
}

/** Os argumentos com {rom} viram "abra o instalado" ou, só na primeira vez, "instale este arquivo". */
export async function vitaArgs(args: readonly string[], rom: string, exe: string, cwd: string, machine?: Pick<Machine, 'roaming'>): Promise<string[]> {
  if (!args.some(a => a.includes('{rom}'))) return [...args];
  if (!machine || args.some(a => /^(?:[-/][a-z]*[cf]|--config-location|--load-config|\/load-config)/.test(a))) throw new Error(`Os argumentos deste Vita3K escolhem outra configuração, e não dá para saber se o jogo já está instalado. ${UNSURE} Volte para os argumentos de fábrica.`);
  const game = await packed(rom).catch(() => { throw new Error(`Não consegui identificar o jogo dentro deste arquivo. ${UNSURE} Instale e abra o jogo pelo próprio Vita3K.`); });
  const put = (...given: string[]) => args.flatMap((a, i) => a.includes('{rom}') ? given : /^(?:-r|--installed-path)$/.test(a) && args[i + 1]?.includes('{rom}') ? [] : [a]);
  let ready = false, state: 'installed' | 'absent' | 'broken' | 'elsewhere' = 'absent';
  try {
    const [ux0, ...others] = await places(exe, cwd, machine.roaming), app = path.join(ux0, 'app', game.id);
    ready = await isDir(ux0);
    if (await look(app)) state = await look(path.join(app, 'sce_sys', 'param.sfo')) && await look(path.join(app, 'eboot.bin')) ? 'installed' : 'broken';
    else for (const dir of [...others.map(o => path.join(o, 'app')), ...game.extras ? ['patch', 'addcont'].map(d => path.join(ux0, d)) : []]) if (await look(path.join(dir, game.id))) state = 'elsewhere';
  } catch { ready = false; }
  if (!ready) throw new Error(`Não encontrei a pasta de jogos do Vita3K. ${UNSURE} Abra o Vita3K uma vez, confira se ele está pronto para jogar, feche e tente de novo.`);
  if (state === 'installed') return put('-r', game.id);
  if (state === 'absent') return put('{rom}');
  throw new Error(state === 'broken' ? `Este jogo parece instalado pela metade no Vita3K. ${UNSURE} Instale o jogo de novo pelo próprio Vita3K.`
    : `Já há arquivos deste jogo em outra pasta do Vita3K. ${UNSURE} Instale o jogo pelo próprio Vita3K uma vez.`);
}
