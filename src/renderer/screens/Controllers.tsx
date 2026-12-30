import { useEffect,useLayoutEffect,useRef,useState } from 'react';
import {
  actions, controllerFamily, deviceFamily, deviceKey, deviceProfile, isXInput, defaultControllers, defaultProfile, families, gestureNames, gestures,
  physicalButton, physicalLabel, profileFor, remap, shortcutActions, standard,
  type ControllerProfile, type Controllers as Configuration, type ControllerStatus, type DeviceChoice, type Family, type Shortcuts,
} from '../../shared/controllers';
import { options } from '../../shared/settings';
import type { HidPadStatus } from '../../shared/types';
import { activeController, configureControllers } from '../lib/input';
import { focusByKey } from '../lib/nav';
import { pulse } from '../lib/haptics';
import { useSettings } from '../lib/settings';
import { catalogReadOnly } from '../lib/store';
import { Modal,TextPad } from '../components/Modal';
import { ExtraButtonsPanel } from '../components/Gameplay';
import { EmulatorPadsTab } from '../components/EmulatorPads';
import { Cycle,Toggle } from '../components/SettingRows';
import './controllers.css';

export type ControlTab = 'profiles'|'tester'|'remap'|'extras'|'emulators';
const labels:Record<Family,string>={xbox:'Xbox',playstation:'PlayStation',nintendo:'Nintendo',generic:'Genérico'};
const tabs:Record<ControlTab,string>={profiles:'Perfis',tester:'Testador',remap:'Remapeamento',extras:'Botões extras',emulators:'Emuladores'};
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
  const familyOf=(r:Reading)=>deviceFamily(config,r.id,r.index);
  const nameOf=(r:Reading)=>config.devices?.[deviceKey(r.id,r.index)]?.name;
  const tester=raw ? deviceProfile(config,familyOf(raw),isXInput(raw.id)) : profile;
  const selectedKey=raw && deviceKey(raw.id,raw.index);
  const chosen=selectedKey ? config.devices?.[selectedKey] : undefined;
  const [naming,setNaming]=useState<string>();
  function saveDevice(change:DeviceChoice){
    if(!selectedKey)return;
    const next:DeviceChoice={...chosen,...change};
    if(!next.name)delete next.name;
    if(!next.family)delete next.family;
    const devices={...config.devices};
    if(Object.keys(next).length)devices[selectedKey]=next;else delete devices[selectedKey];
    void save({...config,devices});
  }

  return <main className="screen scroll controller-screen" data-nav-layer>
    <header><div><h1>Controles</h1><p>Ajustes e diagnóstico de P1 a P4</p></div>
      <button data-nav data-nav-key="control-back" onClick={back}>Voltar</button></header>
    <nav className="control-tabs" aria-label="Controles">{Object.entries(tabs).map(([id,label])=>
      <button data-nav data-nav-key={'control-tab-'+id} key={id} aria-current={tab===id} onClick={()=>changeTab(id as ControlTab)}>{label}</button>)}</nav>
    <div className="control-devices">{[0,1,2,3].map(index=>{
      const device=readings.find(p=>p.index===index);
      return <button data-nav data-nav-key={'control-player-'+index} key={index} aria-pressed={selected===index} onClick={()=>{
        select(index);
        if(device)setFamily(familyOf(device));
      }}>
        <strong>P{index+1} {device?.active&&<small>Ativo</small>}</strong>
        <span>{device?nameOf(device)??device.id:'Desconectado'}</span>
        {device&&<small>{labels[familyOf(device)]} · {device.type===1?'Com fio':device.level===undefined?'Bateria indisponível':
          (device.type===2?'Pilhas':device.type===3?'Recarregável':'Bateria')+' · '+(batteryLevel[device.level]??'Nível desconhecido')}</small>}
      </button>;
    })}</div>
    {raw&&<section className="control-identity" aria-label={'Controle P'+(selected+1)}>
      <button data-nav data-nav-key="control-name" disabled={catalogReadOnly} onClick={()=>setNaming(chosen?.name??'')}>
        Nome do controle <b>{chosen?.name??'Dar um nome'}</b></button>
      <button data-nav data-nav-key="control-type" disabled={catalogReadOnly} onClick={()=>{
        const list=[undefined,...families];
        const next=list[(list.indexOf(chosen?.family)+1)%list.length];
        saveDevice({family:next});setFamily(next??controllerFamily(raw.id));
      }}>Tipo <b>{chosen?.family?labels[chosen.family]:'Automático · '+labels[controllerFamily(raw.id)]} ›</b></button>
      <p>{physicalLabel(familyOf(raw),physicalButton(tester,'accept'),isXInput(raw.id))} seleciona · {physicalLabel(familyOf(raw),physicalButton(tester,'back'),isXInput(raw.id))} volta</p>
    </section>}
    {naming!==undefined&&<Modal initial="key-0" close={()=>{setNaming(undefined);requestAnimationFrame(()=>focusByKey('control-name',false));}}>
      <h2 id="folder-title">Nome do controle P{selected+1}</h2>
      <TextPad value={naming} change={text=>setNaming(text.replace(/[\x00-\x1f]/g,'').slice(0,40))} cancel={()=>{
        saveDevice({name:naming.trim()||undefined});
        setNaming(undefined);requestAnimationFrame(()=>focusByKey('control-name',false));
      }}/>
    </Modal>}
    {error&&<p role="alert" className="control-error">{error}</p>}
    {tab==='emulators'?<EmulatorPadsTab toast={setError}/>:tab==='extras'?window.api.safeMode?<p className="setting-note">Indisponível no modo seguro.</p>:<><div className="extras-switch"><Toggle k="extraButtons" label="Usar os botões extras nos jogos do Retrô" hint="A função é gravada no controle só durante o jogo. Antes da primeira vez, a configuração inteira dele é copiada." toast={setError}/></div>
      <ExtraButtonsPanel/></>:tab==='tester'?<><section className="control-card control-tester">
      <h2>Testador · P{selected+1}</h2>
      <div className="control-sticks">
        <Stick title="Esquerdo" x={raw?.axes[0]??0} y={raw?.axes[1]??0} zone={tester.stick}/>
        <Stick title="Direito" x={raw?.axes[2]??0} y={raw?.axes[3]??0} zone={tester.stick}/>
      </div>
      <p>Zona morta do analógico · {tester.stick.toLocaleString('pt-BR')}</p>
      <div className="control-test-buttons">{[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16].map(i=>
        <span key={i} data-button={i} data-pressed={(raw?.buttons[i]??0)>(i===6||i===7?tester.trigger:.5)}>
          {({6:'LT',7:'RT',10:'L3',11:'R3',12:'↑',13:'↓',14:'←',15:'→',16:'Guide'} as Record<number,string>)[i]??physicalLabel(raw?familyOf(raw):family,i,raw?isXInput(raw.id):false)}
        </span>)}</div>
      <button data-nav data-nav-key="control-test-vibration" onClick={()=>pulse('select')}>Testar vibração</button>
      <GuideTest/>
    </section>
    <DirectSection demo={demo} toast={setError}/></>:<>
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
            Selecionar / Voltar <b>{physicalLabel(family,physicalButton(profile,'accept'))} / {physicalLabel(family,physicalButton(profile,'back'))}</b>
          </button>
          <Toggle k="haptics" label="Vibração" words={['Ligada','Desligada']} toast={setError}/>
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

const directNames={dualsense:'DualSense','switch-pro':'Switch Pro'};
const demoDirect:HidPadStatus[]=[{key:'dualsense:demo',kind:'dualsense',name:'DualSense',player:5,bluetooth:true,calibrated:true,
  motion:{gyro:[12.4,-3.1,0.6],accel:[0.18,-0.42,0.88]}}];

/**
 * v1.2 (C2): leitura direta de DualSense e Switch Pro. A inclinação vem do acelerômetro (gravidade);
 * as barras mostram a rotação do giroscópio em °/s. "Calibrar" mede 2 s parado e guarda o desvio.
 */
function DirectSection({demo,toast}:{demo:boolean;toast:(text:string)=>void}) {
  const {hidDirect}=useSettings();
  const [list,setList]=useState<HidPadStatus[]>([]);
  const [chosen,choose]=useState(0);
  const [note,setNote]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    if(demo){setList(demoDirect);return;}
    if(!hidDirect){setList([]);return;}
    let live=true;
    const read=async()=>{const value=await window.api.hidStatus().catch(()=>[]);if(live)setList(value);};
    void read();
    const timer=setInterval(()=>void read(),33);
    return ()=>{live=false;clearInterval(timer);};
  },[demo,hidDirect]);
  const pad=list[Math.min(chosen,list.length-1)];
  const m=pad?.motion;
  const [ax,ay,az]=m?.accel??[0,0,1];
  const pitch=Math.atan2(ay,Math.hypot(ax,az))*180/Math.PI, roll=Math.atan2(-ax,az)*180/Math.PI;
  return <section className="control-card control-direct">
    <h2>Leitura direta · DualSense e Switch Pro</h2>
    <p>Com a opção ligada, esses controles abrem o pause e o painel por cima do jogo, como os de Xbox, e mostram o giroscópio aqui.
      O Switch Pro recebe dois comandos para ligar os sensores; se a Steam também estiver usando o controle, desligue se algo estranhar.</p>
    <Toggle k="hidDirect" label="Leitura direta de DualSense e Switch" words={['Ligada','Desligada']} toast={toast}/>
    {(hidDirect||demo)&&(!list.length?<p className="control-direct-empty">Nenhum DualSense ou Switch Pro encontrado. Conecte por USB ou Bluetooth.</p>:<>
      <div className="control-direct-pads">{list.map((p,i)=><button key={p.key} data-nav data-nav-key={'control-direct-'+i} aria-pressed={p===pad}
        onClick={()=>{choose(i);setNote('');}}>
        <strong>P{p.player} · {directNames[p.kind]}</strong><small>{p.bluetooth?'Bluetooth':'USB'}{p.calibrated?' · calibrado':''}</small></button>)}</div>
      {m?<div className="control-motion">
        <div className="control-tilt" aria-label={'Inclinação: frente '+Math.round(pitch)+'°, lado '+Math.round(roll)+'°'}>
          <i style={{transform:`rotateX(${pitch.toFixed(1)}deg) rotateY(${roll.toFixed(1)}deg)`}}/>
        </div>
        <div className="control-gyro">{(['Inclinar','Girar','Rolar'] as const).map((label,i)=>{
          const v=m.gyro[i];
          return <div key={label}><span>{label}</span><b><i style={{width:Math.min(50,Math.abs(v)/4)+'%',[v<0?'right':'left']:'50%'}}/></b>
            <small>{Math.round(v)} °/s</small></div>;
        })}</div>
        <p className="control-accel">Acelerômetro: {m.accel.map(v=>v.toFixed(2)).join(' · ')} g</p>
      </div>:<p className="control-direct-empty">Este controle ainda não enviou dados dos sensores.</p>}
      {pad&&<div className="control-direct-actions">
        <button data-nav data-nav-key="control-calibrate" disabled={busy||!m||demo} onClick={async()=>{
          setBusy(true);setNote('Deixe o controle parado numa mesa…');
          const r=await window.api.hidCalibrate(pad.key).catch(()=>({ok:false}));
          setBusy(false);
          setNote(r.ok?'Giroscópio calibrado.':'O controle se mexeu ou parou de responder. Apoie numa mesa e tente de novo.');
        }}>{busy?'Calibrando… (2 s)':'Calibrar giroscópio'}</button>
        {pad.calibrated&&<button data-nav data-nav-key="control-calibrate-forget" disabled={busy||demo}
          onClick={async()=>{await window.api.hidForget(pad.key).catch(()=>{});setNote('Calibração apagada.');}}>Apagar calibração</button>}
        {note&&<p aria-live="polite">{note}</p>}
      </div>}
    </>)}
  </section>;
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
