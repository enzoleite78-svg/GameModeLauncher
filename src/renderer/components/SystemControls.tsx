import { useCallback,useEffect,useLayoutEffect,useRef,useState,type ReactNode } from 'react';
import type { SystemChange,SystemReply,SystemState } from '../../shared/system';
import { onAction,onNativeAction,type Action } from '../lib/input';
import { activate,focusByKey,move } from '../lib/nav';
import { AudioOutputs } from './AudioOutputs';
import './systemControls.css';

export type SystemGroup='console'|'display'|'power'|'audio';
export const systemGroups:Record<SystemGroup,string>={console:'Início e saída',display:'Tela',power:'Energia',audio:'Áudio'};
const modeText=(m:{width:number;height:number;hz:number})=>`${m.width} × ${m.height} · ${m.hz} Hz`;

// A mesma superfície e os mesmos diálogos atendem o painel lateral e as Configurações.
export function SystemControls({groups,external=false,layout,other}: {groups:SystemGroup[];external?:boolean;layout?:string[];other?:(id:string)=>ReactNode}) {
  const [state,setState]=useState<SystemState>();
  const [message,setMessage]=useState('');
  const [prompt,setPrompt]=useState<SystemReply>();
  const [monitor,setMonitor]=useState('');
  const [mode,setMode]=useState('');
  const [plan,setPlan]=useState('');
  const [remaining,setRemaining]=useState(15);
  const dialog=useRef<HTMLDialogElement>(null);
  const returnFocus=useRef<HTMLElement|null>(null);
  const busy=useRef(false);
  const alive=useRef(false);
  const modal=useRef(false);
  // No Modo Console a área de trabalho precisa abrir antes, e isso demora.
  const desktopless=!!state?.desktopless;
  const [waiting,setWaiting]=useState(false);
  const asked=useRef<SystemChange['kind']>(undefined);
  const late=useRef('');
  const refresh=useCallback(async()=>{
    try{
      const reply=await window.api.system('state');
      if(alive.current && reply.state)setState(reply.state);
    }catch{if(alive.current)setMessage('Não foi possível ler os ajustes do Windows.');}
  },[]);

  useEffect(()=>{
    alive.current=true;
    void refresh();
    const off=window.api.onSystemNotice(text=>{
      if(!modal.current)return;
      // O aviso chega antes da resposta do pedido em andamento: guarda para mostrar com ela.
      if(busy.current){late.current=text;return;}
      modal.current=false;
      setPrompt(undefined);
      setMessage(text);
      void refresh();
    });
    return ()=>{
      alive.current=false;
      off();
      if(modal.current)void window.api.system('cancel').catch(()=>{});
    };
  },[refresh]);
  const token=prompt?.trial?.token ?? prompt?.review?.token;
  useLayoutEffect(()=>{
    const el=dialog.current;
    if(!el || !token)return;
    if(!el.open)el.showModal();
    focusByKey(waiting?'system-wait':prompt?.trial?'system-revert':'system-cancel',false);
  },[token,waiting]);
  useLayoutEffect(()=>{
    if(prompt)return;
    dialog.current?.close();
    if(returnFocus.current?.isConnected)returnFocus.current.focus({preventScroll:true});
    returnFocus.current=null;
  },[prompt]);
  useEffect(()=>{
    const trial=prompt?.trial;
    if(!trial)return;
    const tick=()=>setRemaining(Math.max(0,Math.ceil((trial.expires-Date.now())/1000)));
    tick();
    const timer=setInterval(tick,125);
    return ()=>clearInterval(timer);
  },[token]);

  async function run(action:'review'|'confirm'|'cancel'|'keep'|'revert',input?:SystemChange|string){
    if(busy.current)return;
    busy.current=true;
    late.current='';
    if(action==='review'){
      returnFocus.current=document.activeElement as HTMLElement;
      asked.current=(input as SystemChange).kind;
    }
    const slow=action==='confirm'&&asked.current==='desktop'&&desktopless;
    if(slow)setWaiting(true);
    try{
      const reply=await window.api.system(action,input);
      if(!alive.current){
        if(reply.review||reply.trial)void window.api.system('cancel').catch(()=>{});
        return;
      }
      setMessage(reply.error??late.current);
      modal.current=!!(reply.review||reply.trial);
      setPrompt(modal.current?reply:undefined);
      if(!modal.current)void refresh();
    }catch{
      if(alive.current)setMessage('Não foi possível concluir o ajuste.');
    }finally{
      busy.current=false;
      if(slow&&alive.current)setWaiting(false);
    }
  }
  const review=(input:SystemChange)=>void run('review',input);
  function cancel(){void run(prompt?.trial?'revert':'cancel',prompt?.trial?.token);}
  useLayoutEffect(()=>{
    if(!token)return;
    function act(action:Action){
      if(action==='back')cancel();
      else if(action==='accept')activate();
      else if(action==='up'||action==='down'||action==='left'||action==='right')move(action);
      return true;
    }
    const off=onAction(act);
    const native=external?onNativeAction(act):undefined;
    return ()=>{off();native?.();};
  },[token,external]);

  const screens=state?.monitors??[];
  const current=screens.find(m=>m.id===monitor)??screens[0];
  const modes=current?.modes??[];
  const selectedMode=modes.find(m=>m.id===mode)??current?.current;
  const resolutions=[...new Map(modes.map(m=>[`${m.width}x${m.height}`,m])).values()];
  const rates=modes.filter(m=>m.width===selectedMode?.width&&m.height===selectedMode.height);
  const plans=state?.plans??[];
  const selectedPlan=plans.find(p=>p.id===plan)??plans.find(p=>p.active)??plans[0];
  const row=(key:string,name:string,action:()=>void,detail?:string,disabled=false,main=false)=>
    <button className="system-row" data-main={main||undefined} data-nav data-nav-key={'system-'+key} disabled={disabled} onClick={action}>
      <span>{name}</span>{detail&&<b>{detail}</b>}
    </button>;

  // Sem a área de trabalho aberta, este é o primeiro item e o de destaque.
  const desktop=row('desktop','Voltar à área de trabalho',()=>review({kind:'desktop'}),undefined,false,desktopless);

  const content:Record<SystemGroup,ReactNode>={
    console:<section className="system-card" data-system-group="console">
      <h2>{systemGroups.console}</h2>
      {desktopless&&desktop}
      {row('startup','Iniciar com o Windows',()=>review({kind:'startup',enabled:!state?.startup}),
        state?.startup==null?'Indisponível':state.startup?'Ligado':'Desligado',state?.startup==null)}
      {row('return','Ao fechar o último jogo, voltar ao launcher',()=>review({kind:'returnAfterGame',enabled:!state?.returnAfterGame}),
        state?.returnAfterGame?'Ligado':'Desligado',!state)}
      {row('shutdown','Desligar o PC quando o launcher fechar pelo menu',()=>review({kind:'shutdownOnMenuExit',enabled:!state?.shutdownOnMenuExit}),
        state?.shutdownOnMenuExit?'Ligado':'Desligado',!state)}
      {!desktopless&&desktop}
      {row('exit','Sair do launcher',()=>review({kind:'exit'}))}
      {state?.startup==null&&row('startup-settings','Abrir aplicativos de inicialização',()=>review({kind:'startupSettings'}))}
    </section>,
    display:<section className="system-card" data-system-group="display">
      <h2>Tela</h2>
      <div className="system-monitor-list" aria-label="Monitores">{screens.map(screen=>
        <button className="system-row" data-nav data-nav-key={'system-monitor-'+screen.id} key={screen.id}
          aria-pressed={current?.id===screen.id} onClick={()=>{setMonitor(screen.id);setMode('');}}>
          <span>{screen.label}</span><b>{modeText(screen.current)}</b>
        </button>)}</div>
      {current && <>
        {row('mode','Resolução',()=>{
          const next=(resolutions.findIndex(m=>m.width===selectedMode?.width&&m.height===selectedMode.height)+1)%resolutions.length;
          setMode(resolutions[next]?.id??'');
        },selectedMode?`${selectedMode.width} × ${selectedMode.height}`:'Indisponível',!resolutions.length)}
        {row('rate','Taxa de atualização',()=>setMode(rates[(rates.findIndex(m=>m.id===selectedMode?.id)+1)%rates.length]?.id??''),
          selectedMode?selectedMode.hz+' Hz':'Indisponível',!rates.length)}
        {row('apply-mode','Testar resolução e taxa',()=>selectedMode&&review({kind:'mode',monitor:current.id,mode:selectedMode.id}),
          undefined,!selectedMode||selectedMode.id===current.current.id)}
        {row('hdr','HDR',()=>review({kind:'hdr',monitor:current.id,enabled:!current.hdr}),
          current.hdr===null?'Indisponível':current.hdr?'Ligado':'Desligado',current.hdr===null)}
      </>}
      {row('display-settings','Abrir configurações de tela',()=>review({kind:'displaySettings'}))}
    </section>,
    power:<section className="system-card" data-system-group="power">
      <h2>Energia</h2>
      {row('plan','Plano de energia',()=>setPlan(plans[(plans.findIndex(p=>p.id===selectedPlan?.id)+1)%plans.length]?.id??''),
        selectedPlan?.name??'Indisponível',!plans.length)}
      {row('apply-plan','Ativar plano',()=>selectedPlan&&review({kind:'plan',id:selectedPlan.id}),
        selectedPlan?.active?'Ativo':undefined,!selectedPlan||selectedPlan.active)}
      {row('power-settings','Abrir configurações de energia',()=>review({kind:'powerSettings'}))}
    </section>,
    audio:<section className="system-card" data-system-group="audio">
      <h2>Áudio</h2>
      <AudioOutputs scope="system" open/>
      {row('sound','Abrir configurações de som',()=>review({kind:'sound'}))}
    </section>,
  };
  return <div className={layout?'system-quick-layout':'system-adjustments'}>
    {message&&<p role="status" className="system-message">{message}</p>}
    {(layout??groups).map(id=><div key={id} className="system-layout-item">
      {Object.hasOwn(content,id)?content[id as SystemGroup]:other?.(id)}
    </div>)}
    <dialog ref={dialog} className="system-confirm" data-nav-layer={prompt?'':undefined} aria-labelledby="system-title"
      onCancel={event=>{event.preventDefault();cancel();}}>
      {prompt?.trial ? <>
        <h2 id="system-title">Manter o novo ajuste?</h2>
        <p>A tela volta ao ajuste anterior em <strong>{remaining} s</strong>.</p>
        <footer>
          {row('revert','Reverter',cancel)}
          {row('keep','Manter',()=>void run('keep',prompt.trial?.token))}
        </footer>
      </>:waiting ? <>
        <h2 id="system-title">Abrindo a área de trabalho…</h2>
        <div className="console-wait" data-nav data-nav-key="system-wait" tabIndex={-1} role="status"><div className="spinner" aria-hidden="true"/><p>Pode levar até 30 segundos.</p></div>
      </>:<>
        <h2 id="system-title">{prompt?.review?.label??'Confirmar ajuste'}</h2>
        <p>Confirme antes de aplicar.</p>
        <footer>
          {row('cancel','Cancelar',cancel)}
          {row('confirm','Confirmar',()=>void run('confirm',prompt?.review?.token))}
        </footer>
      </>}
    </dialog>
  </div>;
}
