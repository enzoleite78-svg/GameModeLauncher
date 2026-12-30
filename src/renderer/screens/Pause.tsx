import { Glyph } from '../components/ui';
import { QuickPanel } from '../components/QuickPanel';
import { HomeMenu, type HomeGame } from '../components/ConsoleScreens';
import { Keyboard } from '../components/Keyboard';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PauseCommand, PauseInfo, PauseReply } from '../../shared/pause';
import { onAction, onNativeAction, type Action } from '../lib/input';
import { activate, focusByKey, move } from '../lib/nav';
import './pause.css';

// Ícones em traços simples para continuar legíveis à distância e em alto contraste.
const icons = {
  resume: 'M7 4L20 12 7 20Z',
  capture: 'M3 7H7L9 4H15L17 7H21V20H3Z M16 13A4 4 0 1 1 8 13A4 4 0 1 1 16 13',
  keyboard: 'M2 5H22V19H2Z M6 10H7M10 10H11M14 10H15M18 10H19M8 15H16',
  mouse: 'M5 9A7 7 0 0 1 19 9V15A7 7 0 0 1 5 15Z M12 6V10',
  panel: 'M3 4H21V20H3Z M14 4V20',
  home: 'M2 11L12 3 22 11M5 9V21H10V14H14V21H19V9',
  settings: 'M3 7H7M11 7H21M7 5H11V9H7Z M3 17H13M17 17H21M13 15H17V19H13Z',
  close: 'M5 5L19 19M5 19L19 5',
  suspend: 'M20 15A9 9 0 0 1 9 3A9 9 0 1 0 20 15Z',
  shutdown: 'M12 2V12M7 5A9 9 0 1 0 17 5',
  lower: 'M5 12H19', raise: 'M5 12H19M12 5V19',
  mute: 'M3 9H7L12 5V19L7 15H3Z M16 9L22 15M16 15L22 9',
};

function Session({ game }: { game?: PauseInfo }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const minutes = game ? Math.max(0, Math.floor((now - game.start) / 60000)) : 0;
  return <header>
    <div className="pause-art">Ⅱ{game?.cover && <img src={game.cover} alt="" onError={e => e.currentTarget.hidden = true} />}</div>
    <div><small>{game?.source ?? 'Launcher'}</small>
      <h1>{game?.title ?? 'Menu de pausa'}</h1>
      <span>{game ? 'Sessão · ' + Math.floor(minutes / 60) + ' h ' + minutes % 60 + ' min' : 'Nenhum jogo em execução'}</span>
    </div>
    <time>{new Date(now).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</time>
  </header>;
}

export function Pause() {
  const [ready,setReady]=useState(false);
  const [quick,setQuick]=useState(false);
  const standalone=useRef(false);
  const [special,setSpecial]=useState<PauseReply>();
  const [game, setGame] = useState<PauseInfo>();
  const [prompt, setPrompt] = useState<PauseReply['prompt']>();
  const [message, setMessage] = useState('');
  const busy = useRef(false);
  const origin = useRef('pause-resume');
  const extras = useRef<((a: Action) => void) | null>(null);

  // Só o processo principal cria confirmações. O token muda inclusive ao
  // passar de encerramento normal para forçado, reiniciando o foco em Cancelar.
  async function command(action: PauseCommand) {
    if (busy.current) return;
    busy.current = true;
    // O painel não tem cartão no Menu HOME: ao fechar, volta para onde a pessoa estava.
    if (!prompt && action === 'panel' && game?.home) origin.current = (document.activeElement as HTMLElement | null)?.dataset.navKey ?? 'pause-resume';
    else if (!prompt && action !== 'state') origin.current = 'pause-' + action;
    if (action === 'confirm' && prompt?.wait) setPrompt({ ...prompt, waiting: true });
    try {
      const reply = await window.api.pause(action, prompt?.token);
      if(reply.mode){setQuick(false);setSpecial(reply);}
      if(reply.panel){standalone.current=action==='state';setQuick(true);}
      if (action === 'state') setGame(reply.game);
      setPrompt(reply.prompt);
      setMessage(reply.error ?? '');
      return reply;
    } catch { setPrompt(undefined); setMessage('Não foi possível concluir a ação.'); }
    finally { busy.current = false; }
  }
  useEffect(()=>window.api.onInputMode(reply=>{
    const {paused}=reply;
    if(paused!==undefined){setGame(g=>g?.home?{...g,home:{...g.home,paused}}:g);return;}
    if(reply.mode)setSpecial(reply);
    setMessage(reply.error??'');
  }),[]);
  // Espera o estado inicial antes de aceitar ações que usam a mesma ponte IPC.
  useEffect(() => { void command('state').finally(()=>setReady(true)); }, []);
  useEffect(()=>window.api.onQuickToggle(()=>{
    if(!ready || special || prompt)return;
    if(quick)window.dispatchEvent(new Event('quick-close'));
    else void command('panel');
  }),[quick,special,prompt,ready]);
  function closeQuick(){
    if(standalone.current)void command('resume');
    else setQuick(false);
  }
  useLayoutEffect(() => {
    const focus = () => focusByKey(prompt ? 'pause-cancel' : origin.current, false);
    // showInactive pode ocorrer depois da montagem, quando o documento ainda
    // não aceita foco. Reposiciona também ao voltar de outra janela.
    focus();
    window.addEventListener('focus', focus);
    return () => window.removeEventListener('focus', focus);
  }, [prompt,quick,ready]);
  useEffect(() => {
    function act(action: Action) {
      if (extras.current) { extras.current(action); return true; }
      if (action === 'back') void command(prompt ? 'cancel' : 'resume');
      else if (action === 'accept') activate();
      else if (action === 'up' || action === 'down' || action === 'left' || action === 'right') move(action);
      return true;
    }
    if(quick)return;
    const off = onAction(act);
    const native = special ? ()=>{} : onNativeAction(act);
    return () => { off(); native(); };
  }, [prompt,special,quick]);

  function item(id: keyof typeof icons, label: string, hint?: string) {
    const disabled = (!ready && id!=='resume') || !!hint || (!game && (id === 'capture' || id === 'close'));
    // O Chromium gera movimento ao mostrar a janela sob o cursor parado.
    // O mouse destaca pelo CSS e só transfere o foco quando há clique.
    return <button data-nav data-nav-key={'pause-' + id} disabled={disabled}
      onClick={() => { void command(id); }}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icons[id]} /></svg>
      <span>{label}{hint && <small>{hint}</small>}</span>
    </button>;
  }

  if(special?.mode==='mouse')return <aside className="external-input mouse-indicator">Modo mouse · Guide para sair</aside>;
  if(special?.mode==='keyboard')return <section className="external-input">Digitando em: {special.title || 'Janela atual'}
    <Keyboard theme={special.theme} external={key=>void window.api.pause('type',key).then(r=>setMessage(r.error??''))} value="" change={()=>{}} cancel={()=>void command('resume')}/>{message}</section>;
  // Sem o estado ainda não se sabe qual menu é o deste jogo.
  if (!ready && !quick) return null;
  if (game?.home && !(quick && standalone.current)) return <><HomeMenu game={game as HomeGame} prompt={prompt} message={message} command={command} keys={extras} />
    {quick && <QuickPanel external close={closeQuick} deviceMode={command} />}</>;
  return <><main className="pause" hidden={quick && standalone.current}>
    <section className="pause-card">
      <Session game={game} />
      <div className="pause-grid" inert={!!prompt}>
        {item('resume', 'Continuar')}{item('capture', 'Captura de tela')}
        <div className="pause-volume"><span>Volume</span>{item('lower', 'Diminuir')}{item('raise', 'Aumentar')}{item('mute', 'Mudo')}</div>
        {item('keyboard', 'Teclado virtual')}{item('mouse', 'Modo mouse')}
        {item('panel', 'Painel rápido')}{item('home', 'Ir para a Home')}
        {item('settings', 'Configurações')}{item('close', 'Fechar jogo')}
        {item('suspend', 'Suspender')}{item('shutdown', 'Desligar')}
      </div>
      <footer role="status">{message || <><Glyph action="accept"/> Selecionar　　<Glyph action="back"/> Voltar</>}</footer>
    </section>
    {prompt && <div className="pause-shade" data-nav-layer>
      <section role="alertdialog" aria-modal="true" aria-labelledby="pause-title" key={prompt.token}>
        <small>Confirmação</small><h2 id="pause-title">{prompt.title}</h2>
        <p role="status">{prompt.waiting ? prompt.wait : prompt.detail}</p>
        {!prompt.waiting && <div className="pause-grid">
          <button data-nav data-nav-key="pause-cancel" onClick={() => void command('cancel')}>Cancelar</button>
          <button data-nav data-nav-key="pause-confirm" onClick={() => void command('confirm')}>{prompt.accept}</button>
        </div>}
      </section>
    </div>}
  </main>{quick&&<QuickPanel external close={closeQuick} deviceMode={command}/>}</>;
}
