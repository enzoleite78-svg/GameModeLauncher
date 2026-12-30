// Pastas de saves dos emuladores em um lugar só (v1.9): situação de cada uma, "Arrumar tudo", mostrar a pasta que falta e
// refazer a ligação da que mudou de lugar. Quem liga à nuvem é o EmulatorCloudModal, com a lista que a pessoa confirma.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { CloudAccount, CloudPlan } from '../../shared/cloud';
import type { EmulatorFolder, EmulatorFolders, EmulatorFoldersView, FolderPick } from '../../shared/emulatorFolders';
import { focusByKey } from '../lib/nav';
import { ipcMessage } from '../lib/retro';
import { sfx } from '../lib/sound';
import { catalogReadOnly } from '../lib/store';
import { AccountButtons, AdoptModal, ago } from './CloudSaves';
import { EmulatorCloudModal } from './EmulatorCloud';
import { Modal, nav } from './Modal';
import { SaveHomeModal } from './SaveHome';
import './emulatorFolders.css';

type Tone = 'info' | 'ok' | 'warn';
type Toast = (text: string, tone?: Tone) => void;
type Tag = [text: string, tone: 'ok' | 'wait' | 'alert'];

const STATE: Record<EmulatorFolders['state'], Tag> = {
  ok: ['Tudo certo', 'ok'], todo: ['Dá para arrumar', 'wait'], wait: ['Falta salvar uma vez', 'wait'], alert: ['Precisa de você', 'alert'], forgotten: ['Esquecido', 'wait'],
};
const PLACE: Record<EmulatorFolder['state'], Tag> = {
  ok: ['Pasta achada', 'ok'], new: ['Ainda não nasceu', 'wait'], beside: ['Junto dos jogos', 'alert'], moved: ['Mudou de lugar', 'alert'], missing: ['Não achada', 'alert'],
};
const cloudTag = (f: EmulatorFolder, on: boolean): Tag | null => f.cloud === 'none' ? null
  : f.cloud === 'on' ? on ? ['Na nuvem', 'ok'] : ['Nuvem pausada', 'wait']
  : f.cloud === 'sync-app' ? ['Cuidada pelo GameModeSync', 'ok'] : f.cloud === 'sync-gone' ? ['Parou de ir para a nuvem', 'alert']
  : f.cloud === 'old' ? ['A nuvem parou', 'alert'] : ['Fora da nuvem', 'wait'];
const STOPPED = 'A nuvem parou: o emulador usa outra pasta agora. Nenhum save foi apagado.';
/** O que a etiqueta já diz não se repete embaixo. */
const need = (f: EmulatorFolder) => f.cloud === 'old' && f.name ? STOPPED : f.state === 'ok' && (f.cloud === 'off' || f.cloud === 'sync-app') ? '' : f.need;
const saves = (n: number, more?: boolean) => n ? `${n.toLocaleString('pt-BR')}${more ? ' ou mais' : ''} ${n === 1 ? 'save' : 'saves'}` : 'Nenhum save ainda';
const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
const list = (names: string[]) => names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' e ' + names[names.length - 1];
const TagView = ({ tag: [text, tone] }: { tag: Tag }) => <span className="ef-tag" data-tone={tone}>{text}</span>;

/** Situação das pastas, sempre em dia. Avisos seguidos viram uma leitura só. */
export function useEmulatorFolders(active = true) {
  const [view, setView] = useState<EmulatorFoldersView | null>(null), [error, setError] = useState('');
  const work = useRef({ on: false, again: false, alive: true });
  const load = useCallback(() => {
    const w = work.current;
    if (w.on) { w.again = true; return; }
    w.on = true;
    window.api.emulatorFolders().then(v => { if (w.alive) { setView(v); setError(''); } }, err => { if (w.alive) setError(ipcMessage(err, 'Não foi possível olhar as pastas agora.')); })
      .finally(() => { w.on = false; if (w.again && w.alive) { w.again = false; load(); } });
  }, []);
  useEffect(() => {
    if (!active) return;
    work.current.alive = true;
    load();
    const stop = [window.api.onRetroChanged(load), window.api.onCloudChanged(load)];
    return () => { work.current.alive = false; stop.forEach(s => s()); };
  }, [active, load]);
  return { view, setView, error, load };
}

/** "Escolher pasta": abre a janela do Windows, confere o que foi escolhido e explica quando não é a certa. */
export function useFolderPick(say: Toast, done: (r: Extract<FolderPick, { status: 'done' }>) => void) {
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<{ id: string; slug: string; title: string; back: string; pick: Exclude<FolderPick, { status: 'done' }>; error?: string } | null>(null);
  const close = (back = ask?.back) => { setAsk(null); requestAnimationFrame(() => { if (back) focusByKey(back, false); }); };
  const run = async (at: { id: string; slug: string; title: string; back: string }, work: () => Promise<FolderPick | null>) => {
    if (busy || catalogReadOnly) return;
    setBusy(true);
    try {
      const r = await work();
      if (!r) return;
      if (r.status !== 'done') { setAsk({ ...at, pick: r }); if (r.status === 'wrong') sfx.error(); return; }
      sfx.accept();
      close(at.back);
      say(`${at.title}: ${r.adjusted ? 'achei a pasta certa ali perto' : 'pasta escolhida'}, ${r.name}. ${saves(r.saves)}.${r.note ? ' ' + r.note : ''}`, r.note ? 'warn' : 'ok');
      done(r);
    } catch (err) {
      const text = ipcMessage(err, 'Não foi possível usar essa pasta.');
      sfx.error();
      if (ask) setAsk({ ...ask, error: text }); else say(text, 'warn');
    } finally { setBusy(false); }
  };
  const choose = (id: string, slug: string, title: string, back: string) => run({ id, slug, title, back }, () => window.api.emulatorFolderChoose(id, slug));
  const use = (token: string) => run(ask!, () => window.api.emulatorFolderUse(token));
  const wrong = ask?.pick.status === 'wrong' ? ask.pick : null;
  const dialog = ask && <Modal key={ask.pick.status + (wrong?.why ?? '')} initial={wrong ? wrong.suggestion ? 'ef-use' : 'ef-again' : 'ef-option-0'} close={() => { if (!busy) close(); }} className="folder-dialog ef-small">
    <h2 id="folder-title">{wrong ? 'Essa não é a pasta certa' : 'Qual destas é a pasta?'}</h2>
    <p>{wrong ? wrong.why : `Achei mais de uma pasta de saves ali. Escolha a de ${ask.title}.`}</p>
    {ask.error && <p role="alert">{ask.error}</p>}
    {ask.pick.status === 'pick' && <div className="ef-options">{ask.pick.options.map((o, i) => <button key={o.token} {...nav('ef-option-' + i)} aria-disabled={busy} onClick={() => void use(o.token)}>
      <b>{o.name}</b><span>{saves(o.saves)}{o.newest ? ` · última mudança ${ago(o.newest)}` : ''}</span></button>)}</div>}
    {wrong?.suggestion && <div className="ef-hint"><span>A pasta certa é</span><b>{wrong.suggestion.name}</b><span>{saves(wrong.suggestion.saves)}{wrong.suggestion.newest ? ` · última mudança ${ago(wrong.suggestion.newest)}` : ''}</span></div>}
    {wrong?.anyway && <p className="rs-note">Se você tem certeza, dá para usar “{wrong.anyway.name}” assim mesmo.</p>}
    <footer data-nav-line=""><button {...nav('ef-pick-cancel')} aria-disabled={busy} onClick={() => { if (!busy) close(); }}>Cancelar</button>
      {wrong?.anyway && <button {...nav('ef-anyway')} aria-disabled={busy} onClick={() => void use(wrong.anyway!.token)}>Usar assim mesmo</button>}
      <button {...nav('ef-again')} className={wrong?.suggestion || !wrong ? '' : 'folder-primary'} aria-disabled={busy} onClick={() => void choose(ask.id, ask.slug, ask.title, ask.back)}>Escolher outra pasta</button>
      {wrong?.suggestion && <button {...nav('ef-use')} className="folder-primary" aria-disabled={busy} onClick={() => void use(wrong.suggestion!.token)}>Usar a certa</button>}</footer>
  </Modal>;
  return { busy, choose, dialog };
}

export interface FolderAt { emulator: { id: string; name: string }; folder: EmulatorFolder }
/** Pastas que a nuvem não acompanha: a que parou na antiga e, com `off`, a que ainda está de fora. Sem conta ligada, nenhuma. */
export const outOfCloud = (view: EmulatorFoldersView | null, ids: string[], off: boolean): FolderAt[] => view?.account?.state !== 'connected' ? []
  : view.emulators.filter(e => ids.includes(e.id)).flatMap(e => e.folders.filter(f => f.name && (f.cloud === 'old' || off && f.cloud === 'off')).map(folder => ({ emulator: { id: e.id, name: e.name }, folder })));

/** Liga a nuvem na pasta que o emulador usa agora: explica, solta só a ligação antiga e abre a confirmação de sempre, só com estas pastas. */
export function RelinkFolders({ items, moved, toast, close, refresh }: { items: FolderAt[]; /** Os saves acabaram de ir para outra pasta. */ moved?: boolean; toast: Toast; close: () => void; refresh?: (v: EmulatorFoldersView) => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [plan, setPlan] = useState<CloudPlan | null>(null);
  const keys = items.map(i => i.folder.key), names = list(items.map(i => `${i.emulator.name} · ${i.folder.label}`)), old = items.filter(i => i.folder.cloud === 'old');
  const go = async () => {
    if (busy) return;
    setBusy(true); setError('');
    let undone = false;
    try {
      // Sem conseguir ler a nuvem, a ligação de hoje fica como está.
      await window.api.cloudPlan([...new Set(items.map(i => i.emulator.id))]);
      for (const { folder } of old) { await window.api.cloudDisconnect(folder.key); undone = true; }
      const fix = await window.api.emulatorFoldersFix();
      refresh?.(fix.view);
      const places = fix.plan?.places.filter(p => keys.includes(p.key)) ?? [], problem = places.find(p => p.problem)?.problem;
      if (!places.some(p => !p.problem)) throw new Error(problem ?? fix.cloudError ?? 'A pasta não apareceu na lista da nuvem.');
      setPlan({ ...fix.plan!, places, done: [], notes: [], missing: [] });
    } catch (err) {
      sfx.error();
      const why = ipcMessage(err, 'Não foi possível concluir.');
      if (undone) { toast(`${names}: a ligação antiga saiu, mas a nova não ficou pronta. ${why} Seus saves continuam neste PC e na nuvem. Use “Arrumar tudo” para ligar.`, 'warn'); close(); }
      else { setError(why); setBusy(false); }
    }
  };
  const finish = async () => {
    // Desmarcou ou fechou a lista: diz como ficou, para ninguém achar que a nuvem voltou.
    const view = await window.api.emulatorFolders().catch(() => null), left = view?.emulators.flatMap(e => e.folders.filter(f => keys.includes(f.key) && f.cloud === 'off').map(f => `${e.name} · ${f.label}`)) ?? [];
    if (left.length) toast(`Fora da nuvem por enquanto: ${list(left)}. Nenhum save foi apagado. Use “Arrumar tudo” para ligar.`, 'warn');
    close();
  };
  if (plan) return <EmulatorCloudModal plan={plan} toast={toast} close={() => void finish()} />;
  return <Modal initial="ef-relink-no" close={() => { if (!busy) close(); }} className="folder-dialog ef-small">
    <h2 id="folder-title">{moved ? 'Ligar a nuvem na pasta nova?' : 'Ligar a nuvem de novo'}</h2>
    <p>{moved ? `Os saves já estão na pasta certa. ${old.length ? 'A nuvem parou na pasta antiga' : 'Eles ainda não vão para a nuvem'}: ${names}.` : `A nuvem parou: o emulador usa outra pasta agora. É esta: ${list(items.map(i => i.folder.name!))}.`}</p>
    <p><b>Nenhum save é apagado</b>, nem neste PC nem na nuvem. {old.length ? 'O launcher solta a pasta antiga e você confirma a nova.' : 'Você confirma antes de ligar.'} Se os saves forem diferentes, você escolhe qual fica.</p>
    {error && <p role="alert">{error}</p>}
    <p role="status" className="rs-note">{busy ? 'Lendo a nuvem…' : ''}</p>
    <footer data-nav-line=""><button {...nav('ef-relink-no')} aria-disabled={busy} onClick={() => { if (!busy) close(); }}>Agora não</button>
      <button {...nav('ef-relink-yes')} className="folder-primary" aria-disabled={busy} onClick={() => void go()}>{moved ? 'Ligar a nuvem na pasta nova' : 'Ligar de novo'}</button></footer>
  </Modal>;
}

/** Em Saves e nuvem, logo abaixo da lista: cada pasta parada, com o mesmo caminho para ligar de novo. */
export function StoppedFolders({ items, toast }: { items: FolderAt[]; toast: Toast }) {
  const [at, setAt] = useState<FolderAt | null>(null);
  const close = () => { const k = 'cloud-relink-' + at?.folder.key; setAt(null); requestAnimationFrame(() => { if (!focusByKey(k, false)) focusByKey('set-emulator-folders', false); }); };
  return <>{items.map(i => <div key={i.folder.key}><p className="setting-note" role="status"><b>{i.emulator.name} · {i.folder.label}</b>: {STOPPED}</p>
    <button className="setup-line" {...nav('cloud-relink-' + i.folder.key)} aria-label={`Ligar de novo: ${i.emulator.name}, ${i.folder.label}`} onClick={() => setAt(i)}>Ligar de novo <span>Você confirma antes</span></button></div>)}
    {at && <RelinkFolders items={[at]} toast={toast} close={close} />}</>;
}

type Over = { kind: 'plan'; plan: CloudPlan } | { kind: 'relink'; at: FolderAt } | { kind: 'home'; id: string } | { kind: 'adopt' };

export function EmulatorFoldersDialog({ start, close }: { /** Emulador que abriu a tela. */ start?: string; close: () => void }) {
  const { view, setView, error, load } = useEmulatorFolders();
  const [sel, setSel] = useState(start ?? ''), [busy, setBusy] = useState(''), [msg, setMsg] = useState<{ text: string; tone: Tone } | null>(null);
  const [over, setOver] = useState<Over | null>(null), back = useRef('');
  const say: Toast = useCallback((text, tone = 'info') => setMsg({ text, tone }), []);
  const pick = useFolderPick(say, r => setView(r.view));
  const emulators = view?.emulators ?? [], current = emulators.find(e => e.id === sel) ?? emulators[0], account = view?.account ?? null, on = account?.state === 'connected';
  const locked = !!busy || pick.busy || catalogReadOnly;

  // Um botão que cumpriu o papel some da tela: o foco vai para o emulador dele, nunca para lugar nenhum.
  useLayoutEffect(() => {
    if (over || pick.dialog || document.activeElement !== document.body) return;
    if (!focusByKey('ef-emu-' + current?.id, false) && !focusByKey('ef-fix', false)) focusByKey('ef-close', false);
  });
  const open = (o: Over, from: string) => { back.current = from; setMsg(null); setOver(o); };
  const shut = () => {
    setOver(null); load();
    requestAnimationFrame(() => { if (!focusByKey(back.current, false)) focusByKey('ef-emu-' + current?.id, false); });
  };

  const fix = async () => {
    if (locked) return;
    setBusy('Arrumando as pastas…'); setMsg(null);
    try {
      const r = await window.api.emulatorFoldersFix(), text: string[] = [], waiting = r.view.emulators.filter(e => e.state === 'alert').length;
      setView(r.view); sfx.accept();
      if (r.moved.length) text.push(`Atualizei a pasta de ${list(r.moved)}.`);
      if (r.filled.length) text.push(`Preparei a pasta de ${list(r.filled)}.`);
      for (const p of r.plan?.places ?? []) if (p.problem) text.push(`${p.emulator} · ${p.label}: ${p.problem}`);
      const connect = !!r.plan?.places.some(p => !p.problem);
      if (r.cloudError) text.push(r.cloudError);
      else if (r.view.account && r.view.account.state !== 'connected') text.push('Para guardar os saves na nuvem, entre no Google aqui embaixo e use “Arrumar tudo” de novo.');
      if (waiting) text.push(`${many(waiting, 'emulador ainda precisa', 'emuladores ainda precisam')} de você: veja na lista.`);
      say(text.join(' ') || (connect ? 'As pastas estão certas.' : 'Tudo certo. Não havia nada para arrumar.'), r.cloudError || waiting ? 'warn' : 'ok');
      if (connect) { back.current = 'ef-fix'; setOver({ kind: 'plan', plan: r.plan! }); }
    } catch (err) { sfx.error(); say(ipcMessage(err, 'Não foi possível arrumar agora.'), 'warn'); }
    finally { setBusy(''); }
  };
  /** Saves ao lado dos jogos: primeiro a pasta da pessoa, depois a revisão de sempre. */
  const home = async (id: string, from: string) => {
    if (locked) return;
    setBusy('Abrindo…'); setMsg(null);
    try {
      let state = await window.api.saveHome();
      if (!state.root) { const next = await window.api.saveHomeChoose(); if (!next) return; state = next; }
      const item = state.items.find(i => i.id === id);
      if (item?.status === 'ready') open({ kind: 'home', id }, from);
      else say(item?.note || 'Não dá para mudar a pasta deste emulador por aqui.', 'warn');
    } catch (err) { sfx.error(); say(ipcMessage(err, 'Não foi possível usar essa pasta.'), 'warn'); }
    finally { setBusy(''); }
  };

  const action = (e: EmulatorFolders, f: EmulatorFolder): { key: string; label: string; run: () => void; quiet?: boolean } | null => {
    const at = `${e.id}-${f.slug}`;
    if (f.choose) return { key: 'ef-choose-' + at, label: 'Escolher pasta', run: () => { setMsg(null); void pick.choose(e.id, f.slug, `${e.name} · ${f.label}`, 'ef-choose-' + at); } };
    if (f.state === 'beside') return { key: 'ef-home-' + at, label: 'Guardar saves na minha pasta', run: () => void home(e.id, 'ef-home-' + at) };
    if (f.cloud === 'old' && f.name && on) return { key: 'ef-relink-' + at, label: 'Ligar de novo', run: () => open({ kind: 'relink', at: { emulator: e, folder: f } }, 'ef-relink-' + at) };
    if (f.cloud === 'sync-gone' && on) return { key: 'ef-adopt-' + at, label: 'Passar para o launcher', run: () => open({ kind: 'adopt' }, 'ef-adopt-' + at) };
    return null;
  };
  /** Pasta achada, ou que ainda vai nascer, também dá para trocar. Ao lado dos jogos não: ali o caminho é guardar na pasta da pessoa. */
  const change = (e: EmulatorFolders, f: EmulatorFolder): ReturnType<typeof action> => {
    const key = `ef-choose-${e.id}-${f.slug}`;
    return f.choose || f.state === 'beside' ? null : { key, quiet: true, label: f.name ? 'Não é esta? Escolher pasta' : 'Escolher pasta', run: () => { setMsg(null); void pick.choose(e.id, f.slug, `${e.name} · ${f.label}`, key); } };
  };
  const first = current?.folders.flatMap(f => [action(current, f), change(current, f)]).find(Boolean)?.key;
  const short = (e: EmulatorFolders) => {
    const total = e.folders.reduce((n, f) => n + f.saves, 0), out = e.folders.filter(f => f.cloud === 'off').length, inside = e.folders.some(f => f.cloud === 'on' || f.cloud === 'sync-app'), old = e.folders.some(f => f.cloud === 'old');
    return e.folders.length ? [saves(total, e.folders.some(f => f.more)), old ? 'a nuvem parou' : inside ? out ? 'parte na nuvem' : 'na nuvem' : out ? 'fora da nuvem' : ''].filter(Boolean).join(' · ') : 'Sem pasta para cuidar';
  };
  const alerts = emulators.filter(e => e.state === 'alert').length, todo = emulators.filter(e => e.state === 'todo').length;
  const summary = !emulators.length ? '' : alerts || todo ? [todo && `O launcher arruma ${todo} sozinho`, alerts && `${many(alerts, 'precisa', 'precisam')} de você`].filter(Boolean).join(' · ') : 'Todas as pastas estão certas.';
  const initial = useRef('');
  if (view && !initial.current) initial.current = start && emulators.some(e => e.id === start) ? 'ef-emu-' + start : emulators.length && !catalogReadOnly ? 'ef-fix' : emulators.length ? 'ef-emu-' + emulators[0].id : 'ef-close';

  return <>
    <Modal initial={initial.current || 'ef-close'} close={() => { if (!busy) close(); }} className="folder-dialog ef-dialog">
      <header className="ef-head"><div><h2 id="folder-title">Pastas de saves dos emuladores</h2>
        <p>{summary || 'Onde cada emulador guarda os seus saves.'}</p></div>
        {!!emulators.length && <button {...nav('ef-fix')} className="folder-primary" aria-disabled={locked} aria-describedby="ef-fix-note" onClick={() => void fix()}>{busy === 'Arrumando as pastas…' ? 'Arrumando…' : 'Arrumar tudo'}</button>}</header>
      <p className="ef-message" role="status" data-tone={msg?.tone}>{busy || msg?.text || (!view && !error ? 'Olhando as pastas…' : '')}</p>
      {error && <p role="alert">{error}</p>}
      {view && !emulators.length && <p>Nenhum emulador cadastrado ainda. Adicione um em Configurações do Retrô, na aba Emuladores.</p>}
      {current && <div className="list-body ef-body">
        <div className="ef-list">{emulators.map(e => <button key={e.id} {...nav('ef-emu-' + e.id)} data-nav-group="ef-list" data-nav-right={first ?? 'ef-emu-' + e.id} aria-current={e.id === current.id}
          aria-label={`${e.name}: ${STATE[e.state][0]}. ${short(e)}`} onFocus={() => setSel(e.id)} onClick={() => { if (first) focusByKey(first, false); }}>
          <strong>{e.name}</strong><TagView tag={STATE[e.state]} /><span>{short(e)}</span></button>)}</div>
        <section className="ef-detail" aria-label={current.name}>
          <h3>{current.name}</h3>
          {current.note && <p>{current.note}{current.state === 'forgotten' ? ' Para voltar a usar, escolha a pasta na página do console.' : ''}</p>}
          {current.folders.map(f => { const a = [action(current, f), change(current, f)].filter(x => !!x), cloud = cloudTag(f, on), about = need(f); return <article key={f.slug}>
            <div className="ef-tags"><b>{f.label}</b><TagView tag={f.cloud === 'sync-app' && f.state === 'ok' ? cloud! : PLACE[f.state]} />{cloud && !(f.cloud === 'sync-app' && f.state === 'ok') && <TagView tag={cloud} />}</div>
            {f.name && <p className="ef-name">{f.name}</p>}
            {f.name && <p>{saves(f.saves, f.more)}{f.newest ? ` · última mudança ${ago(f.newest)}` : ''}</p>}
            {about && <p>{about}</p>}
            {!!a.length && <div className="ef-actions">{a.map((x, i) => <button key={x.key} {...nav(x.key)} className={x.quiet ? 'ef-quiet' : undefined} data-nav-left={i ? a[i - 1].key : 'ef-emu-' + current.id} aria-label={`${x.label}: ${current.name}, ${f.label}`} aria-disabled={locked} onClick={() => { if (!locked) x.run(); }}>{x.label}</button>)}</div>}
          </article>; })}
        </section></div>}
      {account && !on && !!emulators.length && <Login account={account} say={say} />}
      <footer><p id="ef-fix-note" className="rs-note">“Arrumar tudo” nunca move nem apaga um save. Antes de ligar à nuvem, você confirma uma lista.</p>
        <button {...nav('ef-close')} aria-disabled={!!busy} onClick={() => { if (!busy) close(); }}>Fechar</button></footer>
    </Modal>
    {pick.dialog}
    {over?.kind === 'plan' && <EmulatorCloudModal plan={over.plan} toast={say} close={() => shut()} />}
    {over?.kind === 'relink' && <RelinkFolders items={[over.at]} toast={say} close={shut} refresh={setView} />}
    {over?.kind === 'home' && <SaveHomeModal id={over.id} undo={false} toast={say} close={() => shut()} />}
    {over?.kind === 'adopt' && <AdoptModal toast={say} close={() => shut()} />}
  </>;
}
const Login = ({ account, say }: { account: CloudAccount; say: Toast }) => <div className="ef-login"><b>Guardar os saves na nuvem</b><AccountButtons account={account} toast={say} /></div>;

/** Aviso na aba Emuladores do Retrô. */
export function EmulatorFoldersPanel({ open }: { open: () => void }) {
  const { view, error } = useEmulatorFolders();
  if (!view?.emulators.length && !error) return null;
  const alert = view?.emulators.filter(e => e.state === 'alert').map(e => e.name) ?? [], todo = view?.emulators.filter(e => e.state === 'todo').map(e => e.name) ?? [];
  return <section className="rs-emu">
    <div className="rs-emu-head"><strong>Pastas de saves dos emuladores</strong></div>
    <p className="rs-note">{error || [todo.length && `Dá para arrumar sozinho: ${list(todo)}.`, alert.length && `Precisa de você: ${list(alert)}.`].filter(Boolean).join(' ') || 'Todas as pastas estão certas.'}</p>
    <div className="rs-actions"><button {...nav('rs-folders-open')} onClick={open}>{alert.length || todo.length ? 'Ver e arrumar' : 'Ver as pastas'}</button></div>
  </section>;
}

/** Entrada em Configurações, Saves e nuvem. */
export function EmulatorFoldersEntry({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <><button className="setup-line" {...nav('set-emulator-folders')} onClick={() => setOpen(true)}>{children} <span>Achar, arrumar e ligar à nuvem ›</span></button>
    {open && <EmulatorFoldersDialog close={() => { setOpen(false); requestAnimationFrame(() => focusByKey('set-emulator-folders', false)); }} />}</>;
}
