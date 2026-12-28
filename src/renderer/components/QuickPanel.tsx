import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { lowSpace } from '../../shared/storage';
import { fanText, ghz, gib } from '../../shared/meter';
import { MeterControls } from './MeterControls';
import { ModButtons } from './BackupControls';
import { AudioOutputs } from './AudioOutputs';
import { CloudPanel } from './CloudPanel';
import { WirelessControls } from './WirelessControls';
import { SystemControls,systemGroups,type SystemGroup } from './SystemControls';
import { defaultShortcuts, gestureNames } from '../../shared/controllers';
import { quickNames, type QuickAction, type PerformanceReadout, type QuickMetrics, type QuickModule } from '../../shared/quickPanel';
import { defaultSettings, options, type Settings } from '../../shared/settings';
import { onAction, onNativeAction, type Action } from '../lib/input';
import { useDesktopless } from '../lib/consoleMode';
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

function sensor(data:QuickMetrics|undefined, read:(p:PerformanceReadout)=>string|0|undefined) {
  return data?.performance ? read(data.performance) || unknown : 'Medindo…';
}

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
      ['Velocidade da CPU',sensor(data,p=>p.cpuMhz&&ghz(p.cpuMhz))],['Temperatura da CPU','O Windows não informa sem um driver extra'],
      ['GPU',sensor(data,p=>p.gpu===undefined?undefined:p.gpu+'%')],
      ['Memória de vídeo',sensor(data,p=>p.vram&&gib(p.vram.used)+(p.vram.total?' de '+gib(p.vram.total):''))],
      ['Temperatura da GPU',sensor(data,p=>p.gpuTemp&&p.gpuTemp+' °C')],['Velocidade da GPU',sensor(data,p=>p.gpuMhz&&ghz(p.gpuMhz))],
      ['Consumo da GPU',sensor(data,p=>p.gpuWatts&&p.gpuWatts+' W')],['Ventoinha da GPU',sensor(data,p=>p.fan&&fanText(p.fan))],['FPS',!data?.fps||data.fps.state==='off'?'Aparece com o medidor ligado num jogo':data.fps.state==='ready'?String(data.fps.fps):data.fps.state==='measuring'?'Medindo…':unknown],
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
  ['settings','Configurações'],['discord','Discord'],['dnd','Não perturbe'],
  ['shelf','Conquistas'],
];

// Abas laterais, como no Steam Deck. Cada módulo do layout do usuário pertence a uma aba.
const tabs = {
  inicio: ['Início', ['summary','actions'], 'M4 11.5 12 4.5l8 7M6 10v9.5h12V10'],
  controles: ['Controles', ['pads','battery'], 'M7.5 7.500h9a5 5 0 0 1 4.800 6.200l-.6 2.500a2.300 2.300 0 0 1-4 .9L15 15H9l-1.700 2.100a2.300 2.300 0 0 1-4-.9l-.6-2.500a5 5 0 0 1 4.800-6.200ZM8 9.800v3M6.500 11.300h3M16 10.300h.01M17.500 12h.01'],
  desempenho: ['Desempenho', ['meter','system','power'], 'M4 17a8.500 8.500 0 1 1 16 0M12 15l4-5'],
  tela: ['Tela e áudio', ['display','audio'], 'M3.500 5h17v11.500h-17zM8.500 20h7'],
  nuvem: ['Saves na nuvem', ['cloud'], 'M7.500 18.500a4 4 0 0 1-.6-7.950 5.500 5.500 0 0 1 10.600-.6A4.300 4.300 0 0 1 17 18.500ZM12 15.800v-4.300M10 13.300l2-2 2 2'],
  rede: ['Rede', ['wireless','network'], 'M4 10a11.500 11.500 0 0 1 16 0M7 13.200a7.200 7.200 0 0 1 10 0M10 16.300a3 3 0 0 1 4 0M12 19h.01'],
  sistema: ['Sistema', ['console','storage'], 'M12 3.500v8M7 6.500a7.500 7.500 0 1 0 10 0'],
} as const;
export type QuickTab = keyof typeof tabs;
let lastTab: QuickTab = 'inicio';
/** Escolhe a aba da próxima abertura do painel. */
export function quickTab(id: QuickTab) { lastTab = id; }

export function QuickPanel({ external, close, deviceMode }: {
  external?:boolean; close:()=>void; deviceMode?:(action:'mouse'|'keyboard')=>Promise<{error?:string}|undefined>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab,setTab] = useState<QuickTab>(lastTab);
  const body = useRef<HTMLDivElement>(null);
  const [data,setData] = useState<QuickMetrics>();
  const [settings,setSettings] = useState(defaultSettings);
  const [error,setError] = useState('');
  const [leaving,setLeaving] = useState(false);
  const exitTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const busy = useRef(false);
  const desktopless = useDesktopless();

  // O dialog mantém a navegação no painel e restaura o foco ao sair.
  useLayoutEffect(()=>{
    const el=dialog.current!;
    const previous=document.activeElement as HTMLElement|null;
    // showModal foca o primeiro botão da lateral, e o foco troca de aba: repõe a aba pedida.
    const wanted=lastTab;
    el.showModal();
    show(wanted);
    const focus=()=>{if(!el.contains(document.activeElement))focusByKey('quick-tab-'+lastTab,false)||focusByKey('quick-back',false);};
    focus();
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
      const here=(document.activeElement as HTMLElement|null)?.dataset.navKey??'';
      if(a==='back')leave();
      else if(a==='lb'||a==='rb'){
        const all=[...dialog.current!.querySelectorAll<HTMLElement>('.quick-rail [data-tab]')].map(e=>e.dataset.tab as QuickTab);
        const next=all[(all.indexOf(lastTab)+(a==='rb'?1:-1)+all.length)%all.length];
        show(next);focusByKey('quick-tab-'+next,false);
      }
      // Na lateral, A ou direita entra na aba; na aba, esquerda na borda volta para a lateral.
      else if(here.startsWith('quick-tab-')&&(a==='accept'||a==='right'))enterTab();
      else if(a==='accept')activate();
      else if(a==='up'||a==='down'||a==='left'||a==='right')move(a);
      return true;
    };
    const off=onAction(act);
    const native=external?onNativeAction(act):undefined;
    return ()=>{off();native?.();window.removeEventListener('quick-close',toggle);};
  },[external,leaving,close]);

  function show(id:QuickTab){
    lastTab=id;setTab(id);
    body.current?.scrollTo(0,0);
  }
  function enterTab(){
    const first=body.current?.querySelector<HTMLElement>('[data-nav]:not([disabled])');
    if(first?.dataset.navKey)focusByKey(first.dataset.navKey,false);
  }

  async function run(action:QuickAction) {
    if(busy.current||leaving)return;
    busy.current=true;
    setError('');
    try {
      if ((action==='mouse'||action==='keyboard') && deviceMode) { const reply=await deviceMode(action); if(reply?.error)setError(reply.error); return; }
      const reply=await window.api.quick(action);
      if(reply.error){setError(reply.error);return;}
      if(reply.settings)setSettings(reply.settings);
      if (['home','settings','discord','capture','mouse','keyboard','shelf'].includes(action))close();
    } catch { setError('Não foi possível aplicar a ação.'); }
    finally{busy.current=false;}
  }
  // Sem a área de trabalho, o caminho de volta aparece primeiro, mesmo com o módulo oculto.
  const allowed=settings.quickLayout.order.filter(id=>(!settings.quickLayout.hidden.includes(id) || id==='console'&&desktopless) && (id!=='battery'||data?.battery));
  const inTab=(id:QuickTab)=>allowed.filter(m=>(tabs[id][1] as readonly QuickModule[]).includes(m)).sort((a,b)=>desktopless?+(b==='console')-+(a==='console'):0);
  const shown=(Object.keys(tabs) as QuickTab[]).filter(id=>inTab(id).length);
  const current=shown.includes(tab)?tab:shown[0];
  const visible=current?inTab(current):[];
  const groups=visible.filter(id=>Object.hasOwn(systemGroups,id)) as SystemGroup[];
  const other=(id:string)=>id==='cloud' ? <div key={id} data-quick-module="cloud"><CloudPanel external={external}/></div> : id==='wireless' ? <section key={id} data-quick-module="wireless">
      <h2>Wi-Fi e Bluetooth</h2><WirelessControls compact external={external}/>
    </section> : id==='meter' ? <section key={id} data-quick-module="meter">
      <h2>{quickNames.meter}</h2><MeterControls settings={settings} onSettings={setSettings}/>
    </section> : <section key={id} data-quick-module={id} data-nav={id==='actions'?undefined:''}
      data-nav-key={id==='actions'?undefined:'quick-read-'+id} tabIndex={id==='actions'?undefined:-1}>
      <h2>{quickNames[id as QuickModule]}</h2>
      {id==='actions'?<><AudioOutputs scope="quick"/><div className="quick-buttons">{actions.map(([action,label])=>{
        // O painel dentro do launcher continua disponível em modo seguro.
        if (window.api.safeMode && (action === 'mouse' || action === 'keyboard' || action === 'discord')) return null;
        if (action === 'discord' && !settings.discordTab) return null;
        const pressed=action==='dnd'?settings.doNotDisturb:undefined;
        return <button key={action} data-nav data-nav-key={'quick-'+action} aria-pressed={pressed}
          disabled={action==='capture'&&!data?.game} onClick={()=>void run(action)}>
          {label}{pressed!==undefined&&<small>{pressed?'Ligado':'Desligado'}</small>}
        </button>;
      })}</div><ModButtons scope="quick"/></>:readout(id as QuickModule,data,settings.diskWarning)}
    </section>;
  return <dialog ref={dialog} className="quick-drawer" data-nav-layer data-leaving={leaving}
    data-dim={settings.quickDim} aria-labelledby="quick-title" onCancel={e=>{e.preventDefault();leave();}}
    onClick={e=>{if(e.target===e.currentTarget)leave();}} style={{'--panel-opacity':settings.quickOpacity+'%'} as React.CSSProperties}>
    <nav className="quick-rail" aria-label="Abas do acesso rápido">
      {shown.map(id=><button key={id} data-nav data-nav-group="quick-rail" data-nav-key={'quick-tab-'+id} data-tab={id} aria-label={tabs[id][0]} title={tabs[id][0]}
        aria-current={current===id?'page':undefined} onClick={()=>show(id)}
        onFocus={()=>{if(document.documentElement.dataset.input!=='mouse')show(id);}}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={tabs[id][2]}/></svg></button>)}
      <button data-nav data-nav-group="quick-rail" data-nav-key="quick-back" aria-label="Fechar" title="Fechar" onClick={leave}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
    </nav>
    <div className="quick-body" ref={body}>
      <header><h1 id="quick-title">{current?tabs[current][0]:'Acesso rápido'}</h1><time>{clock(new Date())}</time></header>
      {error && <p className="quick-error" role="alert">{error}</p>}
      {!current&&<p>Todos os módulos estão ocultos. Reative nas Configurações, em Acesso rápido.</p>}
      {groups.length ? <SystemControls key={current} groups={groups} external={external} layout={visible} other={other}/> : visible.map(other)}
    </div>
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
