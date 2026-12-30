// Baixar o emulador que falta (v1.9): a pergunta antes do jogo, o andamento, o cartão em Downloads e a lista das Configurações.
// Nada é baixado sem o sim. As consultas, os textos de erro e os endereços são do processo principal (shared/emulatorStore.ts).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SUGGESTED, type StoreItem, type StoreJob, type StoreLink, type StoreOffer, type StoreTarget } from '../../shared/emulatorStore';
import { SYSTEMS, systemById } from '../../shared/retro';
import { onStoreJobs, readStore, storeAmount, storeDoing, storeJobOf, storeJobs, storeLive, storeMeasured, useStoreJobs } from '../lib/emulatorStore';
import { focusByKey, focusFirst } from '../lib/nav';
import { ipcMessage, setRetroState, useRetro } from '../lib/retro';
import { gameOpen, onEmulatorQuestion, type EmulatorQuestion } from '../lib/retroPlay';
import { sfx } from '../lib/sound';
import { size } from './CloudSaves';
import { Bar } from './DriveGame';
import { Modal, nav } from './Modal';
import './emulatorStore.css';

type Toast = (text: string, tone?: 'info' | 'ok' | 'warn') => void;
const day = (iso?: string) => iso && /^\d{4}-\d\d-\d\d/.test(iso) ? iso.slice(0, 10).split('-').reverse().join('/') : '';

/** O que ainda vai faltar, uma frase por linha. Cada linha recebe foco: com texto grande, dá para ler tudo pelo controle. */
function Notes({ notes, links, preset, k, say }: { notes: string[]; links: StoreLink[]; preset: string; k: string; say: (text: string) => void }) {
  if (!notes.length && !links.length) return null;
  return <>
    {!!notes.length && <><h3>O que ainda vai faltar</h3><ul className="es-notes">{notes.map((n, i) => <li key={n} tabIndex={0} {...nav(`${k}-note-${i}`)}>{n}</li>)}</ul></>}
    {!!links.length && <div className="es-links">{links.map(l => <button key={l.id} {...nav(`${k}-link-${l.id}`)} onClick={() => void window.api.emulatorStoreLink(preset, l.id).then(() => say('A página abriu no navegador.'), err => say(ipcMessage(err, 'Não foi possível abrir a página.')))}>{l.label}</button>)}</div>}
  </>;
}
function Progress({ job }: { job: StoreJob }) {
  return <div className="es-progress"><b>{storeDoing(job)}</b><span>{storeAmount(job)}</span>
    {storeMeasured(job) ? <Bar key={job.phase} value={job.total ? job.received / job.total : 0} label={storeDoing(job)} /> : null}
    {job.message && <p>{job.message}</p>}</div>;
}

export interface AskProps {
  target: StoreTarget;
  /** play = a pessoa quer abrir o jogo; install = o jogo vem do Drive junto; setup = Configurações do Retrô. */
  mode: 'play' | 'install' | 'setup';
  title?: string;
  toast: Toast;
  /** true = siga com o jogo (abrir ou baixar). */
  finish: (go: boolean) => void;
}
export function EmulatorAsk({ target, mode, title, toast, finish }: AskProps) {
  const [offer, setOffer] = useState<StoreOffer | null>(null), [error, setError] = useState(''), [note, setNote] = useState('');
  const [disk, setDisk] = useState<string | null>(null), [step, setStep] = useState<'ask' | 'others'>('ask');
  const [busy, setBusy] = useState(false), [job, setJob] = useState('');
  const jobs = useStoreJobs(), now = jobs.find(j => j.id === job), alive = useRef(true), ended = useRef(false);
  const end = (go: boolean) => { if (ended.current) return; ended.current = true; finish(go); };
  const latest = useRef(end); latest.current = end;
  const ask = (t: StoreTarget) => {
    setOffer(null); setError(''); setNote('');
    window.api.emulatorStoreOffer(t).then(o => {
      if (!alive.current) return;
      // Não falta nada: a biblioteca mudou enquanto a pergunta abria.
      if (!o) { latest.current(true); return; }
      // Um download deste emulador já andando não começa outra vez.
      const going = o.kind === 'manual' ? undefined : storeJobOf(o.preset);
      if (going) { if (mode === 'install') { latest.current(true); return; } setJob(going.id); }
      setOffer(o); setDisk(o.disks.find(d => d.suggested)?.token ?? o.disks.find(d => !d.problem)?.token ?? null);
    }, err => { if (alive.current) setError(ipcMessage(err, 'Não foi possível consultar agora.')); });
  };
  useEffect(() => { alive.current = true; ask(target); return () => { alive.current = false; }; }, []);

  const sys = systemById(offer?.system ?? ('system' in target ? target.system : '')), both = mode === 'install', name = offer?.name ?? '';
  const fits = offer?.disks.filter(d => !d.problem) ?? [], at = offer?.disks.find(d => d.token === disk) ?? offer?.disks[0], full = offer?.kind === 'download' && !fits.length;
  const get = async () => {
    if (busy || !offer?.token || full) return;
    setBusy(true); setError('');
    try {
      const id = await window.api.emulatorStoreGet(offer.token, offer.kind === 'download' ? disk : null);
      sfx.accept();
      if (both) { toast(offer.kind === 'ready' ? `O ${name} vai ser usado neste console.` : `O ${name} entrou nos downloads, junto com o jogo.`, 'ok'); end(true); return; }
      setJob(id);
    } catch (err) { sfx.error(); setError(ipcMessage(err, 'Não foi possível começar.')); }
    finally { if (alive.current) setBusy(false); }
  };
  const mine = async () => {
    if (busy || !offer || !sys) return;
    setBusy(true); setError('');
    try {
      const r = await window.api.retroAddEmulator(offer.preset, sys.id);
      if (!r) return;
      setRetroState(r.state); sfx.accept(); toast(r.warning ?? `${name} cadastrado.`, r.warning ? 'warn' : 'ok'); end(true);
    } catch (err) { sfx.error(); setError(ipcMessage(err, 'Não foi possível adicionar.')); }
    finally { if (alive.current) setBusy(false); }
  };
  const again = async (action: 'retry' | 'cancel') => {
    if (busy || !now) return;
    setBusy(true); setError('');
    try { await window.api.emulatorStoreJob(now.id, action); if (action === 'cancel') end(false); }
    catch (err) { sfx.error(); setError(ipcMessage(err, 'Não foi possível concluir.')); }
    finally { if (alive.current) setBusy(false); }
  };
  // Pronto e com a pessoa ainda aqui esperando: o jogo abre. Quem deixou em segundo plano recebe só o aviso.
  const phase = now?.phase, clear = !!now && !now.notes.length;
  useEffect(() => {
    if (phase !== 'done') return;
    if (mode === 'play' && clear && document.hasFocus() && !gameOpen()) { void window.api.emulatorStoreJob(now!.id, 'dismiss').catch(() => {}); latest.current(true); }
    else sfx.accept();
  }, [phase]);
  const playNow = () => { void window.api.emulatorStoreJob(now!.id, 'dismiss').catch(() => {}); end(true); };

  if (job) {
    const done = phase === 'done', bad = phase === 'error';
    return <Modal key={'job-' + (done ? 'done' : bad ? 'bad' : 'live')} initial={done ? mode === 'play' ? 'es-play' : 'es-close' : bad ? 'es-retry' : 'es-hide'} close={() => end(false)} className="folder-dialog es-dialog">
      <h2 id="folder-title">{done ? `${now!.name} pronto` : bad ? `O ${now!.name} não ficou pronto` : `Baixando o ${now?.name ?? name}`}</h2>
      <div className="list-body es-body">
        {!now && <p role="status">Este download saiu da lista.</p>}
        {now && !done && <Progress job={now} />}
        {now && !done && !bad && mode === 'play' && <p>{title ? `“${title}” abre` : 'O jogo abre'} assim que terminar, se você continuar nesta tela. O launcher não abre jogo sozinho depois que você sai daqui.</p>}
        {done && <p role="status">{now!.notes.length ? mode === 'play' ? 'O emulador está pronto, mas confira isto antes de jogar.' : 'O emulador já está no launcher. Confira o que falta.' : 'O emulador já está no launcher.'}</p>}
        {done && <Notes notes={now!.notes} links={now!.links} preset={now!.preset} k="es" say={setNote} />}
      </div>
      <p role={error ? 'alert' : 'status'} className="es-message">{error || note}</p>
      <footer data-nav-line="">
        {now && !done && <button {...nav('es-cancel')} aria-disabled={busy} onClick={() => void again('cancel')}>{bad ? 'Desistir' : 'Cancelar download'}</button>}
        {(done || !now) && <button {...nav('es-close')} className={mode === 'play' && now ? '' : 'folder-primary'} onClick={() => end(false)}>Fechar</button>}
        {now && !done && !bad && <button {...nav('es-hide')} className="folder-primary" onClick={() => end(false)}>Deixar baixando</button>}
        {bad && <button {...nav('es-retry')} className="folder-primary" aria-disabled={busy} onClick={() => void again('retry')}>Tentar de novo</button>}
        {done && mode === 'play' && <button {...nav('es-play')} className="folder-primary" onClick={playNow}>Jogar</button>}
      </footer>
    </Modal>;
  }

  if (offer && step === 'others') return <Modal key="others" initial="es-other-0" close={() => setStep('ask')} className="folder-dialog es-dialog">
    <h2 id="folder-title">Outro emulador de {sys?.name}</h2>
    <div className="list-body es-others">{offer.others.map((o, i) => <button key={o.preset} {...nav('es-other-' + i)} onClick={() => { setStep('ask'); ask({ ...target, preset: o.preset } as StoreTarget); }}>{o.name}</button>)}</div>
    <footer><button {...nav('es-others-back')} onClick={() => setStep('ask')}>Voltar</button></footer>
  </Modal>;

  const kind = offer?.kind, stop = kind === 'manual' || kind === 'offline', game = title ? `“${title}”` : 'este jogo';
  const heading = !offer ? 'Procurando o emulador' : kind === 'manual' ? `O launcher não baixa o ${name}` : kind === 'offline' ? 'Não deu para consultar agora' : kind === 'ready' ? `Usar o ${name}?` : kind === 'core' ? `Falta uma parte do ${name}` : both ? 'Baixar o emulador junto?' : `Baixar o ${name}?`;
  const lead = !offer ? '' : stop ? offer.problem : mode === 'setup' ? kind === 'ready' ? `O ${name} já está neste PC. Basta ligar ${sys ? 'ao ' + sys.name : 'ao launcher'}, sem baixar nada.` : kind === 'core' ? `O ${name} já está neste PC. Falta só a parte que abre jogos de ${sys?.name}.` : `O launcher baixa do lugar oficial e deixa pronto para usar.`
    : kind === 'ready' ? `Para jogar ${game} falta escolher o emulador. O ${name} já está neste PC: basta ligar ao ${sys?.name}, sem baixar nada.`
    : kind === 'core' ? `Para jogar ${game}, o ${name} precisa da parte que abre jogos de ${sys?.name}.` : `Para jogar ${game} falta o emulador ${name}. ${both ? 'Baixar junto?' : 'Quer baixar agora?'}`;
  const main = kind === 'ready' ? both ? 'Usar e baixar o jogo' : mode === 'play' ? 'Usar e jogar' : 'Usar este' : both ? 'Baixar os dois' : kind === 'core' ? 'Baixar a parte que falta' : 'Baixar';
  const nextDisk = () => { const i = fits.findIndex(d => d.token === disk); setDisk(fits[(i + 1) % fits.length].token); };
  return <Modal key={'ask-' + (offer?.preset ?? '') + (kind ?? '')} initial={!offer ? 'es-no' : kind === 'offline' ? 'es-again' : kind === 'manual' ? both ? 'es-only' : 'es-no' : full ? 'es-no' : 'es-yes'} close={() => { if (!busy) end(false); }} className="folder-dialog es-dialog">
    <h2 id="folder-title">{heading}</h2>
    <div className="list-body es-body">
      {!offer && !error && <p role="status">{title ? `Vendo o que falta para jogar “${title}”…` : 'Falando com o site oficial…'}</p>}
      {lead && <p className="es-lead">{lead}</p>}
      {offer && (kind === 'download' || kind === 'core') && <dl>
        {offer.version && <><dt>Versão</dt><dd>{offer.version}{day(offer.date) && ` · ${day(offer.date)}`}</dd></>}
        {!!offer.size && <><dt>Baixa</dt><dd>{size(offer.size)}{kind === 'download' && offer.need ? `, e usa perto de ${size(offer.need)} para instalar` : ''}</dd></>}
        <dt>De onde vem</dt><dd>{offer.from}</dd>
        {offer.license && <><dt>Licença</dt><dd>{offer.license}</dd></>}
        {offer.core && <><dt>Vem junto</dt><dd>{offer.core}</dd></>}
        {kind === 'download' && at && !full && <><dt>Fica em</dt><dd>{at.folder}{at.warning && <small>{at.warning}</small>}</dd></>}
      </dl>}
      {kind === 'download' && fits.length > 1 && <button {...nav('es-disk')} className="es-cycle" onClick={nextDisk}>Disco <b>‹ {at?.label} {size(at?.free ?? 0)} livres ›</b></button>}
      {full && <p role="alert">Nenhum disco tem espaço para este emulador. Libere espaço e tente de novo.</p>}
      {offer?.check && <p className="rs-note">{offer.check === 'sha256' ? 'Antes de instalar, o launcher confere se o arquivo é igual ao original.' : 'Este site não publica um código para conferir o arquivo. O launcher confere o endereço oficial e o tamanho.'}</p>}
      {offer && <Notes notes={offer.notes} links={offer.links} preset={offer.preset} k="es" say={setNote} />}
      {offer && (!!offer.others.length || sys) && kind !== 'core' && <div className="es-links">
        {!!offer.others.length && <button {...nav('es-others')} onClick={() => setStep('others')}>Escolher outro emulador</button>}
        {sys && kind !== 'ready' && <button {...nav('es-mine')} aria-disabled={busy} onClick={() => void mine()}>Já tenho este emulador</button>}</div>}
    </div>
    <p role={error ? 'alert' : 'status'} className="es-message">{error || note}</p>
    <footer data-nav-line="">
      <button {...nav('es-no')} aria-disabled={busy} onClick={() => { if (!busy) end(false); }}>{kind === 'manual' && !both ? 'Fechar' : 'Cancelar'}</button>
      {both && <button {...nav('es-only')} aria-disabled={busy} onClick={() => { if (!busy) end(true); }}>Só o jogo</button>}
      {(kind === 'offline' || error && !offer) && <button {...nav('es-again')} className="folder-primary" onClick={() => ask(offer ? { ...target, preset: offer.preset } as StoreTarget : target)}>Tentar de novo</button>}
      {offer && !stop && <button {...nav('es-yes')} className="folder-primary" aria-disabled={busy || full} onClick={() => void get()}>{busy ? 'Um instante…' : main}</button>}
    </footer>
  </Modal>;
}

/** Mostra a pergunta quando um jogo é aberto sem emulador e avisa, em qualquer tela, o que terminou ou parou. */
export function EmulatorGuard({ toast }: { toast: Toast }) {
  const [ask, setAsk] = useState<EmulatorQuestion | null>(null), key = useRef<string | undefined>(undefined);
  useEffect(() => onEmulatorQuestion(q => { key.current = (document.activeElement as HTMLElement | null)?.dataset.navKey; setAsk(q); }), []);
  useEffect(() => {
    let old = new Map(storeJobs().map(j => [j.id, j.phase]));
    return onStoreJobs(() => {
      const list = storeJobs(), shown = !!document.querySelector('.es-dialog, .es-job, .es-store');
      for (const j of list) if (old.has(j.id) && old.get(j.id) !== j.phase && !shown) {
        if (j.phase === 'done') toast(`${j.name} pronto${j.notes.length ? '. Veja em Downloads o que ainda falta.' : ' para usar.'}`, 'ok');
        else if (j.phase === 'error') toast(`${j.name}: ${j.message ?? 'o download parou.'}`, 'warn');
      }
      old = new Map(list.map(j => [j.id, j.phase]));
    });
  }, [toast]);
  if (!ask) return null;
  return <EmulatorAsk key={ask.game} target={{ game: ask.game }} mode="play" title={ask.title} toast={toast} finish={go => {
    setAsk(null); ask.done(go);
    // O botão Jogar ficou desligado durante a pergunta: espera ele voltar para devolver o foco.
    setTimeout(() => { if (document.activeElement === document.body && !(key.current && focusByKey(key.current, false))) focusFirst(undefined, false); }, 80);
  }} />;
}

/** Emuladores na página de downloads do Retrô, junto dos jogos do Drive. */
export function StoreDownloads({ toast, play }: { toast: Toast; play: (game: string) => void }) {
  const jobs = useStoreJobs(), games = useRetro()?.data.games, [busy, setBusy] = useState('');
  if (!jobs.length) return null;
  const act = async (j: StoreJob, action: 'cancel' | 'retry' | 'dismiss') => {
    if (busy) return;
    setBusy(j.id);
    try { await window.api.emulatorStoreJob(j.id, action); } catch (err) { sfx.error(); toast(ipcMessage(err, 'Não foi possível concluir.'), 'warn'); }
    finally { setBusy(''); }
  };
  return <section className="drive-part" aria-label="Emuladores"><h2>Emuladores</h2>{jobs.map(j => { const done = j.phase === 'done', bad = j.phase === 'error', game = j.game && games?.find(g => g.id === j.game && !g.missing); return <article key={j.id} className="es-job glass panel" aria-label={j.name}>
    <div><h3>{j.name}</h3><p>{[j.version && `Versão ${j.version}`, systemById(j.system)?.name].filter(Boolean).join(' · ')}</p>
      <Progress job={j} />{done && <Notes notes={j.notes} links={j.links} preset={j.preset} k={'esj-' + j.id} say={toast} />}</div>
    <div className="drive-does">
      {bad && <button {...nav('es-job-retry-' + j.id)} className="folder-primary" aria-disabled={!!busy} onClick={() => void act(j, 'retry')}>Tentar de novo</button>}
      {done && game && <button {...nav('es-job-play-' + j.id)} className="folder-primary" onClick={() => play(game.id)}>Jogar {game.title}</button>}
      <button {...nav('es-job-out-' + j.id)} aria-disabled={!!busy} onClick={() => void act(j, storeLive(j) ? 'cancel' : 'dismiss')}>{storeLive(j) ? 'Cancelar' : 'Tirar da lista'}</button></div>
  </article>; })}</section>;
}

/** "Baixar emulador" nas Configurações do Retrô: o console de um lado, os emuladores dele do outro. */
export function EmulatorStoreDialog({ start, toast, close }: { start?: string; toast: Toast; close: () => void }) {
  const jobs = useStoreJobs(), state = useRetro(), [items, setItems] = useState<StoreItem[] | null>(null), [error, setError] = useState('');
  const systems = SYSTEMS.filter(s => SUGGESTED[s.id]), [sel, setSel] = useState(start && SUGGESTED[start] ? start : systems[0].id), [ask, setAsk] = useState<string | null>(null);
  const load = () => { setError(''); readStore().then(v => setItems(v.items), err => setError(ipcMessage(err, 'Não foi possível ler a lista.'))); };
  const finished = jobs.filter(j => j.phase === 'done').length;
  useEffect(load, [finished, state?.data.emulators.length]);
  const sys = systemById(sel)!, cfg = state?.data.systems[sel], emus = state?.data.emulators ?? [];
  const usual = (id: string) => { const c = state?.data.systems[id]; return emus.find(e => (e.id === c?.emulator || e.id === c?.alt) && e.systems.includes(id)); };
  const list = SUGGESTED[sel].map(p => items?.find(i => i.preset === p)).filter((i): i is StoreItem => !!i);
  const initial = useRef('es-sys-' + sel);
  useLayoutEffect(() => { if (!ask && document.activeElement === document.body) focusByKey('es-sys-' + sel, false); });
  const back = () => { const k = 'es-get-' + ask; setAsk(null); load(); requestAnimationFrame(() => { if (!focusByKey(k, false)) focusByKey('es-sys-' + sel, false); }); };
  return <>
    <Modal initial={initial.current} close={close} className="folder-dialog es-store">
      <h2 id="folder-title">Baixar emulador</h2>
      <p className="es-lead">Escolha o console. O launcher baixa do site oficial de cada emulador, só depois que você confirmar.</p>
      {error && <p role="alert">{error}</p>}
      <div className="list-body es-shop">
        <div className="es-systems">{systems.map(s => { const now = usual(s.id); return <button key={s.id} {...nav('es-sys-' + s.id)} data-nav-group="es-systems" data-nav-right={'es-get-' + SUGGESTED[s.id][0]} aria-current={s.id === sel}
          aria-label={`${s.name}: ${now ? 'usa o ' + now.name : 'sem emulador'}`} onFocus={() => setSel(s.id)} onClick={() => { setSel(s.id); requestAnimationFrame(() => focusByKey('es-get-' + SUGGESTED[s.id][0], false)); }}><strong>{s.name}</strong><span>{now ? now.name : 'Sem emulador'}</span></button>; })}</div>
        <section aria-label={sys.name}><h3>{sys.name}</h3>
          {!items && !error && <p role="status">Lendo a lista…</p>}
          {list.map((i, n) => { const live = jobs.find(j => j.preset === i.preset && storeLive(j)), used = emus.some(e => e.preset === i.preset && e.systems.includes(sel) && (e.id === cfg?.emulator || e.id === cfg?.alt)); return <article key={i.preset}>
            <div><b>{i.name}</b>{n === 0 && !i.manual && list.length > 1 && <em>Sugerido</em>}<span>{live ? storeDoing(live) : used ? 'Em uso neste console' : i.have ? 'Já está neste PC' : i.manual ? 'O launcher não baixa este' : `${i.from} · ${i.license}`}</span></div>
            <button {...nav('es-get-' + i.preset)} data-nav-left={'es-sys-' + sel} aria-label={`${live ? 'Ver o andamento' : i.manual && !i.have ? 'Ver por quê' : i.have ? 'Usar' : 'Baixar'}: ${i.name}`} onClick={() => setAsk(i.preset)}>{live ? 'Ver andamento' : i.manual && !i.have ? 'Ver por quê' : i.have ? used ? 'Conferir' : 'Usar' : 'Baixar'}</button></article>; })}
        </section>
      </div>
      <footer><button {...nav('es-store-close')} onClick={close}>Fechar</button></footer>
    </Modal>
    {ask && <EmulatorAsk target={{ system: sel, preset: ask }} mode="setup" toast={toast} finish={back} />}
  </>;
}
/** Consoles que têm emulador na lista. */
export const storeHas = (system: string) => Object.hasOwn(SUGGESTED, system);
