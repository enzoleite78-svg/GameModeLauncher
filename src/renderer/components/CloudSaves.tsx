// Nuvem de saves (v1.7): situação de cada jogo, conexão, conflito e versões.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CloudAdopted, CloudAccount, CloudBadge, CloudChoice, CloudConnect, CloudOption, CloudOverview, CloudResult, CloudSide, CloudSlot, CloudStatus, CloudSwap, CloudSyncApp, CloudVersion, CloudView } from '../../shared/cloud';
import { badgeText, useCloudBadge } from '../lib/cloud';
import { focusByKey } from '../lib/nav';
import { ipcMessage } from '../lib/retro';
import { sfx } from '../lib/sound';
import { outOfCloud, StoppedFolders, useEmulatorFolders } from './EmulatorFolders';
import { Modal, nav } from './Modal';
import { Toggle } from './SettingRows';
import './cloud.css';

type Toast = (text: string, tone?: 'info' | 'ok' | 'warn') => void;
export const size = (n: number) => n >= 2 ** 30 ? (n / 2 ** 30).toFixed(1).replace('.', ',') + ' GB' : n >= 2 ** 20 ? (n / 2 ** 20).toFixed(1).replace('.', ',') + ' MB' : Math.max(n ? 1 : 0, Math.round(n / 1024)) + ' KB';
export const files = (n: number) => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'arquivo' : 'arquivos'}`;
export const date = (t: number) => t ? new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : 'sem data';
export function ago(t: number) {
  const min = Math.floor((Date.now() - t) / 60_000);
  return min < 1 ? 'agora há pouco' : min < 60 ? `há ${min} min` : min < 1440 ? `há ${Math.floor(min / 60)} h` : date(t);
}

/** Como pôr um jogo na nuvem, igual nas configurações e no acesso rápido. */
export const HOW = 'Abra a página de um jogo e use “Guardar também no Google Drive”. Se o GameModeSync já usa esta mesma nuvem, o botão se chama “Ter também no GameModeSync”. Nos emuladores, é “Conectar à nuvem do launcher”.';

export const LABEL: Record<CloudStatus, string> = { synced: 'Em dia', upload: 'Falta enviar', download: 'Save novo na nuvem', merge: 'Falta juntar', conflict: 'Conflito', strange: 'Confira o save', empty: 'Save só na nuvem',
  'no-save': 'Ainda sem save', error: 'Não sincronizou', offline: 'Sem internet', gone: 'Saiu da nuvem', unknown: 'Conferindo…' };
export const TONE = (s: CloudStatus) => s === 'synced' ? 'ok' : ['conflict', 'strange', 'empty', 'error', 'gone'].includes(s) ? 'alert' : 'wait';
const STEAM = {
  synced: ['Sincronizado', 'ok', 'A Steam já guardou os saves deste jogo na nuvem dela.'],
  pending: ['Falta sincronizar', 'wait', 'A Steam termina a sincronização quando o jogo for aberto ou fechado.'],
  conflict: ['Conflito na Steam', 'alert', 'Ao abrir o jogo, a Steam pergunta qual save usar. Se você já escolheu, feche e abra a Steam e tente de novo.'],
  off: ['Desligada', 'wait', 'A nuvem deste jogo está desligada na Steam. Dá para ligar nas propriedades do jogo.'],
  idle: ['Disponível', 'ok', 'A Steam cuida dos saves deste jogo quando ele é aberto por ela.'],
} as const;

export const CloudIcon = ({ kind }: { kind?: CloudBadge }) => <svg className="cloud-icon" viewBox="0 0 24 24" aria-hidden="true">
  <path d="M7 18.500h10a4.200 4.200 0 0 0 .7-8.340A6 6 0 0 0 6.200 9.300 4.700 4.700 0 0 0 7 18.500Z" />
  {kind === 'waiting' ? <path className="mark" d="M9 13.500h.01M12 13.500h.01M15 13.500h.01" /> : kind === 'alert' ? <path className="mark" d="M12 10.800v3M12 16.100h.01" /> : <path className="mark" d="m9.300 13.600 1.900 1.900 3.500-3.600" />}</svg>;

/** Selo no canto da capa. */
export function CardCloud({ id }: { id: string }) {
  const badge = useCloudBadge(id);
  return badge ? <span className={`card-cloud ${badge}`} role="img" aria-label={badgeText[badge]} title={badgeText[badge]}><CloudIcon kind={badge} /></span> : null;
}
/** A mesma informação por extenso, no topo da página do jogo. */
export function CloudChip({ id }: { id: string }) {
  const badge = useCloudBadge(id);
  return badge ? <span className={`cloud-chip ${badge}`}><CloudIcon kind={badge} />{badgeText[badge]}</span> : null;
}

function useAccount(toast: Toast) {
  const [busy, setBusy] = useState(false);
  const act = async (work: () => Promise<unknown>, done?: string) => {
    if (busy) return;
    setBusy(true);
    try { if (await work() !== null && done) { sfx.accept(); toast(done, 'ok'); } }
    catch (err) { const text = ipcMessage(err, 'Não foi possível concluir.'); if (text !== 'Login cancelado.') { sfx.error(); toast(text, 'warn'); } }
    finally { setBusy(false); }
  };
  return { busy, enter: () => act(() => window.api.cloudEnter(), 'Google Drive conectado.'), key: () => act(() => window.api.cloudKey(), 'Chave guardada. Agora entre no Google.'), leave: () => act(() => window.api.cloudLeave(), 'Conta desconectada. Os saves continuam onde estão.'), act };
}

export function AccountButtons({ account, toast }: { account: CloudAccount; toast: Toast }) {
  const { busy, enter, key } = useAccount(toast);
  if (account.state === 'connected') return null;
  if (account.state === 'signing-in') return <><p>Termine o login na página do Google que abriu no navegador.</p>
    <div className="rs-actions"><button {...nav('cloud-cancel-login')} onClick={() => void window.api.cloudCancelEnter()}>Cancelar login</button></div></>;
  if (account.state === 'no-key') return <><p>Falta a chave de aplicativo do Google, o arquivo JSON criado no Google Cloud. Ela fica cifrada neste PC.</p>
    <div className="rs-actions"><button {...nav('cloud-key')} disabled={busy} onClick={key}>Escolher o arquivo da chave</button></div></>;
  return <><p>{account.state === 'expired' ? 'O login do Google venceu. Entre de novo para continuar.' : 'Entre com a sua conta para guardar os saves no seu Google Drive. A senha é digitada na página do Google.'}</p>
    <div className="rs-actions"><button {...nav('cloud-login')} className="cloud-primary" disabled={busy} onClick={enter}>Entrar no Google</button></div></>;
}

function Status({ slot }: { slot: CloudSlot }) {
  return <span className={`cloud-status ${slot.busy ? 'wait busy' : TONE(slot.status)}`} role="status">{slot.busy ? 'Sincronizando…' : LABEL[slot.status]}</span>;
}

/** O botão só fala no GameModeSync com prova de que ele enxerga esta nuvem. */
const seen = (sync?: CloudSyncApp) => sync?.state === 'linked' || sync?.state === 'away';
const also = (sync?: CloudSyncApp) => seen(sync) ? 'Ter também no GameModeSync' : 'Guardar também no Google Drive';
function SyncNote({ sync, ownKey }: { sync?: CloudSyncApp; ownKey: boolean }) {
  if (!sync) return null;
  const same = `a mesma conta do Google${ownKey ? ' e a mesma chave' : ''}`;
  return <p className="rs-note">{sync.state === 'linked' ? 'O jogo vai aparecer na lista da nuvem do GameModeSync. Neste PC, quem envia é o launcher.'
    : sync.state === 'away' ? `O GameModeSync não está neste PC, mas o jogo vai aparecer nele em: ${sync.devices.join(', ')}.`
    : sync.state === 'other' ? `O GameModeSync deste PC guarda os saves em outra conta ou em outro lugar, então este jogo não vai aparecer nele. Para juntar os dois, use ${same} nele e aqui.`
    : sync.state === 'unsure' ? `O GameModeSync deste PC ainda não sincronizou nada, e não dá para confirmar se ele usa esta conta. Este jogo só aparece nele com ${same}.`
    : `O GameModeSync não está neste PC. O save fica guardado no seu Google Drive. Para vê-lo em outro aparelho, use o GameModeSync lá com ${same}.`}</p>;
}

type Dialog = { kind: 'mode' | 'connect' | 'choose' | 'versions' | 'leave' | 'swap'; slot: CloudSlot };
/** Quem cuida do save de um jogo com nuvem da Steam. Só muda se a pessoa pedir. */
function ModeModal({ slot, toast, close, choose }: { slot: CloudSlot; toast: Toast; close: () => void; choose: (s: CloudSlot) => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), copy = slot.offer === 'mirror';
  const go = async () => {
    setBusy(true); setError('');
    try {
      const r = await window.api.cloudSync(slot.key, copy ? 'mirror-on' : 'mirror-off');
      sfx.accept();
      if (['conflict', 'strange', 'empty'].includes(r.status)) { choose({ ...slot, ...r, offer: undefined }); return; }
      toast(copy ? 'Agora o launcher só guarda uma cópia deste save.' : 'O launcher voltou a trazer e enviar este save.', 'ok');
      close();
    } catch (err) { sfx.error(); setError(ipcMessage(err, 'Não foi possível mudar.')); setBusy(false); }
  };
  return <Modal initial="cloud-mode-cancel" close={() => { if (!busy) close(); }}>
    <h2 id="folder-title">{copy ? 'Só guardar uma cópia no Drive' : 'Voltar ao modo normal'}</h2>
    {error && <p role="alert">{error}</p>}
    {copy ? <><p>A nuvem da Steam está ligada para este jogo, e o launcher também traz e envia o save. Com as duas trazendo, uma pode desfazer o que a outra fez.</p>
      <p>Nesse modo a Steam traz o save, e o launcher só guarda uma cópia no Drive depois que você joga. Em outro PC, faça a mesma mudança.</p></>
      : <><p>O launcher volta a trazer o save mais novo do Drive antes de abrir o jogo e a enviar ao fechar.</p>
        <p>{slot.steamOff ? 'A nuvem da Steam está desligada para este jogo, então este é o modo indicado.' : 'Se a nuvem da Steam estiver ligada para este jogo, as duas vão trazer saves e uma pode desfazer o que a outra fez.'}</p></>}
    <footer><button {...nav('cloud-mode-cancel')} disabled={busy} onClick={close}>Cancelar</button>
      <button {...nav('cloud-mode-ok')} className="folder-primary" disabled={busy} onClick={() => void go()}>{busy ? 'Mudando…' : copy ? 'Só guardar cópia' : 'Voltar ao normal'}</button></footer>
  </Modal>;
}
/** O GameModeSync saiu do PC: o launcher assume as pastas dele, só depois do sim. */
export function AdoptModal({ toast, close }: { toast: Toast; close: () => void }) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<CloudAdopted>();
  const run = async () => {
    setBusy(true);
    try { setDone(await window.api.cloudAdopt()); sfx.accept(); requestAnimationFrame(() => focusByKey('cloud-adopt-cancel', false)); }
    catch (err) { sfx.error(); toast(ipcMessage(err, 'Não foi possível passar os saves agora.'), 'warn'); }
    finally { setBusy(false); }
  };
  return <Modal initial="cloud-adopt-cancel" close={busy ? () => {} : close}>
    <h2 id="folder-title">Passar os saves para o launcher</h2>
    {done ? <>
      <p role="status">{done.linked ? `${done.linked} ${done.linked === 1 ? 'pasta passou' : 'pastas passaram'} para o launcher.` : 'Nenhuma pasta foi ligada sozinha.'}</p>
      {done.review > 0 && <p>{done.review} {done.review === 1 ? 'precisa' : 'precisam'} da sua escolha: o save daqui é diferente do que está na nuvem. Abra o jogo com o aviso e use “Resolver”.</p>}
      {done.left.length > 0 && <p>Para ligar à mão, na página de cada jogo: {done.left.join(', ')}.</p>}
    </> : <>
      <p>O launcher vai cuidar das pastas que o GameModeSync sincronizava neste PC. Nada é apagado, e se o save daqui for diferente do que está na nuvem ele pergunta qual usar.</p>
      <p>O celular e o Steam Deck continuam com o GameModeSync deles. Se você abrir o GameModeSync aqui de novo, as pastas voltam a ser dele.</p>
    </>}
    <footer><button {...nav('cloud-adopt-cancel')} disabled={busy} onClick={close}>{done ? 'Fechar' : 'Cancelar'}</button>
      {!done && <button {...nav('cloud-adopt-ok')} className="folder-primary" disabled={busy} onClick={() => void run()}>{busy ? 'Passando…' : 'Passar para o launcher'}</button>}</footer>
  </Modal>;
}

/** Painel da nuvem dentro da página de um jogo. */
export function CloudPanel({ id, toast }: { id: string; toast: Toast }) {
  const [view, setView] = useState<CloudView | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [adopting, setAdopting] = useState(false);
  const active = useRef(true);
  const load = useCallback((check = false) => window.api.cloudView(id, check).then(v => { if (active.current) setView(v); }).catch(() => {}), [id]);
  useEffect(() => {
    active.current = true;
    void load(true);
    const stop = window.api.onCloudChanged(() => void load());
    return () => { active.current = false; stop(); };
  }, [load]);
  /** Botão que abriu a janela e ainda está desativado: a pasta trocada pode estar sincronizando. `at` = onde o foco esperou. */
  const waiting = useRef<{ id: string; at: Element | null } | null>(null);
  useLayoutEffect(() => {
    const w = waiting.current;
    if (!w) return;
    // Outra janela abriu ou a pessoa já foi para outro item: o foco fica com ela.
    if (dialog || document.activeElement !== w.at && document.activeElement !== document.body) waiting.current = null;
    else if (focusByKey(w.id, false)) waiting.current = null;
  }, [view, dialog]);
  if (!view) return null;
  const run = async (slot: CloudSlot) => {
    try {
      const r = await window.api.cloudSync(slot.key, null);
      if (r.status === 'synced') { sfx.accept(); toast(r.detail, 'ok'); }
      else if (['conflict', 'strange', 'empty'].includes(r.status)) setDialog({ kind: 'choose', slot: { ...slot, ...r } });
      else toast(r.detail, 'warn');
    } catch (err) { sfx.error(); toast(ipcMessage(err, 'Não foi possível sincronizar.'), 'warn'); }
  };
  const open = (slot: CloudSlot, copies: boolean) => window.api.cloudFolder(slot.key, copies).catch(err => toast(ipcMessage(err, 'Não foi possível abrir a pasta.'), 'warn'));
  const back = () => {
    const key = dialog?.slot.key;
    setDialog(null);
    requestAnimationFrame(() => {
      const ids = [...(dialog?.kind === 'swap' ? ['cloud-swap-'] : dialog?.kind === 'mode' ? ['cloud-mode-'] : []), 'cloud-sync-', 'cloud-solve-', 'cloud-connect-', 'cloud-swap-'].map(k => k + key);
      const first = ids.find(id => document.querySelector(`[data-nav-key="${CSS.escape(id)}"]`));
      if (first && focusByKey(first, false)) return;
      if (!ids.some(id => focusByKey(id, false)) && !focusByKey('cloud-folder-' + key, false)) focusByKey('game-play', false);
      if (first) waiting.current = { id: first, at: document.activeElement };
    });
  };
  const steam = view.kind === 'steam' ? STEAM[view.steam ?? 'idle'] : null;
  /** Só com prova: a nuvem da Steam está ligada e já sincronizou este jogo. */
  const steamCares = view.kind === 'steam' && ['synced', 'pending', 'conflict'].includes(view.steam ?? '');
  const on = view.account.state === 'connected';
  return <section className="panel glass cloud-panel" aria-label="Nuvem de saves">
    <h2><CloudIcon />Nuvem de saves</h2>
    {steam && <div className="cloud-slot"><div className="cloud-head"><strong>Nuvem da Steam</strong><span className={`cloud-status ${steam[1]}`}>{steam[0]}</span></div><p>{steam[2]}</p></div>}
    {view.kind === 'unavailable' && <p>{view.note}</p>}
    {view.slots.map(slot => <div key={slot.key} className="cloud-slot">
      <div className="cloud-head"><strong>{view.slots.length > 1 || slot.key.startsWith('emu:') ? slot.label : slot.owner === 'sync-app' ? 'GameModeSync' : slot.mirror || steamCares && slot.owner === 'none' ? 'Cópia no Google Drive' : 'Nuvem do launcher'}</strong>
        {slot.owner === 'none' ? <span className="cloud-status off">Não conectado</span> : slot.owner === 'sync-app' ? <span className={`cloud-status ${slot.abandoned ? 'alert' : slot.at ? 'ok' : 'wait'}`}>{slot.abandoned ? 'Parado' : slot.at ? 'Na nuvem' : 'Esperando'}</span> : on ? <Status slot={slot} /> : <span className="cloud-status wait">Pausado</span>}</div>
      {slot.owner === 'none' && on && <p>{slot.key.startsWith('emu:') ? 'Estes saves ainda não estão na nuvem. A pasta vale para todos os jogos deste emulador.' : steamCares ? `A Steam continua cuidando deste save. O launcher guarda mais uma cópia no seu Google Drive${seen(view.sync) ? ', que o GameModeSync também enxerga' : ''}.` : 'Os saves deste jogo ainda não estão na nuvem. Quer guardar no seu Google Drive?'}</p>}
      {slot.owner === 'sync-app' && <p>{slot.detail}{slot.at ? ` Última vez: ${ago(slot.at)}.` : ''}</p>}
      {(slot.owner === 'launcher' || slot.owner === 'sync-app' && !slot.abandoned) && <div className="cloud-place"><p>{slot.owner === 'sync-app' ? 'Pasta no GameModeSync' : 'Pasta na nuvem'}: <strong>{slot.name || 'ainda sem nome'}</strong></p>
        {(slot.owner === 'sync-app' || on) && <button {...nav('cloud-swap-' + slot.key)} disabled={slot.busy} onClick={() => setDialog({ kind: 'swap', slot })}>Trocar</button>}</div>}
      {slot.abandoned && on && <div className="rs-actions"><button {...nav('cloud-adopt')} className="cloud-primary" onClick={() => setAdopting(true)}>Passar para o launcher</button></div>}
      {slot.owner === 'launcher' && <p>{on ? slot.detail : 'Entre no Google para voltar a sincronizar.'}{slot.at ? ` Última vez em dia: ${ago(slot.at)}.` : ''}</p>}
      {slot.owner === 'none' && on && <SyncNote sync={view.sync} ownKey={view.account.ownKey} />}
      {slot.mirror && <p className="rs-note">{steamCares ? 'A Steam manda neste save. O' : slot.steamOff ? 'A nuvem da Steam está desligada para este jogo. Mesmo assim, o' : 'O'} launcher só guarda uma cópia no Drive e nunca a traz sozinho.</p>}
      {slot.offer === 'mirror' && on && <p className="rs-note">A nuvem da Steam também cuida deste jogo. Para as duas não se atrapalharem, o launcher pode só guardar uma cópia.</p>}
      {slot.warn && <p role="status">{slot.warn}</p>}
      {slot.owner === 'none' && on && <div className="rs-actions"><button {...nav('cloud-connect-' + slot.key)} className="cloud-primary" onClick={() => setDialog({ kind: 'connect', slot })}>{slot.key.startsWith('emu:') ? 'Conectar à nuvem do launcher' : also(view.sync)}</button></div>}
      {slot.owner === 'launcher' && <div className="rs-actions">
        {on && (['conflict', 'strange', 'empty'].includes(slot.status) ? <button {...nav('cloud-solve-' + slot.key)} className="cloud-primary" disabled={slot.busy} onClick={() => slot.local || slot.cloud ? setDialog({ kind: 'choose', slot }) : void run(slot)}>Resolver</button>
          : <button {...nav('cloud-sync-' + slot.key)} disabled={slot.busy} onClick={() => void run(slot)}>Sincronizar agora</button>)}
        {on && slot.mirror && slot.status === 'download' && <button {...nav('cloud-bring-' + slot.key)} disabled={slot.busy} onClick={() => setDialog({ kind: 'choose', slot })}>Trazer do Drive…</button>}
        {on && slot.offer && <button {...nav('cloud-mode-' + slot.key)} disabled={slot.busy} onClick={() => setDialog({ kind: 'mode', slot })}>{slot.offer === 'mirror' ? 'Só guardar cópia…' : 'Voltar ao modo normal…'}</button>}
        {on && <button {...nav('cloud-versions-' + slot.key)} disabled={slot.busy} onClick={() => setDialog({ kind: 'versions', slot })}>Versões</button>}
        <button {...nav('cloud-folder-' + slot.key)} onClick={() => void open(slot, false)}>Abrir saves</button>
        <button {...nav('cloud-copies-' + slot.key)} onClick={() => void open(slot, true)}>Cópias neste PC</button>
        <button {...nav('cloud-off-' + slot.key)} disabled={slot.busy} onClick={() => setDialog({ kind: 'leave', slot })}>Tirar da nuvem do launcher</button>
      </div>}
    </div>)}
    {view.slots.some(s => s.owner !== 'sync-app' || s.abandoned) && <AccountButtons account={view.account} toast={toast} />}
    {adopting && <AdoptModal toast={toast} close={() => { setAdopting(false); requestAnimationFrame(() => { if (!focusByKey('cloud-adopt', false)) focusByKey('game-play', false); }); }} />}
    {dialog?.kind === 'connect' && <ConnectModal id={id} slot={dialog.slot} ownKey={view.account.ownKey} toast={toast} close={back} choose={slot => setDialog({ kind: 'choose', slot })} />}
    {dialog?.kind === 'mode' && <ModeModal slot={dialog.slot} toast={toast} close={back} choose={slot => setDialog({ kind: 'choose', slot })} />}
    {dialog?.kind === 'choose' && <ChooseModal slot={dialog.slot} toast={toast} close={back} />}
    {dialog?.kind === 'swap' && <SwapModal slot={dialog.slot} owner={dialog.slot.owner} toast={toast} close={back} choose={r => setDialog({ kind: 'choose', slot: { ...dialog.slot, ...r } })} />}
    {dialog?.kind === 'versions' && <VersionsModal slot={dialog.slot} toast={toast} close={back} />}
    {dialog?.kind === 'leave' && <Modal initial="cloud-leave-cancel" close={back}>
      <h2 id="folder-title">Tirar da nuvem do launcher</h2>
      <p>O launcher para de sincronizar estes saves neste PC. Os saves daqui e os que já estão no Google Drive continuam como estão.</p>
      <footer><button {...nav('cloud-leave-cancel')} onClick={back}>Cancelar</button>
        <button {...nav('cloud-leave-ok')} onClick={() => void window.api.cloudDisconnect(dialog.slot.key).then(() => { toast('O launcher não sincroniza mais estes saves.', 'info'); back(); }, err => toast(ipcMessage(err, 'Não foi possível tirar.'), 'warn'))}>Tirar</button></footer>
    </Modal>}
  </section>;
}

function ConnectModal({ id, slot, ownKey, close, choose, toast }: { id: string; slot: CloudSlot; ownKey: boolean; close: () => void; choose: (s: CloudSlot) => void; toast: Toast }) {
  const [data, setData] = useState<CloudConnect | null>(null);
  const [option, setOption] = useState<CloudOption | null>(null);
  /** Nada vem marcado: undefined = a pessoa ainda não disse; null = criar separado. */
  const [cloudId, setCloudId] = useState<string | null | undefined>();
  const [step, setStep] = useState<'folder' | 'join'>('folder');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const on = useRef(true);
  const load = useCallback(() => window.api.cloudOptions(id, slot.key).then(d => {
    if (!on.current) return;
    setData(d); setError('');
    setOption(d.options.find(o => o.sure && !o.problem) ?? null);
  }, err => { if (on.current) setError(ipcMessage(err, 'Não foi possível ler a nuvem.')); }), [id, slot.key]);
  useEffect(() => { on.current = true; void load(); return () => { on.current = false; }; }, [load]);
  const again = async () => { setBusy(true); await load(); if (!on.current) return; setBusy(false); requestAnimationFrame(() => focusByKey('cloud-rescan', false)); };
  const pick = async () => {
    try {
      const found = await window.api.cloudPick(id, slot.key);
      if (!found) return;
      setData(d => d && { ...d, options: [...d.options.filter(o => o.path !== found.path), found] });
      if (!found.problem) setOption(found);
    } catch (err) { setError(ipcMessage(err, 'Não foi possível usar essa pasta.')); }
  };
  const connect = async (target: string | null) => {
    setBusy(true); setError('');
    try {
      const r = await window.api.cloudConnect(option!.token, target);
      if (r.status === 'conflict') { choose({ ...slot, ...r, owner: 'launcher', mirror: data?.mirror }); return; }
      sfx.accept();
      toast(r.status === 'synced' ? 'Pronto: este jogo está na nuvem.' : r.status === 'no-save' ? 'Conectado. O save vai para a nuvem quando existir.' : r.detail, ['synced', 'no-save'].includes(r.status) ? 'ok' : 'warn');
      close();
    } catch (err) { sfx.error(); setError(ipcMessage(err, 'Não foi possível conectar.')); setBusy(false); }
  };
  // Código da Steam diferente é outro jogo: não entra na pergunta, só na lista completa.
  const alike = data?.games.filter(g => g.same && g.match !== 'other') ?? [], games = all ? data!.games : alike, more = (data?.games.length ?? 0) - alike.length;
  const next = () => { if (alike.length) { setCloudId(undefined); setStep('join'); } else void connect(null); };
  const back = () => { setStep('folder'); setAll(false); setCloudId(undefined); };
  if (data && step === 'join') return <Modal key="join" initial={games.length ? 'cloud-game-' + games[0].id : 'cloud-new'} close={() => { if (!busy) back(); }}>
    <h2 id="folder-title">{alike.length ? 'Já existe na nuvem' : 'Escolher um jogo da nuvem'}</h2>
    {error && <p role="alert">{error}</p>}
    {alike.length > 0 && <p>{alike.length > 1 ? `Há ${alike.length} jogos com este nome na nuvem. ` : ''}{alike.some(g => g.match === 'code') ? 'O código da Steam é o mesmo. Quer juntar?' : 'Tem o mesmo nome, mas não sei se é o mesmo jogo. Confira antes de juntar.'}</p>}
    <div className="cloud-options">
      {games.map(g => <button key={g.id} {...nav('cloud-game-' + g.id)} disabled={busy} aria-pressed={cloudId === g.id} onClick={() => setCloudId(g.id)}>
        <b>Juntar com “{g.name}”</b><span>{g.when ? `${g.device} · ${stamp('enviado em', g.when)} · ${files(g.files)} · ${size(g.bytes)}` : 'Ainda sem save'}</span>
        {g.match === 'code' && <span>Mesmo código da Steam</span>}{g.match === 'other' && <span>Tem outro código da Steam: parece ser outro jogo</span>}</button>)}
      <button {...nav('cloud-new')} disabled={busy} aria-pressed={cloudId === null} onClick={() => setCloudId(null)}><b>Criar separado: {data.name}</b><span>Este PC vira a primeira cópia</span></button>
      {!all && more > 0 && <button {...nav('cloud-more')} disabled={busy} onClick={() => setAll(true)}><b>Ver os outros {more} {more === 1 ? 'jogo' : 'jogos'} da nuvem</b></button>}
    </div>
    <p className="rs-note">Se os saves forem diferentes, o launcher pergunta qual fica antes de trocar qualquer coisa.</p>
    <footer><button {...nav('cloud-join-back')} disabled={busy} onClick={back}>Voltar</button>
      <button {...nav('cloud-join-ok')} className="folder-primary" disabled={cloudId === undefined || busy} onClick={() => void connect(cloudId!)}>{busy ? 'Conectando…' : cloudId ? 'Juntar' : 'Criar'}</button></footer>
  </Modal>;
  return <Modal initial={!data ? 'cloud-close' : data.options.some(o => o.sure && !o.problem) ? 'cloud-ok' : (i => i < 0 ? slot.key.startsWith('emu:') ? 'cloud-close' : 'cloud-pick' : 'cloud-folder-option-' + i)(data.options.findIndex(o => !o.problem))} close={() => { if (!busy) close(); }}>
    <h2 id="folder-title">{slot.key.startsWith('emu:') ? 'Conectar à nuvem do launcher' : also(data?.sync)}</h2>
    {error && <p role="alert">{error}</p>}
    {!data && !error && <p className="rs-note">Procurando a pasta de saves… Na primeira vez, o launcher baixa a lista de pastas de saves.</p>}
    {data && <>
      {data.mirror && <p>Este jogo tem nuvem na Steam. O launcher só guarda mais uma cópia no seu Google Drive e nunca a traz sozinho.</p>}
      <SyncNote sync={data.sync} ownKey={ownKey} />
      <h3>Pasta dos saves</h3>
      {data.note && <p className="rs-note">{data.note}</p>}
      <div className="cloud-options">{data.options.map((o, i) => <button key={o.token} {...nav('cloud-folder-option-' + i)} disabled={!!o.problem || busy} aria-pressed={option?.token === o.token} onClick={() => setOption(o)}>
        <b>{o.path}</b><span>{o.problem ?? (o.files ? `${files(o.files)} · ${size(o.bytes)} · ${stamp('mudou em', o.newest)}` : 'Vazia por enquanto')}</span>{o.hint && <span>{o.hint}</span>}</button>)}
        {!slot.key.startsWith('emu:') && <><button {...nav('cloud-rescan')} disabled={busy} onClick={() => void again()}><b>Procurar de novo</b></button>
          <button {...nav('cloud-pick')} disabled={busy} onClick={() => void pick()}><b>Escolher pasta…</b></button></>}</div>
      {data.many && <p className="rs-note">Este jogo pode guardar saves em mais de um lugar. O launcher cuida só da pasta que você escolher; as outras ficam fora do Drive.</p>}
      {!alike.length && more > 0 && <div className="cloud-options"><button {...nav('cloud-more')} disabled={busy || !option} onClick={() => { setCloudId(undefined); setAll(true); setStep('join'); }}><b>Juntar com um jogo que já está na nuvem…</b><span>Se ele está lá com outro nome</span></button></div>}
    </>}
    <footer><button {...nav('cloud-close')} disabled={busy} onClick={close}>Cancelar</button>
      <button {...nav('cloud-ok')} className="folder-primary" disabled={!option || busy} onClick={next}>{busy ? 'Conectando…' : alike.length ? 'Continuar' : 'Conectar'}</button></footer>
  </Modal>;
}

/** Trocar a pasta da nuvem. As do GameModeSync só ele troca: o launcher mostra o caminho e o abre. */
export function SwapModal({ slot, owner, close, choose, toast }: { slot: { key: string; name?: string; folder?: string }; owner: CloudSlot['owner']; close: () => void; choose: (r: CloudResult & { name: string }) => void; toast: Toast }) {
  const [data, setData] = useState<CloudSwap | null>(null), [cloudId, setCloudId] = useState<string | null | undefined>(), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [told, setTold] = useState('');
  // Depois que os botões voltam a ficar ativos: o foco do controle não pode sumir.
  useEffect(() => { if (told || error) focusByKey('cloud-swap-cancel', false); }, [told, error]);
  const theirs = owner === 'sync-app', help = theirs && data?.direct === false;
  useEffect(() => {
    let on = true;
    window.api.cloudSwapOptions(slot.key).then(d => { if (on) setData(d); }, err => { if (on) setError(ipcMessage(err, 'Não foi possível ler a nuvem.')); });
    return () => { on = false; };
  }, [slot.key]);
  const act = async (work: () => Promise<void>) => { setBusy(true); setError(''); try { await work(); } catch (err) { sfx.error(); setError(ipcMessage(err, 'Não foi possível concluir.')); setBusy(false); } };
  const swap = () => act(async () => {
    const name = data!.games.find(g => g.id === cloudId)?.name ?? data!.fresh, r = await window.api.cloudSwap(slot.key, cloudId!);
    if (theirs) {
      sfx.accept();
      // Quem resolve saves diferentes nas pastas dele é ele.
      if (r.status === 'conflict') { setTold(r.detail); setBusy(false); return; }
      toast(r.detail, 'ok'); close(); return;
    }
    if (['conflict', 'strange', 'empty'].includes(r.status)) { choose({ ...r, name }); return; }
    sfx.accept();
    toast(['synced', 'no-save'].includes(r.status) ? `Pronto: estes saves agora ficam em “${name}”.` : r.detail, ['synced', 'no-save'].includes(r.status) ? 'ok' : 'warn');
    close();
  });
  return <Modal initial="cloud-swap-cancel" close={() => { if (!busy) close(); }}>
    <h2 id="folder-title">Trocar a pasta da nuvem</h2>
    {told ? <p role="status">{told}</p> : <p>Hoje estes saves ficam em <strong>{slot.name || 'uma pasta ainda sem nome'}</strong>{theirs ? ', no GameModeSync' : ''}.</p>}
    {error && <p role="alert">{error}</p>}
    {told ? null : help ? <><p>Quem cuida deles é o GameModeSync, então a troca é feita nele:</p>
      <ol className="cloud-steps"><li>Abra <b>{slot.name || 'esta pasta'}</b>, entre em Opções e use “Soltar deste aparelho”.</li><li>Abra a pasta que você quer usar e escolha “Ligar…”.</li><li>Indique esta pasta do PC:<span>{slot.folder}</span></li></ol>
      <p className="rs-note">Soltar não apaga nada, nem aqui nem na nuvem. Se os saves forem diferentes, ele pergunta qual fica.</p></>
      : <>{!data && !error && <p className="rs-note">Lendo a nuvem…</p>}
        {data && <div className="cloud-options">
          {data.games.map(g => <button key={g.id} {...nav('cloud-swap-to-' + g.id)} disabled={busy} aria-pressed={cloudId === g.id} onClick={() => setCloudId(g.id)}><b>{g.name}</b><span>{g.when ? `${size(g.bytes)} · ${stamp('enviado em', g.when)} · ${g.device}` : 'Ainda sem save'}</span></button>)}
          <button {...nav('cloud-swap-new')} disabled={busy} aria-pressed={cloudId === null} onClick={() => setCloudId(null)}><b>Criar uma nova: {data.fresh}</b><span>Começa com o save deste PC</span></button></div>}
        <p className="rs-note">A pasta de hoje continua na nuvem, com tudo o que tem. Se os saves forem diferentes, {theirs ? 'o GameModeSync' : 'o launcher'} pergunta qual fica.</p></>}
    <footer><button {...nav('cloud-swap-cancel')} disabled={busy} onClick={close}>{help || told ? 'Fechar' : 'Cancelar'}</button>
      {help || told ? <button {...nav('cloud-swap-open')} className="folder-primary" disabled={busy} onClick={() => void act(async () => { await window.api.cloudAsk('open'); close(); })}>Abrir o GameModeSync</button>
        : <button {...nav('cloud-swap-ok')} className="folder-primary" disabled={!data || cloudId === undefined || busy} onClick={() => void swap()}>{busy ? 'Trocando…' : 'Trocar'}</button>}</footer>
  </Modal>;
}

/** Data em que dá para confiar na hora de escolher um save. Zerada, ausente, antiga demais ou no futuro (relógio errado) não serve nem para dizer qual é o mais novo. */
export const stamp = (verb: string, t?: number) => t && t >= Date.UTC(2000, 0, 1) && t <= Date.now() + 60_000 ? `${verb} ${date(t)}` : 'data desconhecida';
const Side = ({ title, side, verb, newer }: { title: string; side?: CloudSide; verb: string; newer?: boolean }) => <div className="cloud-side"><strong>{title}</strong>
  {side?.files ? <><span>{stamp(verb, side.when)}{newer ? ' · mais novo' : ''}</span><span>{files(side.files)} · {size(side.bytes)}</span></> : <span>Sem save</span>}</div>;

/** Uma resposta voltou e o diálogo continua aberto: o foco vai para o botão que não troca nada. Só depois de a tela liberar os botões, porque um botão desligado não recebe foco e ele ficaria na opção apertada. */
function useSafeFocus(busy: boolean, key: string | null) {
  const was = useRef(false);
  useLayoutEffect(() => { if (was.current && !busy && key) focusByKey(key, false); was.current = busy; }, [busy]);
}
/** Os dois lados na tela e a pessoa decide. O lado que perde fica guardado. */
export function ChooseModal({ slot, close, toast, skip }: { slot: CloudSlot; close: () => void; toast: Toast; skip?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [full, setFull] = useState(!!slot.full);
  const [unsure, setUnsure] = useState('');
  const [mode, setMode] = useState(slot.offer === 'normal' && slot.steamOff);
  useSafeFocus(busy, 'cloud-choose-cancel');
  const { local, cloud } = slot, has = !!local?.files && slot.status !== 'empty';
  // As datas são de coisas diferentes: a do arquivo daqui e a do envio. Só é certo quando nada mudou aqui desde a última vez igual e a nuvem andou.
  const ahead = has && slot.status === 'download';
  const pick = async (choice: CloudChoice) => {
    setBusy(true); setError('');
    try {
      if (unsure && choice === 'cloud') await window.api.cloudSync(slot.key, 'steam-ok');
      const r = await window.api.cloudSync(slot.key, choice);
      // A situação da Steam não é conhecida: explica e espera um segundo sim.
      if (r.unsure) { setUnsure(r.detail); setBusy(false); return; }
      // Não havia vaga: mostra o aviso e espera outra escolha.
      if (r.full && choice === 'local') { setFull(true); setBusy(false); return; }
      if (r.status !== 'synced') throw new Error(r.detail);
      sfx.accept();
      toast(choice !== 'cloud' ? 'Ficou o save deste PC. O da nuvem está em Versões.' : has ? 'Ficou o save da nuvem. O daqui está em Cópias neste PC.' : 'Save trazido da nuvem.', 'ok');
      close();
    } catch (err) { sfx.error(); setError(ipcMessage(err, 'Não foi possível concluir.')); setBusy(false); }
  };
  const normal = async () => {
    setBusy(true); setError('');
    try {
      const r = await window.api.cloudSync(slot.key, 'mirror-off');
      setMode(false);
      if (r.status !== 'synced') throw new Error(r.detail);
      sfx.accept(); toast('O launcher voltou a cuidar deste save. Ele já está em dia.', 'ok'); close();
    } catch (err) { sfx.error(); setError(ipcMessage(err, 'Não foi possível mudar.')); setBusy(false); }
  };
  return <Modal initial="cloud-choose-cancel" close={() => { if (!busy) close(); }}>
    <h2 id="folder-title">{slot.status === 'empty' ? 'O save está só na nuvem' : slot.status === 'strange' ? 'Confira antes de enviar' : 'Qual save fica?'}</h2>
    <p>{slot.name ? slot.name + ': ' : ''}{slot.detail}</p>
    <div className="cloud-sides"><Side title="Este PC" side={local} verb="mudou em" /><Side title={'Nuvem' + (cloud ? ' · ' + cloud.device : '')} side={cloud} verb="enviado em" newer={ahead} /></div>
    {has && (full ? <p role="status">Este jogo já tem 20 versões guardadas para sempre, que é o limite. Se ficar com o deste PC, o save da nuvem entra só entre as 10 últimas versões e sai depois de novos envios. Para guardá-lo de vez, decida depois e desmarque outra em Versões.</p>
      : <p>Só um save continua valendo. O progresso do outro <b>não é somado</b>. Ele fica guardado e dá para voltar: o da nuvem em Versões, o deste PC em Cópias neste PC.</p>)}
    {unsure ? <p role="status">{unsure}</p> : slot.mirror && !slot.steamOff && <p className="rs-note">Se você trouxer o da nuvem, a Steam pode perguntar qual usar ao abrir o jogo.</p>}
    {mode && <p>Voltando ao modo normal, o launcher traz o save mais novo e continua trazendo e enviando sozinho.</p>}
    {error && <p role="alert">{error}</p>}
    <footer>
      <button {...nav('cloud-choose-cancel')} disabled={busy} onClick={close}>Decidir depois</button>
      {mode && <button {...nav('cloud-choose-normal')} disabled={busy} onClick={() => void normal()}>Voltar ao modo normal</button>}
      {skip && <button {...nav('cloud-choose-skip')} disabled={busy} onClick={skip}>Jogar sem sincronizar</button>}
      {has && <button {...nav('cloud-choose-local')} disabled={busy} onClick={() => void pick(full ? 'local-anyway' : 'local')}>{full ? 'Ficar com o deste PC mesmo assim' : slot.status === 'strange' ? 'Enviar mesmo assim' : 'Ficar com o deste PC'}</button>}
      <button {...nav('cloud-choose-cloud')} disabled={busy || !cloud} onClick={() => void pick('cloud')}>{unsure ? 'Trazer mesmo assim' : has ? 'Ficar com o da nuvem' : 'Trazer da nuvem'}</button>
    </footer>
  </Modal>;
}

/** A do launcher sai sozinha um dia; guardar a transforma em uma da pessoa. */
const yours = (v: CloudVersion) => v.forever && v.reason !== 'guardada';
const reason = (r: string) => r === 'guardada' ? 'Guardada por segurança' : r.startsWith('voltou') ? 'Versão restaurada' : r === 'juntou' ? 'Dois aparelhos juntos' : r.startsWith('conflito') ? 'Escolhida num conflito' : '';
function VersionsModal({ slot, close, toast }: { slot: CloudSlot; close: () => void; toast: Toast }) {
  const [list, setList] = useState<CloudVersion[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState<CloudVersion | null>(null);
  const [unsure, setUnsure] = useState('');
  useSafeFocus(busy, sure ? 'cloud-version-back' : null);
  useEffect(() => { window.api.cloudVersions(slot.key).then(setList, err => setError(ipcMessage(err, 'Não foi possível ler as versões.'))); }, [slot.key]);
  const act = async (work: () => Promise<void>) => { setBusy(true); setError(''); try { await work(); } catch (err) { sfx.error(); setError(ipcMessage(err, 'Não foi possível concluir.')); } finally { setBusy(false); } };
  const cancel = () => { if (busy) return; if (sure) { setSure(null); setUnsure(''); } else close(); };
  return <Modal initial={sure ? 'cloud-version-back' : 'cloud-version-close'} close={cancel}>
    <h2 id="folder-title">{sure ? 'Voltar para esta versão?' : 'Versões na nuvem'}</h2>
    {error && <p role="alert">{error}</p>}
    {sure ? <><p>Versão {sure.number}, {stamp('enviada em', sure.when)}, de {sure.device}.</p>
      <p>Ela passa a valer em todos os aparelhos. O save que está neste PC agora vai para Cópias neste PC.</p>
      {unsure && <p role="status">{unsure}</p>}</>
      : <><p className="rs-note">A nuvem guarda as 10 últimas. As marcadas para sempre não saem sozinhas.{list?.some(v => v.reason === 'guardada') && ' O launcher também guarda até 3 por segurança, por mais tempo.'}</p>
        {!list && !error && <p>Lendo a nuvem…</p>}
        {list && !list.length && <p>Ainda não há versões.</p>}
        <div className="cloud-versions">{list?.map(v => <div key={v.number}>
          <div><strong>{stamp('Enviada em', v.when)}{v.current ? ' · em uso' : ''}</strong><span>{v.device} · {files(v.files)} · {size(v.bytes)}{reason(v.reason) && ' · ' + reason(v.reason)}</span></div>
          <button {...nav('cloud-keep-' + v.number)} disabled={busy} aria-pressed={yours(v)} onClick={() => void act(async () => setList(await window.api.cloudForever(slot.key, v.number, !yours(v))))}>{yours(v) ? '★ Para sempre' : '☆ Guardar'}</button>
          {!v.current && <button {...nav('cloud-restore-' + v.number)} disabled={busy} onClick={() => setSure(v)}>Voltar</button>}
        </div>)}</div></>}
    <footer>{sure ? <><button {...nav('cloud-version-back')} disabled={busy} onClick={cancel}>Cancelar</button>
      <button {...nav('cloud-version-ok')} disabled={busy} onClick={() => void act(async () => {
        if (unsure) await window.api.cloudSync(slot.key, 'steam-ok');
        const r = await window.api.cloudRestore(slot.key, sure.number);
        if (r.unsure) { setUnsure(r.detail); return; }
        sfx.accept(); toast(r.detail, 'ok'); close();
      })}>{busy ? 'Voltando…' : unsure ? 'Voltar mesmo assim' : 'Voltar para ela'}</button></>
      : <button {...nav('cloud-version-close')} disabled={busy} onClick={close}>Fechar</button>}</footer>
  </Modal>;
}

/** Aviso que abre sozinho quando dois saves diferentes esperam decisão antes de jogar. */
export function CloudGuard({ toast }: { toast: Toast }) {
  const [slot, setSlot] = useState<CloudSlot | null>(null);
  const focus = useRef<HTMLElement | null>(null);
  useEffect(() => window.api.onCloudNotice(n => toast(n.text, n.tone)), [toast]);
  useEffect(() => window.api.onCloudConflict(({ id, key }) => {
    focus.current = document.activeElement as HTMLElement | null;
    void window.api.cloudView(id).then(v => setSlot(v.slots.find(s => s.key === key) ?? null)).catch(() => {});
  }), []);
  const close = () => { setSlot(null); requestAnimationFrame(() => focus.current?.focus({ preventScroll: true })); };
  return slot && <ChooseModal slot={slot} toast={toast} close={close} skip={() => void window.api.cloudSkip(slot.key).then(() => { toast('Certo. Aperte Jogar de novo para abrir com o save deste PC.', 'info'); close(); }).catch(() => close())} />;
}

/** Só o login do Google, para as contas pedidas no GameModeHub. */
export function CloudLogin({ toast }: { toast: Toast }) {
  const [view, setView] = useState<CloudOverview | null>(null);
  const load = useCallback(() => { void window.api.cloudOverview().then(setView).catch(() => {}); }, []);
  useEffect(() => { load(); return window.api.onCloudChanged(load); }, [load]);
  if (!view) return null;
  const { account } = view;
  return <section className="key-box glass cloud-panel"><div className="key-head"><div><strong>Google Drive</strong><small>Seus saves na nuvem, para continuar em outro aparelho.</small></div>
    <span className="key-state" data-ok={account.state === 'connected'}>{account.state === 'connected' ? 'Conectado' : 'Opcional'}</span></div>
    {account.state === 'connected' ? <p role="status">Conectado{account.name ? ` como ${account.name}` : ''}.</p> : <AccountButtons account={account} toast={toast} />}</section>;
}

export function CloudSettings({ toast }: { toast: Toast }) {
  const [view, setView] = useState<CloudOverview | null>(null);
  const { busy, key, leave, act } = useAccount(toast);
  const [adopting, setAdopting] = useState(false);
  const load = useCallback(() => { void window.api.cloudOverview().then(setView).catch(() => {}); }, []);
  useEffect(() => { load(); return window.api.onCloudChanged(load); }, [load]);
  // Olhar as pastas dos emuladores só interessa quando alguma está ligada.
  const folders = useEmulatorFolders(!!view?.entries.some(e => e.key.startsWith('emu:'))).view;
  if (!view) return null;
  const { account, entries, launcher } = view, on = account.state === 'connected', stopped = on ? outOfCloud(folders, folders?.emulators.map(e => e.id) ?? [], false).filter(i => entries.some(e => e.key === i.folder.key)) : [];
  const halted = (key: string) => stopped.some(i => i.folder.key === key);
  return <>
    <section className="set-group cloud-panel" aria-label="Conta"><h3>Google Drive</h3>
      {on ? <><p className="setting-note">Conectado{account.name ? ` como ${account.name}` : ''}.{account.free != null ? ` ${size(account.free)} livres.` : ''} {view.folder ? ` Os saves ficam na pasta ${view.folder} do seu Drive.` : ''}</p>
        {view.waiting.length > 0 && <p className="setting-note">A pasta muda sozinha para GameModeHub/Saves quando o GameModeSync destes aparelhos for atualizado: {view.waiting.join(', ')}. Até lá tudo continua sincronizando.</p>}
        <button className="setup-line" {...nav('cloud-leave')} disabled={busy} onClick={leave}>Sair da conta <span>Os saves continuam no Drive</span></button></> : <AccountButtons account={account} toast={toast} />}
      {account.ownKey && !on && <button className="setup-line" {...nav('cloud-key-change')} disabled={busy} onClick={key}>Trocar a chave do Google <span>Arquivo JSON</span></button>}
      <Toggle k="cloudAuto" label="Sincronizar sozinho" hint="Traz o save antes de abrir o jogo, envia ao fechar e confere de tempos em tempos." toast={toast} />
    </section>
    {on && <section className="set-group cloud-panel" aria-label="Launcher na conta"><h3>Launcher na conta</h3>
      <button className="setup-line" {...nav('cloud-launcher')} role="switch" aria-checked={launcher.on} disabled={busy || launcher.busy} onClick={() => void act(() => window.api.cloudLauncher(!launcher.on), launcher.on ? 'Os dados ficam só neste PC.' : undefined)}>
        <div className="row-text">Guardar os dados do launcher<small>Preferências, favoritos, progresso, coleções, notas, horas e conquistas deste perfil.</small></div> <i /></button>
      {launcher.on ? <><button className="setup-line" {...nav('cloud-launcher-now')} disabled={busy || launcher.busy} onClick={() => void act(() => window.api.cloudLauncher(null))}>Sincronizar agora <span>{launcher.busy ? 'Sincronizando…' : launcher.at ? 'Última vez: ' + ago(launcher.at) : 'Ainda não sincronizou'}</span></button>
        {launcher.error && <p className="setting-note cloud-problem" role="alert">{launcher.error}</p>}
        <p className="setting-note">Ficam em {launcher.folder}. Chaves, senhas, jogos, emuladores e ajustes de som e tela continuam só neste PC.</p></>
        : <p className="setting-note">Em outro PC, entre na mesma conta e ligue esta opção. Favoritos, horas e conquistas dos dois são somados; se uma preferência for diferente, vale a da conta.</p>}
    </section>}
    <section className="set-group cloud-panel" aria-label="Jogos na nuvem"><h3>Jogos na nuvem do launcher</h3>
      {entries.length ? <><div className="cloud-list">{entries.map(e => <div key={e.key}><strong>{e.name}</strong><span>{e.at ? 'Última vez: ' + ago(e.at) : 'Ainda não sincronizou'}</span>
        <span className={`cloud-status ${e.busy ? 'wait busy' : halted(e.key) ? 'alert' : on ? TONE(e.status) : 'wait'}`}>{e.busy ? 'Sincronizando…' : halted(e.key) ? 'Parou' : !on ? 'Pausado' : e.status === 'unknown' ? 'Não conferido' : LABEL[e.status]}</span></div>)}</div>
        <StoppedFolders items={stopped} toast={toast} />
        {on && <button className="setup-line" {...nav('cloud-all')} disabled={busy} onClick={() => void act(() => window.api.cloudSyncAll(), 'Nuvem conferida.')}>Sincronizar tudo agora <span>{entries.length} {entries.length === 1 ? 'jogo' : 'jogos'}</span></button>}</>
        : <p className="setting-note">{HOW}</p>}
      {view.syncGone ? <><p className="setting-note cloud-problem" role="alert">O GameModeSync cuidava de {view.syncApp} {view.syncApp === 1 ? 'pasta' : 'pastas'}, mas não está mais neste PC. Esses saves pararam de ir para a nuvem.</p>
        {on && <button className="setup-line" {...nav('cloud-adopt')} disabled={busy} onClick={() => setAdopting(true)}>Passar para o launcher <span>Você confirma antes</span></button>}</>
        : view.syncApp > 0 && <p className="setting-note">O GameModeSync deste PC já cuida de {view.syncApp} {view.syncApp === 1 ? 'pasta' : 'pastas'}. O launcher mostra a situação e não mexe nelas.</p>}
      {adopting && <AdoptModal toast={toast} close={() => { setAdopting(false); requestAnimationFrame(() => { if (!focusByKey('cloud-adopt', false)) focusByKey('cloud-leave', false); }); }} />}
      <p className="setting-note">Nos jogos com a nuvem da Steam ligada, a Steam continua cuidando do save, e o launcher pode guardar mais uma cópia no Google Drive. A lista de pastas de saves vem do Ludusavi Manifest (MIT).</p>
    </section>
  </>;
}
