// Motor da nuvem de saves (v1.7). Fala o mesmo formato do GameModeSync, então PC, Steam Deck e celular dividem os saves.
// Regras: nunca enviar pasta vazia ou em branco por cima de save; cópia antes de trocar; conflito sempre pergunta;
// arquivo que falta de um lado nunca é apagado do outro; tudo conferido por SHA-256.
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { byPath, copyFolder, HELD, hashFile, kept, look, overlap, sameFiles, within, type CloudFile, type Snapshot } from './cloudFiles';
import { CloudOffline, CloudRace, LoginExpired, type CloudStore } from './cloudStore';
import { noLinks } from './realPath';
import { extract, readZip, writeZip } from './zip';
import type { CloudPick, CloudGame, CloudResult, CloudSide, CloudStatus, CloudVersion } from '../shared/cloud';

export interface Version { numero: number; aparelho: string; nomeAparelho: string; quandoUtc: string; zip?: string; bytes: number; emBranco?: boolean; motivo?: string; automatico?: boolean;
  paraSempre?: boolean; nota?: string; arquivos: CloudFile[]; [other: string]: unknown }
/** Campos que não conhecemos são preservados: outro aparelho pode depender deles. */
export interface CloudRecord { formato?: number; id: string; nome: string; automatico?: boolean; criadoUtc: string; atual?: Version; anteriores?: Version[]; perfilDe?: string; [other: string]: unknown }
export interface Link extends LinkMarks { id: string; name: string; folder: string; base: { number: number; files: CloudFile[] } | null; at: number; /** Código da Steam já anotado na nuvem. */ steam?: number; trade?: Trade;
  /** Dúvida que só a pessoa resolve. Enquanto existir, nada é enviado sozinho. */ doubt?: Doubt;
  /** Como a pasta estava ao abrir o jogo, ainda sem comparar com a nuvem. */ photos?: { sign: string; /** Só os arquivos que já existiam ao fechar: um de trava recém-criado não esconde um save conhecido. */ core?: string; account?: string; /** Já tinha passado por aqui antes. */ old?: boolean; /** É o próprio jogo que deixa a pasta assim ao abrir. */ own?: boolean; /** Arquivos do save que mudaram desde o último fechamento. */ drift?: Drift[]; /** O progresso mais novo continuava na pasta, em outro arquivo. */ still?: boolean }[];
  /** Perguntas de "save antigo" em que a pessoa já ficou com o daqui: assinatura daqui > da nuvem. */ answered?: string[];
  /** Saves que já passaram por este PC e foram trocados: se a Steam devolver um deles, é antigo, mesmo fora da lista da nuvem. */ past?: string[]; /** O último visto na pasta. */ now?: string;
  /** O save como ficou da última vez com o jogo fechado, só no que é diferente da base: caminho e SHA-256 curto, vazio se saiu. */ shut?: Record<string, string>;
  /** Conteúdos que cada arquivo já teve com o jogo fechado. */ olds?: string[]; /** Arquivos que o último progresso mudou. */ grew?: string[]; /** Arquivos que mudaram na última abertura: o jogo costuma mexer neles. */ habit?: string[]; /** Arquivos que a Steam já trouxe de outro PC. */ steamed?: string[]; /** Arquivos que não estavam na pasta na última abertura do jogo. */ absent?: string[]; /** Só isto ficou diferente quando a Steam trouxe o save do outro PC (uma configuração de cada PC): conteúdo daqui e do Drive. `apart`: a pessoa já ficou com o daqui. */ split?: string[]; apart?: string[]; /** Quando a pessoa respondeu à pergunta de muitas mudanças estranhas. */ eased?: number; /** A versão guardada por segurança que abriu a sequência atual: só ela gera aviso. */ guarded?: number;
  /** Mudaram fora de uma partida sem explicação, ainda não enviados: caminho e como estavam. */ stray?: Record<string, string>;
  /** Partida em andamento: o save de antes de abrir e os que apareceram depois, nunca vistos até ali. `over`: quando fechou. `seen`: já olhei depois disso. */ trip?: { from: string; /** O de antes de abrir já era um save trocado. */ stale?: boolean; born: string[]; over?: number; seen?: boolean };
  /** O que o próprio jogo faz ao abrir e desfaz ao fechar (arquivo de trava, configuração): save fechado > pasta com ele aberto. */ own?: string[] }
/** Um arquivo que mudou sem uma partida no meio. `sha` vazio: sumiu. `old`: já teve este conteúdo aqui. `odd`: não mudou na abertura anterior. */
interface Drift { p: string; sha: string; was: string; old?: boolean; odd?: boolean }
/** half = troca interrompida que não deu para desfazer; account = conta da Steam; old = save que voltou no tempo; strange e empty = o save daqui encolheu ou sumiu; choice = uma volta de versão que não terminou. */
interface Doubt { kind: 'half' | 'account' | 'old' | 'strange' | 'empty' | 'choice'; text: string; pair?: string; /** As outras, uma de cada tipo. */ also?: Doubt[];
  /** A pasta está igual à nuvem, mas a outra conta continua em uso: só volta a valer na próxima mudança. */ idle?: boolean }
/** `mirror`: a nuvem só recebe; trazer é sempre pedido da pessoa. `account`: conta da Steam (número curto) dona do save. Só neste PC. */
interface LinkMarks { mirror?: boolean; account?: string }
/** Troca de arquivos em andamento, gravada antes do primeiro. `before`: a pasta inteira como estava. `old` nulo: o arquivo não existia. */
interface Trade { folder: string; copy: string | null; before: CloudFile[]; files: { to: string; sha: string; old: { caminho: string; sha: string } | null }[] }
/** O que vale para este save agora. `block`: nada anda. `hold`: não envia sem a pessoa escolher. `old`: um save igual a uma versão antiga também pergunta. */
export interface Care { block?: string; hold?: string; old?: boolean; /** Conta da Steam em uso, quando ela importa para este save. */ account?: string }
/** O envio automático parou numa dúvida. */
class Doubtful extends Error { constructor(readonly result: Result) { super(result.detail); } }
interface State { version: 1; device: string; links: Record<string, Link>; /** Códigos da Steam que ainda precisam sair da nuvem: id do jogo e pasta. */ untag?: Record<string, string> }
const BUSY = 'Uma troca de save parou no meio e ainda não consegui voltar o de antes. Nada foi enviado. Tente de novo daqui a pouco.';
const PHOTOS = 20, ANSWERS = 20, PAST = 200, BORN = 50, OLDS = 600, HABIT = 200, SAFE = 3, LINGER = 3 * 60_000, EASED = 30 * 86_400_000, MANY = 'S';
const HALF = 'Uma troca de save parou no meio e os arquivos mudaram depois. O save de antes está em Cópias neste PC.';
const GONE: Doubt = { kind: 'empty', text: 'O save deste PC tinha sumido ou ficado em branco. Se há um aqui agora, ele começou depois.' };
const TAIL = 'Nada foi enviado: escolha qual fica.';
const doubts = (l?: Link): Doubt[] => l?.doubt ? [l.doubt, ...l.doubt.also ?? []] : [];
const bare = ({ also: _, ...d }: Doubt): Doubt => d;
const setDoubts = (l: Link, list: Doubt[]) => { const [first, ...also] = list.map(bare); if (first) l.doubt = { ...first, ...(also.length && { also }) }; else delete l.doubt; };
/** Uma de cada tipo: a primeira explica melhor o que houve. */
const doubtful = (l: Link, d: Doubt) => { const list = doubts(l), i = list.findIndex(x => x.kind === d.kind); if (i < 0) list.push(d); else { const { idle: _, ...x } = list[i]; list[i] = x; } setDoubts(l, list); };
/** Todas as dúvidas num texto só. O que depende de agora (a conta em uso, o tamanho do save) vem de agora; sem isso, o texto conta o que houve. */
function tell(list: Doubt[], { hold, lead, odd }: { hold?: string; lead?: string; odd?: string } = {}) {
  const parts = list.map(d => d.kind === 'account' ? hold ?? 'Este save foi usado com outra conta da Steam, ou sem saber qual era a conta.'
    : d.kind === 'strange' ? odd ?? 'O save deste PC tinha encolhido: sumiram arquivos ou eles ficaram bem menores.' : d.text);
  return [...new Set([lead, ...parts].flatMap(p => p ? [p.replace(/\s*(?:Nada foi enviado(?:: escolha qual fica)?|Escolha qual fica|Confira antes de enviar)\./g, '')] : [])), TAIL].join(' ');
}
export type Result = CloudResult;

const FORMAT = 2, KEEP = 10, FOREVER = 20, PACKAGES = 12, COPIES = 10;
const megabytes = (n: number) => n >= 2 ** 30 ? (n / 2 ** 30).toFixed(1).replace('.', ',') + ' GB' : n >= 2 ** 20 ? (n / 2 ** 20).toFixed(1).replace('.', ',') + ' MB' : Math.max(n ? 1 : 0, Math.round(n / 1024)) + ' KB';
const hex = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
const packageName = /^(?:p\/)?[pv]\d{6}-[\w.-]+\.zip$/;

/** Arquivos novos ou diferentes desde a base. `gone` conta também os que sumiram. */
function changed(base: CloudFile[], now: CloudFile[], gone: boolean) {
  const before = byPath(base), after = byPath(now), out = new Set<string>();
  for (const [p, f] of after) if (before.get(p)?.sha256 !== f.sha256) out.add(p);
  if (gone) for (const p of before.keys()) if (!after.has(p)) out.add(p);
  return out;
}
export function canMerge(base: CloudFile[], local: CloudFile[], cloud: CloudFile[]) {
  const here = changed(base, local, true), there = changed(base, cloud, false);
  if (!here.size || !there.size) return false;
  const l = byPath(local), c = byPath(cloud);
  return ![...here].some(p => there.has(p) && !(l.has(p) && l.get(p)!.sha256 === c.get(p)?.sha256));
}
function strange(base: CloudFile[], cloud: Version, now: Snapshot) {
  if (cloud.bytes > 64 * 1024 && now.bytes * 4 < cloud.bytes) return `O save daqui ficou muito menor que o da nuvem (${megabytes(cloud.bytes)} → ${megabytes(now.bytes)}). Confira antes de enviar.`;
  if (base.length >= 4 && now.files.length * 2 < base.length) return `Sumiram muitos arquivos do save (de ${base.length} para ${now.files.length}). Confira antes de enviar.`;
  return null;
}

/** Decisão de três lados: a pasta daqui, a nuvem e como as duas estavam na última vez. */
export function decide(link: Pick<Link, 'base'>, here: Snapshot, record: Pick<CloudRecord, 'atual'>): Result {
  if (here.error) return { status: here.missing ? 'empty' : 'error', detail: here.missing ? 'A pasta de saves não está neste PC.' : here.error };
  const cloud = record.atual && { ...record.atual, arquivos: kept(record.atual.arquivos) }, saved = here.files.length > 0 && !here.blank;
  if (!cloud) return saved ? { status: 'upload', detail: 'Ainda não foi para a nuvem.' }
    : { status: 'no-save', detail: 'Ainda não há save. Jogue e salve uma vez.' };
  if (sameFiles(here.files, cloud.arquivos)) return { status: 'synced', detail: 'Igual à nuvem.' };
  const from = `Tem save mais novo na nuvem, de ${cloud.nomeAparelho}.`;
  if (!link.base) {
    if (!saved) return { status: 'download', detail: 'O save da nuvem ainda não está neste PC.' };
    if (cloud.emBranco) return { status: 'upload', detail: 'A nuvem só tem arquivos em branco.' };
    return { status: 'conflict', detail: 'Este PC e a nuvem têm saves diferentes. Escolha qual fica.' };
  }
  const { files: base, number } = link.base, known = byPath(base), mine = !sameFiles(here.files, base), theirs = cloud.numero !== number;
  // Mesmo número com outro conteúdo: dois aparelhos enviaram no mesmo instante e só um ficou.
  if (!theirs && !cloud.emBranco && cloud.arquivos.some(f => known.get(f.caminho.toLowerCase())?.sha256 !== f.sha256)) return { status: 'conflict', detail: `Este PC e ${cloud.nomeAparelho} enviaram saves ao mesmo tempo. Escolha qual fica.` };
  if (mine && !saved && !cloud.emBranco) return { status: 'empty', detail: here.files.length ? 'Os arquivos daqui ficaram em branco, mas a nuvem tem save. Nada foi enviado.' : 'A pasta daqui ficou vazia, mas a nuvem tem save. Nada foi enviado.' };
  if (!mine) return theirs ? { status: 'download', detail: from } : { status: 'synced', detail: 'Igual à nuvem.' };
  const odd = strange(base, cloud, here);
  if (!theirs) return odd ? { status: 'strange', detail: odd } : { status: 'upload', detail: 'O save deste PC mudou.' };
  if (canMerge(base, here.files, cloud.arquivos)) return odd ? { status: 'strange', detail: odd } : { status: 'merge', detail: `Mudou aqui e em ${cloud.nomeAparelho}, em arquivos diferentes.` };
  return { status: 'conflict', detail: `O save mudou aqui e também em ${cloud.nomeAparelho}. Escolha qual fica.` };
}

/** Mesma assinatura = mesmos arquivos, com o mesmo conteúdo. */
const sign = (files: CloudFile[]) => createHash('sha256').update(kept(files).map(f => f.caminho.toLowerCase() + '\n' + f.sha256).sort().join('\n')).digest('hex');
const light = (files: CloudFile[]) => files.map(({ caminho, tamanho, sha256 }) => ({ caminho, tamanho, sha256 }));
/** Se estes arquivos são um save que já foi trocado: qual. */
const older = (link: Link, game: CloudRecord, files: CloudFile[]) => {
  const v = game.anteriores?.find(x => !x.emBranco && sameFiles(x.arquivos, files));
  return v ? `ao da versão ${v.numero}, que é mais antiga` : link.past?.includes(sign(files).slice(0, 16)) ? 'a um que já tinha sido trocado' : null;
};
/** Anota o que está na pasta agora; o que estava antes vira antigo. */
const observe = (l: Link, files: CloudFile[]) => {
  const s = sign(files).slice(0, 16), known = l.now === s || l.past?.includes(s);
  if (l.now && l.now !== s) l.past = [...new Set([...l.past ?? [], l.now])].slice(-PAST);
  l.now = s;
  if (l.trip && s !== l.trip.from && !known) l.trip.born = [...new Set([...l.trip.born, s])].slice(-BORN);
};
const short = (sha: string) => sha.slice(0, 16), stamp = (p: string, sha: string) => createHash('sha256').update(p + '\n' + short(sha)).digest('hex').slice(0, 12);
/** Cada arquivo do save como ficou da última vez com o jogo fechado. */
const closedFiles = (l: Link) => {
  const map = new Map((l.base?.files ?? []).map(f => [f.caminho.toLowerCase(), short(f.sha256)]));
  for (const [p, sha] of Object.entries(l.shut ?? {})) if (sha) map.set(p, sha); else map.delete(p);
  return map;
};
/** Troca a base sem esquecer como o save estava ao fechar. */
const rebase = (l: Link, base: Link['base'], closed = closedFiles(l)) => {
  l.base = base;
  delete l.shut;
  const before = closedFiles(l), out: Record<string, string> = {};
  for (const [p, sha] of closed) if (before.get(p) !== sha) out[p] = sha;
  for (const p of before.keys()) if (!closed.has(p)) out[p] = '';
  if (Object.keys(out).length) l.shut = out;
};
/** Pelo nome, nunca é save. Mudar em toda abertura não basta: há jogo que carimba o próprio save ao abrir. */
const scrap = (p: string) => /\.(?:log|dmp|tmp|lock)(?:\.(?:\d+|old|bak|txt))?$/.test(p) || /(?:^|[/_ -])logs?\.txt$/.test(p);
/** Anota o save com o jogo fechado. O conteúdo que cada arquivo tinha vira antigo. */
const shut = (l: Link, files: CloudFile[]) => {
  const next = new Map([...byPath(files)].map(([p, f]) => [p, short(f.sha256)])), gone = [...closedFiles(l)].filter(([p, sha]) => next.get(p) !== sha);
  if (gone.length) { l.olds = [...new Set([...l.olds ?? [], ...gone.map(([p, sha]) => stamp(p, sha))])].slice(-OLDS); const real = gone.map(([p]) => p).filter(p => !scrap(p)); if (real.length) l.grew = real.slice(0, HABIT); }
  rebase(l, l.base, next);
};
/** O que mudou, arquivo por arquivo, desde que o jogo fechou. Um arquivo novo não entra: ele não troca nada. */
const drift = (l: Link, files: CloudFile[]): Drift[] => {
  const now = byPath(files), olds = new Set(l.olds);
  return [...closedFiles(l)].flatMap(([p, was]) => {
    const sha = short(now.get(p)?.sha256 ?? '');
    return sha === was ? [] : [{ p, sha, was, ...(sha && olds.has(stamp(p, sha)) && { old: true }), ...(!l.habit?.includes(p) && { odd: true }) }];
  });
};
/** Outro arquivo, dos que o jogo não costuma mexer ao abrir, continua com o último progresso: pode ser o jogo que sempre volta estes ao mesmo valor. */
const intact = (l: Link, list: Drift[]) => { const moved = new Set(list.map(d => d.p)), had = closedFiles(l); return !!l.grew?.some(p => had.has(p) && !moved.has(p) && !l.habit?.includes(p)); };
/** A pessoa voltou para esta versão de propósito: um sim de antes, por cima do mesmo conteúdo, não vale mais. */
const revived = (game: CloudRecord) => !!game.atual?.motivo?.startsWith('voltou');
/** Dos arquivos que mudaram sem partida no meio: os que voltaram a um conteúdo antigo, e os que ninguém sabe explicar. */
function judge(link: Link, game: CloudRecord, list: Drift[], still?: boolean) {
  const all = [game.atual, ...game.anteriores ?? []].filter((v): v is Version => !!v && !v.emBranco).map(v => ({ n: v.numero, files: new Map(v.arquivos.map(f => [f.caminho.toLowerCase(), short(f.sha256)])) })).sort((a, b) => b.n - a.n);
  const base = new Map(link.base?.files.map(f => [f.caminho.toLowerCase(), short(f.sha256)])), top = link.base?.number ?? 0;
  const seen = list.filter(d => d.sha && base.get(d.p) !== d.sha).map(d => ({ d, v: all.find(v => v.files.get(d.p) === d.sha) })).filter(x => !x.v || x.v.n <= top);
  const back = seen.filter(x => x.v || x.d.old);
  const id = 'R' + createHash('sha256').update(back.map(x => stamp(x.d.p, x.d.sha)).sort().join()).digest('hex').slice(0, 16), pair = id + '>' + (game.atual ? sign(game.atual.arquivos) : '');
  // Nesse caso, um sim da pessoa vale sempre para estes conteúdos. Sem isso, só para a mesma troca.
  const settled = !revived(game) && !!link.answered?.some(a => still ? a.startsWith(id + '>') : a === pair && !losing(game, []));
  return { doubt: back.length && !settled ? pair : null, stray: Object.fromEntries([...seen.map(x => x.d), ...list.filter(d => !d.sha && base.has(d.p))].filter(d => d.odd).map(d => [d.p, d.was])) };
}
/** A Steam trouxe o save do outro PC, que já está no Drive? Devolve o que ficou diferente, fora o log que o jogo muda em toda abertura; nada, se ela não trouxe. */
function brought(l: Link, game: CloudRecord, cloud: Version, photo: NonNullable<Link['photos']>[number]) {
  const base = new Map(l.base?.files.map(f => [f.caminho.toLowerCase(), short(f.sha256)])), theirs = new Map([...byPath(cloud.arquivos)].map(([p, f]) => [p, short(f.sha256)]));
  const here = closedFiles(l), noise = new Set(photo.drift?.filter(d => scrap(d.p) && !d.odd && !l.steamed?.includes(d.p)).map(d => d.p));
  for (const d of photo.drift ?? []) if (d.sha) here.set(d.p, d.sha); else here.delete(d.p);
  const news = [...theirs].filter(([p, sha]) => base.get(p) !== sha && here.get(p) === sha);
  if (!news.length || photo.own || l.account && photo.account !== l.account) return null;
  return [...new Set([...theirs.keys(), ...here.keys()])].filter(p => theirs.get(p) !== here.get(p) && !noise.has(p)).map(p => ({ id: stamp(p + '\n' + (here.get(p) ?? ''), theirs.get(p) ?? ''),
    // O conteúdo de lá está numa versão guardada para sempre pela pessoa: ficar com o daqui não perde nada.
    kept: !theirs.has(p) || [cloud, ...game.anteriores ?? []].some(v => pinned(v) && v.arquivos.some(f => f.caminho.toLowerCase() === p && short(f.sha256) === theirs.get(p))) }));
}
/** O jogo fechou e a pasta voltou sozinha ao save de antes de abrir: o que apareceu no meio é dele, não um save devolvido pela Steam. */
const homecoming = (l: Link, files: CloudFile[]) => {
  const t = l.trip, was = l.now, pairs: string[] = [], late = !!was && !!t?.born.includes(was);
  observe(l, files);
  if (!t?.over || Date.now() - t.over > LINGER) return;
  // Foi e voltou: o save de antes de abrir não foi trocado por nenhum outro.
  if (l.now === t.from && !t.stale) l.past = l.past?.filter(p => p !== t.from);
  if (l.now === t.from) { pairs.push(...t.born.map(b => t.from + '>' + b)); t.born = []; }
  // Um arquivo do jogo pode demorar um pouco para sumir depois de ele fechar. Só vale o que nasceu nesta partida: um save já conhecido pode ter sido corrigido pela Steam.
  if (late && was !== l.now && t.seen) pairs.push(l.now + '>' + was);
  t.seen = true;
  if (pairs.length) l.own = [...new Set([...l.own ?? [], ...pairs])].slice(-PAST);
};
/** No modo cópia, nada é juntado nem trazido sozinho. */
function quiet(link: Link, here: Snapshot, r: Result, from?: string): Result {
  if (!link.mirror) return r;
  if (r.status === 'merge') return { status: 'conflict', detail: `O save mudou aqui e também em ${from}. Escolha qual fica.` };
  if (r.status === 'download') return { status: 'download', detail: here.files.length && !here.blank ? `Há uma cópia mais nova no Drive, de ${from}. O launcher não a traz sozinho.` : 'Abra o jogo uma vez pela Steam para ela trazer o save.' };
  return r;
}
/** Guardada pelo launcher por segurança, sem a pessoa pedir: cede a vaga para as dela e só as últimas ficam. */
const SAFETY = 'Guardada pelo launcher: o save mudou de um jeito que ele não reconheceu.', safe = (v: Version) => !!v.paraSempre && v.nota === SAFETY, pinned = (v: Version) => !!v.paraSempre && !safe(v);
const full = (game: CloudRecord) => [game.atual, ...game.anteriores ?? []].filter(v => v && pinned(v)).length >= FOREVER;
/** Passou de três do launcher: sai a mais perto da anterior, nunca a mais nova nem a primeira. Assim, várias mudanças estranhas seguidas não empurram a boa, que é a do começo.
 *  Sem a nota do launcher, uma marcada depois (aqui, na 1.8.1 ou em outro aparelho) é da pessoa. */
const thin = (list: Version[]) => {
  const mine = list.filter(safe).sort((a, b) => a.numero - b.numero), out = new Set<Version>();
  while (mine.length > SAFE) { let at = 1; for (let i = 2; i < mine.length - 1; i++) if (mine[i].numero - mine[i - 1].numero <= mine[at].numero - mine[at - 1].numero) at = i; out.add(mine.splice(at, 1)[0]); }
  return list.map(v => { if (v.nota !== SAFETY || safe(v) && !out.has(v)) return v; const { nota: _, ...rest } = v; return { ...rest, paraSempre: false }; });
};
/** O save mudou sem explicação, e a versão da nuvem se perderia na fila das 10. */
const unexplained = (l: Link, game: CloudRecord, files: CloudFile[]) => {
  const mine = byPath(files);
  return losing(game, files) && Object.entries(l.stray ?? {}).some(([p, was]) => short(mine.get(p)?.sha256 ?? '') !== was);
};
/** O aviso fica na tela até o próximo envio, e só na primeira de uma sequência: quem joga com o launcher fechado o veria sempre. */
const told = (game: CloudRecord, link?: Link) => game.anteriores?.[0] && safe(game.anteriores[0]) && link?.guarded === game.anteriores[0].numero ? ` O save mudou de um jeito que não reconheci: a versão ${game.anteriores[0].numero}, de antes, ficou guardada em Versões.` : '';
/** O save da nuvem se perderia ao enviar o daqui? Não, se é igual, está em branco ou já existe numa versão para sempre. */
const losing = ({ atual, anteriores = [] }: CloudRecord, files: CloudFile[]) => !!atual && !atual.emBranco && !sameFiles(atual.arquivos, files) &&
  ![atual, ...anteriores].some(v => pinned(v) && sameFiles(v.arquivos, atual.arquivos));

function checkVersion(v: Version | undefined): v is Version {
  return !!v && Number.isSafeInteger(v.numero) && v.numero > 0 && Array.isArray(v.arquivos) && v.arquivos.every(f => typeof f?.caminho === 'string' && hex(f.sha256) && Number.isSafeInteger(f.tamanho) && f.tamanho >= 0);
}

export interface CloudSyncOptions {
  file: string;
  /** Cópias de segurança e arquivos temporários. */
  dir: string;
  deviceName: string;
  store: () => CloudStore | null;
  /** Nome do que está aberto e usa esta pasta. */
  running: (key: string) => Promise<string | null>;
  /** Pasta que outro programa deste PC já sincroniza. */
  foreign: (folder: string) => Promise<boolean>;
  forbidden: () => string[];
  changed?: (key: string) => void;
  care?: (key: string) => Promise<Care>;
}

export class CloudSync {
  private state?: Promise<State>;
  private queue: Promise<unknown> = Promise.resolve();
  private writes: Promise<unknown> = Promise.resolve();
  private last = new Map<string, Result>();
  private working = new Set<string>();
  private listing?: { at: number; games: CloudRecord[] };
  private announced = 0;
  constructor(private readonly o: CloudSyncOptions) {}

  // ---------- estado local ----------
  private load() {
    return this.state ??= (async (): Promise<State> => {
      let text: string;
      try { text = await fs.readFile(this.o.file, 'utf8'); }
      catch (err) { if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err; return { version: 1, device: randomUUID().replace(/-/g, ''), links: {} }; }
      const raw = JSON.parse(text) as State;
      if (raw?.version !== 1 || !/^[0-9a-f]{32}$/.test(raw.device) || !raw.links || typeof raw.links !== 'object') throw new Error('O registro da nuvem está danificado.');
      return raw;
    })().catch(err => { this.state = undefined; throw err; });
  }
  /** Uma gravação por vez, sempre a partir do que a anterior deixou: duas juntas perderiam uma delas. */
  private persist(change: (s: State) => void) {
    const run = this.writes.catch(() => {}).then(() => this.write(change));
    this.writes = run;
    return run;
  }
  /** Anotações de dúvida que o disco recusou: entram na próxima gravação, e nada é enviado antes disso. */
  private owed: ((s: State) => void)[] = [];
  private must(change: (s: State) => void) { this.owed.push(change); return this.persist(() => {}); }
  private async write(change: (s: State) => void) {
    const next = structuredClone(await this.load()), owed = [...this.owed];
    for (const c of owed) c(next);
    change(next);
    const temp = this.o.file + '.' + randomUUID() + '.tmp';
    await fs.mkdir(path.dirname(this.o.file), { recursive: true });
    try { await fs.writeFile(temp, JSON.stringify(next), { flag: 'wx', flush: true }); await fs.rename(temp, this.o.file); }
    finally { await fs.unlink(temp).catch(() => {}); }
    this.state = Promise.resolve(next);
    this.owed = this.owed.filter(c => !owed.includes(c));
  }
  async links() { return (await this.load()).links; }
  result(key: string): Result { return this.last.get(key) ?? { status: 'unknown', detail: 'Ainda não conferi.' }; }
  busy(key: string) { return this.working.has(key); }
  /** Esquece o que sabia da nuvem (troca de conta). */
  /* idem, só a lista de pastas */ stale() { this.listing = undefined; }
  forget() { this.listing = undefined; this.last.clear(); this.announced = 0; }

  private note(key: string, result: Result) {
    if (result.status === 'no-save' && key.endsWith(':states')) result = { ...result, detail: 'Ainda não há save state. Os saves normais, feitos dentro do jogo, ficam em outra pasta.' };
    this.last.set(key, result); this.o.changed?.(key); return result; }
  /** Uma sincronização por vez. */
  private one<T>(key: string, work: () => Promise<T>): Promise<T> {
    const run = this.queue.catch(() => {}).then(async () => {
      this.working.add(key);
      this.o.changed?.(key);
      try { return await work(); } finally { this.working.delete(key); this.o.changed?.(key); }
    });
    this.queue = run;
    return run;
  }
  private cloud() { const s = this.o.store(); if (!s) throw new Error('Conecte sua conta do Google nas Configurações.'); return s; }

  // ---------- nuvem ----------
  private async record(id: string, signal?: AbortSignal): Promise<{ game: CloudRecord; tag: string } | null> {
    const raw = await this.cloud().read(`jogos/${id}/jogo.json`, signal);
    if (!raw) return null;
    let game: CloudRecord;
    try { game = JSON.parse(raw.data.toString('utf8').replace(/^\uFEFF/, '')); } catch { throw new Error('O registro deste jogo na nuvem está danificado.'); }
    if ((game.formato ?? 1) > FORMAT) throw new Error('Este jogo foi salvo por uma versão mais nova do GameModeSync. Atualize o launcher.');
    if (game.atual && !checkVersion(game.atual)) throw new Error('O registro deste jogo na nuvem está danificado.');
    game.anteriores = (game.anteriores ?? []).filter(checkVersion);
    return { game, tag: raw.tag };
  }
  private bytes = (value: unknown) => Buffer.from(JSON.stringify(value, null, 2));

  /** Quem usa a nuvem, para saber se é a mesma do GameModeSync: ids dos jogos e aparelhos com ele. */
  async ids(signal?: AbortSignal) { return new Set(await this.cloud().list('jogos', signal)); }
  async devices(signal?: AbortSignal) {
    const out: string[] = [];
    for (const file of (await this.cloud().list('aparelhos', signal)).filter(n => n.endsWith('.json')).slice(0, 30)) try {
      const d = JSON.parse((await this.cloud().read('aparelhos/' + file, signal))!.data.toString('utf8').replace(/^\uFEFF/, ''));
      if (d.programa !== 'GameModeLauncher' && typeof d.nome === 'string' && Date.now() - Date.parse(d.vistoUtc) < 60 * 86_400_000) out.push(d.nome.slice(0, 60));
    } catch (err) { if (err instanceof CloudOffline || err instanceof LoginExpired || signal?.aborted) throw err; }
    return out;
  }
  /** Códigos da Steam que os aparelhos com launcher anotaram num jogo da nuvem. */
  private async codes(id: string, signal?: AbortSignal) {
    const out = new Set<number>();
    for (const file of (await this.cloud().list(`jogos/${id}/locais`, signal)).filter(n => /^[\w-]{1,64}\.json$/.test(n)).slice(0, 20)) {
      const raw = await this.cloud().read(`jogos/${id}/locais/${file}`, signal);
      try { const code = JSON.parse(raw!.data.toString('utf8').replace(/^\uFEFF/, '')).steamId; if (Number.isSafeInteger(code) && code > 0) out.add(code); } catch { /* anotação estragada não decide nada */ }
    }
    return out;
  }
  /** Todos os nomes em uso na nuvem. */
  async names(signal?: AbortSignal) { await this.games('', signal); return this.listing!.games.map(g => String(g.nome)); }

  /** Jogos que já estão na nuvem, os de mesmo nome primeiro. */
  async games(name: string, signal?: AbortSignal, steam = 0): Promise<CloudGame[]> {
    if (!this.listing || Date.now() - this.listing.at > 120_000) {
      const store = this.cloud(), ids = (await store.list('jogos', signal)).filter(id => /^[\w-]{1,64}$/.test(id)), games: CloudRecord[] = [];
      let next = 0;
      await Promise.all(Array.from({ length: 6 }, async () => {
        while (next < ids.length) {
          const id = ids[next++];
          try { const r = await this.record(id, signal); if (r) games.push({ ...r.game, id }); }
          catch (err) { if (err instanceof CloudOffline || err instanceof LoginExpired || signal?.aborted) throw err; }
        }
      }));
      this.listing = { at: Date.now(), games };
    }
    const used = new Set(Object.values(await this.links()).map(l => l.id)), { games: list } = this.listing;
    const out: CloudGame[] = list.filter(g => !used.has(g.id) && !g.perfilDe && g.nome !== 'Saves do Switch')
      .map(g => ({ id: g.id, name: String(g.nome).slice(0, 120), same: sameName(String(g.nome), name), when: Date.parse(g.atual?.quandoUtc ?? '') || 0, bytes: g.atual?.bytes ?? 0, files: g.atual?.arquivos.length ?? 0, device: String(g.atual?.nomeAparelho ?? '').slice(0, 60) }));
    await Promise.all(out.filter(g => g.same).map(async g => {
      const codes = steam ? await this.codes(g.id, signal) : new Set<number>();
      // Mais de um código no mesmo registro: alguém ligou o jogo errado, então nenhum deles prova nada.
      g.match = codes.size > 1 ? 'name' : codes.has(steam) ? 'code' : codes.size ? 'other' : 'name';
    }));
    const rank = (g: CloudGame) => g.match ? { code: 0, name: 1, other: 2 }[g.match] : 3;
    return out.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'pt-BR'));
  }

  private async announce(signal?: AbortSignal) {
    if (Date.now() - this.announced < 86_400_000) return;
    const { device } = await this.load();
    // Sem "versao" de propósito: um GameModeSync mais antigo pararia de sincronizar se visse um número maior.
    await this.cloud().write(`aparelhos/${device}.json`, this.bytes({ id: device, nome: this.o.deviceName, sistema: 'Windows', programa: 'GameModeLauncher', vistoUtc: new Date().toISOString() }), null, signal);
    this.announced = Date.now();
  }

  // ---------- ligar ----------
  /** null = pode usar. */
  async problem(folder: string, key: string): Promise<string | null> {
    const full = path.resolve(folder);
    if (full === path.parse(full).root) return 'Escolha a pasta de saves, não o disco inteiro.';
    if (this.o.forbidden().some(f => !path.relative(f.toLowerCase(), full.toLowerCase()))) return 'Essa pasta é grande demais. Escolha a pasta de saves do jogo.';
    if (this.o.forbidden().some(f => /[\\/]windows$/i.test(f) && overlap(f, full))) return 'Essa pasta é do Windows.';
    if (overlap(this.o.dir, full)) return 'Essa pasta é do próprio launcher.';
    try { if (!await noLinks(full)) return 'Essa pasta é um atalho. Escolha a pasta verdadeira.'; } catch { return 'A pasta não existe.'; }
    for (const [other, link] of Object.entries(await this.links())) if (other !== key && overlap(link.folder, full)) return `Essa pasta já está na nuvem como "${link.name}".`;
    return await this.o.foreign(full) ? 'O GameModeSync deste PC já cuida dessa pasta.' : null;
  }

  async connect(key: string, name: string, folder: string, cloudId: string | null, signal?: AbortSignal, marks: LinkMarks = {}) {
    const wrong = await this.problem(folder, key);
    if (wrong) throw new Error(wrong);
    if ((await this.links())[key]) throw new Error('Este jogo já está na nuvem.');
    await this.attach(key, name, folder, cloudId, signal, marks);
    return this.sync(key, null, { signal });
  }
  /** Liga ou desliga o modo cópia, a pedido da pessoa. Só neste PC, sem internet. A conta guardada continua valendo nos dois modos. */
  async mirror(key: string, on: boolean, account?: string) {
    await this.persist(s => { const l = s.links[key]; if (!l) return; if (on) { l.mirror = true; if (account) l.account ??= account; } else delete l.mirror; });
  }
  /** Anota o código da Steam no arquivo deste aparelho, que só o launcher escreve: é assim que outro PC reconhece o jogo. Só depois que o save já ficou igual ao da nuvem uma vez. */
  tag(key: string, steam: number, signal?: AbortSignal) {
    return this.one(key, async () => {
      const link = (await this.links())[key];
      if (!link?.base || link.steam === steam) return;
      await this.place(link.id, link.folder, steam, signal);
      await this.persist(s => { if (s.links[key]?.id === link.id) s.links[key].steam = steam; if (s.untag) delete s.untag[link.id]; });
    });
  }
  /** Tira da nuvem os códigos de ligações desfeitas. Sem internet, fica para a próxima. */
  async untag(signal?: AbortSignal) {
    for (const [id, folder] of Object.entries((await this.load()).untag ?? {})) {
      if (!Object.values(await this.links()).some(l => l.id === id && l.steam)) await this.place(id, folder, undefined, signal);
      await this.persist(s => { if (s.untag) delete s.untag[id]; });
    }
  }
  private async place(id: string, folder: string, steam?: number, signal?: AbortSignal) {
    const { device } = await this.load();
    await this.cloud().write(`jogos/${id}/locais/${device}.json`, this.bytes({ aparelho: device, nomeAparelho: this.o.deviceName, pasta: path.resolve(folder), vistoUtc: new Date().toISOString(), sugestao: false, ...(steam && { steamId: steam }) }), null, signal);
  }
  /** Troca a pasta da nuvem destes saves. A pasta antiga continua lá, e sem base a comparação começa do zero: saves diferentes perguntam. */
  async swap(key: string, name: string, cloudId: string | null, signal?: AbortSignal) {
    await this.one(key, async () => {
      const links = await this.links(), link = links[key];
      if (!link) throw new Error('Este jogo não está na nuvem.');
      if (cloudId && Object.values(links).some(l => l.id === cloudId)) throw new Error('Essa pasta da nuvem já está em uso.');
      const wrong = await this.fix(key) ?? this.half((await this.links())[key]);
      if (wrong) throw new Error(wrong);
      if (this.owed.length) await this.persist(() => {});
      if (await this.pending(key)) throw new Error('Resolva a dúvida sobre o save antes de trocar a pasta.');
      await this.attach(key, name, link.folder, cloudId, signal, { mirror: link.mirror, account: link.account });
      this.last.delete(key);
    });
    await this.untag(signal).catch(() => {});
    return this.sync(key, null, { signal });
  }
  private async attach(key: string, name: string, folder: string, cloudId: string | null, signal?: AbortSignal, { mirror, account }: LinkMarks = {}) {
    const store = this.cloud();
    let id = cloudId;
    if (id) {
      const found = await this.record(id, signal);
      if (!found) throw new Error('Esse jogo não está mais na nuvem.');
      name = String(found.game.nome);
    } else {
      const here = await look(folder);
      if (here.error) throw new Error(here.error);
      id = randomUUID().replace(/-/g, '').slice(0, 12);
      await store.write(`jogos/${id}/jogo.json`, this.bytes({ formato: 1, id, nome: name, automatico: true, criadoUtc: new Date().toISOString(), anteriores: [] }), '', signal);
    }
    await this.persist(s => {
      // Uma foto pode ter registrado uma dúvida enquanto a nuvem respondia.
      if (doubts(s.links[key]).some(d => !d.idle)) throw new Error('Resolva a dúvida sobre o save antes de trocar a pasta.');
      this.drop(s, key); s.links[key] = { id: id!, name, folder: path.resolve(folder), base: null, at: 0, ...(mirror && { mirror }), ...(account && { account }) };
    });
    this.listing = undefined;
    await this.place(id, folder, undefined, signal).catch(() => {});
    await this.announce(signal).catch(() => {});
  }
  /** O emulador passou a usar outra pasta (pasta única de saves). A base continua valendo: a comparação é por conteúdo. */
  async relocate(key: string, folder: string) {
    if (await this.problem(folder, key)) return false;
    return this.one(key, async () => {
      if (await this.fix(key)) return false;
      await this.persist(s => { if (s.links[key]) s.links[key].folder = path.resolve(folder); });
      return true;
    });
  }
  /** Só solta deste PC. A pasta e a nuvem ficam como estão. */
  async disconnect(key: string) {
    await this.one(key, async () => { const wait = await this.fix(key); if (wait) throw new Error(wait); await this.persist(s => { this.drop(s, key); delete s.links[key]; }); });
    this.last.delete(key);
    this.listing = undefined;
    this.o.changed?.(key);
    await this.untag(AbortSignal.timeout(10_000)).catch(() => {});
  }
  /** A ligação antiga sai: o código da Steam dela também precisa sair da nuvem. A anotação pode ter ido sem ficar registrada aqui, por isso vale para todo jogo da Steam que já sincronizou. */
  private drop(s: State, key: string) { const l = s.links[key]; if (l && (l.steam || key.startsWith('steam:') && l.base)) (s.untag ??= {})[l.id] = l.folder; }

  // ---------- troca interrompida ----------
  /** Uma troca de arquivos parou no meio (queda de energia)? Volta o save de antes. Não usa a internet. */
  async mend(key: string): Promise<string | null> {
    if ((await this.links())[key]?.trade) { const wait = await this.one(key, () => this.fix(key)); if (wait) return wait; }
    return this.half((await this.links())[key]);
  }
  private half(link?: Link) { const d = doubts(link).find(x => x.kind === 'half'); return d ? tell([d]) : null; }
  /** O que a pessoa ainda precisa resolver, mesmo sem internet ou antes da primeira conferência. */
  async pending(key: string, hold?: string) { const list = doubts((await this.links())[key]).filter(d => !d.idle); return list.length ? tell(list, { hold }) : null; }
  /** null = não há mais troca no meio: a pasta está inteira, ou não dava para desfazer e virou dúvida. Um texto = não dá para mexer agora, e nem uma escolha vale até lá. */
  private async fix(key: string, rollback = false): Promise<string | null> {
    const trade = (await this.links())[key]?.trade;
    if (!trade) return null;
    // O save mudou depois da queda, ou a cópia não serve: a pessoa escolhe, e a dúvida só sai com a escolha terminada.
    const giveUp = async () => { await this.persist(s => { const l = s.links[key]; if (l) { delete l.trade; setDoubts(l, [{ kind: 'half', text: HALF }, ...doubts(l).filter(d => d.kind !== 'half')]); } }); return null; };
    const here = await look(trade.folder), now = byPath(here.files), before = byPath(trade.before ?? []), wanted = new Map(trade.files.map(f => [f.to.toLowerCase(), f]));
    if (here.error && !here.missing) return BUSY;
    const sha = (p: string) => now.get(p.toLowerCase())?.sha256, isNew = (f: Trade['files'][number]) => sha(f.to) === f.sha, isOld = (f: Trade['files'][number]) => sha(f.to) === f.old?.sha;
    // A pasta inteira precisa ser explicada pela troca: um arquivo a mais, a menos ou diferente é progresso de alguém.
    const known = !here.missing && trade.before && trade.files.every(f => isNew(f) || isOld(f)) && [...before].every(([p, f]) => wanted.has(p) || sha(p) === f.sha256) && [...now.keys()].every(p => wanted.has(p) || before.has(p));
    if (!known) return giveUp();
    if ((rollback || !trade.files.every(isNew)) && !trade.files.every(isOld)) {
      const open = await this.o.running(key);
      if (open) return `Uma troca de save parou no meio. Feche ${open} para o launcher voltar o de antes.`;
      const back = trade.files.filter(isNew);
      // Confere a cópia inteira antes de tocar no primeiro arquivo.
      for (const f of back) if (f.old) {
        if (!trade.copy) return giveUp();
        try { if ((await hashFile(within(trade.copy, f.old.caminho))).sha !== f.old.sha) return giveUp(); }
        catch (err) { return (err as NodeJS.ErrnoException).code === 'ENOENT' ? giveUp() : BUSY; }
      }
      try { await this.undo(trade, back); } catch { return BUSY; }
      if (!sameFiles((await look(trade.folder)).files, trade.before)) return giveUp();
    }
    await this.settle(key);
    return null;
  }
  private async undo(trade: Trade, files: Trade['files']) {
    for (const f of files) {
      const target = within(trade.folder, f.to);
      if (f.old && trade.copy) await this.replace(within(trade.copy, f.old.caminho), target);
      else if (!f.old) await fs.unlink(target);
    }
  }
  private async replace(from: string, target: string) {
    const temp = target + randomUUID().slice(0, 8) + '.gms-tmp';
    try { await fs.copyFile(from, temp); await fs.rename(temp, target); } finally { await fs.unlink(temp).catch(() => {}); }
  }
  private settle(key: string) { return this.persist(s => { if (s.links[key]) delete s.links[key].trade; }); }

  // ---------- dúvidas ----------
  // Todo envio passa por `upload`, e o automático só sai de lá se `weigh` não encontrar dúvida. Ela fica gravada na ligação:
  // jogar mais, reabrir o launcher, trocar de conta ou de modo não a tiram. Sai quando uma escolha termina (`conclude`) ou
  // quando a pasta volta a ser um save que a nuvem já conhece, porque aí não há nada daqui em risco.
  private raise(key: string, doubt: Doubt) { return this.must(s => { const l = s.links[key]; if (l) doubtful(l, doubt); }).finally(() => this.o.changed?.(key)); }
  /** O jogo abriu: fotografa a pasta na hora, antes da internet e da fila, porque ele logo grava por cima. */
  async photo(key: string, account?: string, wanted: Promise<boolean> = Promise.resolve(true)) {
    const link = (await this.links())[key];
    if (!link) return;
    const { files, blank, error, missing, held = [] } = await look(link.folder, true, true);
    if (!await wanted) return;
    if (error && !missing) return this.raise(key, { kind: 'old', text: 'Não consegui ler o save quando o jogo abriu, e ele pode ter voltado no tempo.' });
    // O jogo vai começar um save novo por cima de um que sumiu. Um arquivo de trava recém-criado não é o save de volta.
    const here = byPath(files), had = [...closedFiles(link).keys()];
    if (files.length && !blank && link.base?.files.length && had.length && !had.some(n => here.has(n))) await this.raise(key, GONE);
    if (!files.length || blank) {
      if (link.base?.files.length && !sameFiles(files, link.base.files)) await this.raise(key, GONE);
      return;
    }
    const same = files.filter(f => had.includes(f.caminho.toLowerCase())), core = same.length && same.length < files.length ? sign(same) : undefined;
    const shot = { sign: sign(files), ...(core && { core }), ...(account && { account }) };
    await this.must(s => {
      const l = s.links[key], last = l?.photos?.at(-1);
      if (!l || last?.sign === shot.sign && last.account === shot.account && shot.sign.startsWith(l.now!)) return;
      const mark = shot.sign.slice(0, 16), at = core?.slice(0, 16), ongoing = !!l.trip && !l.trip.over && l.now === mark, own = !!l.own?.includes(l.now + '>' + mark), old = (m?: string) => !!m && !held.length && l.now !== m && !!l.past?.includes(m);
      // O launcher fechou no meio da partida e o jogo continuou: ainda é a mesma.
      const moved = ongoing ? [] : drift(l, files), still = intact(l, moved), from = l.now ?? mark;
      if (!ongoing) {
        l.trip = { from, born: [], ...(l.past?.includes(from) && { stale: true }) };
        // Preso e mudado desde a última leitura: pode ser o save que voltou. Só passa calado o que muda em toda abertura e a pessoa já aceitou.
        const fresh = (d: Drift) => d.odd || !l.answered?.includes('L' + stamp(d.p, '')), marks = (list: Drift[]) => list.map(d => 'L' + stamp(d.p, '')).join(), left = (d: Drift) => 'L' + stamp(d.p, 'sumiu');
        const stuck = moved.filter(d => d.sha === short(HELD) && fresh(d)), lost = moved.filter(d => !d.sha && l.grew?.includes(d.p) && (l.steamed?.includes(d.p) || fresh(d)));
        // Mudar em toda abertura não é sumir em toda abertura. Sumiram todos os arquivos deste tipo: só passa calado se na abertura anterior também, e a pessoa já aceitou.
        // Com o último progresso ainda na pasta, um sim já dado vale: a versão que sai fica guardada.
        const all = moved.filter(d => !d.sha && !scrap(d.p) && !files.some(f => path.extname(f.caminho).toLowerCase() === path.extname(d.p)) && (!l.absent?.includes(d.p) || fresh(d))), eaten = still ? all.filter(d => l.answered?.includes(left(d))) : [], wiped = all.filter(d => !eaten.includes(d));
        if (eaten.length) l.stray = { ...Object.fromEntries(eaten.map(d => [d.p, d.was])), ...l.stray };
        // Tudo o que o último progresso gravou sumiu ou mudou ao abrir: sobrou só o que não é save, como um log.
        const missing = still ? wiped : [...new Set([...lost, ...wiped])];
        if (missing.length) doubtful(l, { ...GONE, pair: [marks(missing), ...wiped.map(left)].join() });
        if (stuck.length) doubtful(l, { kind: 'old', pair: marks(stuck), text: 'O jogo prendeu um arquivo que mudou desde a última partida, e não deu para conferir se o save voltou no tempo.' });
        l.habit = moved.map(d => d.p).slice(0, HABIT); l.absent = moved.filter(d => !d.sha).map(d => d.p).slice(0, HABIT); if (!l.absent.length) delete l.absent;
      }
      l.photos = [...l.photos ?? [], { ...shot, ...(moved.length && { drift: moved, ...(still && { still }) }), ...(own ? { own } : (at ? at !== l.now && (old(at) || old(mark)) : old(mark)) && { old: true }) }];
      observe(l, files);
      // Uma foto perdida poderia ser justamente a do save antigo.
      if (l.photos.length > PHOTOS) { l.photos = l.photos.slice(-PHOTOS); doubtful(l, { kind: 'old', text: 'Houve muitas partidas sem comparar o save com a nuvem.' }); }
    });
  }
  /** O jogo fechou (ou acabou de abrir, se `closed` for falso), com ou sem internet: anota o save que ficou e, se a conta da Steam é outra, que ele é duvidoso. */
  async glance(key: string, closed = true) {
    const care = await this.o.care?.(key) ?? {}, link = (await this.links())[key];
    if (!care.old || care.block || !link) return;
    const here = await look(link.folder), ok = !here.error && here.files.length && !here.blank;
    await this.must(s => { const l = s.links[key]; if (!l) return; const live = closed && l.trip && !l.trip.over; if (live) l.trip!.over = Date.now(); if (ok) homecoming(l, here.files);
      // Sem ter visto o jogo abrir, a próxima conferência ainda compara com o fechamento anterior.
      if (!ok || !live) return;
      // O que mudou ao abrir e voltou ao fechar não vira costume: se um dia não voltar, chama atenção.
      const had = closedFiles(l), now = byPath(here.files);
      l.habit = l.habit?.filter(p => short(now.get(p)?.sha256 ?? '') !== had.get(p));
      shut(l, here.files); });
    if (care.hold) await this.raise(key, { kind: 'account', text: care.hold });
  }
  /** Anota a pasta. Com o jogo fechado, confere antes se algum arquivo voltou no tempo sem uma partida no meio. */
  private async see(key: string, files: CloudFile[], game: CloudRecord, care: Care) {
    const link = (await this.links())[key], moved = drift(link, files), fresh = byPath(files), had = closedFiles(link);
    if (link.now === sign(files).slice(0, 16) && !moved.length && fresh.size === had.size) return;
    const open = await this.o.running(key);
    await this.must(s => {
      const l = s.links[key];
      if (!l) return;
      const during = !!l.trip && !l.trip.over, late = !!l.trip?.over && Date.now() - l.trip.over <= LINGER;
      if (!open && !during && !care.hold) {
        const { doubt, stray } = judge(l, game, moved, intact(l, moved));
        // A pasta inteira igual a um save antigo tem a pergunta própria em `weigh`.
        if (doubt && !older(l, game, files)) doubtful(l, { kind: 'old', pair: doubt, text: 'Com o jogo fechado, parte do save deste PC voltou a ser igual à de uma versão mais antiga.' });
        if (!late && Object.keys(stray).length) l.stray = { ...stray, ...l.stray };
      }
      homecoming(l, files);
      if (!open) shut(l, files);
    });
  }
  /** Compara as fotos com as versões da nuvem. Igual a uma mais nova que a base: a comparação parte dela. Igual a uma mais antiga: a Steam voltou no tempo, e o que foi jogado depois vem de lá. */
  private async develop(key: string, game: CloudRecord, care: Care) {
    const link = (await this.links())[key], photos = link.photos;
    if (!photos?.length || care.hold) return;
    const all = [game.atual, ...game.anteriores ?? []].filter((v): v is Version => !!v && !v.emBranco && v.arquivos.length > 0).sort((a, b) => b.numero - a.numero);
    const base = link.base && sign(link.base.files);
    const hits = photos.filter(p => !link.account || p.account === link.account).flatMap(p => { const v = all.find(x => [p.sign, p.core].includes(sign(x.arquivos))); return v || p.sign !== base && p.old ? [{ v, sign: p.sign, own: p.own }] : []; });
    const top = hits.reduce<Version | null>((a, h) => h.v && (!a || h.v.numero > a.numero) ? h.v : a, null), last = hits.filter(h => !h.own).at(-1), known = Math.max(top?.numero ?? 0, link.base?.number ?? 0);
    const pair = last && game.atual ? last.sign + '>' + sign(game.atual.arquivos) : '';
    // Já respondida, e o save da nuvem está guardado para sempre: não há o que perguntar.
    const back = care.old && last && (last.v?.numero ?? 0) < known && !(link.answered?.includes(pair) && !revived(game) && !losing(game, []));
    await this.persist(s => {
      const l = s.links[key];
      if (!l) return;
      const newer = top && top.numero > (l.base?.number ?? 0), split = !newer && l.mirror && game.atual && game.atual.numero > (l.base?.number ?? 0) ? brought(l, game, game.atual, photos.at(-1)!) : null;
      // O mesmo par de conteúdos que a pessoa já aceitou não pergunta de novo. Um conteúdo novo, de qualquer lado, pergunta. Também pergunta se o de lá não está mais guardado ou se a pessoa voltou para ele.
      const next = newer ? top : split?.every(x => l.apart?.includes(x.id) && x.kept && !revived(game)) ? game.atual! : null;
      if (split && !next) l.split = split.map(x => x.id).slice(0, HABIT); else delete l.split;
      if (next) {
        // O que a Steam já trouxe de outro PC é save: nunca mais passa por log.
        const had = byPath(l.base?.files ?? []), came = [...byPath(next.arquivos)].filter(([p, f]) => had.get(p)?.sha256 !== f.sha256 && photos.some(x => x.drift?.some(d => d.p === p && d.sha === short(f.sha256)))).map(([p]) => p);
        if (came.length) l.steamed = [...new Set([...l.steamed ?? [], ...came])].slice(-HABIT);
        rebase(l, { number: next.numero, files: light(kept(next.arquivos)) });
      }
      if (back) doubtful(l, { kind: 'old', pair, text: `Ao abrir o jogo, o save deste PC era ${last.v ? `o da versão ${last.v.numero}, que é mais antiga que a da nuvem` : 'um que já tinha sido trocado'}.` });
      if (care.old) for (const p of photos) if (p.drift && (!link.account || p.account === link.account)) {
        const { doubt, stray } = judge(l, game, p.drift, p.still);
        if (doubt && !back) doubtful(l, { kind: 'old', pair: doubt, text: 'Ao abrir o jogo, parte do save deste PC era igual à de uma versão mais antiga que a da nuvem.' });
        if (Object.keys(stray).length) l.stray = { ...stray, ...l.stray };
      }
      l.photos = l.photos?.slice(photos.length);
      if (!l.photos?.length) delete l.photos;
    });
  }
  /** O único lugar que diz se este save pode andar sozinho. */
  private async weigh(key: string, here: Snapshot, game: CloudRecord, care: Care): Promise<Result> {
    if (this.owed.length) await this.persist(() => {});
    await this.develop(key, game, care);
    if (care.old && !here.error && here.files.length && !here.blank) await this.see(key, here.files, game, care);
    const link = (await this.links())[key], cloud = game.atual, r = decide(link, here, game), at = r.status;
    if (!here.error && (sameFiles(here.files, cloud?.arquivos) || sameFiles(here.files, link.base?.files))) {
      // Com a outra conta ainda em uso, a dúvida dela continua para a próxima mudança.
      if (link.doubt) await this.persist(s => { const l = s.links[key]; if (l) setDoubts(l, doubts(l).flatMap(d => d.kind === 'account' && care.hold ? [{ ...d, idle: true }] : [])); });
      return quiet(link, here, at === 'synced' ? { ...r, detail: r.detail + told(game, link) } : r, cloud?.nomeAparelho);
    }
    if (cloud && care.hold && ['upload', 'merge', 'strange', 'conflict'].includes(at)) await this.raise(key, { kind: 'account', text: care.hold });
    // Com o jogo aberto, um arquivo pela metade ou de trava é normal: só vira dúvida se continuar assim depois. A devolução da Steam está na foto da abertura.
    if (cloud && !await this.o.running(key)) {
      if (care.old && link.base && (at === 'upload' || at === 'merge')) {
        const past = older(link, game, here.files), pair = sign(here.files) + '>' + sign(cloud.arquivos);
        if (past && !(link.answered?.includes(pair) && !revived(game) && (!losing(game, here.files) || !full(game)))) await this.raise(key, { kind: 'old', pair, text: `O save deste PC tinha voltado a ser igual ${past}.` });
      }
      if (at === 'strange') await this.raise(key, { kind: 'strange', text: r.detail });
      if (at === 'empty') await this.raise(key, GONE);
      // Uma versão com nota da pessoa usa as vagas dela; sem vaga, também pergunta.
      // As três vagas do launcher já estão cheias: antes de soltar uma, a pessoa confere. No máximo uma vez por mês em cada jogo.
      if (care.old && (at === 'upload' || at === 'merge') && (cloud.nota ? full(game) : (game.anteriores ?? []).filter(safe).length >= SAFE && Math.abs(Date.now() - (link.eased ?? 0)) > EASED) && unexplained(link, game, here.files))
        await this.raise(key, { kind: 'old', pair: MANY, text: 'O save mudou várias vezes de um jeito que não reconheci. Confira se este é o certo: as versões de antes estão em Versões.' });
    }
    const open = doubts((await this.links())[key]);
    if (open.length && (cloud || open.some(d => d.kind === 'half')) && !['error', 'no-save', 'download'].includes(at)) {
      if (open.some(d => d.idle)) await this.persist(s => { const l = s.links[key]; if (l) setDoubts(l, doubts(l).map(({ idle: _, ...d }) => d)); });
      if (at === 'strange' && open.length === 1 && open[0].kind === 'strange') return r;
      const others = open.filter(d => at !== 'empty' || d.kind !== 'empty');
      return { status: at === 'empty' ? 'empty' : 'conflict', detail: tell(others, { hold: care.hold, lead: at === 'empty' || at === 'conflict' ? r.detail : undefined, odd: at === 'strange' ? r.detail : undefined }) };
    }
    return quiet(link, here, r, cloud?.nomeAparelho);
  }
  /** A pasta e a nuvem ficaram iguais. Tudo numa gravação só: base, conta, fim da troca e, se foi uma escolha, fim da dúvida. */
  private conclude(key: string, number: number, files: CloudFile[], care: Care, chosen: boolean, { pairs = [], guarded, settled }: { pairs?: string[]; /** Um envio que não guardou nada por segurança. */ guarded?: null; /** A pessoa ficou com o daqui. */ settled?: boolean } = {}) {
    return this.persist(s => {
      const l = s.links[key];
      if (!l) return;
      if (care.old) { observe(l, files); shut(l, files); }
      l.base = { number, files: light(files) }; l.at = Date.now();
      delete l.trade; delete l.shut; delete l.stray;
      if (guarded === null) delete l.guarded;
      if (settled && l.split) l.apart = [...new Set([...l.apart ?? [], ...l.split])].slice(-HABIT);
      delete l.split;
      if (care.account && !care.hold) l.account ??= care.account;
      if (!chosen) return;
      if (care.account) l.account = care.account;
      if (doubts(l).some(d => d.pair === MANY)) l.eased = Date.now();
      if (pairs.length) l.answered = [...new Set([...l.answered ?? [], ...pairs])].slice(-ANSWERS);
      delete l.doubt; delete l.photos;
    });
  }

  // ---------- conferir e sincronizar ----------
  private sides(here: Snapshot, game: CloudRecord): Pick<Result, 'local' | 'cloud' | 'full'> {
    return { ...(losing(game, here.files) && full(game) && { full: true }), ...(!here.error && { local: { when: here.newest, files: here.files.length, bytes: here.bytes, device: this.o.deviceName } }),
      ...(game.atual && { cloud: { when: Date.parse(game.atual.quandoUtc) || 0, files: game.atual.arquivos.length, bytes: game.atual.bytes, device: String(game.atual.nomeAparelho).slice(0, 60) } }) };
  }
  private failure(err: unknown): Result {
    if (err instanceof CloudOffline) return { status: 'offline', detail: 'Sem internet agora. Sincronizo quando voltar.' };
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOSPC') return { status: 'error', detail: 'O disco ficou sem espaço.' };
    if (code) return { status: 'error', detail: 'O Windows não deixou ler ou gravar os saves. Feche o jogo e tente de novo.' };
    return { status: 'error', detail: err instanceof Error ? err.message : 'Não foi possível sincronizar.' };
  }

  /** Só olha: não envia nem baixa. */
  /** Confere uma pasta que é de outro programa. Só leitura, dos dois lados. */
  /** Baixa a versão atual para uma pasta temporária e confere cada arquivo pelo SHA-256. Não toca nos saves nem na nuvem. */
  async verify(id: string, signal?: AbortSignal): Promise<{ files: number; bytes: number; when: number; device: string } | null> {
    const version = (await this.record(id, signal))?.game.atual;
    if (!version) return null;
    const store = this.cloud(), groups = new Map<string, CloudFile[]>();
    for (const f of version.arquivos) {
      const from = f.pacote ?? version.zip;
      if (!from || !packageName.test(from)) throw new Error('A versão da nuvem não diz onde estão os arquivos.');
      groups.set(from, [...groups.get(from) ?? [], f]);
    }
    await this.temp(async dir => {
      let n = 0;
      for (const [name, files] of groups) {
        const zip = path.join(dir, `p${n++}.zip`);
        if (!await store.download(`jogos/${id}/${name}`, zip, signal)) throw new Error('Falta um pacote deste save na nuvem.');
        const index = await readZip(zip);
        for (const f of files) {
          signal?.throwIfAborted();
          const entry = index.get(f.entrada ?? f.caminho);
          if (!entry) throw new Error(`Falta um arquivo na nuvem: ${f.caminho}`);
          const target = path.join(dir, 'conferir');
          await extract(zip, entry, target, { sha256: f.sha256, size: f.tamanho });
          await fs.unlink(target).catch(() => {});
        }
        await fs.unlink(zip).catch(() => {});
      }
    });
    return { files: version.arquivos.length, bytes: version.bytes, when: Date.parse(version.quandoUtc) || 0, device: String(version.nomeAparelho).slice(0, 60) };
  }
  async compare(id: string, folder: string, base: Link['base'], signal?: AbortSignal): Promise<Result & { name?: string }> {
    const raw = await this.record(id, signal);
    if (!raw) return { status: 'gone', detail: 'Este jogo não está mais na nuvem.' };
    return { ...decide({ base }, await look(folder, false), raw.game), name: raw.game.nome };
  }
  check(key: string, signal?: AbortSignal): Promise<Result> {
    return this.one(key, async () => {
      const link = (await this.links())[key];
      if (!link) return { status: 'unknown', detail: '' };
      const care = await this.o.care?.(key) ?? {};
      if (care.block) return this.note(key, { status: 'error', detail: care.block });
      try {
        const wait = await this.fix(key), found = await this.record(link.id, signal);
        if (!found) return this.note(key, { status: 'gone', detail: 'Este jogo foi tirado da nuvem. Os saves deste PC não mudaram.' });
        const here = await look(link.folder, false);
        return this.note(key, { ...(wait ? { status: 'conflict' as const, detail: wait } : await this.weigh(key, here, found.game, care)), ...this.sides(here, found.game) });
      } catch (err) { return this.note(key, this.failure(err)); }
    });
  }

  sync(key: string, choice: CloudPick | null, opts: { auto?: boolean; signal?: AbortSignal; /** Antes de jogar: só traz, não envia. */ incoming?: boolean } = {}): Promise<Result> {
    return this.one(key, async () => {
      const link = (await this.links())[key], { signal } = opts;
      if (!link) throw new Error('Este jogo não está na nuvem.');
      const care = await this.o.care?.(key) ?? {};
      if (care.block) return this.note(key, { status: 'error', detail: care.block });
      try {
        const found = await this.record(link.id, signal);
        if (!found) return this.note(key, { status: 'gone', detail: 'Este jogo foi tirado da nuvem. Os saves deste PC não mudaram.' });
        if (await this.o.foreign(link.folder)) return this.note(key, { status: 'synced', detail: 'O GameModeSync cuida desta pasta.' });
        const wait = await this.fix(key), { game, tag } = found, here = await look(link.folder), sides = this.sides(here, game);
        // A troca parada ainda pode ser desfeita (falta só fechar o jogo): nem uma escolha vale antes disso.
        if (wait) return this.note(key, { status: 'conflict', detail: wait, ...sides });
        const verdict = await this.weigh(key, here, game, care);
        if (opts.auto && game.automatico === false) return this.note(key, { ...verdict, ...sides });
        if (choice === null && verdict.status === 'synced') {
          if (game.atual) await this.conclude(key, game.atual.numero, here.files, care, false);
          return this.note(key, { ...verdict, ...sides });
        }
        // O save da nuvem que perde a escolha fica para sempre, como a tela promete. Sem vaga, a pessoa decide antes: nenhum outro sai para abrir espaço.
        const loser = !!choice && choice !== 'cloud' && losing(game, here.files);
        if (loser && choice === 'local' && full(game)) return this.note(key, { ...verdict, ...sides, full: true });
        const act = choice === 'local' || choice === 'local-anyway' ? 'upload' : choice === 'cloud' ? 'download' : verdict.status;
        if (!['upload', 'download', 'merge'].includes(act) || opts.incoming && act === 'upload' || link.mirror && !choice && act !== 'upload') return this.note(key, { ...verdict, ...sides });
        const open = await this.o.running(key);
        if (open) return this.note(key, { ...verdict, ...sides, detail: `Feche ${open} para sincronizar.` });
        let notice = '';
        if (act === 'upload') notice = await this.upload(key, game, tag, choice ? 'conflito-este' : 'mudou', !!choice, !!opts.auto, care, signal, loser && !full(game));
        else {
          if (!game.atual) throw new Error('A nuvem ainda não tem save deste jogo.');
          // Numa escolha, a cópia do save daqui fica guardada para sempre.
          await this.download(key, (await this.links())[key], game, game.atual, here, act === 'merge' ? 'antes-de-juntar' : choice ? 'conflito' : 'antes-de-baixar', act === 'merge', !!choice, signal);
          if (act === 'merge') notice = await this.upload(key, game, tag, 'juntou', false, !!opts.auto, care, signal);
          else await this.conclude(key, game.atual.numero, (await look(link.folder)).files, care, !!choice);
        }
        const now = await look(link.folder, false), after = (await this.links())[key];
        const cloud: CloudSide = { when: act === 'download' ? sides.cloud!.when : Date.now(), files: after.base!.files.length, bytes: now.bytes, device: act === 'download' ? sides.cloud!.device : this.o.deviceName };
        return this.note(key, { status: 'synced', detail: (act === 'upload' ? 'Enviado para a nuvem.' : act === 'download' ? `Trouxe o save de ${sides.cloud!.device}.` : 'Juntou os saves dos dois aparelhos.') + notice, local: this.sides(now, game).local, cloud });
      } catch (err) {
        if (err instanceof Doubtful) return this.note(key, err.result);
        if (signal?.aborted) return this.note(key, { status: 'offline', detail: 'A nuvem demorou para responder. Confiro de novo depois.' });
        return this.note(key, this.failure(err));
      }
    });
  }


  private async temp<T>(work: (dir: string) => Promise<T>) {
    const dir = path.join(this.o.dir, 'temp', randomUUID());
    await fs.mkdir(dir, { recursive: true });
    try { return await work(dir); } finally { await fs.rm(dir, { recursive: true, force: true }).catch(() => {}); }
  }
  private used = (game: CloudRecord) => new Set([game.atual, ...game.anteriores ?? []].flatMap(v => v ? v.arquivos.map(f => f.pacote ?? v.zip).filter((p): p is string => !!p) : []));

  /** O único caminho para a nuvem. `chosen`: a pessoa acabou de escolher este save; sem isso, qualquer dúvida para aqui. */
  private async upload(key: string, game: CloudRecord, tag: string, reason: string, chosen: boolean, auto: boolean, care: Care, signal?: AbortSignal, keep = false) {
    const store = this.cloud(), { device } = await this.load(), here = await look((await this.links())[key].folder);
    if (!chosen) {
      const r = await this.weigh(key, here, game, care);
      if (r.status !== 'upload' && r.status !== 'merge') throw new Doubtful({ ...r, ...this.sides(here, game) });
    }
    const link = (await this.links())[key], past = care.old && game.atual && older(link, game, here.files);
    if (link.trade) throw new Error(BUSY);
    // Save antigo que a pessoa já aceitou uma vez: vai sozinho, mas o da nuvem fica para sempre.
    if (past && !chosen) keep = losing(game, here.files) && !full(game);
    const pairs = [...past ? [sign(here.files) + '>' + sign(game.atual!.arquivos)] : [], ...doubts(link).flatMap(d => d.pair?.startsWith('L') ? d.pair.split(',') : d.pair && game.atual && d.pair.endsWith('>' + sign(game.atual.arquivos)) ? [d.pair] : [])];
    // Rede de segurança: o save mudou sem explicação e ninguém escolheu. A versão que sai não some na fila das 10.
    let guard = !chosen && !keep && unexplained(link, game, here.files);
    // A nota da pessoa fica: a versão é guardada como dela.
    if (guard && game.atual!.nota) { guard = false; keep = true; }
    if (here.error) throw new Error(here.error);
    if (!here.files.length) throw new Error('A pasta está vazia: não há o que enviar.');
    if (here.blank && game.atual && !game.atual.emBranco) throw new Error('Os arquivos daqui estão em branco e a nuvem tem save. Não enviei.');
    const number = (game.atual?.numero ?? 0) + 1, name = `p${String(number).padStart(6, '0')}-${device.slice(0, 6)}.zip`;
    // Só vai o que a nuvem ainda não tem, comparando o conteúdo.
    const known = new Map<string, { pacote: string; entrada: string }>();
    for (const v of [game.atual, ...game.anteriores ?? []]) for (const f of v?.arquivos ?? []) {
      const pacote = f.pacote ?? v!.zip;
      if (pacote && !known.has(f.sha256)) known.set(f.sha256, { pacote, entrada: f.entrada ?? f.caminho });
    }
    const whole = new Set(here.files.flatMap(f => known.get(f.sha256)?.pacote ?? [])).size > PACKAGES;
    const fresh = [...new Map(here.files.filter(f => whole || !known.has(f.sha256)).map(f => [f.sha256, f])).values()], sent = new Set(fresh.map(f => f.sha256));
    let written = false;
    try {
      if (fresh.length) await this.temp(async dir => {
        const zip = path.join(dir, 'envio.zip');
        await writeZip(zip, fresh.map(f => ({ name: f.sha256, file: within(link.folder, f.caminho), sha256: f.sha256 })));
        await store.upload(`jogos/${link.id}/${name}`, zip, signal);
      });
      const files = here.files.map(f => ({ ...f, ...(sent.has(f.sha256) ? { pacote: name, entrada: f.sha256 } : known.get(f.sha256)!) }));
      const previous = game.atual ? [keep ? { ...game.atual, paraSempre: true } : guard ? { ...game.atual, paraSempre: true, nota: SAFETY } : game.atual, ...game.anteriores ?? []] : game.anteriores ?? [];
      const held = thin(previous);
      // As marcadas "para sempre" não entram na conta.
      let ordinary = 0;
      const next: CloudRecord = { ...game, id: link.id, formato: FORMAT, anteriores: held.filter(v => v.paraSempre || ++ordinary < KEEP),
        atual: { numero: number, aparelho: device, nomeAparelho: this.o.deviceName, quandoUtc: new Date().toISOString(), bytes: here.bytes, emBranco: here.blank, motivo: reason, automatico: auto, paraSempre: false,
          sistemaState: 'Windows', arquivos: files } };
      signal?.throwIfAborted();
      const open = await this.o.running(key);
      if (open) throw new Error(`Feche ${open} para sincronizar.`);
      // Antes de enviar: se a resposta se perder, o aviso não se perde junto.
      if (guard) await this.persist(s => { const l = s.links[key]; if (l && !game.anteriores?.some(v => v.numero === l.guarded && safe(v))) l.guarded = game.atual!.numero; });
      await store.write(`jogos/${link.id}/jogo.json`, this.bytes(next), tag, signal);
      written = true;
      await this.conclude(key, number, here.files, care, chosen, { pairs, ...(!guard && { guarded: null }), settled: reason === 'conflito-este' });
      await this.clean(link.id, next).catch(() => {});
      await store.write('mudancas.json', this.bytes({ aparelho: device, jogo: link.id, versao: number, quandoUtc: new Date().toISOString() }), null, signal).catch(() => {});
      await this.announce(signal).catch(() => {});
      return told(next, (await this.links())[key]);
    } finally {
      // A resposta pode ter se perdido no caminho: só sai o pacote que ninguém usa mesmo.
      if (!written && fresh.length) await (async () => {
        const now = await this.record(link.id);
        if (now && !this.used(now.game).has(name)) await store.remove(`jogos/${link.id}/${name}`);
      })().catch(() => {});
    }
  }

  /** Manda para a lixeira os pacotes que nenhuma versão guardada usa. */
  private async clean(id: string, game: CloudRecord) {
    const store = this.cloud(), used = this.used(game), names = await store.list(`jogos/${id}`);
    const old = names.filter(n => packageName.test(n) && !used.has(n) && Number(/\d{6}/.exec(n)![0]) <= game.atual!.numero);
    if (!old.length) return;
    const now = await this.record(id);
    if (!now) return;
    const still = this.used(now.game);
    for (const n of old) if (!still.has(n)) await store.remove(`jogos/${id}/${n}`);
  }

  private async download(key: string, link: Link, game: CloudRecord, version: Version, here: Snapshot, reason: string, merge: boolean, chosen: boolean, signal?: AbortSignal) {
    if (here.error && !here.missing) throw new Error(here.error);
    if (version.emBranco && here.files.length && !here.blank && !chosen) throw new Error('A nuvem só tem arquivos em branco e este PC tem save. Não baixei.');
    const store = this.cloud(), mine = byPath(here.files), theirs = merge ? changed(link.base!.files, version.arquivos, false) : null;
    const wanted = kept(version.arquivos).filter(f => mine.get(f.caminho.toLowerCase())?.sha256 !== f.sha256 && (!theirs || theirs.has(f.caminho.toLowerCase())));
    if (!wanted.length) return;
    await this.temp(async dir => {
      const groups = new Map<string, CloudFile[]>();
      for (const f of wanted) {
        const from = f.pacote ?? version.zip;
        if (!from || !packageName.test(from)) throw new Error('A versão da nuvem não diz onde estão os arquivos.');
        groups.set(from, [...groups.get(from) ?? [], f]);
      }
      let n = 0;
      for (const [name, files] of groups) {
        const zip = path.join(dir, `p${n++}.zip`);
        if (!await store.download(`jogos/${link.id}/${name}`, zip, signal)) throw new Error('Falta um arquivo deste save na nuvem. O save deste PC não mudou.');
        const index = await readZip(zip);
        for (const f of files) {
          const entry = index.get(f.entrada ?? f.caminho);
          if (!entry) throw new Error('Falta um arquivo deste save na nuvem. O save deste PC não mudou.');
          const target = within(path.join(dir, 'x'), f.caminho);
          await fs.mkdir(path.dirname(target), { recursive: true });
          await extract(zip, entry, target, { sha256: f.sha256, size: f.tamanho });
        }
        await fs.unlink(zip).catch(() => {});
      }
      const copy = here.files.length ? await this.copy(key, link, here, reason) : null;
      const again = await look(link.folder);
      if ((again.error && !(here.missing && again.missing)) || !sameFiles(again.files, here.files)) throw new Error('O save mudou durante o download. Tente de novo.');
      const trade: Trade = { folder: link.folder, copy, before: light(here.files), files: wanted.map(f => { const old = mine.get(f.caminho.toLowerCase()); return { to: f.caminho, sha: f.sha256, old: old ? { caminho: old.caminho, sha: old.sha256 } : null }; }) };
      await this.persist(s => { const l = s.links[key]; if (l) { l.trade = trade; delete l.trip; } });
      try {
        let checked = 0;
        for (const f of wanted) {
          signal?.throwIfAborted();
          if (Date.now() - checked > 250) { const open = await this.o.running(key); if (open) throw new Error(`Feche ${open} para sincronizar.`); checked = Date.now(); }
          const target = within(link.folder, f.caminho);
          await fs.mkdir(path.dirname(target), { recursive: true });
          await this.replace(within(path.join(dir, 'x'), f.caminho), target);
        }
        await this.settle(key);
      } catch (err) {
        // Antes de desfazer, confere o progresso e a cópia como faria depois de uma queda.
        await this.fix(key, true).catch(() => {});
        throw err;
      }
    });
  }

  // ---------- cópias neste PC ----------
  copies(key: string) { return path.join(this.o.dir, 'copias', key.replace(/[^\w-]/g, '_').slice(0, 80)); }
  private async copy(key: string, link: Link, here: Snapshot, reason: string) {
    const root = this.copies(key), now = new Date(), two = (n: number) => String(n).padStart(2, '0');
    const name = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}_${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())}-${String(now.getMilliseconds()).padStart(3, '0')}-${reason}`;
    const dir = path.join(root, name);
    await copyFolder(link.folder, dir, here.files);
    if (!sameFiles((await look(dir)).files, here.files)) throw new Error('Não consegui guardar a cópia do save atual. Nada mudou.');
    // Guarda as 10 mais novas. As de conflito nunca saem sozinhas.
    // O relógio pode ter voltado. A cópia desta troca precisa sobreviver até para desfazê-la.
    const automatic = /^\d{4}-\d\d-\d\d_[\d-]+-antes-de-\w+$/;
    const old = (await fs.readdir(root)).filter(n => n !== name && automatic.test(n)).sort().reverse().slice(automatic.test(name) ? COPIES - 1 : COPIES);
    for (const n of old) await fs.rm(path.join(root, n), { recursive: true, force: true }).catch(() => {});
    return dir;
  }

  // ---------- versões ----------
  async versions(key: string, signal?: AbortSignal): Promise<CloudVersion[]> {
    const link = (await this.links())[key], found = link && await this.record(link.id, signal);
    if (!found) throw new Error('Este jogo não está mais na nuvem.');
    return [found.game.atual, ...found.game.anteriores!].flatMap((v, i) => v ? [{ number: v.numero, when: Date.parse(v.quandoUtc) || 0, device: String(v.nomeAparelho).slice(0, 60), bytes: v.bytes, files: v.arquivos.length,
      current: i === 0, forever: !!v.paraSempre, reason: safe(v) ? 'guardada' : String(v.motivo ?? '') }] : []);
  }
  /** Traz uma versão antiga e a envia como nova, para valer em todos os aparelhos. */
  restore(key: string, number: unknown): Promise<Result> {
    return this.one(key, async () => {
      const link = (await this.links())[key], found = link && await this.record(link.id);
      const version = found && [found.game.atual, ...found.game.anteriores!].find(v => v?.numero === number);
      if (!version) throw new Error('Essa versão não existe mais.');
      if (await this.o.foreign(link.folder)) throw new Error('O GameModeSync cuida desta pasta. Volte a versão por ele.');
      const open = await this.o.running(key);
      if (open) throw new Error(`Feche ${open} antes.`);
      const care = await this.o.care?.(key) ?? {}, wait = await this.fix(key) ?? this.half((await this.links())[key]);
      if (care.block || wait) throw new Error(care.block ?? wait!);
      const here = await look(link.folder), mine = !doubts((await this.links())[key]).some(d => d.kind === 'choice');
      try {
        // Gravada antes: se a volta parar no meio do caminho até a nuvem, o que ficou na pasta não vai sozinho.
        await this.raise(key, { kind: 'choice', text: `A volta para a versão ${number} não terminou.` });
        await this.download(key, (await this.links())[key], found.game, version, here, 'antes-de-voltar', false, true);
        if (version !== found.game.atual) await this.upload(key, found.game, found.tag, 'voltou-' + number, true, false, care);
        else await this.conclude(key, version.numero, (await look(link.folder)).files, care, true);
      } catch (err) {
        const same = !(await this.links())[key]?.trade && sameFiles((await look(link.folder)).files, here.files);
        if (same && mine) await this.persist(s => { const l = s.links[key]; if (l) setDoubts(l, doubts(l).filter(d => d.kind !== 'choice')); }).catch(() => {});
        else if (!same) this.note(key, { status: 'conflict', detail: await this.pending(key) ?? BUSY });
        throw new Error(this.failure(err).detail);
      }
      return this.note(key, { status: 'synced', detail: `Voltou para a versão ${number}.` });
    });
  }
  async forever(key: string, number: unknown, on: boolean) {
    const link = (await this.links())[key], found = link && await this.record(link.id);
    const version = found && [found.game.atual, ...found.game.anteriores!].find(v => v?.numero === number);
    if (!version) throw new Error('Essa versão não existe mais.');
    if (on && full(found.game)) throw new Error('Dá para guardar até 20 versões para sempre.');
    version.paraSempre = on;
    // Marcada pela pessoa, deixa de ser a do launcher.
    if (version.nota === SAFETY) delete version.nota;
    try { await this.cloud().write(`jogos/${link.id}/jogo.json`, this.bytes(found.game), found.tag); } catch (err) { throw err instanceof CloudRace ? err : new Error(this.failure(err).detail); }
    return this.versions(key);
  }
}
const NUMBER = /^(?:\d+|[ivx]+)$/;
/** Nome para comparar, sem acento, espaço nem pontuação. Vale qualquer alfabeto, números vizinhos não se juntam ("I & II" não é "III") e o "+" do fim conta. */
export const plain = (s: string) => (s.replace(/[™®©]/g, '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase()
  .match(/[\p{L}\p{N}\p{M}]+\+*/gu) ?? []).filter((w, i, all) => !(w === 'and' && NUMBER.test(all[i - 1] ?? '') && NUMBER.test(all[i + 1] ?? '')))
  .reduce((out, w, i, all) => out + (i && NUMBER.test(w) && NUMBER.test(all[i - 1]) ? '.' : '') + w, '');
/** Mesmo nome. Um nome só de símbolos vale apenas se for idêntico. */
export const sameName = (a: string, b: string) => { const x = plain(a); return x ? x === plain(b) : !!a.trim() && a.trim() === b.trim(); };
