import { useEffect,useLayoutEffect,useRef,useState } from 'react';
import { focusByKey, activate, move } from '../lib/nav';
import { onAction,type Action } from '../lib/input';
import { Keyboard } from './Keyboard';
import type { WirelessChange,WirelessReply,WirelessState } from '../../shared/wireless';
import './wireless.css';

const security={open:'Aberta',wpa2:'WPA2 pessoal',wpa3:'WPA3 pessoal',other:'Gerencie no Windows'};

export function WirelessControls({external=false,compact=false}: {external?:boolean;compact?:boolean}) {
  const [data,setData]=useState<WirelessState>();
  const [adapter,setAdapter]=useState('');
  const [saved,setSaved]=useState(false);
  const [review,setReview]=useState<WirelessReply['review']>();
  const [keyboard,setKeyboard]=useState(false);
  const [secret,setSecret]=useState('');
  const [message,setMessage]=useState('');
  const [loading,setLoading]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const alive=useRef(false);
  const busy=useRef(false);
  const origin=useRef<HTMLElement|null>(null);
  const selected=data?.adapters.find(a=>a.name===adapter)??data?.adapters[0];

  useEffect(()=>{
    alive.current=true;
    if(!compact)void refresh();
    return ()=>{
      alive.current=false;
      void window.api.wireless('release').catch(()=>{});
    };
  },[compact]);

  async function refresh(){
    if(busy.current)return;
    busy.current=true;setLoading(true);setMessage('');
    try{
      const reply=await window.api.wireless('state');
      if(alive.current){
        if(reply.state)setData(reply.state);
        setMessage(reply.error??'');
      }
    }catch{if(alive.current)setMessage('Não foi possível consultar a rede.');}
    finally{busy.current=false;if(alive.current)setLoading(false);}
  }
  async function ask(change:WirelessChange){
    if(busy.current)return;
    busy.current=true;
    origin.current=document.activeElement as HTMLElement|null;
    try{
      const reply=await window.api.wireless('review',change);
      if(alive.current){setMessage(reply.error??'');setReview(reply.review);}
    }catch{if(alive.current)setMessage('Não foi possível preparar a operação.');}
    finally{busy.current=false;}
  }
  async function finish(confirmed:boolean){
    if(busy.current||!review)return;
    busy.current=true;
    const password=confirmed&&review.password?secret:undefined;
    setSecret('');
    setKeyboard(false);
    try{
      const reply=await window.api.wireless(confirmed?'confirm':'cancel',review.token,password);
      if(alive.current)setMessage(reply.error??reply.message??'');
    }catch{if(alive.current)setMessage('Não foi possível concluir a operação.');}
    finally{busy.current=false;if(alive.current)setReview(undefined);}
  }
  function stopKeyboard(){setKeyboard(false);}

  useLayoutEffect(()=>{
    const el=dialog.current;
    if(review&&el){
      if(!el.open)el.showModal();
      if(!keyboard)focusByKey('wireless-cancel',false);
    }else{
      el?.close();
      if(origin.current?.isConnected)origin.current.focus({preventScroll:true});
      origin.current=null;
    }
  },[review?.token,keyboard]);
  useLayoutEffect(()=>{
    if(!review||keyboard)return;
    function act(action:Action){
      if(action==='back')void finish(false);
      else if(action==='accept')activate();
      else if(action==='up'||action==='down'||action==='left'||action==='right')move(action);
      return true;
    }
    const off=onAction(act);
    const native=external?window.api.onPauseAction(act):undefined;
    return ()=>{off();native?.();};
  },[review,keyboard,secret,external]);

  const row=(id:string,label:string,run:()=>void,detail?:string,disabled=false)=>
    <button data-nav data-nav-key={'wireless-'+id} className="system-row" disabled={disabled} onClick={run}>
      <span>{label}</span>{detail&&<b>{detail}</b>}
    </button>;
  return <div className={compact?'wireless wireless-compact':'wireless'}>
    {row('refresh',loading?'Consultando…':'Atualizar Wi-Fi e Bluetooth',()=>void refresh(),undefined,loading)}
    {message&&<p role="status" className="system-message">{message}</p>}
    <div className="wireless-groups">
      <section className="system-card">
        <h2>Wi-Fi</h2>
        {data && !selected && <p>Nenhum adaptador Wi-Fi disponível.</p>}
        {selected&&<>
          <p className="wireless-connection">{selected.connection
            ? `Conectado a ${selected.connection.name}${selected.connection.signal===undefined?'':' · '+selected.connection.signal+'%'}`
            :'Wi-Fi desconectado'}</p>
          {data && data.adapters.length>1 && row('adapter','Adaptador',()=>setAdapter(data.adapters[(data.adapters.indexOf(selected)+1)%data.adapters.length].name),selected.name)}
          <nav aria-label="Listas do Wi-Fi">
            <button data-nav data-nav-key="wireless-nearby" aria-current={!saved} onClick={()=>setSaved(false)}>Disponíveis</button>
            <button data-nav data-nav-key="wireless-saved" aria-current={saved} onClick={()=>setSaved(true)}>Salvas</button>
          </nav>
          {saved ? <div className="wireless-list">
            {!selected.profiles.length&&<p>Nenhum perfil salvo.</p>}
            {selected.profiles.map((profile,i)=><div className="wireless-profile" key={profile.id}>
              {row('connect-'+i,profile.name,()=>void ask({kind:'connect',adapter:selected.id,id:profile.id}),'Conectar')}
              {row('forget-'+i,'Esquecer',()=>void ask({kind:'forget',adapter:selected.id,id:profile.id}))}
            </div>)}
          </div>:<div className="wireless-list">
            {!selected.scanAvailable?<p>Busca indisponível. O Windows pode exigir acesso à localização para este aplicativo.</p>:
              !selected.networks.length?<p>Nenhuma rede visível.</p>:null}
            {selected.networks.map((network,i)=><div key={network.id}>
              {row('join-'+i,network.name,()=>void ask({kind:'join',adapter:selected.id,id:network.id}),
                [security[network.security],network.signal===undefined?'':network.signal+'%'].filter(Boolean).join(' · '),network.security==='other')}
            </div>)}
          </div>}
        </>}
        {row('wifi-settings','Abrir configurações de Wi-Fi',()=>void ask({kind:'wifiSettings'}))}
      </section>
      <section className="system-card">
        <h2>Bluetooth</h2>
        {data?.bluetooth===null?<p>Informações indisponíveis neste PC.</p>:data?.bluetooth?.length?<ul className="wireless-devices">
          {data.bluetooth.map((device,i)=><li key={i}><span>{device.name}</span><b>{device.connected===null?'Estado desconhecido':device.connected?'Conectado':'Desconectado'}</b></li>)}
        </ul>:data?<p>Nenhum aparelho pareado.</p>:<p>Atualize para ver os aparelhos pareados.</p>}
        {row('bluetooth-settings','Parear nas Configurações do Windows',()=>void ask({kind:'bluetoothSettings'}))}
      </section>
    </div>
    <dialog ref={dialog} className={'system-confirm wireless-confirm'+(keyboard?' wireless-keyboard':'')}
      data-nav-layer={review?'':undefined} aria-labelledby="wireless-title"
      onCancel={e=>{e.preventDefault();if(keyboard)stopKeyboard();else void finish(false);}}>
      {review&&<>
        <h2 id="wireless-title">{review.label}</h2>
        {keyboard?<Keyboard value={secret} change={s=>setSecret(s.slice(0,64))} pad="secret" masked native={external} cancel={stopKeyboard}/>:<>
          {review.password&&row('password',secret?'Editar senha':'Digitar senha',()=>setKeyboard(true),secret?'••••••••':undefined)}
          <footer>
            {row('cancel','Cancelar',()=>void finish(false))}
            {row('confirm','Confirmar',()=>void finish(true),undefined,review.password&&secret.length<8)}
          </footer>
        </>}
      </>}
    </dialog>
  </div>;
}
