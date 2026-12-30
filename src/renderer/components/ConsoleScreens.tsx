// "Como você quer jogar?" do Wii U, do 3DS e do DS, igual ao GameModeOn, e o Menu HOME de todos os jogos do Retrô (v1.8).
// O visual de cada console está em lib/pauseSkins.ts.
// Tudo é medido num palco de 1920 × 1080 (`--u`); as faixas e o fundo ocupam a tela inteira em qualquer formato.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import type { ExtraPad, ExtrasState, PadTarget, ScreenAsk, ScreenItem, ScreenReply } from '../../shared/gameplay';
import { pauseSkin, type PauseCommand, type PauseInfo, type PauseReply, type PauseSkin } from '../../shared/pause';
import { consoleArt, extraSpots } from '../lib/consoleArt';
import { skinArt, skinOf } from '../lib/pauseSkins';
import { onAction, startWithPad, type Action } from '../lib/input';
import { focusByKey } from '../lib/nav';
import { ipcMessage } from '../lib/retro';
import { sfx } from '../lib/sound';
import { Modal, nav } from './Modal';
import { showSecondScreen } from './SecondScreen';
import type { PadQuestion } from '../lib/retroPlay';
import { glyphText, useDevice } from './ui';
import { targetText, useNextButton } from './padCapture';
import './consoleScreens.css';

const failed = (err: unknown) => ipcMessage(err, 'Não foi possível concluir.');
const Art = ({ svg, className = 'cs-art' }: { svg: string; className?: string }) => <span className={className} dangerouslySetInnerHTML={{ __html: svg }} />;
/** O botão do controle desenhado: bolinha escura com a letra branca. */
const Key = ({ label, off }: { label: string; off?: boolean }) => <b className="cs-key" data-wide={label.length > 1 ? '' : undefined} data-off={off ? '' : undefined}>{label}</b>;

const paint = (kind: PauseSkin) => ({ '--tone': skinOf(kind).strong, '--tone-light': skinOf(kind).light, ...skinOf(kind).vars }) as CSSProperties;

interface Command { action?: Action; symbol?: string; text: string; run: () => void }
function Stage({ kind, background, title, sub, corner, commands, children, named }: {
  kind: PauseSkin; /** Mostra o nome do console. */ named?: boolean; background: string; title: string; sub: ReactNode; corner?: ReactNode; commands: Command[]; children: ReactNode;
}) {
  useDevice();
  const [broken, setBroken] = useState(false);
  const skin = skinOf(kind);
  return <div className="cs-stage" data-kind={kind} data-dark={skin.dark ? '' : undefined} data-logo={named ? skin.place : 'none'} style={paint(kind)}>
    {background && !broken ? <img className="cs-wall" src={background} alt="" onError={() => setBroken(true)} /> : <Art className="cs-wall" svg={skinArt(kind, 'wall')} />}
    {(['top', 'bottom'] as const).map(edge => skin[edge] && <Art key={edge} className={'cs-frame ' + edge} svg={skinArt(kind, edge)} />)}
    <header className="cs-top">{named && skin.logo && <Art className="cs-logo" svg={skinArt(kind, 'logo')} />}<div><h2 id="folder-title">{title}</h2><p role="status">{sub}</p></div>{corner}</header>
    <div className="cs-body">{children}</div>
    <footer className="cs-bottom">{commands.map(c => <button key={c.text} tabIndex={-1} onMouseDown={e => e.preventDefault()} onClick={c.run}><Key label={c.symbol ?? glyphText(c.action!)} />{c.text}</button>)}</footer>
  </div>;
}
function Card({ id, art, name, sub, disabled, chosen, run }: { id: string; art: string; name: string; sub: string; disabled?: boolean; chosen?: boolean; run: () => void }) {
  return <button {...nav(id)} className="cs-card" disabled={disabled} data-chosen={chosen ? '' : undefined} onClick={run}><Art svg={art} /><strong>{name}</strong><small>{sub}</small></button>;
}
/** Vai para o cartão ao lado, no comando do rodapé (mouse). */
function next(selector: string) {
  const list = [...document.querySelectorAll<HTMLElement>(selector)].filter(b => !(b as HTMLButtonElement).disabled);
  list[(list.indexOf(document.activeElement as HTMLElement) + 1) % list.length]?.focus();
}

// ---------- Como você quer jogar? ----------
export function ChooseScreens({ ask, close }: { ask: ScreenAsk; close: () => void }) {
  const [screens, setScreens] = useState<ScreenItem[]>(ask.screens);
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState(ask.notice);
  const [chosen, setChosen] = useState<ScreenReply['choice']>();
  const [missing, setMissing] = useState(false);
  const busy = useRef(false);
  const others = screens.filter(s => !s.primary), at = others.findIndex(s => s.chosen), second = others[at], wiiu = ask.kind === 'wiiu';
  useEffect(() => { const timer = setInterval(() => void window.api.screenList().then(setScreens).catch(() => {}), 2000); return () => clearInterval(timer); }, []);
  const answer = async (choice: ScreenReply['choice']) => {
    if (busy.current) return;
    busy.current = true;
    if (choice !== 'same') { sfx.accept(); setChosen(choice); await new Promise(r => setTimeout(r, 380)); }
    try { await window.api.answerScreens(ask.token, { choice, remember }); close(); }
    catch (err) { sfx.error(); setChosen(undefined); setError(failed(err)); } finally { busy.current = false; }
  };
  const flip = () => { sfx.move(); setRemember(r => !r); };
  // Falta escolher a tela: avisa e leva às Configurações, sem abrir o jogo.
  const two = () => { if (second) void answer('two'); else { sfx.error(); setMissing(true); } };
  const setup = () => { void window.api.answerScreens(ask.token, null).catch(() => {}); close(); showSecondScreen(); };
  const cancel = () => { if (missing) { setMissing(false); requestAnimationFrame(() => focusByKey('screens-two', false)); } else void answer('same'); };
  useEffect(() => { if (missing) focusByKey('screens-setup', false); }, [missing]);
  const change = () => { if (second && others.length > 1) void window.api.chooseSecond(others[(at + 1) % others.length].id).then(s => setScreens(s.screens)).catch(err => setError(failed(err))); };
  const keys = useRef({ flip, change });
  keys.current = missing ? { flip: () => {}, change: () => {} } : { flip, change };
  // Registrado depois do diálogo, para vir antes dele. A tela tem só dois cartões: os outros botões têm função própria.
  useEffect(() => onAction(a => { if (a === 'y') keys.current.flip(); else if (a === 'x') keys.current.change(); else return false; return true; }), []);
  const ready = !second || second.active || ask.light, where = second ? second.name + (second.active ? '' : ask.light ? ' (acende ao jogar)' : ' está apagada') : 'falta configurar';
  const skin: PauseSkin = ask.kind === 'ds' ? 'universal' : ask.kind;
  if (missing) return <Modal className="cs-dialog" initial="screens-setup" close={cancel}>
    <Stage kind={skin} background={ask.background} title="Como você quer jogar?" sub={ask.game} commands={[{ action: 'accept', text: 'Escolher', run: () => (document.activeElement as HTMLElement | null)?.click() }, { action: 'back', text: 'Voltar', run: cancel }]}>
      <section className="cs-note" role="alert"><h2>Falta configurar a segunda tela</h2>
        <p>Escolha qual monitor vai mostrar {wiiu ? 'o GamePad' : 'a tela de baixo'}. Depois é só abrir o jogo de novo.</p>
        <div className="cs-note-actions"><button {...nav('screens-setup')} onClick={setup}>Configurar agora</button><button {...nav('screens-only-one')} onClick={() => void answer('one')}>Jogar com uma tela</button></div></section>
    </Stage>
  </Modal>;
  return <Modal className="cs-dialog" initial={ask.notice ? 'screens-one' : 'screens-two'} close={cancel}>
    <Stage kind={skin} background={ask.background} title="Como você quer jogar?" sub={error || ask.game} commands={[
      { symbol: '◀ ▶', text: 'Mudar', run: () => next('.cs-dialog .cs-card') },
      { action: 'accept', text: 'Escolher', run: () => (document.activeElement as HTMLElement | null)?.click() },
      { action: 'y', text: 'Lembrar', run: flip },
      ...second && others.length > 1 ? [{ action: 'x' as const, text: 'Trocar monitor', run: change }] : [],
      { action: 'back', text: 'Continuar como está', run: () => void answer('same') }]}>
      <div className="cs-cards">
        <Card id="screens-one" art={wiiu ? consoleArt.procontroller() : consoleArt.tv()} name={wiiu ? 'Pro Controller' : 'Só na TV'} sub={wiiu ? 'Só a TV' : 'As duas telas juntas'} chosen={chosen === 'one'} run={() => void answer('one')} />
        <Card id="screens-two" art={wiiu ? consoleArt.gamepad() : consoleArt.handheld()} name={wiiu ? 'GamePad' : 'Segunda tela'} chosen={chosen === 'two'} disabled={!ready}
          sub={second && ready ? wiiu ? 'TV + segunda tela: ' + where : 'Cima na TV, baixo: ' + where : where[0].toUpperCase() + where.slice(1)} run={two} />
      </div>
      <button className="cs-pill" tabIndex={-1} data-nav-key="screens-remember" role="switch" aria-checked={remember} onMouseDown={e => e.preventDefault()} onClick={flip}>
        <Key label={glyphText('y')} /><i aria-hidden="true">{remember ? '☑' : '☐'}</i>Sempre assim neste jogo, sem perguntar</button>
    </Stage>
  </Modal>;
}

// ---------- Quem cuida do controle? ----------
/** No molde da escolha de telas: a pessoa já tinha configurado o controle neste emulador. B abre o jogo como está e pergunta outra hora. */
export function ChoosePads({ ask, answer, later }: { ask: PadQuestion; answer: (a: 'use' | 'keep') => Promise<void>; later: () => void }) {
  const [chosen, setChosen] = useState<'use' | 'keep'>();
  const busy = useRef(false);
  const choose = async (a: 'use' | 'keep') => {
    if (busy.current) return;
    busy.current = true;
    sfx.accept(); setChosen(a);
    await new Promise(r => setTimeout(r, 380));
    await answer(a);
  };
  const cancel = () => { if (!busy.current) { busy.current = true; later(); } };
  const kind = pauseSkin(ask.system);
  return <Modal className="cs-dialog cs-pads" initial="pads-ask-use" close={cancel}>
    <Stage kind={kind} background="" title="Quem cuida do controle?" sub={`O ${ask.emulator} já tem um controle configurado. Quer que o launcher cuide disso?`} commands={[
      { symbol: '◀ ▶', text: 'Mudar', run: () => next('.cs-dialog .cs-card') },
      { action: 'accept', text: 'Escolher', run: () => (document.activeElement as HTMLElement | null)?.click() },
      { action: 'back', text: 'Abrir assim e perguntar depois', run: cancel }]}>
      <div className="cs-cards">
        <Card id="pads-ask-use" art={consoleArt.procontroller()} name="Usar o do launcher" sub={'Pronto para: ' + ask.pads[0].name} chosen={chosen === 'use'} run={() => void choose('use')} />
        <Card id="pads-ask-keep" art={skinArt(kind, 'resume')} name="Deixar como está" sub="Fica como você configurou" chosen={chosen === 'keep'} run={() => void choose('keep')} />
      </div>
      <p className="cs-pill">O que você fez fica guardado. Para mudar depois: Configurações → Controles → Emuladores</p>
    </Stage>
  </Modal>;
}

// ---------- Menu HOME ----------
export type HomeGame = PauseInfo & { home: NonNullable<PauseInfo['home']> };
export function HomeMenu({ game, prompt, message, command, keys }: {
  game: HomeGame; prompt?: PauseReply['prompt']; message: string; command: (a: PauseCommand) => Promise<unknown>;
  /** Enquanto os botões extras estão abertos, o controle é deles. */
  keys: RefObject<((a: Action) => void) | null>;
}) {
  const { kind, background, paused } = game.home;
  const [state, setState] = useState<ExtrasState>();
  const [error, setError] = useState('');
  const [extras, setExtras] = useState(false);
  const load = useCallback(() => window.api.extraButtons().then(s => { setState(s); setError(''); }).catch(err => setError(failed(err))), []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (extras) return; const timer = setInterval(() => void load(), 30_000); return () => clearInterval(timer); }, [load, extras]);
  const back = useCallback(() => setExtras(false), []);
  useEffect(() => { if (game.home.pad) startWithPad(); }, []);
  const visited = useRef(false);
  useLayoutEffect(() => {
    if (extras) visited.current = true;
    else if (visited.current) document.querySelector<HTMLElement>('[data-nav-key=pause-extras]')?.focus();
  }, [extras]);
  const corner = <div className="cs-battery">{state?.pads.filter(p => p.battery !== null).slice(0, 3).map(p => <span key={p.id}>{p.name}<b>{p.charging && '⚡ '}{p.battery}%</b>
    <i data-low={p.battery! <= 20 ? '' : undefined} data-mid={p.battery! <= 40 ? '' : undefined}><u style={{ width: p.battery + '%' }} /></i></span>)}</div>;
  if (extras) return <Extras kind={kind} background={background} corner={corner} state={state} setState={setState} error={error} load={load} back={back} keys={keys} />;
  return <main className="cs-home"><div inert={!!prompt}>
    <Stage kind={kind} named background={background} title="Menu HOME" sub={message || game.title + (paused ? '  ·  pausado' : paused === false ? '  ·  continua rodando' : '')} corner={corner} commands={[
      { symbol: '◀ ▶', text: 'Mudar', run: () => next('.cs-home .cs-card') },
      { action: 'accept', text: 'Escolher', run: () => (document.activeElement as HTMLElement | null)?.click() },
      { action: 'back', text: 'Voltar ao jogo', run: () => void command('resume') }]}>
      <div className="cs-cards">
        <Card id="pause-resume" art={skinArt(kind, 'resume')} name="Continuar" sub="Voltar ao jogo" run={() => void command('resume')} />
        <Card id="pause-close" art={skinArt(kind, 'quit')} name="Fechar o jogo" sub="Salve dentro do jogo antes" run={() => void command('close')} />
        <Card id="pause-extras" art={skinArt(kind, 'pad')} name="Botões extras" sub="Programar os botões de trás" run={() => setExtras(true)} />
      </div>
    </Stage></div>
    {prompt && <div className="cs-veil" data-nav-layer key={prompt.token} style={paint(kind)}>
      <section role="alertdialog" aria-modal="true" aria-labelledby="pause-title"><h2 id="pause-title">{prompt.title}</h2><p role="status">{prompt.waiting ? prompt.wait : prompt.detail}</p>
        {!prompt.waiting && <div><button {...nav('pause-cancel')} onClick={() => void command('cancel')}>Cancelar</button><button {...nav('pause-confirm')} onClick={() => void command('confirm')}>{prompt.accept}</button></div>}</section></div>}
  </main>;
}

const sides = ['em cima, à esquerda', 'em cima, à direita', 'atrás, à esquerda', 'atrás, à direita'];
const short: Partial<Record<PadTarget, string>> = { '': '–', '?': '…', Back: '−', Start: '+', Up: '▲', Down: '▼', Left: '◀', Right: '▶' };
const spots = [[64, 226], [1456, 226], [64, 600], [1456, 600]];
function Extras({ kind, background, corner, state, setState, error, load, back, keys }: {
  kind: PauseSkin; background: string; corner: ReactNode; state?: ExtrasState; setState: (s: ExtrasState) => void; error: string; load: () => Promise<unknown>; back: () => void;
  keys: RefObject<((a: Action) => void) | null>;
}) {
  const [which, setWhich] = useState(0);
  const [focus, setFocus] = useState(0);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [listening, setListening] = useState(false);
  const pad: ExtraPad | undefined = state?.pads[Math.min(which, state.pads.length - 1)];
  const ready = !!pad && pad.readable && !pad.locked && !!state?.enabled, button = pad?.buttons[focus];

  async function work(text: string, run: () => Promise<string | void>) {
    if (busy) return;
    setBusy(text);
    try { setNote(await run() || ''); } catch (err) { setNote(failed(err)); } finally { setBusy(''); }
  }
  const search = () => void work('Procurando o controle…', async () => { await load(); });
  const change = (target: PadTarget | null) => void work('Guardando…', async () => {
    await window.api.setExtraButton(pad!.id, button!.id, target);
    setState(await window.api.extraButtons());
  });
  const act = (a: Action) => {
    if (listening || busy) return;
    if (note) { if (a === 'accept' || a === 'back' || a === 'start') { setNote(''); search(); } return; }
    if (a === 'back') { back(); return; }
    if ((a === 'lb' || a === 'rb') && state && state.pads.length > 1) { setWhich(w => (Math.min(w, state.pads.length - 1) + 1) % state.pads.length); return; }
    if (!ready) {
      if (a === 'accept' || a === 'start') { if (pad?.locked && state?.enabled) void work('Preparando o controle…', () => window.api.prepareExtraPad(pad.id)); else search(); }
      return;
    }
    if (a === 'left') setFocus(f => f & ~1); else if (a === 'right') setFocus(f => f | 1);
    else if (a === 'up') setFocus(f => f & ~2); else if (a === 'down') setFocus(f => f | 2);
    else if (a === 'accept' || a === 'start') setListening(true);
    // Tira a mudança: volta o que o programa do controle tinha.
    else if (a === 'x' && button!.own) change(null);
  };
  const latest = useRef(act);
  latest.current = act;
  useLayoutEffect(() => { keys.current = a => latest.current(a); return () => { keys.current = null; }; }, [keys]);

  const commands: Command[] = [...ready ? [{ symbol: '✥', text: 'Mudar', run: () => setFocus(f => (f + 1) % 4) }, { action: 'accept' as const, text: 'Trocar', run: () => act('accept') }, { action: 'x' as const, text: 'Voltar ao normal', run: () => act('x') }]
    : [{ action: 'accept' as const, text: pad?.locked && state?.enabled ? 'Preparar um perfil' : 'Procurar de novo', run: () => act('accept') }],
  ...state && state.pads.length > 1 ? [{ action: 'rb' as const, text: 'Outro controle', run: () => act('rb') }] : [], { action: 'back', text: 'Voltar', run: back }];
  const [title, detail] = !state && !error ? ['Procurando o controle…', ''] : state && !state.enabled ? ['Os botões extras estão desligados', 'Ligue em Configurações → Controles → Botões extras.']
    : pad?.locked ? ['Falta ligar um perfil no controle', `O ${pad.name} está no modo de fábrica, que não guarda mudanças.\nAperte ${glyphText('accept')} e eu preparo um perfil para você.`]
    : pad ? ['Não consegui ler os botões deste controle', 'Desligue e ligue o controle, e procure de novo.']
    : ['Nenhum controle com botões extras respondeu', 'Ligue o GameSir G7 Pro ou o 8BitDo Ultimate 2 pelo receptor ou pelo cabo, com a chave no X.\nPor Bluetooth, o controle não deixa o PC programar os botões.'];
  return <main className="cs-home cs-extras">
    <Stage kind={kind} background={background} title="Botões extras" sub={error || pad?.name || ''} corner={corner} commands={commands}>
      {ready ? <>
        <Art className="cs-pad" svg={consoleArt.extras(focus, kind, skinOf(kind))} />
        <svg className="cs-lines" viewBox="0 0 1920 1080" aria-hidden="true">{pad.buttons.map((b, i) => {
          const left = i % 2 === 0, x = 960 - 424 + extraSpots[i][0] * .8, y = 290 + extraSpots[i][1] * .8, from = [spots[i][0] + (left ? 400 : 0), spots[i][1] + (b.back ? 100 : 36)], on = i === focus;
          return <g key={b.id} stroke={on ? 'var(--mark)' : 'var(--line)'}><path d={`M${from[0]} ${from[1]}L${b.back ? from[0] + (left ? 50 : -50) : x} ${from[1]}L${x} ${y}`} fill="none" strokeWidth={on ? 6 : 3} strokeLinejoin="round" />
            <circle cx={x} cy={y} r={on ? 11 : 7} fill={on ? 'var(--mark)' : 'var(--line)'} stroke="#fff" strokeWidth="3" /></g>;
        })}</svg>
        {pad.buttons.map((b, i) => <button key={b.id} className="cs-slot" tabIndex={-1} data-nav-key={'extra-slot-' + b.id} aria-pressed={i === focus} style={{ '--x': spots[i][0], '--y': spots[i][1] } as CSSProperties}
          onMouseDown={e => e.preventDefault()} onClick={() => { if (busy || note) return; setFocus(i); setListening(true); }}>
          <span><b>{b.id}</b> {sides[i]}</span><Key label={short[b.target] ?? b.target} off={!b.target} />
          <strong>{b.target && b.target !== '?' && !short[b.target] && !/3$/.test(b.target) ? 'Botão ' + b.target : targetText[b.target]}{(b.own || b.target && b.target !== '?') && <small data-own={b.own ? '' : undefined}>{b.own ? 'em todos os consoles' : 'do programa do controle'}</small>}</strong>
        </button>)}
        <p className="cs-pill">Vale igual em todos os consoles</p>
      </> : <section className="cs-note"><h2>{title}</h2><p>{detail}</p></section>}
    </Stage>
    {(listening || busy || note) && <div className="cs-veil" style={paint(kind)}><section role="status">
      {listening ? <Listen name={button!.id} done={t => { setListening(false); if (t) change(t); }} /> : <h2>{busy || note}</h2>}
      {!listening && !busy && <div><button tabIndex={-1} onClick={() => act('accept')}><Key label={glyphText('accept')} /> Entendi</button></div>}
    </section></div>}
  </main>;
}
function Listen({ name, done }: { name: string; done: (t: PadTarget | null) => void }) {
  useNextButton(done);
  return <><Key label={name} /><h2>Aperte agora o botão que o {name} deve imitar</h2><p>Para cancelar, é só esperar a barra acabar</p><i className="cs-bar"><u /></i></>;
}
