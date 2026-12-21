import { useEffect, useState } from 'react';
import type { Recap, StatBar, StatisticsReport } from '../../shared/statistics';
import { Modal,nav } from './Modal';
import './statistics.css';

const decimal = new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1});
function hours(ms:number){
  if(ms>0&&ms<60000)return 'Menos de 1 min';
  if(ms<3600000)return Math.round(ms/60000)+' min';
  return decimal.format(ms/3600000)+' h';
}
function Bars({ rows }: { rows:StatBar[] }){
  const max=Math.max(1,...rows.map(row=>row.ms));
  // O SVG só desenha as barras. Rótulos e valores permanecem texto legível e navegável.
  return <ul className="stats-bars">{rows.map((row,i)=><li key={row.label+i}>
    <span>{row.label}</span>
    <svg viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
      <rect width="100" height="6" rx="1" className="stats-track"/>
      <rect width={100*row.ms/max} height="6" rx="1" className="stats-fill"/>
    </svg>
    <strong>{hours(row.ms)}</strong>
  </li>)}</ul>;
}
function Card({ id,title,children }: { id:string;title:string;children:React.ReactNode }){
  return <section className="stats-card" {...nav('stats-card-'+id)} tabIndex={0}>
    <h3>{title}</h3>
    {children}
  </section>;
}
function RecapCards({ recap }: { recap:Recap }){
  return <>
    <header className="stats-summary">
      <h3>{recap.label}</h3>
      <strong>{hours(recap.ms)}</strong>
      <p>{recap.days} dias de jogo · {recap.sessions} sessões · {recap.games} jogos</p>
    </header>
    <div className="stats-grid">
      <Card title="Jogos mais jogados" id="recap-top"><Bars rows={recap.top}/></Card>
      <Card title="Tempo por plataforma" id="recap-platforms"><Bars rows={recap.platforms}/></Card>
      <Card title="Progresso nos jogos do período" id="recap-progress"><dl className="stats-values">
        <div><dt>Primeira sessão registrada</dt><dd>{recap.firstSeen}</dd></div>
        <div><dt>Marcados como terminados hoje</dt><dd>{recap.finishedNow}</dd></div>
      </dl></Card>
      <Card title="PC e Retrô" id="recap-modes"><Bars rows={[{label:'PC',ms:recap.pc},{label:'Retrô',ms:recap.retro}]}/></Card>
      {recap.favorite&&<Card title="Favorito mais jogado" id="recap-favorite"><p>{recap.favorite}</p></Card>}
      {recap.genres.length>0&&<Card title="Gêneros" id="recap-genres"><Bars rows={recap.genres}/></Card>}
      {recap.studios.length>0&&<Card title="Estúdios" id="recap-studios"><Bars rows={recap.studios}/></Card>}
      {recap.franchises.length>0&&<Card title="Franquias" id="recap-franchises"><Bars rows={recap.franchises}/></Card>}
    </div>
  </>;
}

type View = 'overview'|'monthly'|'yearly';
export function Statistics({ close }: { close:()=>void }){
  const [data,setData]=useState<StatisticsReport>();
  const [failed,setFailed]=useState(false);
  const [view,setView]=useState<View>('overview');
  const [monthly,setMonthly]=useState(false);
  useEffect(()=>{
    let active=true;
    void window.api.statistics().then(report=>{if(active)setData(report);})
      .catch(()=>{if(active)setFailed(true);});
    return ()=>{active=false;};
  },[]);
  const recap=data&&(view==='monthly'?data.monthly:view==='yearly'?data.yearly:undefined);
  return <Modal close={close} initial="stats-overview">
    <div className="stats-page">
      <header className="social-heading">
        <h2 id="folder-title">Estatísticas</h2>
        <button {...nav('stats-close')} onClick={close}>Voltar</button>
      </header>
      <div className="social-tabs" aria-label="Estatísticas e retrospectivas">
        <button {...nav('stats-overview')} aria-pressed={view==='overview'} onClick={()=>setView('overview')}>Visão geral</button>
        {data?.monthly&&<button {...nav('stats-monthly')} aria-pressed={view==='monthly'} onClick={()=>setView('monthly')}>Retrospectiva mensal</button>}
        {data?.yearly&&<button {...nav('stats-yearly')} aria-pressed={view==='yearly'} onClick={()=>setView('yearly')}>Retrospectiva anual</button>}
      </div>
      {!data?<p role="status">{failed?'Não foi possível carregar as estatísticas. Reabra esta tela para tentar de novo.':'Lendo o histórico local…'}</p>:
        recap?<RecapCards recap={recap}/>:<>
          <p>Horas por período e rankings usam as sessões registradas pelo launcher.</p>
          <div className="stats-grid">
            <Card title="Tempo jogado" id="time">
              <div className="social-tabs" aria-label="Intervalo do gráfico">
                <button {...nav('stats-weeks')} aria-pressed={!monthly} onClick={()=>setMonthly(false)}>8 semanas</button>
                <button {...nav('stats-months')} aria-pressed={monthly} onClick={()=>setMonthly(true)}>12 meses</button>
              </div>
              <Bars rows={monthly?data.months:data.weeks}/>
            </Card>
            <div className="stats-column">
              <Card title="PC e Retrô" id="modes">
                <Bars rows={[{label:'PC',ms:data.totals.pc},{label:'Retrô',ms:data.totals.retro}]}/>
                <p>Total acumulado informado pela Steam · {hours(data.totals.steamMinutes*60000)}</p>
              </Card>
              <Card title="Jogos mais jogados" id="top">
                {data.top.length?<Bars rows={data.top}/>:<p>As sessões aparecerão aqui após jogar.</p>}
              </Card>
            </div>
            <Card title="Sequência atual" id="streak"><strong className="stats-number">{data.streak}</strong>
              <p>{data.streak===1?'dia consecutivo':'dias consecutivos'}</p></Card>
            <Card title="Backlog" id="backlog"><dl className="stats-values">
              <div><dt>Terminados</dt><dd>{data.backlog.finished}</dd></div>
              <div><dt>Abandonados</dt><dd>{data.backlog.abandoned}</dd></div>
              <div><dt>Na fila</dt><dd>{data.backlog.queued}</dd></div>
            </dl></Card>
            <Card title="Conquistas em cache" id="achievements">
              <dl className="stats-values">{(['steam','retro'] as const).map(provider=>{
                const count=data.achievements[provider];
                return <div key={provider}><dt>{provider==='steam'?'Steam':'RetroAchievements'}</dt>
                  <dd>{count.games?count.unlocked+' de '+count.total:'Sem dados'}</dd></div>;
              })}</dl>
            </Card>
          </div>
        </>}
    </div>
  </Modal>;
}
