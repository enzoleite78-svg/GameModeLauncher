// Preparo em volta do jogo (v1.8): HDR, uma ou duas telas e botões extras do controle.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ExtraButton, ExtraPad, ExtrasState, HdrChoice, ModeOption, PadTarget, PlayModeChange, PlayModeState, PlayOptions, ScreenAsk } from '../../shared/gameplay';
import { focusByKey } from '../lib/nav';
import { ipcMessage } from '../lib/retro';
import { useSettings } from '../lib/settings';
import { sfx } from '../lib/sound';
import { ChooseScreens } from './ConsoleScreens';
import { Modal, nav } from './Modal';
import { targetText, useNextButton } from './padCapture';
import { Toggle } from './SettingRows';
import './gameplay.css';

type Toast = (text: string, tone?: 'info' | 'ok' | 'warn') => void;
const failed = (err: unknown) => ipcMessage(err, 'Não foi possível concluir.');

/** Só aparece com o GameModeOn aberto: os dois fariam a mesma coisa. */
export function ModeOnNote({ what }: { what: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => { void window.api.modeOnOpen().then(setOpen).catch(() => {}); }, []);
  return open ? <p className="play-note" role="note">O GameModeOn está aberto. Se {what} também estiver ligado nele, desligue lá em Geral → Opções de instalação, para os dois não brigarem.</p> : null;
}

// ---------- Configurações ----------
export function BeforeGameSettings({ toast }: { toast: Toast }) {
  const { autoHdr } = useSettings();
  return <>
    <Toggle k="autoHdr" label="Ligar o HDR ao abrir um jogo" hint="Desliga de novo quando o jogo fecha. Cada jogo pode ter a própria escolha." toast={toast} />
    {autoHdr && <ModeOnNote what="o HDR automático" />}
  </>;
}

// ---------- Página do jogo ----------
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
        <span>{{ wiiu: 'Tela do GamePad', '3ds': 'Telas do 3DS', ds: 'Telas do DS' }[now.screens.kind]}</span><strong>{screenText[now.screens.choice]} ›</strong></button>}
      {now.screens && !now.screens.enabled && <p>A escolha de telas está desligada em Configurações → Segunda tela.</p>}
    </div>
    {error && <p role="alert">{error}</p>}
  </section>;
}

// ---------- Uma ou duas telas ----------
/** Aparece antes de o emulador abrir. A resposta volta para o processo principal, que estava esperando por ela. */
export function ScreensGuard({ toast }: { toast: Toast }) {
  const [ask, setAsk] = useState<ScreenAsk | null>(null);
  const focus = useRef<HTMLElement | null>(null);
  useEffect(() => window.api.onGameplayNotice(text => toast(text, 'warn')), [toast]);
  useEffect(() => window.api.onScreenAsk(a => { focus.current ??= document.activeElement as HTMLElement | null; setAsk(a); }), []);
  const close = () => { setAsk(null); const back = focus.current; focus.current = null; requestAnimationFrame(() => back?.isConnected && back.focus({ preventScroll: true })); };
  return ask && <ChooseScreens key={ask.token} ask={ask} close={close} />;
}
// ---------- Botões extras ----------
const place = (pad: ExtraPad, b: ExtraButton) => `${b.back ? 'De trás' : 'Pequeno de cima'}, ${pad.buttons.indexOf(b) % 2 ? 'direita' : 'esquerda'} (${b.id})`;

export function ExtraButtonsPanel() {
  const { extraButtons } = useSettings();
  const [state, setState] = useState<ExtrasState>();
  const [editing, setEditing] = useState<{ pad: ExtraPad; button: ExtraButton }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  const load = useCallback(async () => { setBusy(true); try { const s = await window.api.extraButtons(); if (alive.current) { setState(s); setError(''); } } catch (err) { if (alive.current) setError(failed(err)); } finally { if (alive.current) setBusy(false); } }, []);
  useEffect(() => { alive.current = true; void load(); return () => { alive.current = false; }; }, [load, extraButtons]);
  const done = () => { const key = editing && `extra-${editing.pad.id}-${editing.button.id}`; setEditing(undefined); if (key) requestAnimationFrame(() => focusByKey(key, false)); };
  async function choose(target: PadTarget | null) {
    if (!editing) return;
    try { setState(await window.api.setExtraButton(editing.pad.id, editing.button.id, target)); setError(''); sfx.accept(); } catch (err) { sfx.error(); setError(failed(err)); }
    done();
  }
  async function prepare(pad: string) { setBusy(true); try { setError(await window.api.prepareExtraPad(pad)); } catch (err) { setError(failed(err)); } finally { setBusy(false); } }
  return <section className="panel glass extra-buttons">
    <h2>Botões extras do controle</h2>
    <p>Escolha o botão de trás ou o pequeno de cima e aperte o botão que ele deve imitar. Vale igual em todos os consoles do Retrô, e também dá para mudar no Menu HOME, durante o jogo. Ao fechar o jogo, o controle volta ao que era.</p>
    {!extraButtons && <p className="play-note">Os botões extras estão desligados em Controles → Botões extras.</p>}
    {state?.pads.map(pad => <div key={pad.id} className="rg-options">
      <h3>{pad.name}{pad.battery !== null && <small> · {pad.battery}%{pad.charging ? ', carregando' : ''}</small>}</h3>
      {!pad.readable && <p>O controle só informou a bateria. Ligue pelo receptor ou pelo cabo, no modo X/PC.</p>}
      {pad.locked && <><p>O controle está no perfil de fábrica, que não aceita mudanças.</p><button {...nav('extra-prepare-' + pad.id)} disabled={busy} onClick={() => void prepare(pad.id)}>Preparar um perfil</button></>}
      {pad.readable && !pad.locked && pad.buttons.map(b => <button key={b.id} {...nav(`extra-${pad.id}-${b.id}`)} onClick={() => setEditing({ pad, button: b })}>
        <span>{place(pad, b)}</span><strong>{targetText[b.target]}{b.own ? '' : ' · do controle'} ›</strong></button>)}
    </div>)}
    {state && !state.pads.length && <p>Nenhum controle com suporte respondeu. Funciona com GameSir G7 Pro e 8BitDo Ultimate 2. O 8BitDo Ultimate de primeira geração não aceita.</p>}
    <button {...nav('extra-refresh')} disabled={busy} onClick={() => void load()}>{busy ? 'Procurando…' : 'Procurar de novo'}</button>
    {error && <p role="alert">{error}</p>}
    {editing && <ExtraModal name={place(editing.pad, editing.button)} own={editing.button.own} close={done} choose={choose} />}
  </section>;
}
function ExtraModal({ name, own, close, choose }: { name: string; own: boolean; close: () => void; choose: (t: PadTarget | null) => Promise<void> }) {
  const [listening, setListening] = useState(false);
  return <Modal initial="extra-press" close={() => { if (!listening) close(); }}>
    <h2 id="folder-title">{name}</h2>
    {listening ? <Listen done={t => { setListening(false); if (t) void choose(t); else requestAnimationFrame(() => focusByKey('extra-press', false)); }} /> : <>
      <p>O que este botão deve fazer?</p>
      <div className="rg-options">
        <button {...nav('extra-press')} onClick={() => setListening(true)}>Imitar outro botão</button>
        <button {...nav('extra-none')} onClick={() => void choose('')}>Sem função</button>
        <button {...nav('extra-reset')} disabled={!own} onClick={() => void choose(null)}>Voltar ao que está no controle</button>
      </div>
      <footer><button {...nav('extra-cancel')} onClick={close}>Cancelar</button></footer></>}
  </Modal>;
}
function Listen({ done }: { done: (t: PadTarget | null) => void }) {
  const left = useNextButton(done);
  return <p className="extra-listen" role="status">Aperte no controle o botão que ele deve imitar… <b>{left}</b></p>;
}
