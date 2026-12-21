import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { options } from '../../shared/settings';
import { lowSpace, type Disk, type StorageReport, type StorageReview, type StorageRow } from '../../shared/storage';
import { enterScreen, focusByKey } from '../lib/nav';
import { useSettings } from '../lib/settings';
import { Modal, nav } from '../components/Modal';
import { Cycle } from '../components/SettingRows';
import './storage.css';

// Mostra também arquivos pequenos, para não confirmar uma limpeza de "0 MB".
function bytes(n:number){
  const unit=n>=1e9?3:n>=1e6?2:n>=1000?1:0;
  return (n/1000**unit).toLocaleString('pt-BR',{maximumFractionDigits:2})+' '+['B','KB','MB','GB'][unit];
}
const total=(rows:StorageRow[])=>rows.reduce((n,r)=>n+r.bytes,0);
const tabs={main:'Visão geral',captures:'Capturas',backups:'Backups',steam:'Jogos Steam'};
type Tab=keyof typeof tabs;

// Uma leitura leve ao entrar na Home e ao recuperar o foco, sem ligar os sensores do painel.
export function DiskWarning({games}:{games:number}){
  const {diskWarning}=useSettings();
  const [disks,setDisks]=useState<Disk[]>([]);
  useEffect(()=>{
    if(!diskWarning)return;
    let active=true;
    const check=()=>void window.api.storageDisks().then(list=>{if(active)setDisks(list);}).catch(()=>{});
    check();
    window.addEventListener('focus',check);
    return ()=>{active=false;window.removeEventListener('focus',check);};
  },[diskWarning,games]);
  const low=disks.filter(d=>lowSpace(d,diskWarning));
  return low.length?<aside role="status" className="disk-warning">Pouco espaço · {low.map(d=>d.label+' '+bytes(d.free)+' livres').join(' · ')}</aside>:null;
}

export function Storage({back,toast}:{back:()=>void;toast:(text:string,tone?:'ok'|'warn'|'info')=>void}){
  const [report,setReport]=useState<StorageReport>();
  const [tab,setTab]=useState<Tab>('main');
  const [selected,select]=useState<string[]>([]);
  const [review,setReview]=useState<StorageReview>();
  const [busy,setBusy]=useState(false);
  const [page,setPage]=useState(0);
  const origin=useRef('storage-main');
  const {diskWarning}=useSettings();
  async function read(){
    setBusy(true);
    select([]);setPage(0);
    try{setReport(await window.api.storageRead());}
    catch{setReport(undefined);toast('Falha ao medir as pastas. Tente atualizar.','warn');}
    finally{setBusy(false);}
  }
  useLayoutEffect(()=>{
    enterScreen('storage','storage-main');
    void read();
    return ()=>{void window.api.storageRelease();};
  },[]);

  // O processo principal calcula o total da seleção. Cancelar e Voltar descartam o mesmo token.
  async function prepare(ids:string[]){
    if(busy||!ids.length)return;
    origin.current=(document.activeElement as HTMLElement)?.dataset.navKey??'storage-'+tab;
    try{setReview(await window.api.storageReview(ids));}
    catch{toast('Atualize a lista e selecione novamente.','warn');}
  }
  function cancel(){
    void window.api.storageCancel();
    setReview(undefined);
    requestAnimationFrame(()=>focusByKey(origin.current,false));
  }
  async function confirm(){
    if(!review||busy)return;
    setReview(undefined);setBusy(true);
    requestAnimationFrame(()=>focusByKey('storage-'+tab,false));
    try{
      await window.api.storageConfirm(review.id);
      toast(review.steam?'Solicitação enviada à Steam.':'Seleção enviada à Lixeira.','ok');
    }catch{toast('Operação incompleta. Confira a lista atualizada.','warn');}
    await read();
  }
  const shots=report?.captures.flatMap(c=>c.shots).filter(s=>selected.includes(s.id))??[];
  const clean=(item:StorageRow,key:string)=><button className="system-row" {...nav(key)} disabled={!item.count||busy}
    onClick={()=>prepare([item.id])}>Limpar {item.title.toLowerCase()}<b>{bytes(item.bytes)}</b></button>;
  const pageSize=40;
  function flip(delta:number){
    setPage(n=>n+delta);
    requestAnimationFrame(()=>focusByKey('storage-game-0',false));
  }
  return <main className="screen scroll system-page storage" data-nav-layer>
    <header><h1>Armazenamento</h1><button className="system-row" {...nav('storage-refresh')} onClick={()=>{if(!busy)void read();}}>Atualizar</button>
      <button className="system-row" {...nav('storage-back')} onClick={back}>Voltar</button></header>
    <nav>{(Object.keys(tabs) as Tab[]).map(id=><button key={id} className="system-row" {...nav('storage-'+id)}
      aria-pressed={tab===id} onClick={()=>{setTab(id);select([]);setPage(0);}}>{tabs[id]}</button>)}</nav>
    {busy?<p role="status">Verificando os arquivos…</p>:!report?<p>Armazenamento indisponível.</p>:<>
      {report.partial&&<p className="system-message">Alguns arquivos estão indisponíveis. Os totais são parciais.</p>}
      {tab==='main'&&<div className="system-adjustments">
        <section className="system-card"><h2>Discos</h2>
          {!report.disks.length&&<p>Nenhum disco disponível.</p>}
          {report.disks.map(d=><div key={d.label} {...nav('storage-disk-'+d.label)} tabIndex={-1} className="disk" data-low={lowSpace(d,diskWarning)}>
            <strong>{d.label} {lowSpace(d,diskWarning)&&' · Pouco espaço'}</strong>
            <progress value={d.total-d.free} max={d.total}/>
            {bytes(d.free)} livres de {bytes(d.total)} · {bytes(d.total-d.free)} usados</div>)}
          <Cycle k="diskWarning" label="Avisar abaixo de" toast={toast} values={options.diskWarning}
            names={{0:'Desligado',5:'5%',10:'10%',15:'15%',20:'20%'}}/>
        </section>
        <section className="system-card"><h2>Arquivos do launcher · {bytes(report.cache.bytes+report.thumbs.bytes+total(report.captures)+total(report.backups)+report.art)}</h2>
          {clean(report.cache,'storage-cache')}{clean(report.thumbs,'storage-thumbs')}
          <p>As miniaturas são recriadas ao abrir a galeria.</p>
          <button className="system-row" {...nav('storage-photos')} onClick={()=>{setTab('captures');focusByKey('storage-captures');}}>Capturas por jogo<b>{bytes(total(report.captures))} ›</b></button>
          <button className="system-row" {...nav('storage-copies')} onClick={()=>{setTab('backups');focusByKey('storage-backups');}}>Backups por jogo<b>{bytes(total(report.backups))} ›</b></button>
          <div className="storage-line">Artes do Retrô<b>{bytes(report.art)}</b></div>
          <div className="storage-line">Manuais externos · fora do total<b>{bytes(report.manuals)}</b></div>
        </section>
      </div>}
      {tab==='captures'&&<>
        <p>Escolha as capturas de um jogo, da mais antiga à mais recente. Ao mudar de jogo, a seleção anterior é desmarcada.</p>
        {!report.captures.length&&<p>Nenhuma captura encontrada.</p>}
        {report.captures.map((c,i)=><section className="system-card" key={c.id}>
          <h2>{c.title} · {bytes(c.bytes)}</h2>
          {c.shots.map((s,j)=><button className="system-row" {...nav('storage-shot-'+i+'-'+j)} key={s.id}
            aria-pressed={selected.includes(s.id)} onClick={()=>select(prev=>prev.includes(s.id)?prev.filter(id=>id!==s.id):
              [...prev.filter(id=>c.shots.some(x=>x.id===id)),s.id])}>
            {selected.includes(s.id)?'✓ ':''}{s.title.replace('_',' · ').replace('.png','')}<b>{bytes(s.bytes)}</b></button>)}
          {c.shots.some(s=>selected.includes(s.id))&&<button className="system-row" {...nav('storage-trash')} onClick={()=>prepare(selected)}>
            Enviar à Lixeira ({selected.length})<b>{bytes(total(shots))}</b></button>}
        </section>)}
      </>}
      {tab==='backups'&&<>
        <p>São preservados os backups manuais, os backups anteriores a restaurações e o automático mais recente de cada jogo.</p>
        {!report.backups.length&&<p>Nenhum backup encontrado.</p>}
        {report.backups.map((b,i)=><section key={b.id} {...(b.old.count?{}:nav('storage-copy-'+i))} tabIndex={-1} className="system-card"><h2>{b.title} · {b.count} {b.count===1?'cópia':'cópias'} · {bytes(b.bytes)}</h2>
          {b.old.count?<button className="system-row" {...nav('storage-old-'+i)} onClick={()=>prepare([b.old.id])}>
            Limpar automáticos antigos ({b.old.count})<b>{bytes(b.old.bytes)}</b></button>:<p>Sem backups antigos para limpar.</p>}</section>)}
      </>}
      {tab==='steam'&&<>
        <p>{report.games.length} instalados · {bytes(total(report.games))} · Selecione um jogo para solicitar a desinstalação pela Steam.</p>
        {report.games.slice(page*pageSize,(page+1)*pageSize).map((g,i)=><button key={g.id} className="system-row"
          {...nav('storage-game-'+i)} onClick={()=>prepare([g.id])}>{g.title}{g.unplayed?' · Sem tempo registrado':''}<b>{g.bytes?bytes(g.bytes):'Tamanho desconhecido'}</b></button>)}
        {page>0&&<button className="system-row" {...nav('storage-prev')} onClick={()=>flip(-1)}>Página anterior</button>}
        {(page+1)*pageSize<report.games.length&&<button className="system-row" {...nav('storage-next')} onClick={()=>flip(1)}>Próxima página</button>}
      </>}
    </>}
    {review&&<Modal close={cancel} initial="storage-cancel">
      <h2 id="folder-title">{review.steam?'Solicitar desinstalação?':'Enviar à Lixeira?'}</h2>
      <p>{review.title} · {review.steam?'':review.count+(review.count===1?' item · ':' itens · ')}{bytes(review.bytes)}</p>
      <p>{review.steam?'A Steam vai pedir a confirmação final.':'O espaço só será liberado depois de esvaziar a Lixeira.'}</p>
      <footer><button {...nav('storage-cancel')} onClick={cancel}>Cancelar</button>
        <button {...nav('storage-confirm')} onClick={confirm}>{review.steam?'Abrir Steam':'Enviar à Lixeira'}</button></footer>
    </Modal>}
  </main>;
}
