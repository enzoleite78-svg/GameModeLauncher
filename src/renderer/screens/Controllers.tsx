import { useEffect,useLayoutEffect,useRef,useState } from 'react';
import {
  actions, controllerFamily, defaultControllers, defaultProfile, families, gestureNames, gestures,
  physicalButton, physicalLabel, profileFor, remap, shortcutActions, standard,
  type ControllerProfile, type Controllers as Configuration, type ControllerStatus, type Family, type Shortcuts,
} from '../../shared/controllers';
import { options } from '../../shared/settings';
import { activeController, configureControllers } from '../lib/input';
import { focusByKey } from '../lib/nav';
import { pulse } from '../lib/haptics';
import { useSettings } from '../lib/settings';
import { catalogReadOnly } from '../lib/store';
import { Cycle,Toggle } from '../components/SettingRows';
import './controllers.css';

export type ControlTab = 'profiles'|'tester'|'remap';
const labels:Record<Family,string>={xbox:'Xbox',playstation:'PlayStation',nintendo:'Nintendo',generic:'Genérico'};
const tabs:Record<ControlTab,string>={profiles:'Perfis',tester:'Testador',remap:'Remapeamento'};
const buttonNames=['Confirmar','Voltar','Ação X','Ação Y','Ombro esquerdo','Ombro direito','Selecionar','Iniciar'];
const shortcuts={pause:'Menu de pause',quick:'Acesso rápido',mouse:'Modo mouse'};
const strength={low:'Baixa',normal:'Normal',high:'Alta'};
const batteryLevel=['Vazia','Baixa','Média','Cheia'];
type Reading={index:number;id:string;axes:number[];buttons:number[];active:boolean;type?:number;level?:number};

function Stick({title,x,y,zone}:{title:string;x:number;y:number;zone:number}) {
  const clamp=(n:number)=>Math.min(1,Math.max(-1,n));
  return <figure className="control-stick"><div className="stick-disc">
    <div className="stick-zone" style={{width:zone*100+'%',height:zone*100+'%'}}/>
    <i style={{left:50+clamp(x)*45+'%',top:50+clamp(y)*45+'%'}}/>
  </div><figcaption>{title}</figcaption></figure>;
}

export function ControllerScreen({tab,changeTab,back,demo}:{
  tab:ControlTab;changeTab:(tab:ControlTab)=>void;back:()=>void;demo:boolean;
}) {
  const [config,setConfig]=useState(defaultControllers);
  const [family,setFamily]=useState<Family>('xbox');
  const [draft,setDraft]=useState<Shortcuts>();
  const [selected,select]=useState(0);
  const [readings,setReadings]=useState<Reading[]>([]);
  const [status,setStatus]=useState<ControllerStatus[]>([]);
  const [error,setError]=useState('');
  const pending=useRef(false);
  const settings=useSettings();
  const profile=config.profiles[family] ?? {...defaultProfile(family),speed:settings.mouseSpeed,
    ...(settings.repeat==='slow'?{delay:520,interval:150}:settings.repeat==='fast'?{delay:260,interval:55}:{})};

  useEffect(()=>{
    let live=true;
    void window.api.controllers().then(value=>{if(live)setConfig(value);}).catch(()=>{if(live)setError('Perfis indisponíveis.');});
    const off=window.api.onControllers(setConfig);
    return ()=>{live=false;off();};
  },[]);
  useLayoutEffect(()=>{focusByKey('control-tab-'+tab,false);},[tab]);
  useEffect(()=>{
    let live=true;
    const read=async()=>{
      const result=await window.api.controllerStatus().catch(()=>[]);
      if(live)setStatus(result);
    };
    if(demo)return;
    void read();
    const timer=setInterval(()=>void read(),700);
    return ()=>{live=false;clearInterval(timer);};
  },[demo]);

  useEffect(()=>{
    // Amostra a entrada bruta somente com esta tela montada. O testador atualiza os eixos a 60 Hz.
    const sample=()=>{
      if(demo){
        setReadings([{index:0,id:'Xbox (demonstração)',axes:[.5,-.3,.25,.5],buttons:[1,0,0,1,0,0,.5,.2],active:true,type:2,level:3}]);
        return;
      }
      const pads=[...(navigator.getGamepads?.()??[])].filter(p=>p?.connected&&p.index<4);
      const list:Reading[]=pads.flatMap(p=>{
        if(!p)return [];
        const native=controllerFamily(p.id)==='xbox'?status.find(s=>s.player===p.index+1):undefined;
        return [{index:p.index,id:p.id,axes:[...p.axes],buttons:[...p.buttons].map(b=>b.value),
          active:activeController()===p.index || activeController()===undefined && !!native?.active,type:native?.type,level:native?.level}];
      });
      for(const p of status)if(!list.some(r=>r.index===p.player-1)){
        list.push({index:p.player-1,id:'Xbox compatível com XInput',axes:p.axes??[],buttons:p.buttons??[],...p});
      }
      setReadings(list);
    };
    sample();
    const timer=setInterval(sample,tab==='tester'?16:250);
    return ()=>clearInterval(timer);
  },[demo,status,tab]);

  async function save(next:Configuration) {
    if(pending.current||catalogReadOnly)return false;
    pending.current=true;
    try{
      const saved=await window.api.saveControllers(next);
      setConfig(saved);
      configureControllers(saved);
      setError('');
      return true;
    }catch{setError('Não foi possível salvar. Cada função precisa de um atalho diferente.');return false;}
    finally{pending.current=false;}
  }
  const patch=(value:Partial<ControllerProfile>)=>void save({...config,profiles:{...config.profiles,[family]:{...profile,...value}}});
  function numberRow(key:'stick'|'trigger'|'delay'|'interval'|'speed'|'exponent',title:string,values:number[],unit='') {
    return <button data-nav data-nav-key={'control-'+key} disabled={catalogReadOnly} onClick={()=>
      patch({[key]:values[(values.indexOf(profile[key])+1)%values.length]})}>
      <span>{title}</span><b>{profile[key].toLocaleString('pt-BR')}{unit}</b>
    </button>;
  }
  const raw=readings.find(p=>p.index===selected);
  const tester=raw ? profileFor(config,controllerFamily(raw.id)) : profile;

  return <main className="screen scroll controller-screen" data-nav-layer>
    <header><div><h1>Controles</h1><p>Ajustes e diagnóstico de P1 a P4</p></div>
      <button data-nav data-nav-key="control-back" onClick={back}>Voltar</button></header>
    <nav className="control-tabs" aria-label="Controles">{Object.entries(tabs).map(([id,label])=>
      <button data-nav data-nav-key={'control-tab-'+id} key={id} aria-current={tab===id} onClick={()=>changeTab(id as ControlTab)}>{label}</button>)}</nav>
    <div className="control-devices">{[0,1,2,3].map(index=>{
      const device=readings.find(p=>p.index===index);
      return <button data-nav data-nav-key={'control-player-'+index} key={index} aria-pressed={selected===index} onClick={()=>{
        select(index);
        if(device)setFamily(controllerFamily(device.id));
      }}>
        <strong>P{index+1} {device?.active&&<small>Ativo</small>}</strong>
        <span>{device?.id??'Desconectado'}</span>
        {device&&<small>{labels[controllerFamily(device.id)]} · {device.type===1?'Com fio':device.level===undefined?'Bateria indisponível':
          (device.type===2?'Pilhas':device.type===3?'Recarregável':'Bateria')+' · '+(batteryLevel[device.level]??'Nível desconhecido')}</small>}
      </button>;
    })}</div>
    {error&&<p role="alert" className="control-error">{error}</p>}
    {tab==='tester'?<section className="control-card control-tester">
      <h2>Testador · P{selected+1}</h2>
      <div className="control-sticks">
        <Stick title="Esquerdo" x={raw?.axes[0]??0} y={raw?.axes[1]??0} zone={tester.stick}/>
        <Stick title="Direito" x={raw?.axes[2]??0} y={raw?.axes[3]??0} zone={tester.stick}/>
      </div>
      <p>Zona morta do analógico · {tester.stick.toLocaleString('pt-BR')}</p>
      <div className="control-test-buttons">{[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16].map(i=>
        <span key={i} data-button={i} data-pressed={(raw?.buttons[i]??0)>(i===6||i===7?tester.trigger:.5)}>
          {({6:'LT',7:'RT',10:'L3',11:'R3',12:'↑',13:'↓',14:'←',15:'→',16:'Guide'} as Record<number,string>)[i]??physicalLabel(raw?controllerFamily(raw.id):family,i)}
        </span>)}</div>
      <button data-nav data-nav-key="control-test-vibration" onClick={()=>pulse('select')}>Testar vibração</button>
      <GuideTest/>
    </section>:<>
      <button className="control-family" data-nav data-nav-key="control-family" onClick={()=>setFamily(families[(families.indexOf(family)+1)%families.length])}>
        Perfil em edição <b>{labels[family]} ›</b>
      </button>
      {tab==='profiles'?<div className="control-columns">
        <section className="control-card"><h2>Resposta</h2>
          {numberRow('stick','Zona morta dos analógicos',[.05,.1,.15,.2,.25,.3,.35,.4])}
          {numberRow('trigger','Zona morta dos gatilhos',[.05,.1,.15,.2,.25,.3,.35,.4])}
          {numberRow('delay','Atraso inicial',[260,360,440,520,650],' ms')}
          {numberRow('interval','Intervalo de repetição',[55,85,115,150,200],' ms')}
          {numberRow('speed','Sensibilidade do modo mouse',[8,16,24,32,40])}
          {numberRow('exponent','Curva do modo mouse',[1,1.5,2,2.5,3])}
        </section>
        <section className="control-card"><h2>Confirmação e vibração</h2>
          <button data-nav data-nav-key="control-confirm" disabled={catalogReadOnly} onClick={()=>patch({confirm:profile.confirm==='xbox'?'nintendo':'xbox'})}>
            Confirmar / Voltar <b>{profile.confirm==='xbox'?'Xbox':'Nintendo'}</b>
          </button>
          <Toggle k="haptics" label="Vibração" toast={setError}/>
          <Cycle k="hapticStrength" label="Força" values={options.hapticStrength} names={strength} toast={setError}/>
        </section>
      </div>:<div className="control-columns">
        <section className="control-card"><h2>Botões da interface</h2>
          <p>O remapeamento vale só dentro do launcher. Os jogos mantêm seus controles.</p>
          {actions.map((action,i)=>{
            const button=physicalButton(profile,action);
            return <button key={action} data-nav data-nav-key={'control-map-'+action} disabled={catalogReadOnly} onClick={()=>
              patch(remap(profile,action,standard[((standard as readonly number[]).indexOf(button)+1)%standard.length]))}>
              {buttonNames[i]} <b>{physicalLabel(family,button)} ›</b>
            </button>;
          })}
          <button data-nav data-nav-key="control-reset" disabled={catalogReadOnly} onClick={()=>void save({...config,profiles:{...config.profiles,[family]:defaultProfile(family)}})}>Restaurar padrão</button>
        </section>
        <section className="control-card"><h2>Atalhos XInput</h2>
          {shortcutActions.map(action=><button key={action} data-nav data-nav-key={'control-shortcut-'+action} disabled={catalogReadOnly}
            onClick={()=>{
              const current=draft??config.shortcuts;
              const next=gestures[(gestures.indexOf(current[action])+1)%gestures.length];
              setDraft({...current,[action]:next});
              setError('');
            }}>{shortcuts[action]} <b>{gestureNames[(draft??config.shortcuts)[action]]} ›</b></button>)}
          <button data-nav data-nav-key="control-shortcuts-save" disabled={catalogReadOnly||!draft} onClick={()=>{
            if(!draft)return;
            if(new Set(Object.values(draft)).size!==3){setError('Atalho já em uso. Escolha uma combinação diferente para cada função.');return;}
            void save({...config,shortcuts:draft}).then(ok=>{if(ok)setDraft(undefined);});
          }}>Salvar atalhos</button>
          <button data-nav data-nav-key="control-shortcuts-reset" disabled={catalogReadOnly} onClick={()=>{
            setDraft(undefined);void save({...config,shortcuts:defaultControllers.shortcuts});
          }}>Restaurar atalhos</button>
        </section>
      </div>}
    </>}
  </main>;
}

const guideResults = {
  ok: 'O launcher recebeu o Guide. Tudo certo.',
  'no-pad': 'Nenhum controle XInput conectado.',
  missed: 'O Guide não chegou. Confira se o controle está no modo XInput e tente de novo.',
  unavailable: 'Teste indisponível neste modo.',
} as const;

/** v1.1 (C7): verifica se o Steam Input está capturando o Guide e explica como liberar. */
function GuideTest() {
  const [state, setState] = useState<'idle' | 'waiting' | Awaited<ReturnType<typeof window.api.guideTest>>>('idle');
  return <div className="guide-test" aria-live="polite">
    <button data-nav data-nav-key="control-guide-test" disabled={state === 'waiting'}
      onClick={() => { setState('waiting'); void window.api.guideTest().then(setState).catch(() => setState('unavailable')); }}>
      {state === 'waiting' ? 'Aperte o Guide agora… (10 s)' : 'Testar o botão Guide'}
    </button>
    {state === 'captured' ? <div className="guide-help" role="alert">
      <b>A Steam está capturando o Guide.</b>
      <ol>
        <li>Na Steam, abra Configurações → Controle.</li>
        <li>Em "Botão Guide foca a Steam", desligue a opção (o nome pode variar conforme a versão).</li>
        <li>Se preferir manter o Steam Input, use o atalho do controle configurado em Atalhos XInput para abrir o menu do launcher.</li>
      </ol>
    </div> : state !== 'idle' && state !== 'waiting' && <p>{guideResults[state]}</p>}
  </div>;
}
