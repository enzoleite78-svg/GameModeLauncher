// Google Drive no Retrô: downloads, "Qual é o console?", jogos com aviso e a ligação com a conta. Cobre a estante, que continua montada.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PACK_CODES, type DriveAction, type DriveJob, type DriveLeft, type DriveRom } from '../../shared/driveRoms';
import { systemById } from '../../shared/retro';
import { size } from '../components/CloudSaves';
import { ConsolePicker, DriveCover, DriveStages } from '../components/DriveGame';
import { DriveSetup } from '../components/DriveSetup';
import { StoreDownloads } from '../components/EmulatorStore';
import { Modal, nav } from '../components/Modal';
import { Hints } from '../components/ui';
import { count, doing, driveJobs, duration, isPacked, onDriveJobs, percent, SHORT, stepOf, useDrive, useDriveAct, useDriveJobs, useFocusKeeper, useTick, watchingDownloads } from '../lib/driveRoms';
import { storeDoing, storeJobs, storeLive, storeMeasured, useStoreJobs } from '../lib/emulatorStore';
import { onAction } from '../lib/input';
import { focusByKey } from '../lib/nav';
import { sfx } from '../lib/sound';

type Toast = (text: string, tone?: 'info' | 'ok' | 'warn') => void;
type Tab = 'downloads' | 'console' | 'notes' | 'setup';
const FIRST: Tab[] = ['downloads', 'console', 'notes', 'setup'];

export function DriveHub({ toast, close, play }: { toast: Toast; close: () => void; play: (game: string) => void }) {
  const { view } = useDrive(), root = useRef<HTMLElement>(null);
  const asked = useMemo(() => view?.roms.filter(r => r.status === 'question') ?? [], [view?.roms]);
  const noted = useMemo(() => view?.roms.filter(r => ['incomplete', 'blocked', 'away'].includes(r.status)) ?? [], [view?.roms]);
  const [tab, setTab] = useState<Tab>();
  // Abre no que mais interessa agora. Depois disso, só a pessoa troca.
  const now: Tab = tab ?? (driveJobs().some(j => j.phase !== 'done') || storeJobs().length ? 'downloads' : !view || view.account.state !== 'connected' || !view.folders.length ? 'setup' : asked.length ? 'console' : 'downloads');
  useEffect(() => { if (view && !tab) setTab(now); }, [view]);
  const names: Record<Tab, string> = { downloads: 'Downloads', console: 'Qual é o console?', notes: 'Com aviso', setup: 'Conta e pastas' };
  const number: Partial<Record<Tab, number>> = { console: asked.length, notes: noted.length };
  useFocusKeeper(root);
  useLayoutEffect(() => { focusByKey('drive-tab-' + now, false); root.current?.scrollTo(0, 0); }, [now]);
  useLayoutEffect(() => onAction(action => {
    if (document.querySelector('dialog[open]')) return false;
    if (action === 'back') { sfx.back(); close(); return true; }
    if (action === 'lb' || action === 'rb') { sfx.tab(); setTab(FIRST[(FIRST.indexOf(now) + (action === 'lb' ? -1 : 1) + FIRST.length) % FIRST.length]); return true; }
    return ['select', 'start', 'x', 'y'].includes(action);
  }), [close, now]);
  return <section className="retro-game-page drive-hub scroll" aria-label="Google Drive" data-nav-layer ref={root}>
    <div className="rg-body">
      <header className="rg-heading"><h1>Google Drive</h1><button className="btn-ghost" {...nav('drive-back')} onClick={close}>Voltar à estante</button></header>
      <nav className="rg-tabs" aria-label="Partes">{FIRST.map(t => <button key={t} {...nav('drive-tab-' + t)} aria-current={now === t ? 'page' : undefined} onClick={() => setTab(t)}>
        {names[t]}{number[t] ? <em>{number[t]!.toLocaleString('pt-BR')}</em> : null}</button>)}</nav>
      {now === 'downloads' && <Downloads toast={toast} play={play} setup={() => setTab('setup')} />}
      {now === 'console' && <Questions roms={asked} toast={toast} />}
      {now === 'notes' && <Notes roms={noted} left={view?.scan.left ?? []} />}
      {now === 'setup' && <DriveSetup toast={toast} />}
    </div>
    <Hints items={[['accept', 'Selecionar'], ['lb', 'Aba anterior'], ['rb', 'Próxima aba'], ['back', 'Voltar']]} />
  </section>;
}

// ---- downloads ----
const LIVE = ['checking', 'downloading', 'waiting', 'playing', 'extracting', 'finishing'], STUCK = ['error', 'question'];
function Downloads({ toast, play, setup }: { toast: Toast; play: (game: string) => void; setup: () => void }) {
  const jobs = useDriveJobs(), emulators = useStoreJobs(), { view } = useDrive(), [drop, setDrop] = useState<DriveJob>();
  const { busy, act } = useDriveAct(toast);
  const news = view?.roms.filter(r => r.status === 'new').length ?? 0;
  const parts: [string, DriveJob[]][] = [['Agora', jobs.filter(j => LIVE.includes(j.phase))], ['Precisa de você', jobs.filter(j => STUCK.includes(j.phase))],
    ['Na fila', jobs.filter(j => j.phase === 'queued' || j.phase === 'paused')], ['Prontos', jobs.filter(j => j.phase === 'done')]];
  // O pedido pode terminar enquanto a pergunta está na tela.
  const dropping = drop && jobs.find(j => j.id === drop.id && j.phase !== 'done' && j.phase !== 'finishing');
  useEffect(() => { if (drop && !dropping) setDrop(undefined); }, [drop, dropping]);
  return <div className="drive-downloads">
    {view?.notice && <p className="drive-lead cloud-problem" role="alert">{view.notice}</p>}
    <StoreDownloads toast={toast} play={play} />
    {!jobs.length && !emulators.length && <div className="drive-empty"><p><b>Nenhum download agora.</b></p>
      <p>{view?.account.state !== 'connected' ? 'Ligue o seu Google Drive para ver os jogos que estão nele.' : news ? `${count(news, 'jogo espera', 'jogos esperam')} por você na estante, com a marca “Para instalar”.` : 'Escolha as pastas dos seus jogos para eles aparecerem na estante.'}</p>
      {!(view?.account.state === 'connected' && news) && <button {...nav('drive-go-setup')} className="btn-ghost" onClick={setup}>Conta e pastas</button>}</div>}
    {parts.map(([name, list]) => !!list.length && <section key={name} className="drive-part" aria-label={name}><h2>{name}</h2>
      {list.map(j => <Job key={j.id} job={j} packed={isPacked(j)} big={LIVE.includes(j.phase)} play={play} drop={() => setDrop(j)} toast={toast} />)}</section>)}
    {dropping && <Modal initial="dj-keep" close={() => setDrop(undefined)}>
      <h2 id="folder-title">{dropping.placed ? 'Tirar' : 'Cancelar'} “{dropping.title}”{dropping.placed && ' da lista'}?</h2>
      <p>{dropping.placed ? 'O jogo já foi baixado e continua no disco. Ele só sai desta lista.' : (!dropping.received ? 'Ele sai da fila.' : stepOf(dropping, false) === 'get' && dropping.phase !== 'extracting' ? `Os ${size(dropping.received)} já baixados são apagados.` : 'O que já foi baixado é apagado deste PC.') + ' O jogo continua no seu Drive.'}</p>
      <footer><button {...nav('dj-keep')} onClick={() => setDrop(undefined)}>Continuar com ele</button>
        <button {...nav('dj-drop')} className="drive-danger" aria-busy={!!busy} onClick={() => void act('cancel', () => window.api.driveRomsJob(dropping.id, 'cancel')).then(() => setDrop(undefined))}>{dropping.placed ? busy ? 'Tirando…' : 'Tirar da lista' : busy ? 'Cancelando…' : 'Cancelar o download'}</button></footer></Modal>}
  </div>;
}

/** O botão certo para cada situação. Os textos dos motivos vêm prontos do main. */
function mainOf(j: DriveJob, got: boolean): [string, DriveAction | 'enter' | 'play' | 'during' | null] {
  switch (j.phase) {
    case 'done': return ['Jogar', 'play'];
    case 'finishing': return ['Aguarde', null];
    case 'paused': return ['Continuar', 'resume'];
    case 'waiting': return ['Tentar agora', 'resume'];
    case 'playing': return [got ? 'Continuar durante o jogo' : 'Baixar durante o jogo', 'during'];
    case 'question': return ['Ficar com os dois', 'both'];
    case 'error': return j.code === 'login' || j.code === 'scope' ? ['Entrar no Google', 'enter'] : ['changed', 'corrupt'].includes(j.code ?? '') ? ['Baixar de novo', 'resume'] : ['Tentar de novo', 'resume'];
    default: return ['Pausar', 'pause'];
  }
}
function Job({ job: j, packed, big, play, drop, toast }: { job: DriveJob; packed: boolean; big: boolean; play: (game: string) => void; drop: () => void; toast: Toast }) {
  const { busy, act } = useDriveAct(toast), step = stepOf(j, packed), [label, action] = mainOf(j, step !== 'get'), done = j.phase === 'done', ending = j.phase === 'finishing';
  // Só o que a pessoa pode resolver aqui. Trocar de disco (FAT32) ou entrar na conta já vem no texto do motivo.
  const tip = j.phase !== 'error' ? '' : (j.code === 'disk-full' ? ' Libere espaço e tente de novo.' : '') + (packed && step === 'unpack' && !['fat', 'login', 'scope'].includes(j.code ?? '') ? PACK_CODES.includes(j.code!) ? ' Só baixa outra vez se o arquivo do Drive mudar.' : ' O que já baixou está guardado: não baixa outra vez.' : '');
  useTick(j.phase === 'waiting');
  const wait = j.phase === 'waiting' && j.retryAt ? Math.max(0, Math.ceil((j.retryAt - Date.now()) / 1000)) : 0;
  const main = () => {
    if (!action) return;
    if (action === 'play') { if (j.game) play(j.game); return; }
    void act('main', () => action === 'enter' ? window.api.driveRomsEnter() : action === 'during' ? window.api.driveRomsOptions({ whilePlaying: true }) : window.api.driveRomsJob(j.id, action));
  };
  const amount = `${size(j.received)} de ${size(j.total)}`;
  return <article className={'drive-job glass panel is-' + j.phase + (big ? ' is-big' : '')} aria-label={j.title}>
    <DriveCover rom={j.rom} title={j.title} system={j.system} />
    <div className="drive-what">
      <h3>{j.title}</h3>
      <p>{systemById(j.system)?.name} · Disco {j.disk}</p>
      {j.message && <p className={STUCK.includes(j.phase) ? 'cloud-problem' : ''} role="status">{j.message}{tip}{wait ? ` Nova tentativa em ${wait} s.` : ''}</p>}
      {j.phase === 'playing' && <p role="status">Esperando você fechar o jogo para continuar.</p>}
      {!done && (big || j.received > 0) && <DriveStages job={j} packed={packed} />}
      {!(STUCK.includes(j.phase) && step !== 'get') && <p className="drive-numbers">{done ? <span>{SHORT.done} · {size(j.total)}</span> : <>
        <b>{j.phase === 'downloading' || j.phase === 'extracting' ? percent(j) + '%' : big && step === 'check' ? 'Quase pronto' : doing(j)}</b>
        {(step === 'get' || j.phase === 'extracting') && <span>{j.received ? amount : size(j.total)}</span>}
        {j.phase === 'paused' && step === 'unpack' && <span>Já baixou. Falta descompactar.</span>}
        {j.phase === 'downloading' && <span className="drive-pace">{j.speed ? `${size(j.speed)}/s` : 'Medindo…'}{j.eta !== null && ` · ${j.eta < 60 ? 'falta ' : 'faltam '}${duration(j.eta)}`}</span>}</>}</p>}
    </div>
    <div className="drive-does">
      <button {...nav('dj-main-' + j.id)} className={done || STUCK.includes(j.phase) ? 'folder-primary' : ''} aria-busy={!!busy} aria-disabled={!action} onClick={main}>{busy ? 'Um instante…' : label}</button>
      <button {...nav('dj-cancel-' + j.id)} aria-disabled={ending} onClick={() => ending ? undefined : done ? void act('out', () => window.api.driveRomsJob(j.id, 'cancel')) : drop()}>{done ? 'Tirar da lista' : j.phase === 'question' ? 'Não instalar' : 'Cancelar'}</button>
    </div>
  </article>;
}

// ---- "Qual é o console?" ----
function Questions({ roms, toast }: { roms: DriveRom[]; toast: Toast }) {
  const [open, setOpen] = useState<{ roms: DriveRom[]; folder?: string }>(), [shown, setShown] = useState(60);
  const groups = useMemo(() => {
    // Cada jogo entra na pasta mais próxima que tenha mais de um: um jogo por subpasta também vira uma pergunta só.
    const many = new Map<string, number>(), out = new Map<string, { id: string; path: string; roms: DriveRom[] }>();
    for (const r of roms) for (const f of r.folders) many.set(f.id, (many.get(f.id) ?? 0) + 1);
    for (const r of roms) {
      const i = Math.max(0, r.folders.findIndex(f => many.get(f.id)! > 1)), f = r.folders[i];
      const g = out.get(f?.id ?? r.id) ?? out.set(f?.id ?? r.id, { id: f?.id ?? r.id, path: r.folders.slice(i).map(x => x.name).reverse().join(' › '), roms: [] }).get(f?.id ?? r.id)!;
      g.roms.push(r);
    }
    return [...out.values()].sort((a, b) => b.roms.length - a.roms.length);
  }, [roms]);
  if (!roms.length) return <div className="drive-empty"><p><b>Tudo certo por aqui.</b></p><p>Quando o launcher não souber de qual console é um jogo, a pergunta aparece nesta aba.</p></div>;
  return <section className="drive-part"><p className="drive-lead">O launcher não conseguiu descobrir o console destes jogos. Responda uma vez por pasta e eles vão para a estante certa.</p>
    <div className="drive-asks">{groups.slice(0, shown).map(g => <button key={g.id} {...nav('dq-' + g.id)} className="glass panel" onClick={() => setOpen({ roms: g.roms, folder: g.roms.length > 1 ? g.id : undefined })}>
      <span><b>{g.path}</b><small>{g.roms.slice(0, 3).map(r => r.title).join(', ')}{g.roms.length > 3 ? '…' : ''}</small></span><em>{count(g.roms.length, 'jogo', 'jogos')}</em></button>)}
      {groups.length > shown && <button {...nav('dq-more')} className="glass panel" onClick={() => setShown(shown + 60)}><b>Mostrar mais</b></button>}</div>
    {open && <ConsolePicker roms={open.roms} folder={open.folder} toast={toast} close={() => setOpen(undefined)} />}
  </section>;
}

// ---- jogos que não dá para instalar ----
function Notes({ roms, left }: { roms: DriveRom[]; left: DriveLeft[] }) {
  const [shown, setShown] = useState<Record<string, number>>({});
  const groups = useMemo(() => {
    const out = new Map<string, DriveRom[]>();
    for (const r of roms) { const why = r.note ?? 'O launcher não consegue instalar este jogo.'; out.set(why, [...out.get(why) ?? [], r]); }
    return [...out];
  }, [roms]);
  if (!roms.length && !left.length) return <div className="drive-empty"><p><b>Nenhum aviso.</b></p><p>Jogos incompletos ou que o launcher não consegue instalar aparecem aqui, com o motivo.</p></div>;
  return <>{!!roms.length && <section className="drive-part"><p className="drive-lead">Estes jogos estão no seu Drive, mas não dá para instalar agora. Depois de arrumar, procure de novo em Conta e pastas.</p>
    <div className="drive-asks">{groups.map(([why, list], i) => { const n = shown[why] ?? 8; return <button key={why} {...nav('dn-' + i)} className="glass panel is-note" onClick={() => setShown({ ...shown, [why]: n + 40 })}>
      <span><b>{why}</b><small>{list.slice(0, n).map(r => r.title).join(' · ')}</small>{list.length > n && <small className="drive-more">Mostrar mais {Math.min(40, list.length - n)}</small>}</span><em>{count(list.length, 'jogo', 'jogos')}</em></button>; })}</div></section>}
    {!!left.length && <section className="drive-part" aria-label="Fora da lista"><p className="drive-lead">Isto ficou fora da lista de jogos. Se houver um jogo no meio, mude o nome ou o formato dele no Drive e procure de novo.</p>
      <div className="drive-asks">{left.map((l, i) => <button key={l.why} {...nav('dl-' + i)} className="glass panel is-note">
        <span><b>{l.why}</b><small>{l.names.join(' · ')}{l.count > l.names.length ? '…' : ''}</small></span><em>{l.count.toLocaleString('pt-BR')}</em></button>)}</div></section>}</>;
}

// ---- botão da estante e avisos ----
/** Entrada do Google Drive na estante. Com um download, mostra o andamento no próprio botão. */
export function DriveButton({ k, open }: { k: string; open: () => void }) {
  const jobs = useDriveJobs().filter(j => j.phase !== 'done'), { view } = useDrive();
  const live = jobs.find(j => LIVE.includes(j.phase)), stuck = jobs.some(j => STUCK.includes(j.phase));
  const asks = view?.roms.some(r => r.status === 'question'), late = view?.account.state === 'expired';
  const store = useStoreJobs(), emu = store.find(storeLive);
  const text = live ? doing(live) : emu ? `${emu.name}: ${storeDoing(emu)}` : store.some(j => j.phase === 'error') || stuck ? 'Download parou' : jobs.length ? 'Downloads em pausa' : 'Google Drive';
  return <button {...nav(k)} data-nav-group="rp-tools" className={'drive-button' + (live || emu ? ' is-live' : '')} onClick={open}>
    {text}{live && jobs.length > 1 && <small>+{jobs.length - 1}</small>}{!live && !emu && (stuck || late || asks || store.length > 0) && <i className="drive-dot" role="img" aria-label="Precisa de você" />}
    {!live && emu && storeMeasured(emu) && <span className="drive-line" aria-hidden="true"><i key={emu.id + emu.phase} style={{ transform: `scaleX(${emu.total ? emu.received / emu.total : 0})` }} /></span>}
    {live && <span className="drive-line" aria-hidden="true"><i key={live.id + live.phase} style={{ transform: `scaleX(${live.total ? live.received / live.total : 0})` }} /></span>}</button>;
}
/** No Museu, que não tem a barra de botões: só informa. */
export function DriveChip() {
  const live = useDriveJobs().find(j => LIVE.includes(j.phase));
  return live ? <p className="drive-chip">{live.title} · {live.phase === 'downloading' ? `${percent(live)}%` : doing(live)}</p> : null;
}
/** Um download que para precisa avisar em qualquer tela. O jogo pronto já é avisado pela leitura das pastas. */
export function DriveNotices({ toast }: { toast: Toast }) {
  useEffect(() => {
    let old = new Map(driveJobs().map(j => [j.id, j.phase]));
    return onDriveJobs(() => {
      const list = driveJobs(), hub = watchingDownloads();
      for (const j of list) if (STUCK.includes(j.phase) && old.has(j.id) && old.get(j.id) !== j.phase && !hub) toast(`${j.title}: ${j.message}`, 'warn');
      old = new Map(list.map(j => [j.id, j.phase]));
    });
  }, [toast]);
  return null;
}
