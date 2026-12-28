// Robô dos saves dos emuladores (v1.8): olha os emuladores cadastrados e liga as pastas de saves e save states à nuvem.
// Ele pergunta se já existe uma pasta na nuvem: se sim, a pessoa escolhe qual é de cada um; se não, cria.
import { useCallback, useEffect, useState } from 'react';
import type { CloudPlace, CloudPlan, CloudSlot } from '../../shared/cloud';
import { focusByKey } from '../lib/nav';
import { ipcMessage } from '../lib/retro';
import { sfx } from '../lib/sound';
import { AccountButtons, ChooseModal, files, size, stamp } from './CloudSaves';
import { Modal, nav } from './Modal';

type Toast = (text: string, tone?: 'info' | 'ok' | 'warn') => void;
/** 'new' = criar na nuvem; 'skip' = deixar de fora; outro = id da pasta que já existe. */
type Choice = 'new' | 'skip' | (string & {});
type Done = { place: CloudPlace; text: string; tone: 'ok' | 'alert' | 'wait' };
const title = (p: CloudPlace) => `${p.emulator} · ${p.label}`;
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Aviso na aba Emuladores. */
export function EmulatorCloudPanel({ emulators, open }: { emulators: number; open: () => void }) {
  const [plan, setPlan] = useState<CloudPlan | null>(null);
  const load = useCallback(() => { void window.api.cloudPlan().then(setPlan, () => {}); }, []);
  useEffect(() => { if (!emulators) { setPlan(null); return; } load(); return window.api.onCloudChanged(load); }, [emulators, load]);
  if (!plan || !plan.places.length && !plan.done.length) return null;
  const launcher = plan.done.filter(d => d.by === 'launcher').length, sync = plan.done.length - launcher;
  return <section className="rs-emu rs-home">
    <div className="rs-emu-head"><strong>Saves dos emuladores na nuvem</strong>
      {!!plan.done.length && <span>{[launcher && `${launcher} no launcher`, sync && `${sync} no GameModeSync`].filter(Boolean).join(', ')}</span>}</div>
    <p className="rs-note">{plan.places.length ? `Fora da nuvem: ${plan.places.map(title).join(', ')}.` : 'Todas as pastas encontradas já estão na nuvem.'}</p>
    {!!plan.places.length && <div className="rs-actions"><button {...nav('rs-cloud-open')} onClick={open}>Ligar saves à nuvem</button></div>}
  </section>;
}

export function EmulatorCloudModal({ ids, close, toast }: { ids?: string[]; close: () => void; toast: Toast }) {
  const [plan, setPlan] = useState<CloudPlan | null>(null), [error, setError] = useState('');
  const [step, setStep] = useState<'ask' | 'list' | 'pick' | 'done'>('ask');
  const [choice, setChoice] = useState<Record<string, Choice | undefined>>({});
  const [target, setTarget] = useState<CloudPlace | null>(null);
  const [busy, setBusy] = useState(''), [done, setDone] = useState<Done[]>([]);
  const [conflicts, setConflicts] = useState<CloudSlot[]>([]);
  const key = ids?.join();
  const load = useCallback(() => {
    setError('');
    window.api.cloudPlan(ids).then(p => { setPlan(p); if (!p.games.length) { setChoice(Object.fromEntries(p.places.map(x => [x.key, x.problem ? 'skip' : 'new']))); setStep('list'); } },
      err => setError(ipcMessage(err, 'Não foi possível ler a nuvem. Confira a conexão.')));
  }, [key]);
  useEffect(load, [load]);
  // Depois do login a lista é refeita, agora com o que existe na nuvem.
  const state = plan?.account.state;
  useEffect(() => { if (state && state !== 'connected') { setStep('ask'); return window.api.onCloudChanged(load); } }, [state, load]);

  const places = plan?.places ?? [], ready = places.filter(p => !p.problem), matched = ready.filter(p => p.match);
  const chosen = ready.filter(p => { const c = choice[p.key]; return c && c !== 'skip'; });
  const show = (existing: boolean) => { setChoice(Object.fromEntries(places.map(p => [p.key, p.problem ? 'skip' : existing ? p.match ?? undefined : 'new']))); setStep('list'); };
  const describe = (p: CloudPlace) => {
    const c = choice[p.key];
    if (p.problem) return p.problem;
    if (c === 'new') return 'Vai criar uma pasta nova na nuvem';
    if (c === 'skip') return 'Não ligar agora';
    const g = plan!.games.find(x => x.id === c);
    return g ? `Usar “${g.name}” da nuvem` : 'Escolha a pasta da nuvem';
  };
  const run = async () => {
    const results: Done[] = [], ask: CloudSlot[] = [];
    setError('');
    for (const p of chosen) {
      setBusy(`Ligando ${title(p)}…`);
      const c = choice[p.key]!;
      try {
        const r = await window.api.cloudConnect(p.token, c === 'new' ? null : c);
        if (r.status === 'conflict') { ask.push({ ...r, key: p.key, label: p.label, name: title(p), owner: 'launcher', busy: false, at: 0 }); results.push({ place: p, text: 'Ligada. Falta escolher qual save fica.', tone: 'alert' }); }
        else if (r.status === 'synced' || r.status === 'no-save') results.push({ place: p, text: r.status === 'synced' ? 'Na nuvem' : 'Ligada. O save sobe quando existir.', tone: 'ok' });
        else results.push({ place: p, text: r.detail, tone: 'wait' });
      } catch (err) { results.push({ place: p, text: ipcMessage(err, 'Não foi possível ligar.'), tone: 'alert' }); }
    }
    setBusy(''); setDone(results); setConflicts(ask); setStep('done');
    if (results.some(r => r.tone === 'ok')) sfx.accept(); else sfx.error();
  };
  const back = () => { if (busy) return; if (step === 'pick') { setStep('list'); const k = target?.key; requestAnimationFrame(() => focusByKey('ec-place-' + k, false)); } else close(); };
  const pick = (c: Choice) => { setChoice(x => ({ ...x, [target!.key]: c })); setStep('list'); const k = target!.key; requestAnimationFrame(() => focusByKey('ec-place-' + k, false)); };

  if (conflicts[0]) return <ChooseModal key={conflicts[0].key} slot={conflicts[0]} toast={toast} close={() => {
    const { key: solved } = conflicts[0];
    // Quem decidiu depois continua com o aviso na página do jogo.
    void window.api.cloudOverview().then(v => { const e = v.entries.find(x => x.key === solved); if (e?.status === 'synced') setDone(d => d.map(r => r.place.key === solved ? { ...r, text: 'Na nuvem', tone: 'ok' } : r)); }).catch(() => {});
    setConflicts(c => c.slice(1));
  }} />;
  const connected = state === 'connected';
  const initial = !plan || !connected ? 'ec-close' : step === 'ask' ? 'ec-have' : step === 'list' ? (chosen.length ? 'ec-ok' : 'ec-place-' + (ready[0]?.key ?? '')) : step === 'pick' ? (c => !c || c === 'new' ? 'ec-new' : c === 'skip' ? 'ec-skip' : 'ec-game-' + c)(target && choice[target.key]) : 'ec-close';
  return <Modal key={step} initial={initial} close={back}>
    <h2 id="folder-title">{step === 'pick' && target ? title(target) : 'Saves dos emuladores na nuvem'}</h2>
    {error && <p role="alert">{error}</p>}
    {!plan && !error && <p role="status">Olhando os emuladores e a nuvem…</p>}
    {plan && !connected && <div className="cloud-panel"><p>Encontrei {count(places.length, 'pasta', 'pastas')} de saves: {places.map(title).join(', ')}.</p><AccountButtons account={plan.account} toast={toast} /></div>}
    {plan && connected && step === 'ask' && <>
      <p>Encontrei {count(places.length, 'pasta', 'pastas')} de saves neste PC. Você já tem uma pasta destes saves na nuvem, criada em outro aparelho?</p>
      <p className="rs-note">{matched.length ? `Parece que sim: ${matched.map(p => `“${plan.games.find(g => g.id === p.match)!.name}”`).join(', ')}.` : `Há ${count(plan.games.length, 'pasta', 'pastas')} na nuvem, mas nenhuma tem o nome destes emuladores.`}</p>
    </>}
    {plan && connected && step === 'list' && <>
      <p className="rs-note">{places.length ? 'Confira cada pasta. Selecione uma para mudar o que ela usa na nuvem. Se os saves forem diferentes, o launcher pergunta qual fica.' : 'Todas as pastas encontradas já estão na nuvem.'}</p>
      <div className="cloud-options scroll">{places.map(p => <button key={p.key} {...nav('ec-place-' + p.key)} disabled={!!busy || !!p.problem} aria-pressed={chosen.includes(p)} onClick={() => { setTarget(p); setStep('pick'); }}>
        <b>{title(p)}</b><span className="ec-choice">{describe(p)}</span><span>{p.path} · {p.files ? `${files(p.files)} · ${size(p.bytes)} · ${stamp('mudou em', p.newest)}` : 'vazia por enquanto'}</span></button>)}</div>
      {plan.done.map((d, i) => <p key={i} className="rs-note">{d.emulator} · {d.label}: {d.by === 'sync-app' ? 'o GameModeSync deste PC já cuida.' : 'já está na nuvem do launcher.'}</p>)}
      {plan.notes.map((n, i) => <p key={i} className="rs-note">{n.emulator}: {n.text}</p>)}
      {busy && <p role="status">{busy}</p>}
    </>}
    {plan && step === 'pick' && target && <div className="cloud-options scroll">
      <button {...nav('ec-new')} aria-pressed={choice[target.key] === 'new'} onClick={() => pick('new')}><b>Criar uma pasta nova</b><span>Este PC vira a primeira cópia</span></button>
      <button {...nav('ec-skip')} aria-pressed={choice[target.key] === 'skip'} onClick={() => pick('skip')}><b>Não ligar agora</b></button>
      {[...plan.games].filter(g => !places.some(p => p !== target && choice[p.key] === g.id)).sort((a, b) => Number(b.id === target.match) - Number(a.id === target.match)).map(g => <button key={g.id} {...nav('ec-game-' + g.id)} aria-pressed={choice[target.key] === g.id} onClick={() => pick(g.id)}>
        <b>Usar “{g.name}”</b><span>{g.id === target.match ? 'Parece ser esta · ' : ''}{g.when ? `${size(g.bytes)} · ${stamp('enviado em', g.when)} · ${g.device}` : 'Ainda sem save'}</span></button>)}
    </div>}
    {step === 'done' && <div className="cloud-list">{done.map(r => <div key={r.place.key}><strong>{title(r.place)}</strong><span /><span className={'cloud-status ' + r.tone}>{r.text}</span></div>)}</div>}
    <footer>
      {step === 'pick' ? <button {...nav('ec-back')} onClick={back}>Voltar</button> : <button {...nav('ec-close')} disabled={!!busy} onClick={close}>{step === 'done' ? 'Fechar' : 'Agora não'}</button>}
      {plan && connected && step === 'ask' && <><button {...nav('ec-create')} onClick={() => show(false)}>Não tenho, criar</button>
        <button {...nav('ec-have')} className="folder-primary" onClick={() => show(true)}>Já tenho, escolher</button></>}
      {plan && connected && step === 'list' && places.length > 0 && <button {...nav('ec-ok')} className="folder-primary" disabled={!chosen.length || !!busy} onClick={() => void run()}>{busy ? 'Ligando…' : chosen.length ? `Ligar ${count(chosen.length, 'pasta', 'pastas')}` : 'Ligar'}</button>}
    </footer>
  </Modal>;
}
