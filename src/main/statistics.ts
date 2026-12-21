import type { Recap, StatBar, StatGame } from '../shared/statistics';

const dayFormat = new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'2-digit'});
const monthFormat = new Intl.DateTimeFormat('pt-BR',{month:'short',year:'2-digit'});
const recapFormat = new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric'});
const day = (d:Date) => new Date(d.getFullYear(),d.getMonth(),d.getDate());
const moveDay = (d:Date,n:number) => new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);
const moveMonth = (d:Date,n:number) => new Date(d.getFullYear(),d.getMonth()+n,1);
const year = (y:number) => new Date(y,0,1);
type Period = { start:number; end:number; label:string };
const range = (start:Date,end:Date,label:string):Period=>({start:+start,end:+end,label});
const duration = (start:number,end:number,p:Period) => Math.max(0,Math.min(end,p.end)-Math.max(start,p.start));
const add = (map:Map<string,number>, label:string|undefined, ms:number) => {
  if(label)map.set(label,(map.get(label)??0)+ms);
};
type Timed = { game:StatGame; start:number; end:number };
type Ranking = Map<string,{ label:string; ms:number }>;

function rank(map:Ranking,game:StatGame,ms:number){
  let entry=map.get(game.id);
  if(!entry){entry={label:game.title,ms:0};map.set(game.id,entry);}
  entry.ms+=ms;
}
const descending = (a:StatBar,b:StatBar) => b.ms-a.ms||a.label.localeCompare(b.label,'pt-BR');
const bars = (map:Map<string,number>) => Array.from(map,([label,ms])=>({label,ms})).sort(descending).slice(0,4);

function recap(period:Period,sessions:Timed[],first:Map<string,number>,kind:'month'|'year'):Recap|undefined{
  const days=new Set<number>(),months=new Set<number>(),games:Ranking=new Map(),favorites:Ranking=new Map();
  const platforms=new Map<string,number>(),genres=new Map<string,number>();
  const studios=new Map<string,number>(),franchises=new Map<string,number>();
  const played=new Map<string,StatGame>();
  let pc=0,retro=0,count=0;
  for(const {game,start,end} of sessions){
    const ms=duration(start,end,period);
    if(!ms)continue;
    count++;
    played.set(game.id,game);
    if(game.retro)retro+=ms;
    else pc+=ms;
    rank(games,game,ms);
    if(game.favorite)rank(favorites,game,ms);
    add(platforms,game.platform,ms);
    add(genres,game.genre,ms);
    add(studios,game.studio,ms);
    add(franchises,game.franchise,ms);
    const cutoff=Math.min(end,period.end);
    for(let date=day(new Date(Math.max(start,period.start)));+date<cutoff;date=moveDay(date,1)){
      days.add(+date);
      months.add(date.getMonth());
    }
  }
  // Exige atividade distribuída no período antes de exibir uma retrospectiva.
  if(count<2||days.size<2||kind==='year'&&months.size<2)return;
  const firstSeen=[...played.keys()].filter(id=>(first.get(id)??0)>=period.start).length;
  const finishedNow=[...played.values()].filter(game=>game.progress==='beaten'||game.progress==='completed').length;
  return {label:period.label,ms:pc+retro,pc,retro,sessions:count,days:days.size,games:games.size,firstSeen,finishedNow,
    favorite:[...favorites.values()].sort(descending)[0]?.label,top:[...games.values()].sort(descending).slice(0,5),
    platforms:bars(platforms),genres:bars(genres),studios:bars(studios),franchises:bars(franchises)};
}

// Datas civis definem as fronteiras. A duração é a diferença real entre instantes,
// inclusive quando a meia-noite, o fuso ou o horário de verão mudam o tamanho do dia.
export function calculateStatistics(games:readonly StatGame[],now=Date.now()){
  const today=day(new Date(now));
  const monday=moveDay(today,-(today.getDay()+6)%7);
  const weekPeriods=Array.from({length:8},(_,i)=>{
    const start=moveDay(monday,(i-7)*7);
    return range(start,moveDay(start,7),dayFormat.format(start));
  });
  const monthPeriods=Array.from({length:12},(_,i)=>{
    const start=moveMonth(today,i-11);
    return range(start,moveMonth(start,1),monthFormat.format(start));
  });
  const weeks=weekPeriods.map(p=>({label:p.label,ms:0}));
  const months=monthPeriods.map(p=>({label:p.label,ms:0}));
  const byGame:Ranking=new Map();
  const first=new Map<string,number>();
  const playedDays=new Set<number>(),sessions:Timed[]=[];
  const totals={pc:0,retro:0,steamMinutes:0};
  const backlog={finished:0,abandoned:0,queued:0};
  // Mais jogados usa sempre sessões. As horas acumuladas da Steam têm subtotal próprio.
  for(const game of games){
    const steamMinutes=game.steamMinutes??0;
    if(Number.isFinite(steamMinutes)&&steamMinutes>0)totals.steamMinutes+=steamMinutes;
    if(game.progress==='beaten'||game.progress==='completed')backlog.finished++;
    if(game.progress==='abandoned')backlog.abandoned++;
    if(game.progress==='none')backlog.queued++;
    for(const s of game.sessions){
      const {start}=s,end=Math.min(s.end,now);
      if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<=0||start>=end)continue;
      const ms=end-start;
      first.set(game.id,Math.min(first.get(game.id)??start,start));
      if(game.retro)totals.retro+=ms;
      else totals.pc+=ms;
      rank(byGame,game,ms);
      weekPeriods.forEach((p,i)=>{weeks[i].ms+=duration(start,end,p);});
      monthPeriods.forEach((p,i)=>{months[i].ms+=duration(start,end,p);});
      // Só percorre dias próximos ao presente para a sequência. Sessões antigas ainda compõem totais.
      const floor=+year(today.getFullYear()-1);
      if(end>floor){
        sessions.push({game,start,end});
        for(let date=day(new Date(Math.max(start,floor)));+date<end;date=moveDay(date,1))playedDays.add(+date);
      }
    }
  }
  let streak=0,date=playedDays.has(+today)?today:moveDay(today,-1);
  for(;playedDays.has(+date);date=moveDay(date,-1))streak++;
  const yearlyPeriods=[today.getFullYear(),today.getFullYear()-1].map(y=>range(year(y),year(y+1),String(y)));
  function latest(periods:Period[], kind:'month'|'year'){
    for(const period of periods){
      const result=recap(period,sessions,first,kind);
      if(result)return result;
    }
  }
  return {weeks,months,totals,backlog,streak,top:[...byGame.values()].sort(descending).slice(0,8),
    monthly:latest([...monthPeriods].reverse().map(p=>({...p,label:recapFormat.format(p.start)})),'month'),
    yearly:latest(yearlyPeriods,'year')};
}
