// Preparo em volta do jogo (v1.8): HDR, uma ou duas telas, Modo Jogo e botões extras do controle.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ExtraButton, ExtraPad, ExtrasState, HdrChoice, ModeOption, PadTarget, PlayModeChange, PlayModeState, PlayOptions, ScreenAsk, ScreenChoice, ScreenItem } from '../../shared/gameplay';
import { onAction } from '../lib/input';
import { focusByKey } from '../lib/nav';
import { ipcMessage } from '../lib/retro';
import { useSettings } from '../lib/settings';
import { sfx } from '../lib/sound';
import { Modal, nav } from './Modal';
import { Toggle } from './SettingRows';
import './gameplay.css';

type Toast = (text: string, tone?: 'info' | 'ok' | 'warn') => void;
const failed = (err: unknown) => ipcMessage(err, 'Não foi possível concluir.');

/** Só aparece com o GameModeOn aberto: os dois fariam a mesma coisa. */
function ModeOnNote({ what }: { what: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => { void window.api.modeOnOpen().then(setOpen).catch(() => {}); }, []);
  return open ? <p className="play-note" role="note">O GameModeOn está aberto. Se {what} também estiver ligado nele, desligue lá em Geral → Opções de instalação, para os dois não brigarem.</p> : null;
}

// ---------- Configurações ----------
export function BeforeGameSettings({ toast }: { toast: Toast }) {
  const { autoHdr, twoScreens } = useSettings();
  const [list, setList] = useState<ScreenItem[]>([]);
  useEffect(() => { void window.api.screenList().then(setList).catch(() => {}); }, []);
  const others = list.filter(s => !s.primary), at = others.findIndex(s => s.chosen);
  return <>
    <Toggle k="autoHdr" label="Ligar o HDR ao abrir um jogo" hint="Desliga de novo quando o jogo fecha. Cada jogo pode ter a própria escolha." toast={toast} />
    {autoHdr && <ModeOnNote what="o HDR automático" />}
    <Toggle k="twoScreens" label="Escolher uma ou duas telas no Wii U e no 3DS" hint="Pergunta antes de abrir, quando há outro monitor ligado. Vale para Cemu, Azahar, Lime3DS e Citra." toast={toast} />
    {twoScreens && <ModeOnNote what="a Segunda Tela" />}
    {twoScreens && others.length > 0 && <button {...nav('set-second-screen')} className="setup-line cycle" onClick={() => void window.api.chooseSecond(others[(at + 1) % others.length].id).then(setList).catch(err => toast(failed(err), 'warn'))}>
      <div className="row-text">Monitor da segunda tela{at >= 0 && !others[at].active && <small>Está desligado agora.</small>}</div> <span>‹ {others[at]?.name ?? 'Escolher'} ›</span></button>}
  </>;
}

const hdrText: Record<HdrChoice, string> = { follow: 'Seguir a opção geral', on: 'Sempre', off: 'Nunca' };
const screenText = { ask: 'Perguntar ao abrir', one: 'Uma tela', two: 'Duas telas' };
const following = <T extends string>(list: readonly T[], now: T) => list[(list.indexOf(now) + 1) % list.length];
/** Escolhas que valem só para este jogo, neste PC. */
export function PlayOptionsPanel({ id }: { id: string }) {
  const [now, setNow] = useState<PlayOptions>();
  const [error, setError] = useState('');
  useEffect(() => { let on = true; void window.api.gameplayOptions(id).then(o => { if (on) setNow(o); }).catch(() => {}); return () => { on = false; }; }, [id]);
  if (!now) return null;
  const set = (key: 'hdr' | 'screens', value: string) => window.api.setGameplay(id, key, value).then(o => { setNow(o); setError(''); }).catch(err => setError(failed(err)));
  return <section className="panel glass play-options">
    <h2>Tela neste jogo</h2>
    <div className="rg-options">
      <button {...nav('play-hdr')} onClick={() => void set('hdr', following(['follow', 'on', 'off'] as const, now.hdr))}>
        <span>HDR</span><strong>{hdrText[now.hdr]}{now.hdr === 'follow' ? now.autoHdr ? ' (ligado)' : ' (desligado)' : ''} ›</strong></button>
      {now.screens && <button {...nav('play-screens')} onClick={() => void set('screens', following(['ask', 'one', 'two'] as const, now.screens!.choice))}>
        <span>{now.screens.kind === 'wiiu' ? 'Tela do GamePad' : 'Telas do 3DS'}</span><strong>{screenText[now.screens.choice]} ›</strong></button>}
      {now.screens && !now.screens.enabled && <p>A escolha de telas está desligada em Configurações → Controles e jogo.</p>}
    </div>
    {error && <p role="alert">{error}</p>}
  </section>;
}

// ---------- Uma ou duas telas ----------
const TV = 'M3 5h18v11H3zM8 20h8';
const drawings: Record<string, string> = {
  'wiiu-one': 'M7 9h10a4 4 0 0 1 3.900 4.900l-.5 2.200a1.900 1.900 0 0 1-3.300.8L15.500 15h-7l-1.600 1.900a1.900 1.900 0 0 1-3.300-.8l-.5-2.200A4 4 0 0 1 7 9ZM8 11v3M6.500 12.500h3M16 12.500h.01',
  'wiiu-two': 'M2.500 7.500h19v9h-19zM7 9.500h10v5H7zM4.700 12h.01M19.300 12h.01',
  '3ds-one': 'M3 4h18v14H3zM7 6.500h10v4.500H7zM8.500 12.500h7V16h-7z',
  '3ds-two': 'M4 3h16v7H4zM6 12h12v8H6zM9 14h6v4H9z',
};
const texts = {
  wiiu: { title: 'Como quer jogar no Wii U?', one: ['Pro Controller', 'Só a TV'], two: ['GamePad', 'A tela do GamePad vai para outro monitor'] },
  '3ds': { title: 'Como quer ver as telas do 3DS?', one: ['Uma tela', 'As duas telas do 3DS juntas na TV'], two: ['Duas telas', 'A de cima na TV, a de baixo em outro monitor'] },
} as const;

/** Aparece antes de o emulador abrir. A resposta volta para o processo principal, que estava esperando por ela. */
export function ScreensGuard({ toast }: { toast: Toast }) {
  const [ask, setAsk] = useState<ScreenAsk | null>(null);
  const focus = useRef<HTMLElement | null>(null);
  useEffect(() => window.api.onGameplayNotice(text => toast(text, 'warn')), [toast]);
  useEffect(() => window.api.onScreenAsk(a => { focus.current ??= document.activeElement as HTMLElement | null; setAsk(a); }), []);
  const close = () => { setAsk(null); const back = focus.current; focus.current = null; requestAnimationFrame(() => back?.isConnected && back.focus({ preventScroll: true })); };
  return ask && <ScreensModal key={ask.token} ask={ask} close={close} />;
}
function ScreensModal({ ask, close }: { ask: ScreenAsk; close: () => void }) {
  const [screens, setScreens] = useState(ask.screens);
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState(ask.notice);
  const others = screens.filter(s => !s.primary), at = others.findIndex(s => s.chosen), second = others[at], text = texts[ask.kind];
  useEffect(() => { const timer = setInterval(() => void window.api.screenList().then(setScreens).catch(() => {}), 2000); return () => clearInterval(timer); }, []);
  const answer = async (choice: ScreenChoice | null) => {
    try { await window.api.answerScreens(ask.token, choice && { choice, remember }); if (choice) sfx.accept(); close(); }
    catch (err) { sfx.error(); setError(failed(err)); }
  };
  const flip = () => { sfx.move(); setRemember(r => !r); };
  // Y marca "lembrar" sem sair dos cartões. Registrado depois do diálogo, para vir antes dele.
  useEffect(() => onAction(a => { if (a !== 'y') return false; flip(); return true; }), []);
  const card = (choice: ScreenChoice) => <button {...nav('screens-' + choice)} className="screens-card" disabled={choice === 'two' && !second?.active} onClick={() => void answer(choice)}>
    <span className="screens-art"><svg viewBox="0 0 24 24" aria-hidden="true"><path d={TV} /></svg><svg viewBox="0 0 24 24" aria-hidden="true"><path d={drawings[ask.kind + '-' + choice]} /></svg></span>
    <strong>{text[choice][0]}</strong><small>{text[choice][1]}</small>{choice === 'two' && <em>{second ? second.active ? second.name : second.name + ' está desligado' : 'Nenhum outro monitor'}</em>}</button>;
  return <Modal initial={ask.notice ? 'screens-one' : 'screens-two'} close={() => void answer(null)}>
    <h2 id="folder-title">{text.title}</h2>
    <p>{ask.game}</p>
    <div className="screens-cards">{card('one')}{card('two')}</div>
    <div className="screens-rows">
      <button {...nav('screens-remember')} className="setup-line" role="switch" aria-checked={remember} onClick={flip}>Lembrar para este jogo (Y) <i /></button>
      {others.length > 1 && <button {...nav('screens-second')} className="setup-line cycle" onClick={() => void window.api.chooseSecond(others[(at + 1) % others.length].id).then(setScreens).catch(err => setError(failed(err)))}>
        Segunda tela <span>‹ {second?.name} ›</span></button>}
    </div>
    {error && <p role="alert">{error}</p>}
    <footer><button {...nav('screens-cancel')} onClick={() => void answer(null)}>Cancelar</button></footer>
  </Modal>;
}

// ---------- Modo Jogo ----------
function useMode(brief: boolean) {
  const [state, setState] = useState<PlayModeState>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => void window.api.playMode(brief).then(setState).catch(err => setError(failed(err))), [brief]);
  useEffect(load, [load]);
  const run = async (work: () => Promise<PlayModeState>, reload = false) => {
    if (busy) return;
    setBusy(true); setError('');
    try { setState(await work()); sfx.accept(); if (reload) load(); } catch (err) { sfx.error(); setError(failed(err)); } finally { setBusy(false); }
  };
  return { state, busy, error, toggle: () => run(() => window.api.togglePlayMode(), !brief), change: (c: PlayModeChange) => run(() => window.api.changePlayMode(c)) };
}
/** Botão do acesso rápido. */
export function PlayModeButton({ scope }: { scope: string }) {
  const { state, busy, error, toggle } = useMode(true);
  if (!state || window.api.safeMode) return null;
  const text = busy ? state.on ? 'Desligando…' : 'Ligando…' : state.on ? 'Ligado' : state.empty ? 'Escolha o que ele faz em Configurações → Modo Jogo' : 'Desligado';
  return <div className="play-quick">
    <button {...nav(scope + '-playmode')} className="play-toggle" aria-pressed={state.on} aria-busy={busy} onClick={() => void toggle()}><span>Modo Jogo<small>{text}</small></span><i /></button>
    {[...state.notes, ...error ? [error] : []].map(n => <p key={n} className="quick-error" role="alert">{n}</p>)}
  </div>;
}

function Options({ title, note, prefix, list, pick, none }: { title: string; note: string; prefix: string; list: ModeOption[]; pick: (o: ModeOption | null) => void; none?: string }) {
  return <section className="set-group" aria-label={title}>
    <h3>{title}</h3><p className="setting-note">{note}</p>
    {none && <button {...nav(`mode-${prefix}-none`)} className="setup-line" role="radio" aria-checked={!list.some(o => o.chosen)} onClick={() => pick(null)}>{none} <span>{list.some(o => o.chosen) ? '' : '✓'}</span></button>}
    {list.map((o, i) => <button key={o.id} {...nav(`mode-${prefix}-${i}`)} className="setup-line" role={none ? 'radio' : 'switch'} aria-checked={o.chosen} onClick={() => pick(o)}>
      <div className="row-text">{o.name}{!o.active && prefix !== 'plan' && !(prefix === 'audio' && !o.chosen) && <small>{prefix === 'program' ? 'Fechado agora' : prefix === 'screen' ? 'Apagada agora' : 'Não está em uso'}</small>}</div> {none ? <span>{o.chosen ? '✓' : ''}</span> : <i />}</button>)}
    {!list.length && !none && <p className="setting-note">Nada para mostrar agora.</p>}
  </section>;
}
export function PlayModeSettings({ toast }: { toast: Toast }) {
  const { state, busy, error, toggle, change } = useMode(false);
  if (window.api.safeMode) return <p className="setting-note">O Modo Jogo fica desligado no modo seguro.</p>;
  if (!state) return <p className="setting-note">{error || 'Consultando…'}</p>;
  return <>
    <section className="set-group">
      <p className="setting-note">Um botão que prepara o PC para jogar. Ao desligar, ele desfaz só o que mudou e reabre os programas que fechou. O mesmo botão fica no acesso rápido, em Início.</p>
      <button {...nav('mode-toggle')} className="setup-line" role="switch" aria-checked={state.on} aria-busy={busy} disabled={state.empty && !state.on} onClick={() => void toggle()}>
        <div className="row-text">Modo Jogo<small>{busy ? 'Um instante…' : state.on ? 'Ligado agora' : state.empty ? 'Escolha abaixo pelo menos uma coisa' : 'Desligado'}</small></div> <i /></button>
      {[...state.notes, ...error ? [error] : []].map(n => <p key={n} className="play-note" role="alert">{n}</p>)}
      {state.on && <p className="setting-note">O que você mudar agora vale na próxima vez que ligar.</p>}
      <ModeOnNote what="o modo de jogo" />
      <Toggle k="playModeStart" label="Ligar junto com o launcher" toast={toast} />
      <Toggle k="playModeExit" label="Desligar ao sair do launcher" toast={toast} />
    </section>
    <Options title="Telas" note="Ficam acesas só as que você marcar. Sem nenhuma marcada, as telas não mudam." prefix="screen" list={state.screens} pick={o => void change({ kind: 'screen', id: o!.id })} />
    <section className="set-group" aria-label="HDR"><h3>HDR</h3>
      <button {...nav('mode-hdr')} className="setup-line" role="switch" aria-checked={state.hdr} onClick={() => void change({ kind: 'hdr', on: !state.hdr })}>Ligar o HDR nas telas acesas <i /></button></section>
    <Options title="Saída de som" note="Para onde o som vai enquanto o modo estiver ligado." prefix="audio" none="Não mudar" list={state.audio} pick={o => void change({ kind: 'audio', id: o?.id ?? null })} />
    <Options title="Energia" note="Plano do Windows usado durante o modo." prefix="plan" none="Não mudar" list={state.plans} pick={o => void change({ kind: 'plan', id: o?.id ?? null })} />
    <Options title="Programas para fechar" note="Primeiro é feito um pedido normal, como no X da janela. Se não fecharem em 4 segundos, são encerrados: salve o que estiver fazendo neles." prefix="program" list={state.programs} pick={o => void change({ kind: 'program', id: o!.id })} />
  </>;
}

// ---------- Botões extras ----------
const targetText: Record<PadTarget, string> = { '': 'Sem função', '?': 'Feito no programa do controle', A: 'A', B: 'B', X: 'X', Y: 'Y', LB: 'LB', RB: 'RB', LT: 'LT', RT: 'RT', L3: 'Apertar o analógico esquerdo', R3: 'Apertar o analógico direito',
  Back: 'Selecionar', Start: 'Iniciar', Up: 'Direcional para cima', Down: 'Direcional para baixo', Left: 'Direcional para a esquerda', Right: 'Direcional para a direita' };
const byIndex: PadTarget[] = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'L3', 'R3', 'Up', 'Down', 'Left', 'Right'];
const place = (pad: ExtraPad, b: ExtraButton) => `${b.back ? 'De trás' : 'Pequeno de cima'}, ${pad.buttons.indexOf(b) % 2 ? 'direita' : 'esquerda'} (${b.id})`;

export function ExtraButtonsPanel({ game }: { game: string | null }) {
  const { extraButtons } = useSettings();
  const [state, setState] = useState<ExtrasState>();
  const [editing, setEditing] = useState<{ pad: ExtraPad; button: ExtraButton }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  const load = useCallback(async () => { setBusy(true); try { const s = await window.api.extraButtons(game); if (alive.current) { setState(s); setError(''); } } catch (err) { if (alive.current) setError(failed(err)); } finally { if (alive.current) setBusy(false); } }, [game]);
  useEffect(() => { alive.current = true; void load(); return () => { alive.current = false; }; }, [load, extraButtons]);
  const done = () => { const key = editing && `extra-${editing.pad.id}-${editing.button.id}`; setEditing(undefined); if (key) requestAnimationFrame(() => focusByKey(key, false)); };
  async function choose(target: PadTarget | null) {
    if (!editing) return;
    try { setState(await window.api.setExtraButton(editing.pad.id, game, editing.button.id, target)); setError(''); sfx.accept(); } catch (err) { sfx.error(); setError(failed(err)); }
    done();
  }
  async function prepare(pad: string) { setBusy(true); try { setError(await window.api.prepareExtraPad(pad)); } catch (err) { setError(failed(err)); } finally { setBusy(false); } }
  return <section className="panel glass extra-buttons">
    <h2>{game ? 'Botões extras neste jogo' : 'Botões extras do controle'}</h2>
    <p>{game ? 'O que for escolhido aqui vale só neste jogo, no lugar da escolha geral.' : 'Escolha o botão de trás ou o pequeno de cima e aperte o botão que ele deve imitar. Vale nos jogos do Retrô e só enquanto um deles está aberto: ao fechar, o controle volta ao que era.'}</p>
    {!extraButtons && <p className="play-note">Os botões extras estão desligados em Controles → Botões extras.</p>}
    {state?.pads.map(pad => <div key={pad.id} className="rg-options">
      <h3>{pad.name}{pad.battery !== null && <small> · {pad.battery}%{pad.charging ? ', carregando' : ''}</small>}</h3>
      {!pad.readable && <p>O controle só informou a bateria. Ligue pelo receptor ou pelo cabo, no modo X/PC.</p>}
      {pad.locked && <><p>O controle está no perfil de fábrica, que não aceita mudanças.</p><button {...nav('extra-prepare-' + pad.id)} disabled={busy} onClick={() => void prepare(pad.id)}>Preparar um perfil</button></>}
      {pad.readable && !pad.locked && pad.buttons.map(b => <button key={b.id} {...nav(`extra-${pad.id}-${b.id}`)} onClick={() => setEditing({ pad, button: b })}>
        <span>{place(pad, b)}</span><strong>{targetText[b.target]}{b.from === 'pad' ? ' · do controle' : game && b.from === 'all' ? ' · escolha geral' : ''} ›</strong></button>)}
    </div>)}
    {state && !state.pads.length && <p>Nenhum controle com suporte respondeu. Funciona com GameSir G7 Pro e 8BitDo Ultimate 2. O 8BitDo Ultimate de primeira geração não aceita.</p>}
    <button {...nav('extra-refresh')} disabled={busy} onClick={() => void load()}>{busy ? 'Procurando…' : 'Procurar de novo'}</button>
    {error && <p role="alert">{error}</p>}
    {editing && <ExtraModal name={place(editing.pad, editing.button)} from={editing.button.from} close={done} choose={choose} game={!!game} />}
  </section>;
}
function ExtraModal({ name, from, close, choose, game }: { name: string; from: ExtraButton['from']; close: () => void; choose: (t: PadTarget | null) => Promise<void>; game: boolean }) {
  const [listening, setListening] = useState(false);
  const own = from === (game ? 'game' : 'all');
  return <Modal initial="extra-press" close={() => { if (!listening) close(); }}>
    <h2 id="folder-title">{name}</h2>
    {listening ? <Listen done={t => { setListening(false); if (t) void choose(t); else requestAnimationFrame(() => focusByKey('extra-press', false)); }} /> : <>
      <p>O que este botão deve fazer?</p>
      <div className="rg-options">
        <button {...nav('extra-press')} onClick={() => setListening(true)}>Imitar outro botão</button>
        <button {...nav('extra-none')} onClick={() => void choose('')}>Sem função</button>
        <button {...nav('extra-reset')} disabled={!own} onClick={() => void choose(null)}>{game ? 'Seguir a escolha geral' : 'Voltar ao que está no controle'}</button>
      </div>
      <footer><button {...nav('extra-cancel')} onClick={close}>Cancelar</button></footer></>}
  </Modal>;
}
/** Espera soltar tudo e pega o próximo botão. Nenhum aperto chega à navegação enquanto isso, nem o B. */
function Listen({ done }: { done: (t: PadTarget | null) => void }) {
  const [left, setLeft] = useState(8);
  const finish = useRef(done);
  finish.current = done;
  useEffect(() => {
    let ready = false, hit: PadTarget | null = null, frame = 0;
    const start = performance.now(), off = onAction(() => true);
    const read = () => {
      const held = [...navigator.getGamepads()].flatMap(p => p ? p.buttons.flatMap((b, i) => i < byIndex.length && (b.pressed || b.value > .5) ? [i] : []) : []);
      if (!ready) ready = !held.length;
      else if (hit === null && held.length) hit = byIndex[held[0]];
      else if (hit !== null && !held.length) { finish.current(hit); return; }
      const wait = 8 - (performance.now() - start) / 1000;
      setLeft(Math.max(0, Math.ceil(wait)));
      if (wait <= 0 && hit === null) { finish.current(null); return; }
      frame = requestAnimationFrame(read);
    };
    frame = requestAnimationFrame(read);
    return () => { cancelAnimationFrame(frame); off(); };
  }, []);
  return <p className="extra-listen" role="status">Aperte no controle o botão que ele deve imitar… <b>{left}</b></p>;
}
