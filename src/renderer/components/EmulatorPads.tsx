// Controle nos emuladores (v1.9): situação de cada emulador, botões por tipo de controle e a pergunta antes do jogo.
// O processo principal faz o trabalho (shared/emulatorPads.ts explica a API); as contas dos botões ficam em lib/padProfile.ts.
import { useCallback, useEffect, useRef, useState } from 'react';
import { families, type Family } from '../../shared/controllers';
import { PAD_TARGETS, padMap, type EmulatorPadsView, type PadControl, type PadInput, type PadTargetId, type PadsAction, type PadsChange, type PadsView } from '../../shared/emulatorPads';
import type { PadTarget } from '../../shared/gameplay';
import { frontOpen, onAction, tellsLetter } from '../lib/input';
import { focusByKey } from '../lib/nav';
import { assignInput, changedCount, choices, controlsOf, familyNames, followLetters, isStick, lettersMatter, lettersOn, padLabel, padName, pressedInput } from '../lib/padProfile';
import { ipcMessage } from '../lib/retro';
import { onPadQuestion, type PadQuestion } from '../lib/retroPlay';
import { sfx } from '../lib/sound';
import { catalogReadOnly } from '../lib/store';
import { ConfigureEmulator } from './ConfigureEmulator';
import { ChoosePads } from './ConsoleScreens';
import { Modal, nav } from './Modal';
import { useNextButton } from './padCapture';
import { Glyph } from './ui';
import './emulatorPads.css';

type Toast = (text: string, tone?: 'info' | 'ok' | 'warn') => void;
const failed = (err: unknown) => ipcMessage(err, 'Não foi possível concluir.');
const isLocked = () => catalogReadOnly || window.api.safeMode;

/** Situação de todos os emuladores. Lê de novo quando `watch` muda, um controle entra ou sai e a janela volta para a frente. */
export function useEmulatorPads(watch: unknown = 0, on = true) {
  const [view, setView] = useState<PadsView>();
  const [error, setError] = useState('');
  const busy = useRef(false);
  const load = useCallback(() => { void window.api.retroPads().then(v => { setView(v); setError(''); }, err => setError(failed(err))); }, []);
  useEffect(() => {
    if (!on) return;
    let timer = 0;
    const soon = () => { clearTimeout(timer); timer = window.setTimeout(load, 400); };
    load();
    const off = window.api.onRetroPads(setView), events = ['gamepadconnected', 'gamepaddisconnected', 'focus'];
    for (const e of events) window.addEventListener(e, soon);
    return () => { clearTimeout(timer); off(); for (const e of events) window.removeEventListener(e, soon); };
  }, [load, on, watch]);
  /** Um pedido por vez. Devolve se deu certo. */
  const run = useCallback(async (work: () => Promise<PadsView>) => {
    if (busy.current) return false;
    busy.current = true;
    try { setView(await work()); setError(''); return true; }
    catch (err) { sfx.error(); setError(failed(err)); return false; }
    finally { busy.current = false; }
  }, []);
  const change = useCallback((c: PadsChange) => run(() => window.api.retroPadsSet(c)), [run]);
  const act = useCallback((id: string, a: PadsAction) => run(() => window.api.retroPadsDo(id, a)), [run]);
  return { view, error, change, act };
}
export type PadsData = ReturnType<typeof useEmulatorPads>;

/** A situação em uma frase. */
export function padsStatus(e: EmulatorPadsView, on: boolean): { tone: 'ready' | 'partial' | 'missing' | 'none'; title: string; detail: string } {
  if (e.kind === 'alone') return { tone: 'ready', title: 'Já reconhece sozinho', detail: e.note };
  if (e.kind === 'manual') return { tone: 'none', title: 'Este o launcher não configura', detail: e.note };
  if (e.state === 'blocked') return { tone: 'missing', title: 'Não dá para configurar agora', detail: e.note };
  const off = 'A opção “Configurar os controles sozinho” está desligada: o launcher só mexe quando você pedir aqui.';
  if (e.kept) return e.state === 'yours' ? { tone: 'partial', title: 'Você configurou à mão', detail: 'O launcher não mexe neste emulador.' }
    : { tone: 'none', title: 'Fica como está', detail: 'O launcher não mexe no controle deste emulador.' };
  if (e.state === 'yours') return { tone: 'partial', title: 'Você configurou à mão', detail: 'Quer que o launcher cuide disso? O que você fez fica guardado, e dá para desfazer.' };
  if (e.state === 'ours') return { tone: 'ready', title: 'Configurado pelo launcher', detail: e.note || (on ? 'Trocou de controle? Ele acerta sozinho ao abrir um jogo.' : off) };
  return { tone: on ? 'ready' : 'partial', title: on ? 'Pronto para o primeiro jogo' : 'Ainda não configurado', detail: e.note || (on ? 'O launcher configura o controle sozinho quando você abrir um jogo.' : off) };
}

/** A chave geral. */
export function PadsSwitch({ pads }: { pads: PadsData }) {
  const on = pads.view?.config.on ?? true;
  return <button {...nav('pads-on')} className="ep-switch" role="switch" aria-checked={on} disabled={isLocked() || !pads.view} onClick={() => { sfx.move(); void pads.change({ on: !on }); }}>
    <span>Configurar os controles sozinho<small>Ao abrir um jogo, o emulador já reconhece o controle que está na sua mão.</small></span><i /></button>;
}

/** Aba "Emuladores" da tela Controles. */
export function EmulatorPadsTab({ toast }: { toast: Toast }) {
  const pads = useEmulatorPads();
  const [open, setOpen] = useState('');
  const { view, error } = pads;
  return <section className="ep-tab">
    <PadsSwitch pads={pads} />
    {error && !open && <p role="alert" className="ep-alert">{error}</p>}
    {!view && !error && <p role="status">Olhando os emuladores…</p>}
    {view && !view.emulators.length && <p>Nenhum emulador cadastrado. Adicione um no Retrô, em Consoles, Emuladores e Jogos.</p>}
    <div className="ep-list">{view?.emulators.map(e => { const s = padsStatus(e, view.config.on);
      return <button key={e.id} {...nav('pads-emu-' + e.id)} onClick={() => setOpen(e.id)}><strong>{e.name}</strong><span className={'rs-chip ' + s.tone}>{s.title}</span></button>; })}</div>
    {open && <EmulatorPadsDialog id={open} pads={pads} toast={toast} close={() => { const key = 'pads-emu-' + open; setOpen(''); requestAnimationFrame(() => focusByKey(key, false)); }} />}
  </section>;
}

const cut = (v: string) => v.charCodeAt(0) < 0x2190 && v.length > 1 ? '' : undefined;
const color: Partial<Record<PadInput, string>> = { south: 'accept', east: 'back', west: 'x', north: 'y' };
/** O botão desenhado como no resto do launcher. */
function PadGlyph({ family, input }: { family: Family; input: PadInput | '' }) {
  if (!input) return <em className="ep-none">Sem função</em>;
  const label = padLabel(family, input);
  return <span className={`glyph glyph-${family === 'generic' ? 'xbox' : family} glyph-${color[input] ?? input}`} data-wide={cut(label)}>{label}</span>;
}

export function EmulatorPadsDialog({ id, pads, toast, close }: { id: string; pads: PadsData; toast: Toast; close: () => void }) {
  const { view, error, change, act } = pads;
  const emu = view?.emulators.find(e => e.id === id);
  const [target, setTarget] = useState<PadTargetId>();
  const [family, setFamily] = useState<Family>();
  const [editing, setEditing] = useState<PadControl>();
  const [note, setNote] = useState('');
  const now = target ?? emu?.targets[0], kind = family ?? view?.pads[0]?.family ?? 'xbox';
  // Onde o foco começa, decidido uma vez: as trocas aqui dentro não o puxam de volta.
  const start = useRef('');
  if (emu) start.current ||= emu.ask ? 'pads-use' : now ? 'pads-family-' + kind : 'pads-close';
  const pick = (f: Family) => { setFamily(f); setNote(''); };
  const turn = useRef((_: number) => {});
  turn.current = step => { if (!now) return; sfx.tab(); pick(families[(families.indexOf(kind) + step + families.length) % families.length]); };
  // Registrado depois do diálogo, para vir antes dele. O seletor de botão, aberto por cima, vem antes deste.
  useEffect(() => onAction(a => { if (a !== 'lb' && a !== 'rb') return false; turn.current(a === 'rb' ? 1 : -1); return true; }), []);
  // O botão com o foco pode sumir ou se apagar com a troca.
  useEffect(() => { const at = document.activeElement as HTMLButtonElement | null; if (now && !editing && (!at || at === document.body || at.disabled || at.tagName === 'DIALOG')) focusByKey('pads-family-' + kind, false); });
  if (!view || !emu) return <Modal initial="pads-close" close={close}><h2 id="folder-title">Controle</h2>
    <p role="status">{error || 'Olhando o emulador…'}</p><footer><button {...nav('pads-close')} onClick={close}>Voltar</button></footer></Modal>;

  const locked = isLocked(), { config } = view, status = padsStatus(emu, config.on), auto = emu.kind === 'auto';
  const canUse = auto && !locked && !(emu.state === 'ours' && !emu.kept), canKeep = auto && !locked && !emu.kept, canUndo = auto && !locked && emu.canUndo;
  const work = async (a: PadsAction, text: string) => {
    setNote('');
    if (!await act(emu.id, a)) return;
    sfx.accept(); setNote(text);
    // O botão usado pode ter se apagado: o foco vai para um que ainda serve.
    requestAnimationFrame(() => { if (!focusByKey('pads-' + a, false)) focusByKey('pads-use', false) || focusByKey('pads-keep', false) || focusByKey('pads-close', false); });
  };
  const save = async (profile: Parameters<typeof assignInput>[0]['profiles'][string][Family] | null, text: string) => {
    if (!now || !await change({ family: kind, target: now, profile: profile ?? null })) return;
    sfx.accept(); setNote(text);
  };
  const done = (input?: PadInput | '') => {
    const c = editing!;
    setEditing(undefined);
    requestAnimationFrame(() => focusByKey('pads-map-' + c.id, false));
    if (input === undefined || !now || padMap(config, now, kind)[c.id] === input) return;
    const { profile, swapped } = assignInput(config, now, kind, c.id, input);
    void save(profile, swapped ? `${c.label} trocou de lugar com ${swapped}.` : input ? `${c.label} agora é ${padName(kind, input)}.` : `${c.label} ficou sem função.`);
  };
  const map = now && padMap(config, now, kind), changed = !!now && !!changedCount(config, now, kind);
  const letters = !!now && lettersOn(config, now, kind), unused = auto && (emu.kept || emu.state === 'yours');
  return <Modal className={'folder-dialog ep-dialog' + (now ? '' : ' ep-small')} initial={start.current} close={close}>
    <h2 id="folder-title">Controle no {emu.name}</h2>
    <div className="list-body ep-body">
      <section className="ep-now">
        <h3>Ligado agora</h3>
        {view.pads.length ? <ol>{view.pads.map((p, i) => <li key={p.player} data-out={auto && i >= emu.players ? '' : undefined}><b>{p.player}</b><span>{p.name}
          <small>{auto && i >= emu.players ? `Fica de fora: aqui o launcher configura ${emu.players === 1 ? 'um controle só' : `até ${emu.players} controles`}` : 'Tipo ' + familyNames[p.family]}</small></span></li>)}</ol>
          : <p>Nenhum controle ligado. Ligue um e ele aparece aqui.</p>}
        <h3>Neste emulador</h3>
        <strong className={'rs-chip ' + status.tone}>{status.title}</strong>
        <p className="ep-detail">{status.detail}</p>
        <div className="ep-actions">
          {auto && <>
            <button {...nav('pads-use')} className={canUse ? 'folder-primary' : undefined} disabled={!canUse} onClick={() => void work('use', view.pads.length ? 'Pronto. O launcher cuida do controle daqui.' : 'Combinado. O launcher configura quando você abrir um jogo com o controle ligado.')}>Usar o do launcher</button>
            <button {...nav('pads-keep')} disabled={!canKeep} onClick={() => void work('keep', 'Certo. O launcher não mexe no controle deste emulador.')}>Deixar como está</button>
            <button {...nav('pads-undo')} disabled={!canUndo} onClick={() => void work('undo', 'Desfeito. O controle voltou ao que era antes.')}>Desfazer</button></>}
          {emu.kind === 'manual' && <ConfigureEmulator id={emu.id} nk="pads-open" name={emu.name} toast={toast} />}
        </div>
      </section>
      {now && map && <section className="ep-edit">
        {emu.targets.length > 1 && <div className="ep-tabs" data-nav-line role="group" aria-label="Console">{emu.targets.map(t =>
          <button key={t} {...nav('pads-target-' + t)} aria-pressed={t === now} onClick={() => { setTarget(t); setNote(''); }}>{PAD_TARGETS[t].name}</button>)}</div>}
        <div className="ep-tabs" data-nav-line role="group" aria-label="Tipo de controle"><Glyph action="lb" />{families.map(f =>
          <button key={f} {...nav('pads-family-' + f)} aria-pressed={f === kind} onClick={() => pick(f)}>{familyNames[f]}{view.pads.some(p => p.family === f) && <small>ligado</small>}</button>)}<Glyph action="rb" /></div>
        <p className="ep-lead">Botão do {PAD_TARGETS[now].name} → botão do controle{kind === 'generic' ? '' : ' ' + familyNames[kind]}. {unused ? 'Só vale se você escolher “Usar o do launcher”.' : 'Cada tipo de controle guarda os seus.'}</p>
        <div className="ep-map">{controlsOf(now).map(c => <button key={c.id} {...nav('pads-map-' + c.id)} disabled={locked} aria-label={`${c.label}: ${padName(kind, map[c.id])}`} onClick={() => { setNote(''); setEditing(c); }}>
          <span>{c.label}</span><PadGlyph family={kind} input={map[c.id]} /></button>)}</div>
        <div className="ep-tools">
          {(letters || lettersMatter(config, now, kind)) && <button {...nav('pads-letters')} className="ep-switch" role="switch" aria-checked={letters} disabled={locked}
            onClick={() => void save(followLetters(config, now, kind, !letters), letters ? 'Voltou a valer o lugar do botão.' : 'O A do console agora é o A do controle.')}><span>Seguir a letra<small>O A do console fica no A do controle</small></span><i /></button>}
          <button {...nav('pads-reset')} disabled={locked || !changed} onClick={() => { void save(null, 'Os botões voltaram ao padrão.'); focusByKey('pads-family-' + kind, false); }}>Restaurar padrão</button>
        </div>
      </section>}
    </div>
    <footer className="ep-foot"><p role={error ? 'alert' : 'status'}>{error || note || (now ? 'As trocas valem na próxima vez que o emulador abrir. Elas só vão para a nuvem se “Guardar os dados do launcher” estiver ligado na sua conta.' : '')}</p>
      <button {...nav('pads-close')} onClick={close}>Voltar</button></footer>
    {editing && now && map && <PickInput control={editing} family={kind} console={PAD_TARGETS[now].name} value={map[editing.id]} done={done} />}
  </Modal>;
}

/** Aperte o botão no controle, ou escolha na lista (mouse, teclado ou depois de a espera acabar). */
function PickInput({ control, family, console: name, value, done }: { control: PadControl; family: Family; console: string; value: PadInput | ''; done: (input?: PadInput | '') => void }) {
  const stick = isStick(control.at);
  const [listening, setListening] = useState(() => !stick && navigator.getGamepads().some(Boolean));
  const list: readonly PadInput[] = stick ? ['lstick', 'rstick'] : choices;
  const first = 'pads-pick-' + (value || list[0]);
  const quiet = () => { setListening(false); requestAnimationFrame(() => focusByKey(first, false)); };
  return <Modal className="folder-dialog ep-pick" initial={first} close={() => done()}>
    <h2 id="folder-title">{control.label} do {name}</h2>
    {listening ? <Listen done={(hit, pad) => { const input = hit && pressedInput(hit, !!pad && tellsLetter(pad)); if (input) done(input); else quiet(); }} quiet={quiet} />
      : <p className="ep-wait">{stick ? 'Qual analógico faz esta função?' : 'Escolha o botão do controle.'}</p>}
    <div className="ep-choices" data-stick={stick ? '' : undefined} data-nav-line={stick ? '' : undefined}>{list.map(i => <button key={i} {...nav('pads-pick-' + i)} aria-pressed={i === value} aria-label={padName(family, i)} onClick={() => done(i)}><PadGlyph family={family} input={i} /></button>)}</div>
    <footer>
      {!stick && !listening && navigator.getGamepads().some(Boolean) && <button {...nav('pads-press')} onClick={() => setListening(true)}>Apertar no controle</button>}
      <button {...nav('pads-pick-none')} aria-pressed={!value} onClick={() => done('')}>Sem função</button>
      <button {...nav('pads-pick-cancel')} onClick={() => done()}>Cancelar</button></footer>
  </Modal>;
}
function Listen({ done, quiet }: { done: (hit: PadTarget | null, pad?: Gamepad) => void; quiet: () => void }) {
  const left = useNextButton(done);
  const stop = useRef(quiet);
  stop.current = quiet;
  // No teclado, qualquer tecla sai da espera e passa a escolher na lista.
  useEffect(() => { const key = (e: KeyboardEvent) => { if (frontOpen()) return; e.preventDefault(); e.stopImmediatePropagation(); stop.current(); }; window.addEventListener('keydown', key, true); return () => window.removeEventListener('keydown', key, true); }, []);
  return <div className="ep-wait" role="status"><p>Aperte agora o botão no controle</p><i className="ep-bar"><u /></i><small>Em {left} s você escolhe na lista</small></div>;
}

/** A pergunta de quem já configurou à mão, antes de o jogo abrir. O lançamento espera por ela (lib/retroPlay.ts). */
export function PadsGuard({ toast }: { toast: Toast }) {
  const [ask, setAsk] = useState<PadQuestion | null>(null);
  const focus = useRef<HTMLElement | null>(null);
  useEffect(() => onPadQuestion(q => { focus.current = document.activeElement as HTMLElement | null; setAsk(q); }), []);
  if (!ask) return null;
  const close = (finish: () => void) => { setAsk(null); const back = focus.current; requestAnimationFrame(() => { if (back?.isConnected) back.focus({ preventScroll: true }); finish(); }); };
  return <ChoosePads key={ask.id} ask={ask} later={() => close(ask.later)} answer={async a => {
    // Um erro ou uma demora aqui não segura o jogo: ele abre como estava.
    const slow = new Promise<never>((_, no) => setTimeout(() => no(new Error('O emulador demorou a responder. O jogo abre como estava.')), 5000));
    try { await Promise.race([window.api.retroPadsDo(ask.id, a), slow]); } catch (err) { toast(failed(err), 'warn'); }
    close(ask.done);
  }} />;
}
