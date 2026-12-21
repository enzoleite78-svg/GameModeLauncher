import { useEffect, useState } from 'react';
import type { FriendsResult, NewsKind, NewsResult } from '../../shared/social';
import { newsNames } from '../../shared/social';
import type { Game } from '../../shared/types';
import { useSettings } from '../lib/settings';
import { Modal, nav } from './Modal';
import './social.css';

const friendMessages = {
  private:'Lista de amigos privada',
  'no-key':'Adicione sua chave da Steam nas Configurações para consultar amigos.',
  'no-player':'Entre na Steam para consultar os amigos da conta atual.',
  unavailable:'Não foi possível consultar os amigos agora.',
};

export function FriendsPanel({ player, onSettings }: { player?:string|null; onSettings:()=>void }){
  const [result,setResult]=useState<FriendsResult>();
  const [error,setError]=useState(false);
  useEffect(()=>{
    let active=true;
    // Atualiza presença apenas enquanto a aba está aberta. O processo principal controla a validade.
    let timer:ReturnType<typeof setTimeout>|undefined;
    const read=()=>void window.api.steamFriends().then(value=>{
      if(active){setResult(value);setError(false);}
    }).catch(()=>{if(active){setResult(undefined);setError(true);}}).finally(()=>{
      // Conta os dois minutos depois da resposta, quando o cache já foi publicado.
      if(active)timer=setTimeout(read,120000);
    });
    read();
    return ()=>{active=false;clearTimeout(timer);};
  },[player]);
  if(error)return <p role="status">{friendMessages.unavailable}</p>;
  if(!result)return <p role="status">Consultando amigos…</p>;
  if(result.status!=='ok')return <>
    <p role="status">{friendMessages[result.status]}</p>
    {result.status==='no-key'&&<button {...nav('friends-settings')} onClick={onSettings}>Abrir Configurações</button>}
  </>;
  return <>
    <p>{result.friends.length} {result.friends.length===1?'amigo':'amigos'}</p>
    {result.friends.length===0?<p>Nenhum amigo encontrado.</p>:
      <div className="social-list" aria-label="Amigos da Steam">
        {result.friends.map(friend=><div className="social-row" key={friend.id}
          {...nav('friend-'+friend.id)} tabIndex={0}>
          <span data-online={friend.online} className="social-initial" aria-hidden>{Array.from(friend.name)[0]?.toUpperCase()}</span>
          <span><strong>{friend.name}</strong>
            <small>{friend.playing?'Jogando · '+friend.playing:friend.online?'Online':'Offline'}</small>
            {friend.lastGame&&<small>Último visto jogando · {friend.lastGame}</small>}</span>
        </div>)}
      </div>}
  </>;
}

type NewsFilter = 'all'|NewsKind;
const filters:[NewsFilter,string][]=[['all','Todas'],['patch','Atualizações'],['event','Eventos'],['dlc','DLCs']];
const when=new Intl.DateTimeFormat('pt-BR',{dateStyle:'medium'});

export function NewsPanel({ games,close }: {games:Game[];close:()=>void}){
  const {doNotDisturb}=useSettings();
  const [data,setData]=useState<NewsResult>();
  const [filter,setFilter]=useState<NewsFilter>('all');
  const [installed,setInstalled]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    void window.api.steamNews().then(value=>{if(active)setData(value);})
      .catch(()=>{if(active)setError('Não foi possível carregar as notícias.');});
    return ()=>{active=false;};
  },[]);
  const byId=new Map(games.filter(g=>g.source==='steam').map(g=>[g.appId,g]));
  const visible=data?.items.filter(item=>byId.has(item.appId)&&
    (filter==='all'||item.kind===filter)&&(!installed||byId.get(item.appId)?.installed));
  return <Modal initial="news-all" close={close}>
    <div className="news-panel">
      <div className="social-heading">
        <h2 id="folder-title">Notificações</h2>
        <button {...nav('news-close')} onClick={close}>Voltar</button>
      </div>
      <p>Notícias Steam dos favoritos e dos jogos dos últimos 30 dias.</p>
      {doNotDisturb&&<p className="social-muted">Não perturbe ativo · avisos silenciados</p>}
      <div className="social-tabs" aria-label="Tipos de notícia">
        {filters.map(([id,title])=><button key={id} {...nav('news-'+id)} aria-pressed={id===filter}
          onClick={()=>setFilter(id)}>{title}</button>)}
        <button {...nav('news-installed')} aria-pressed={installed} onClick={()=>setInstalled(v=>!v)}>Só instalados</button>
      </div>
      {error&&<p role="status">{error}</p>}
      {!data&&!error&&<p role="status">Consultando a Steam…</p>}
      {data?.partial&&<p role="status">Algumas notícias estão indisponíveis. Mostrando o que está disponível.</p>}
      {visible?.length===0&&<p>Nenhuma publicação para este filtro.</p>}
      <div className="social-list">
        {visible?.map(item=><button key={item.id} {...nav('news-post-'+item.id)} className="social-row" onClick={()=>{
          setError('');
          void window.api.openSteamNews(item.id).catch(()=>setError('Não foi possível abrir a publicação.'));
        }}>
          <span><small>{newsNames[item.kind]} · {byId.get(item.appId)?.name} · {when.format(item.date*1000)}</small>
            <strong>{item.title}</strong></span><span aria-hidden>↗</span>
        </button>)}
      </div>
    </div>
  </Modal>;
}
