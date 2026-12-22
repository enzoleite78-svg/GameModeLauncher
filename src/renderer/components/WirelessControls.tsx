import { useEffect,useLayoutEffect,useRef,useState } from 'react';
import { focusByKey, activate, move } from '../lib/nav';
import { onAction,onNativeAction,type Action } from '../lib/input';
import { Keyboard } from './Keyboard';
import type { FoundDevice,WirelessChange,WirelessReply,WirelessState } from '../../shared/wireless';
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
  const [found,setFound]=useState<FoundDevice[]>();
  const [scanning,setScanning]=useState(false);
  const [working,setWorking]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const alive=useRef(false);
  const busy=useRef(false);
  const origin=useRef<HTMLElement|null>(null);
  const selected=data?.adapters.find(a=>a.name===adapter)??data?.adapters[0];

  useEffect(()=>{
    alive.current=true;
    void refresh();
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
  async function scan(){
    if(busy.current||scanning)return;
    setScanning(true);setMessage('');setFound(undefined);
    try{
      const reply=await window.api.wireless('scan');
      if(alive.current){setFound(reply.found);setMessage(reply.error??'');}
    }catch{if(alive.current)setMessage('Não foi possível procurar aparelhos.');}
    finally{if(alive.current)setScanning(false);}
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
    // Durante o pareamento, Cancelar interrompe o pedido em andamento, que então responde.
    if(working&&!confirmed){void window.api.wireless('cancel').catch(()=>{});return;}
    if(busy.current||!review)return;
    busy.current=true;
    const password=confirmed&&(review.password||review.pin)?secret:undefined;
    setSecret('');
    setKeyboard(false);
    setWorking(confirmed);
    let next:WirelessReply['review'];
    let done='';
    try{
      const reply=await window.api.wireless(confirmed?'confirm':'cancel',review.token,password);
      if(alive.current)setMessage(reply.error??reply.message??'');
      // O aparelho pode pedir um código: a mesma janela continua com a próxima etapa.
      next=reply.review;
      if(confirmed&&reply.message)done=reply.message;
    }catch{if(alive.current)setMessage('Não foi possível concluir a operação.');}
    finally{
      busy.current=false;
      if(alive.current){setWorking(false);setReview(next);}
    }
    if(alive.current&&done&&!next){
      setFound(undefined);
      await refresh();
      if(alive.current)setMessage(done);
    }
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
    const native=external?onNativeAction(act):undefined;
    return ()=>{off();native?.();};
  },[review,keyboard,secret,external,working]);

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
        {typeof data?.radio==='boolean'&&row('radio','Bluetooth',()=>void ask({kind:'radio',on:!data.radio}),data.radio?'Ligado':'Desligado')}
        {data?.bluetooth===null?<p>Informações indisponíveis neste PC.</p>:data?.bluetooth?.length?<ul className="wireless-devices">
          {data.bluetooth.map((device,i)=><li key={i}><span>{device.name}<small>{device.connected===null?'Estado desconhecido':device.connected?'Conectado':'Desconectado'}</small></span>
            {device.id&&row('unpair-'+i,'Remover',()=>void ask({kind:'unpair',id:device.id!}))}</li>)}
        </ul>:data?<p>Nenhum aparelho pareado.</p>:<p>Consultando…</p>}
        {data&&data.radio!==false&&data.bluetooth!==null&&<>
          {row('scan',scanning?'Procurando aparelhos…':'Procurar aparelhos',()=>void scan(),undefined,scanning)}
          {scanning&&<p>Deixe o controle ou fone em modo de pareamento (luz piscando). Leva uns 12 segundos.</p>}
          {found&&!found.length&&<p>Nenhum aparelho novo por perto.</p>}
          {found?.map((device,i)=><div key={device.id}>{row('pair-'+i,device.name,()=>void ask({kind:'pair',id:device.id}),'Parear')}</div>)}
        </>}
        {row('bluetooth-settings','Abrir no Windows',()=>void ask({kind:'bluetoothSettings'}))}
      </section>
    </div>
    <dialog ref={dialog} className={'system-confirm wireless-confirm'+(keyboard?' wireless-keyboard':'')}
      data-nav-layer={review?'':undefined} aria-labelledby="wireless-title"
      onCancel={e=>{e.preventDefault();if(keyboard)stopKeyboard();else void finish(false);}}>
      {review&&<>
        <h2 id="wireless-title">{review.label}</h2>
        {!keyboard&&review.note&&<p>{review.note}</p>}
        {!keyboard&&working&&<p role="status">Aguarde…</p>}
        {keyboard?<Keyboard value={secret} change={s=>setSecret(s.slice(0,64))} pad="secret" masked native={external} cancel={stopKeyboard}/>:<>
          {(review.password||review.pin)&&row('password',review.pin?secret?'Editar código':'Digitar código':secret?'Editar senha':'Digitar senha',()=>setKeyboard(true),secret?'••••••••':undefined)}
          <footer>
            {row('cancel','Cancelar',()=>void finish(false))}
            {row('confirm','Confirmar',()=>void finish(true),undefined,working||review.password&&secret.length<8||review.pin&&!secret)}
          </footer>
        </>}
      </>}
    </dialog>
  </div>;
}
