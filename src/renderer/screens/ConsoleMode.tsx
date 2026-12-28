// Modo Console: entrar no Windows direto no launcher. Só mostra e pede; quem muda o Windows é o processo principal.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { ConsoleModeChange, ConsoleModeState, ConsoleSample } from '../../shared/consoleMode';
import { Modal, nav } from '../components/Modal';
import { RESCUE } from '../lib/consoleMode';
import { useDriveJobs } from '../lib/driveRoms';
import { enterScreen, focusByKey } from '../lib/nav';
import { ipcMessage } from '../lib/retro';
import { sfx } from '../lib/sound';
import './consoleMode.css';

type Leave = 'restart' | 'signout';
const asks = {
  restart: { title: 'Reiniciar no Modo Console?', ok: 'Reiniciar agora', wait: 'Preparando para reiniciar…', more: 'Não desligue o PC.',
    text: 'Os programas abertos serão fechados. Salve o que estiver fazendo antes de continuar.',
    note: 'Se algum programa segurar o reinício, o Modo Console continua preparado e você pode cancelar nesta página.' },
  signout: { title: 'Sair da conta e entrar no Modo Console?', ok: 'Sair da conta', wait: 'Preparando para sair da conta…', more: 'Não desligue o PC.',
    text: 'Os programas abertos serão fechados. Salve o que estiver fazendo antes de continuar.',
    note: 'Depois, entre de novo no Windows: ele abre direto no launcher. Se algum programa segurar a saída, o Modo Console continua preparado e você pode cancelar nesta página.' },
  desktop: { title: 'Voltar à área de trabalho?', ok: 'Voltar', wait: 'Abrindo a área de trabalho…', more: 'Pode levar até 30 segundos.',
    text: 'A barra de tarefas volta e o Windows abre os programas de início. O launcher fica minimizado.', note: '' },
  always: { title: 'Abrir o Modo Console ao ligar o PC?', ok: 'Escolher', wait: 'Salvando…', more: 'Leva alguns segundos.',
    text: 'O PC vai entrar direto no launcher toda vez, até você escolher “Área de trabalho normal” aqui.', note: '' },
};
type Ask = keyof typeof asks;
const CLEAN = String.raw`reg delete "HKCU\Software\Microsoft\Windows NT\CurrentVersion\Winlogon" /v Shell /f`;

function Confirm({ kind, run, close }: { kind: Ask; run: () => Promise<void>; close: () => void }) {
  const [phase, setPhase] = useState<'ask' | 'wait' | 'error'>('ask');
  const [error, setError] = useState('');
  const busy = useRef(false);
  const ask = asks[kind];
  const leaves = kind === 'restart' || kind === 'signout';
  const copying = useDriveJobs().some(j => !['paused', 'question', 'error', 'done'].includes(j.phase));
  async function accept() {
    if (busy.current) return;
    busy.current = true;
    setPhase('wait');
    try { await run(); }
    catch (err) { sfx.error(); setError(ipcMessage(err, 'Não foi possível concluir. Tente de novo.')); setPhase('error'); }
    finally { busy.current = false; }
  }
  return <Modal initial={phase === 'wait' ? 'console-wait' : 'console-no'} close={() => { if (!busy.current) { sfx.back(); close(); } }}>
    <h2 id="folder-title">{phase === 'error' ? 'Não deu certo' : ask.title}</h2>
    {phase === 'wait' ? <div className="console-wait" data-nav data-nav-key="console-wait" tabIndex={-1} role="status">
      <div className="spinner" aria-hidden="true" /><div><strong>{ask.wait}</strong><p>{ask.more}</p></div></div> : <>
      {phase === 'error' ? <p role="alert">{error}</p> : <><p>{ask.text}</p>{leaves && copying && <p>O download de jogos em andamento continua depois, no Modo Console.</p>}{ask.note && <p>{ask.note}</p>}
        {kind !== 'desktop' && <p className="play-note console-rescue">{RESCUE}</p>}</>}
      <footer>
        <button {...nav('console-no')} onClick={close}>{phase === 'error' ? 'Fechar' : 'Cancelar'}</button>
        <button {...nav('console-yes')} className="folder-primary" onClick={() => void accept()}>{phase === 'error' ? 'Tentar de novo' : ask.ok}</button>
      </footer></>}
  </Modal>;
}

const when = (at: number) => new Date(at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const gb = (mb: number) => (mb / 1024).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' GB';
/** Diferença do Modo Console para a área de trabalho, sem esconder quando é pior. */
function versus(a: ConsoleSample, b: ConsoleSample) {
  const memory = a.memoryMb - b.memoryMb, count = a.processes - b.processes;
  const side = (n: number) => n < 0 ? 'a menos' : 'a mais';
  const first = gb(Math.abs(memory)) === gb(0) ? 'a mesma memória' : `${gb(Math.abs(memory))} de memória ${side(memory)}`;
  const second = !count ? 'o mesmo número de processos' : `${Math.abs(count)} ${Math.abs(count) === 1 ? 'processo' : 'processos'} ${side(count)}`;
  return `No Modo Console: ${first} e ${second}.`;
}
function Samples({ samples: { console: here, desktop } }: { samples: ConsoleModeState['samples'] }) {
  const how = 'deixe o launcher aberto por uns 3 minutos, sem jogo';
  const card = (name: string, s: ConsoleSample) => <div className="console-sample"><h4>{name}</h4>
    <p><b>{gb(s.memoryMb)}</b> de {gb(s.totalMb)} de memória em uso</p><p><b>{s.processes}</b> processos abertos</p><small>Medido em {when(s.at)}</small></div>;
  return <section className="set-group console-read" aria-label="Comparação" data-nav data-nav-key="console-samples" tabIndex={-1}>
    <h3>Faz diferença neste PC?</h3>
    {here && desktop ? <>
      <div className="console-samples">{card('Modo Console', here)}{card('Área de trabalho', desktop)}</div>
      <p className="console-versus">{versus(here, desktop)}</p>
      <p className="setting-note">São medidas de um momento só, com o launcher incluído. Mudam conforme o que está aberto e não garantem mais velocidade nos jogos.</p>
    </> : <p className="setting-note">{here ? `A medida do Modo Console já foi feita, em ${when(here.at)}. Falta a da área de trabalho: entre no Windows do jeito normal e ${how}.`
      : desktop ? `A medida da área de trabalho já foi feita, em ${when(desktop.at)}. Falta a do Modo Console: entre nele e ${how}.`
        : `Ainda não há medidas. Para comparar, ${how}: uma vez na área de trabalho e outra no Modo Console.`}</p>}
  </section>;
}

export function ConsoleModePage({ back }: { back: () => void }) {
  const [state, setState] = useState<ConsoleModeState>();
  const [failed, setFailed] = useState(false);
  const [ask, setAsk] = useState<Ask>();
  const [leaving, setLeaving] = useState<Leave>();
  /** O que está sendo gravado agora: uma mudança por vez. */
  const [saving, setSaving] = useState('');
  const [problem, setProblem] = useState<{ at: string; text: string }>();
  const busy = useRef(false), alive = useRef(true), next = useRef('');
  const load = useCallback(() => window.api.consoleMode().then(s => { if (alive.current) { setState(s); setFailed(false); } }, () => { if (alive.current) setFailed(true); }), []);
  useLayoutEffect(() => { enterScreen('console-mode'); focusByKey('console-back', false); }, []);
  useEffect(() => {
    alive.current = true;
    void load();
    // Ao voltar da área de trabalho, a situação pode ser outra.
    const again = () => { if (!busy.current) void load(); };
    window.addEventListener('focus', again);
    return () => { alive.current = false; window.removeEventListener('focus', again); };
  }, [load]);
  // Marcado só o que vale de verdade: escolhido e preparado no Windows. Em pausa ou sem preparo, a próxima entrada é a normal.
  const always = !!state?.always && !state.paused && state.armed;
  const start = always ? 'console-start-console' : 'console-start-desktop';
  const choice = !!state && (state.supported || state.always);
  const main = !state ? 'console-back' : state.desktopless ? 'console-desktop' : state.armed && !always ? 'console-cancel' : choice ? start : 'console-back';
  const ready = !!state;
  useLayoutEffect(() => {
    const key = (document.activeElement as HTMLElement | null)?.dataset.navKey;
    if (ready && (!key || key === 'console-back')) focusByKey(main, false);
  }, [ready]);
  // Logo depois de entrar no Modo Console, o launcher ainda está preparando a próxima vez.
  const settling = !!state?.always && !state.paused && !state.armed;
  useEffect(() => {
    if (!settling) return;
    const timer = setInterval(() => { if (!busy.current && !document.hidden) void load(); }, 7000);
    return () => clearInterval(timer);
  }, [settling]);
  // O botão usado pode ter sumido: o foco vai para o lugar certo depois do desenho.
  useLayoutEffect(() => {
    if (ask || !next.current) return;
    if (!focusByKey(next.current, false)) focusByKey(main, false);
    next.current = '';
  }, [ask, state]);

  async function change(value: ConsoleModeChange) {
    const s = await window.api.consoleMode(value);
    if (alive.current) { setState(s); setProblem(undefined); }
  }
  async function confirmed(kind: Ask) {
    busy.current = true;
    try {
      await change(kind === 'always' ? { kind, on: true } : { kind });
      if (kind === 'restart' || kind === 'signout') setLeaving(kind);
      next.current = kind === 'always' ? 'console-start-console' : kind === 'desktop' ? 'console-restart' : 'console-cancel';
      setAsk(undefined);
    } finally { busy.current = false; }
  }
  /** Interruptores e o cancelar: o erro aparece junto de onde a pessoa está. */
  async function direct(at: string, value: ConsoleModeChange) {
    if (busy.current) return;
    busy.current = true;
    setSaving(at); setProblem(undefined);
    try {
      await change(value);
      sfx.accept();
      if (value.kind === 'cancel') { setLeaving(undefined); next.current = main === 'console-desktop' ? main : 'console-restart'; }
    } catch (err) {
      sfx.error();
      if (alive.current) setProblem({ at, text: ipcMessage(err, 'Não foi possível salvar. Tente de novo.') });
    } finally { busy.current = false; if (alive.current) setSaving(''); }
  }
  const open = (kind: Ask) => { if (!busy.current) { setProblem(undefined); setAsk(kind); } };
  const trouble = (at: string): ReactNode => problem?.at === at && <p className="play-note" role="alert">{problem.text}</p>;

  return <main className="screen setup console-mode" data-nav-layer>
    <div className="settings-pane">
      <header><div><h2>Modo Console</h2><p>Ligue o PC e caia direto no launcher, como num videogame.</p></div>
        <button {...nav('console-back')} onClick={back}>Voltar</button></header>

      {!state && (failed ? <section className="set-group"><p className="play-note" role="alert">Não foi possível ler o Modo Console.</p>
        <button {...nav('console-reload')} className="setup-line" onClick={() => void load()}>Tentar de novo</button></section>
        : <p className="setting-note" role="status">Consultando o Windows…</p>)}

      {state && <>
        {state.notes.length > 0 && <section className="set-group" aria-label="Avisos" role="status">{state.notes.map(n => <p className="play-note" key={n}>{n}</p>)}</section>}

        {state.desktopless && <section className="console-banner" aria-label="Sessão atual">
          <div><strong>Você está no Modo Console</strong><p>A área de trabalho está fechada. Abra quando quiser.</p></div>
          <button {...nav('console-desktop')} className="primary" onClick={() => open('desktop')}>Voltar à área de trabalho</button>
        </section>}

        {state.armed && <section className="console-banner" aria-label="Modo Console preparado">
          <div role="status"><strong>{leaving === 'restart' ? 'O Windows está reiniciando…' : leaving === 'signout' ? 'O Windows está saindo da conta…' : 'A próxima entrada será no Modo Console'}</strong>
            <p>{leaving ? 'Se um programa segurar, o Modo Console continua preparado. Para desistir, cancele aqui. ' : !always && 'Vale para uma entrada só. Depois, o Windows volta ao normal.'}
              {state.always && 'Cancelar também volta à área de trabalho normal ao ligar o PC.'}</p></div>
          <button {...nav('console-cancel')} onClick={() => void direct('cancel', { kind: 'cancel' })}>{saving === 'cancel' ? 'Cancelando…' : 'Cancelar o Modo Console'}</button>
          {trouble('cancel')}
        </section>}

        {choice && <section className="set-group console-start" role="radiogroup" aria-labelledby="console-start-title">
          <h3 id="console-start-title">Quando eu ligar o PC, abrir:</h3>
          <div>
            <button {...nav('console-start-desktop')} className="setup-line" role="radio" aria-checked={!always} onClick={() => { if (state.always) void direct('start', { kind: 'always', on: false }); }}>
              <b aria-hidden="true" /><div className="row-text">Área de trabalho normal<small>O Windows de sempre.</small></div></button>
            {(state.supported || always) && <button {...nav('console-start-console')} className="setup-line" role="radio" aria-checked={always} onClick={() => { if (!always) open('always'); }}>
              <b aria-hidden="true" /><div className="row-text">Modo Console<small>{state.paused ? 'Em pausa: a última entrada não terminou bem. Escolha de novo para retomar.' : 'Direto no launcher, toda vez.'}</small></div></button>}
          </div>
          {saving === 'start' ? <p className="setting-note" role="status">Salvando…</p> : state.always && !always && !state.paused
            ? <p className="setting-note" role="status">O Modo Console está escolhido, mas ainda não está preparado: a próxima entrada seria a normal.</p>
            : !state.always && <p className="setting-note">Na primeira vez, teste antes com “Reiniciar no Modo Console”, que vale uma vez só.</p>}
          {trouble('start')}
        </section>}

        <section className="set-group" aria-label="Ícone na área de trabalho">
          <button {...nav('console-icon')} className="setup-line" role="switch" aria-checked={state.icon.on} aria-disabled={!state.icon.on && !!state.icon.reason}
            onClick={() => { if (!state.icon.on && state.icon.reason) sfx.error(); else void direct('icon', { kind: 'icon', on: !state.icon.on }); }}>
            <div className="row-text">Ícone na área de trabalho<small>{saving === 'icon' ? 'Salvando…' : state.icon.reason ?? (state.icon.on ? 'Dois cliques em “Modo Console” perguntam e reiniciam o PC direto no launcher.' : 'Cria o ícone “Modo Console”. Dois cliques nele perguntam e reiniciam o PC direto no launcher.')}</small></div> <i /></button>
          {trouble('icon')}
        </section>

        <section className="set-group console-about">
          <p>O Windows abre só o launcher, sem a barra de tarefas e sem os programas que iniciam junto com o PC. Nada é apagado nem desinstalado, e você volta à área de trabalho quando quiser.</p>
          <p className="setting-note">Se a sua conta tem PIN ou senha, o Windows ainda pede a entrada antes de abrir o launcher.</p>
          {!state.supported && <p className="play-note" role="status">{state.reason ?? 'O Modo Console não está disponível neste PC.'}</p>}
          {state.supported && <>
            <button {...nav('console-restart')} className="setup-line primary" onClick={() => open('restart')}>
              <div className="row-text">Reiniciar no Modo Console<small>Recomendado: o PC começa do zero.</small></div> <span>›</span></button>
            <button {...nav('console-signout')} className="setup-line" onClick={() => open('signout')}>
              <div className="row-text">Sair da conta e entrar<small>Mais rápido, sem reiniciar o PC.</small></div> <span>›</span></button>
          </>}
        </section>

        {(state.supported || state.armed || state.desktopless) && <>
          <section className="set-group console-read" aria-label="Se algo der errado" data-nav data-nav-key="console-help" tabIndex={-1}>
            <h3>Se algo der errado</h3>
            <p className="setting-note">Tela vazia? Com um teclado:</p>
            <ol className="second-steps">
              <li>Aperte <strong>Ctrl + Shift + Esc</strong>.</li>
              <li>Escolha <strong>GameModeLauncher</strong> e <strong>Finalizar tarefa</strong>. A área de trabalho volta em segundos.</li>
            </ol>
            <p className="setting-note">Se você só esperar, ela pode levar até 2 minutos.</p>
            <p className="play-note"><strong>Não feche a janela preta “Modo Console”:</strong> é ela que traz a área de trabalho de volta.</p>
          </section>
          <section className="set-group console-read" aria-label="Se a área de trabalho não voltar" data-nav data-nav-key="console-help-more" tabIndex={-1}>
            <h3>Se a área de trabalho não voltar</h3>
            <p className="setting-note">Na mesma janela do Ctrl + Shift + Esc, escolha <strong>Executar nova tarefa</strong>, digite <strong>explorer</strong> e aperte Enter.</p>
            <p className="setting-note">Abriu só uma pasta? Use <strong>Executar nova tarefa</strong> de novo com esta linha:</p>
            <code className="console-line">{CLEAN}</code>
            <p className="setting-note">Uma janela pisca e fecha: é normal. Depois, reinicie o PC por <strong>Ctrl + Alt + Del</strong>, no botão de energia. Vale tirar uma foto desta parte.</p>
            <p className="setting-note"><strong>Sem teclado:</strong> segure o botão de ligar até o PC desligar. Se você usou o modo uma vez só, a próxima entrada é a normal. Se o PC sempre abre no Modo Console, pode ser preciso desligar assim duas vezes.</p>
          </section>
        </>}

        {state.supported && <>
          <section className="set-group" aria-label="Programas que continuam abertos">
            <h3>Programas que continuam abertos</h3>
            <p className="setting-note">Estes programas iniciam com o Windows. Ligue só os que você quer também no Modo Console. Os outros continuam instalados e abrem na área de trabalho.</p>
            {state.apps.map(app => <div key={app.id}>
              <button {...nav('console-app-' + app.id)} className="setup-line" role="switch" aria-checked={app.chosen} onClick={() => void direct(app.id, { kind: 'keep', id: app.id, on: !app.chosen })}>
                <div className="row-text">{app.name}{app.suggested && <em className="console-tag">Sugerido</em>}</div> <i /></button>
              {trouble(app.id)}
            </div>)}
            {!state.apps.length && <p className="setting-note">Nenhum programa inicia com o Windows neste PC.</p>}
          </section>

          <Samples samples={state.samples} />
        </>}
      </>}
    </div>
    {ask && <Confirm kind={ask} run={() => confirmed(ask)} close={() => setAsk(undefined)} />}
  </main>;
}
