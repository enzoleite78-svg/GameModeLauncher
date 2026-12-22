import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { lowSpace } from '../../shared/storage';
import { ModButtons } from './BackupControls';
import { WirelessControls } from './WirelessControls';
import { SystemControls,systemGroups,type SystemGroup } from './SystemControls';
import { defaultShortcuts, gestureNames } from '../../shared/controllers';
import { quickNames, type QuickAction, type QuickMetrics, type QuickModule } from '../../shared/quickPanel';
import { defaultSettings, options, type Settings } from '../../shared/settings';
import { onAction, type Action } from '../lib/input';
import { activate, focusByKey, move } from '../lib/nav';
import { updateSettings, useSettings } from '../lib/settings';
import { catalogReadOnly } from '../lib/store';
import { Cycle, Toggle } from './SettingRows';
import './quickPanel.css';

const unknown = 'Indisponível neste PC';
const clock = (now:Date) => now.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
const bytes = (n?:number) => n===undefined ? 'Indisponível' : n < 1e9 ?
  (n/1e6).toLocaleString('pt-BR',{maximumFractionDigits:1})+' MB' :
  (n/1e9).toLocaleString('pt-BR',{maximumFractionDigits:1})+' GB';

function Rows({ items }: { items: [string, string][] }) {
  return <dl>{items.map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>;
}
function Summary({data}: {data?:QuickMetrics}) {
  const now = new Date();
  const elapsed = data?.game ? Math.max(0,Math.floor((now.getTime()-data.game.start)/60000)) : 0;
  return <Rows items={[
    ['Hoje',now.toLocaleDateString('pt-BR',{day:'numeric',month:'long'})+' · '+clock(now)],
    ['Jogo',data?.game?.title ?? 'Nenhum jogo em execução'],
    ...(data?.game ? [['Sessão',Math.floor(elapsed/60)+' h '+elapsed%60+' min'] as [string,string]] : []),
  ]}/>;
}

const padLevel = ['Vazia','Baixa','Média','Cheia'];
const padType: Record<number,string> = {0:'Desconectado',1:'Com fio',2:'Pilhas',3:'Recarregável'};
function readout(id:QuickModule, data:QuickMetrics|undefined, threshold:number) {
  switch(id) {
    case 'summary': return <Summary data={data}/>;
    case 'system': return <Rows items={[
      ['CPU',data?.cpu===undefined?'Medindo…':data.cpu+'%'],['RAM',data?data.ram+'%':'Medindo…'],
      ['Temperatura da CPU',unknown],['Temperatura da GPU',unknown],['GPU',unknown],['FPS',unknown],
    ]}/>;
    case 'pads': return <Rows items={data?.pads?.length ? data.pads.map(p=>[
      'P'+p.player, p.type===undefined?unknown:[padType[p.type]??'Tipo desconhecido',p.type>1 && p.level!==undefined?padLevel[p.level]:''].filter(Boolean).join(' · '),
    ]) : [['XInput','Nenhum controle conectado']]}/>;
    case 'battery': return <Rows items={[[data?.battery?.charging?'Carregando':'Nível',data?.battery?.percent===undefined?unknown:data.battery.percent+'%']]}/>;
    case 'network': return <Rows items={[
      ['Adaptador',data?.network?.kind ?? 'Consultando…'],
      ['Conexão',data?.network?.online===undefined?'Consultando…':data.network.online?'Online':'Offline'],
      ['Latência HTTPS',data?.network?.ms===undefined?unknown:data.network.ms+' ms'],
    ]}/>;
    case 'storage': return <Rows items={[
      ...(data?.disks?.length ? data.disks.map(d=>[d.label, bytes(d.free)+' livres de '+bytes(d.total)+(lowSpace(d,threshold)?' · pouco espaço':'')] as [string,string]) :
        [['Discos',data?.disks?'Nenhum disco disponível':'Consultando…']] as [string,string][]),
      ['Capturas',data?.folders?bytes(data.folders.captures):'Calculando…'],
      ['Backups de saves',data?.folders?bytes(data.folders.saves):'Calculando…'],
    ]}/>;
  }
}

const actions: [QuickAction,string][] = [
  ['lower','Volume −'],['raise','Volume +'],['mute','Mudo'],['capture','Captura de tela'],
  ['keyboard','Teclado virtual'],['mouse','Modo mouse'],['home','Ir para a Home'],
  ['settings','Configurações'],['discord','Discord'],['dnd','Não perturbe'],['hud','HUD compacto'],
  ['shelf','Conquistas'],
];

export function QuickPanel({ external, close, deviceMode }: {
  external?:boolean; close:()=>void; deviceMode?:(action:'mouse'|'keyboard')=>Promise<{error?:string}|undefined>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [data,setData] = useState<QuickMetrics>();
  const [settings,setSettings] = useState(defaultSettings);
  const [hud,setHud] = useState(false);
  const [error,setError] = useState('');
  const [leaving,setLeaving] = useState(false);
  const exitTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const busy = useRef(false);

  // O dialog mantém a navegação no painel e restaura o foco ao sair.
  useLayoutEffect(()=>{
    const el=dialog.current!;
    const previous=document.activeElement as HTMLElement|null;
    el.showModal();
    const focus=()=>{if(!el.contains(document.activeElement))focusByKey('quick-back',false);};
    focusByKey('quick-back',false);
    window.addEventListener('focus',focus);
    return ()=>{
      window.removeEventListener('focus',focus);
      el.close();
      if(previous?.isConnected)previous.focus({preventScroll:true});
      clearTimeout(exitTimer.current);
    };
  },[]);
  useEffect(()=>{
    let live=true;
    let timer:ReturnType<typeof setTimeout>;
    async function receive(command:'open'|'read'){
      try {
        const reply=await window.api.quick(command);
        if(!live)return;
        if(reply.metrics)setData(reply.metrics);
        if(reply.settings)setSettings(reply.settings);
        setHud(reply.hud===true);
        timer=setTimeout(()=>void receive('read'),(reply.settings?.quickInterval??2)*1000);
      } catch { if(live)setError('Não foi possível consultar o painel.'); }
    }
    void receive('open');
    return ()=>{live=false;clearTimeout(timer);void window.api.quick('close').catch(()=>{});};
  },[]);

  function leave() {
    if(leaving)return;
    setLeaving(true);
    exitTimer.current=setTimeout(close,matchMedia('(prefers-reduced-motion: reduce)').matches?0:160);
  }
  useLayoutEffect(()=>{
    const toggle=()=>leave();
    window.addEventListener('quick-close',toggle);
    const act=(a:Action)=>{
      if(document.querySelector('.system-confirm[open]'))return false;
      if(a==='back')leave();
      else if(a==='accept')activate();
      else if(a==='up'||a==='down'||a==='left'||a==='right')move(a);
      return true;
    };
    const off=onAction(act);
    const native=external?window.api.onPauseAction(act):undefined;
    return ()=>{off();native?.();window.removeEventListener('quick-close',toggle);};
  },[external,leaving,close]);

  async function run(action:QuickAction) {
    if(busy.current||leaving)return;
    busy.current=true;
    setError('');
    try {
      if ((action==='mouse'||action==='keyboard') && deviceMode) { const reply=await deviceMode(action); if(reply?.error)setError(reply.error); return; }
      const reply=await window.api.quick(action);
      if(reply.error){setError(reply.error);return;}
      if(reply.settings)setSettings(reply.settings);
      if(reply.hud!==undefined)setHud(reply.hud);
      if (['home','settings','discord','capture','mouse','keyboard','shelf'].includes(action))close();
    } catch { setError('Não foi possível aplicar a ação.'); }
    finally{busy.current=false;}
  }
  const visible=settings.quickLayout.order.filter(id=>!settings.quickLayout.hidden.includes(id) && (id!=='battery'||data?.battery));
  const groups=visible.filter(id=>Object.hasOwn(systemGroups,id)) as SystemGroup[];
  const other=(id:string)=>id==='wireless' ? <section key={id} data-quick-module="wireless">
      <h2>Wi-Fi e Bluetooth</h2><WirelessControls compact external={external}/>
    </section> : <section key={id} data-quick-module={id} data-nav={id==='actions'?undefined:''}
      data-nav-key={id==='actions'?undefined:'quick-read-'+id} tabIndex={id==='actions'?undefined:-1}>
      <h2>{quickNames[id as QuickModule]}</h2>
      {id==='actions'?<><div className="quick-buttons">{actions.map(([action,label])=>{
        // O painel dentro do launcher continua disponível em modo seguro.
        if (window.api.safeMode && (action === 'hud' || action === 'mouse' || action === 'keyboard' || action === 'discord')) return null;
        if (action === 'discord' && !settings.discordTab) return null;
        const pressed=action==='hud'?hud:action==='dnd'?settings.doNotDisturb:undefined;
        return <button key={action} data-nav data-nav-key={'quick-'+action} aria-pressed={pressed}
          disabled={(action==='capture'||action==='hud')&&!data?.game} onClick={()=>void run(action)}>
          {label}{pressed!==undefined&&<small>{pressed?'Ligado':'Desligado'}</small>}
        </button>;
      })}</div><ModButtons scope="quick"/></>:readout(id as QuickModule,data,settings.diskWarning)}
    </section>;
  return <dialog ref={dialog} className="quick-drawer" data-nav-layer data-leaving={leaving}
    data-dim={settings.quickDim} aria-labelledby="quick-title" onCancel={e=>{e.preventDefault();leave();}}
    onClick={e=>{if(e.target===e.currentTarget)leave();}} style={{'--panel-opacity':settings.quickOpacity+'%'} as React.CSSProperties}>
    <header><h1 id="quick-title">Acesso rápido</h1><button data-nav data-nav-key="quick-back" onClick={leave}>Voltar</button></header>
    {error && <p className="quick-error" role="alert">{error}</p>}
    {groups.length ? <SystemControls groups={groups} external={external} layout={visible} other={other}/> : visible.map(other)}
  </dialog>;
}

export function QuickPanelSettings({ toast }: {toast:(text:string,tone?:'info'|'ok'|'warn')=>void}) {
  const { quickLayout:layout } = useSettings();
  const [shortcut,setShortcut]=useState(defaultShortcuts.quick);
  useEffect(()=>{void window.api.controllers().then(config=>setShortcut(config.shortcuts.quick)).catch(()=>{});},[]);
  const pending=useRef(false);
  async function save(id:QuickModule, delta?:number) {
    if (pending.current || catalogReadOnly) return;
    const order=[...layout.order], hidden=[...layout.hidden];
    const index=order.indexOf(id);
    if (delta) {
      const next=index+delta;
      if(next<0||next>=order.length)return;
      [order[index],order[next]]=[order[next],order[index]];
    } else if(hidden.includes(id))hidden.splice(hidden.indexOf(id),1);
    else hidden.push(id);
    pending.current=true;
    try{await updateSettings({quickLayout:{order,hidden}});}
    catch{toast('Não foi possível salvar o painel.','warn');}
    finally{pending.current=false;}
  }
  return <section className="quick-settings">
    <h2>Painel de acesso rápido</h2>
    <p>{gestureNames[shortcut]} ou Ctrl+Shift+End</p>
    <Cycle k="quickInterval" label="Atualizar a cada" values={options.quickInterval} names={{1:'1 s',2:'2 s',5:'5 s'}} toast={toast}/>
    <Cycle k="quickOpacity" label="Opacidade do painel" values={options.quickOpacity} names={{70:'70%',85:'85%',100:'100%'}} toast={toast}/>
    <Toggle k="quickDim" label="Escurecer o fundo" toast={toast}/>
    {layout.order.map((id,i)=><div className="quick-order" key={id}>
      <button data-nav role="switch" aria-checked={!layout.hidden.includes(id)} data-nav-key={'quick-module-'+id}
        disabled={catalogReadOnly} onClick={()=>void save(id)}>{quickNames[id]} <small>{layout.hidden.includes(id)?'Oculto':'Visível'}</small></button>
      <button data-nav aria-label={'Subir '+quickNames[id]} aria-disabled={i===0} data-nav-key={'quick-up-'+id} onClick={()=>void save(id,-1)}>↑</button>
      <button data-nav aria-label={'Descer '+quickNames[id]} aria-disabled={i===layout.order.length-1} data-nav-key={'quick-down-'+id} onClick={()=>void save(id,1)}>↓</button>
    </div>)}
  </section>;
}

export function QuickHud() {
  const [metrics,setMetrics]=useState<QuickMetrics>();
  useEffect(()=>{
    const off=window.api.onHud(setMetrics);
    void window.api.hudState().then(data=>{if(data)setMetrics(data);});
    return off;
  },[]);
  return <aside className="quick-hud" aria-label="HUD compacto">
    <strong>{clock(new Date())}</strong>
    <span>CPU <b>{metrics?.cpu===undefined?'—':metrics.cpu+'%'}</b></span>
    <span>RAM <b>{metrics?metrics.ram+'%':'—'}</b></span>
    {metrics?.battery && <span>Bateria <b>{metrics.battery.percent===undefined?'—':metrics.battery.percent+'%'}</b></span>}
  </aside>;
}
