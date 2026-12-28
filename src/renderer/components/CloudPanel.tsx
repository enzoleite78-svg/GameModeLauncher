// Aba "Saves na nuvem" do painel rápido (v1.8): o que está em dia, o que precisa de atenção e sincronizar na hora.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CloudEntry, CloudFolders, CloudOverview, CloudStatus } from '../../shared/cloud';
import { ipcMessage } from '../lib/retro';
import { focusByKey } from '../lib/nav';
import { sfx } from '../lib/sound';
import { ago, ChooseModal, HOW, LABEL, TONE } from './CloudSaves';
import { nav } from './Modal';
import './cloudPanel.css';

const ORDER: Record<string, number> = { alert: 0, wait: 1, ok: 2 };
/** Dúvida que só a pessoa resolve: nada é enviado até ela escolher. */
const doubt = (s: CloudStatus) => ['conflict', 'strange', 'empty'].includes(s);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function Row({ name, status, detail, at, busy, children }: { name: string; status: CloudStatus; detail: string; at: number; busy?: boolean; children?: React.ReactNode }) {
  const tone = TONE(status), text = busy ? 'Sincronizando…' : status === 'unknown' ? 'Não conferido' : LABEL[status];
  return <div className={`cp-row ${tone}`}><div><strong>{name}</strong><span className={`cloud-status ${busy ? 'wait busy' : tone}`}>{text}</span></div>
    <small>{status !== 'synced' && detail ? detail + ' ' : ''}{at ? 'Última vez: ' + ago(at) + '.' : ''}</small>{children}</div>;
}

export function CloudPanel({ external }: { external?: boolean }) {
  const [view, setView] = useState<CloudOverview>();
  const [sync, setSync] = useState<CloudFolders>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(''), [note, setNote] = useState(''), [error, setError] = useState('');
  const [choose, setChoose] = useState<CloudEntry>();
  const live = useRef(true);
  const load = useCallback(() => window.api.cloudOverview().then(v => { if (live.current) { setView(v); setFailed(false); } }).catch(() => { if (live.current) setFailed(true); }), []);
  const check = useCallback(async (online: boolean) => { const r = await window.api.cloudFolders(online); if (live.current) setSync(r); return r; }, []);
  useEffect(() => {
    live.current = true;
    void load();
    // Mostra logo o que já se sabe e compara com a nuvem em seguida.
    void check(false).then(() => check(true)).catch(() => {});
    const off = window.api.onCloudChanged(() => void load());
    return () => { live.current = false; off(); };
  }, [load, check]);

  async function act(name: string, work: () => Promise<string | void>) {
    if (busy) return;
    setBusy(name); setError(''); setNote('');
    try { const text = await work(); if (live.current && text) { sfx.accept(); setNote(text); } }
    catch (err) { if (live.current) { sfx.error(); setError(ipcMessage(err, 'Não foi possível concluir.')); } }
    finally { if (live.current) { setBusy(''); void load(); } }
  }
  /** O GameModeSync trabalha sozinho: o painel só confere até as pastas ficarem em dia. */
  async function askSync() {
    const reply = await window.api.cloudAsk('sync');
    if (reply === 'old') throw new Error('O GameModeSync aberto ainda não aceita pedidos do launcher. Abra o programa e use “Vistoria geral”, ou atualize quando sair a próxima versão.');
    if (live.current) setNote('O GameModeSync está conferindo as pastas…');
    for (let i = 0; i < 12 && live.current; i++) {
      await new Promise(r => setTimeout(r, 4000));
      if (!live.current) return;
      const now = await check(true);
      if (!now.online || now.folders.every(f => !['upload', 'download', 'merge'].includes(f.status))) break;
    }
  }
  const all = () => act('all', async () => {
    let failure: unknown;
    if (view?.entries.length) await window.api.cloudSyncAll();
    if (sync?.folders.length && sync.app !== 'gone') try { await askSync(); } catch (err) { failure = err; }
    else await check(true);
    if (failure) throw failure;
    return 'Pronto, tudo conferido.';
  });

  if (failed) return <section data-nav data-nav-key="cloud-panel-off" tabIndex={-1}><h2>Saves na nuvem</h2><p>Não foi possível ler a situação da nuvem agora.</p></section>;
  if (!view) return <section data-nav data-nav-key="cloud-panel-wait" tabIndex={-1}><h2>Saves na nuvem</h2><p>Consultando…</p></section>;
  const on = view.account.state === 'connected', folders = [...sync?.folders ?? []].sort((a, b) => ORDER[TONE(a.status)] - ORDER[TONE(b.status)]);
  const entries = [...view.entries].sort((a, b) => ORDER[TONE(a.status)] - ORDER[TONE(b.status)]);
  const gone = sync?.app === 'gone' || view.syncGone, every = [...entries.map(e => e.status), ...folders.map(f => f.status)];
  const problems = every.filter(s => TONE(s) === 'alert').length + (gone ? 1 : 0), waiting = every.filter(s => ['upload', 'download', 'merge', 'offline'].includes(s)).length, unknown = every.filter(s => s === 'unknown').length;
  const [tone, title] = !on ? ['alert', view.account.state === 'expired' ? 'O login do Google venceu' : 'Conta do Google não conectada'] : problems ? ['alert', plural(problems, 'ponto precisa de você', 'pontos precisam de você')]
    : !every.length ? ['wait', 'Nenhum jogo na nuvem ainda'] : waiting ? ['wait', plural(waiting, 'save para sincronizar', 'saves para sincronizar')] : unknown ? ['wait', sync ? plural(unknown, 'pasta sem conferir', 'pastas sem conferir') : 'Conferindo…'] : ['ok', 'Tudo em dia'];
  return <>
    <section className="cloud-quick">
      <h2>Situação</h2>
      <p className={`cp-title ${tone}`} role="status">{title}</p>
      {!on && <p className="cp-text">{external ? 'Volte ao launcher e entre em Configurações, Nuvem.' : 'Entre pela tela Configurações, Nuvem.'}</p>}
      {on && sync && !sync.online && folders.length > 0 && !busy && <p className="cp-text">Mostrando a última situação conhecida das pastas do GameModeSync.</p>}
      {gone && <p className="cp-text">O GameModeSync cuidava de {plural(view.syncApp, 'pasta', 'pastas')}, mas não está mais neste PC. Abra Configurações, Nuvem para passar esses saves ao launcher.</p>}
      <div className="quick-buttons">
        <button {...nav('cloud-panel-all')} disabled={!on || !!busy || !every.length} onClick={() => void all()}>{busy === 'all' ? 'Sincronizando…' : 'Sincronizar tudo agora'}</button>
        <button {...nav('cloud-panel-check')} disabled={!!busy} onClick={() => void act('check', async () => { await check(true); await load(); return 'Conferido agora.'; })}>{busy === 'check' ? 'Conferindo…' : 'Conferir de novo'}</button>
      </div>
      {note && <p className="cp-text" role="status">{note}</p>}
      {error && <p className="quick-error" role="alert">{error}</p>}
    </section>
    {sync && sync.app !== 'none' && <section className="cloud-quick">
      <h2>GameModeSync <small>{sync.app === 'open' ? 'Aberto' : sync.app === 'closed' ? 'Fechado' : 'Não está neste PC'}</small></h2>
      {folders.map(f => <div key={f.id} data-nav data-nav-key={'cloud-panel-folder-' + f.id} tabIndex={-1}><Row {...f} /></div>)}
      {sync.app !== 'gone' && <button className="cp-line" {...nav('cloud-panel-open')} disabled={!!busy} onClick={() => void act('open', async () => { await window.api.cloudAsk('open'); })}>Abrir o GameModeSync</button>}
    </section>}
    {(entries.length > 0 || !folders.length) && <section className="cloud-quick">
      <h2>Launcher</h2>
      {entries.map(({ key, ...e }, i) => <Row key={key} {...e}><div className="cp-actions">
        {doubt(e.status) ? external ? <div className="cp-text" data-nav data-nav-key={'cloud-panel-later-' + i} tabIndex={-1}>Para escolher qual save fica, volte ao launcher e abra a página do jogo.</div> : <button {...nav('cloud-panel-choose-' + i)} disabled={!on || !!busy} onClick={() => e.local || e.cloud ? setChoose({ key, ...e }) : void act(key, async () => { const r = await window.api.cloudSync(key, null); if (r.local || r.cloud) { if (doubt(r.status)) { setChoose({ key, ...e, ...r }); return; } if (r.status === 'synced') return `${e.name}: ${r.detail}`; } throw new Error(`${e.name}: ${r.detail}`); })}>Resolver</button>
          : <button {...nav('cloud-panel-sync-' + i)} disabled={!on || !!busy || e.busy} onClick={() => void act(key, async () => { const r = await window.api.cloudSync(key, null); if (r.status !== 'synced' && r.status !== 'no-save') throw new Error(`${e.name}: ${r.detail}`); return `${e.name}: ${r.detail}`; })}>{busy === key ? 'Sincronizando…' : 'Sincronizar'}</button>}
      </div></Row>)}
      {entries.length > 0 && <p className="cp-text">Para trazer uma cópia do Drive ou mudar quem cuida do save, abra a página do jogo.</p>}
      {!entries.length && <p className="cp-text">{HOW}</p>}
    </section>}
    {on && <section className="cloud-quick" data-nav data-nav-key="cloud-panel-account" tabIndex={-1}>
      <h2>Conta</h2>
      <dl><div><dt>Google Drive</dt><dd>{view.account.name || 'Conectado'}</dd></div>
        {view.account.free != null && <div><dt>Espaço livre</dt><dd>{(view.account.free / 1e9).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB</dd></div>}
        <div><dt>Pasta dos saves</dt><dd>{view.folder}</dd></div>
        <div><dt>Dados do launcher</dt><dd>{view.launcher.error || (view.launcher.on ? view.launcher.at ? 'Em dia, ' + ago(view.launcher.at) : 'Ligado' : 'Desligado')}</dd></div></dl>
    </section>}
    {choose && createPortal(<ChooseModal slot={{ ...choose, label: choose.name, owner: 'launcher' }} toast={text => setNote(text)}
      close={() => { setChoose(undefined); void load(); requestAnimationFrame(() => focusByKey('cloud-panel-check', false)); }} />, document.body)}
  </>;
}
