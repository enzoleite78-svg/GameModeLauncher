import type { Game } from '../shared/types';
import type { Friend, FriendsResult, NewsItem, NewsKind, NewsResult } from '../shared/social';

const steam = 'https://api.steampowered.com';
const friendTTL = 120_000;
const newsTTL = 6 * 60 * 60_000;
const retryTTL = 60_000;
const limit = 24;
const steamId = (v:unknown):v is string => typeof v==='string' && /^\d{17}$/.test(v);
const label = (v:unknown, size:number) => typeof v==='string' ? v.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,size) : '';
type Row = Record<string,unknown>;
const asRow = (v:unknown):Row => v && typeof v==='object' ? v as Row : {};

// O processo principal usa somente rotas fixas. Nenhum HTML, URL de resposta ou erro bruto chega à interface.
export async function json(response:Response, key?:string):Promise<Row>{
  if(!response.ok || !response.body){await response.body?.cancel();throw new Error();}
  const reader=response.body.getReader();
  let size=0;
  const chunks:Uint8Array[]=[];
  try {
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.length;
      if(size>2*1024**2)throw new Error();
      chunks.push(value);
    }
  } finally {
    void reader.cancel().catch(()=>{});
  }
  const raw=Buffer.concat(chunks).toString('utf8');
  // Protege também contra credencial refletida em JSON com escapes.
  const parsed=JSON.parse(raw);
  if(key&&JSON.stringify(parsed).toLowerCase().includes(key.toLowerCase()))throw new Error();
  return asRow(parsed);
}
export const options = (key?:string):RequestInit => ({
  redirect:'error', signal:AbortSignal.timeout(6500),
  ...(key?{headers:{'x-webapi-key':key}}:{}),
});

interface FriendsCache {
  player:string;
  deadline:number;
  result?:FriendsResult;
  pending?:Promise<FriendsResult>;
  observed:Map<string,string>;
}

export class SteamFriends {
  private cache?:FriendsCache;
  constructor(private readonly request:typeof fetch = fetch, private readonly now=Date.now) {}

  // Invalida tanto os dados exibidos quanto a observação de partidas ao trocar conta ou chave.
  clear(){this.cache=undefined;}

  read(player:string,key:string):Promise<FriendsResult>{
    if(!steamId(player))return Promise.resolve({status:'no-player'});
    if(this.cache?.player!==player)this.clear();
    const cache:FriendsCache=this.cache??={player,deadline:0,observed:new Map()};
    if(cache.pending)return cache.pending;
    if(cache.result&&cache.deadline>this.now())return Promise.resolve(cache.result);
    const pending=this.load(player,key,cache.observed).catch(():FriendsResult=>({status:'unavailable'})).then(result=>{
      if(this.cache!==cache)return {status:'unavailable'} as const;
      cache.result=result;
      cache.deadline=this.now()+(result.status==='unavailable'?retryTTL:friendTTL);
      if(result.status!=='ok')cache.observed.clear();
      return result;
    }).finally(()=>{cache.pending=undefined;});
    cache.pending=pending;
    return pending;
  }

  private async load(player:string,key:string,observed:Map<string,string>):Promise<FriendsResult>{
    const query=new URLSearchParams({steamid:player,relationship:'friend'});
    const list=await this.request(steam+'/ISteamUser/GetFriendList/v1/?'+query,options(key));
    if(list.status===401){
      await list.body?.cancel();
      return {status:'private'};
    }
    const rows=asRow((await json(list,key)).friendslist).friends;
    if(!Array.isArray(rows))throw new Error();
    const ids=[...new Set(rows.map(row=>asRow(row).steamid).filter(steamId))].slice(0,2000);
    const allowed=new Set(ids);
    for(const id of observed.keys())if(!allowed.has(id))observed.delete(id);
    const friends=new Map<string,Friend>();
    // GetPlayerSummaries aceita até 100 SteamIDs por consulta e nunca recebe IDs do renderer.
    for(let i=0;i<ids.length;i+=100){
      const batch=new Set(ids.slice(i,i+100));
      const query=new URLSearchParams({steamids:[...batch].join(',')});
      const reply=await this.request(steam+'/ISteamUser/GetPlayerSummaries/v2/?'+query,options(key));
      const players=asRow((await json(reply,key)).response).players;
      if(!Array.isArray(players))throw new Error();
      for(const raw of players){
        const row=asRow(raw), id=row.steamid;
        if(!steamId(id)||!batch.has(id))continue;
        const playing=label(row.gameextrainfo,180)||undefined;
        if(playing)observed.set(id,playing);
        friends.set(id,{id,name:label(row.personaname,100)||'Amigo da Steam',
          online:!!playing || typeof row.personastate==='number' && row.personastate>0 && row.personastate<=6,
          playing,lastGame:playing?undefined:observed.get(id)});
      }
    }
    return {status:'ok',friends:[...friends.values()].sort((a,b)=>
      Number(!!b.playing)-Number(!!a.playing)||Number(b.online)-Number(a.online)||a.name.localeCompare(b.name,'pt-BR'))};
  }
}

// União de favoritos e recentes, por prioridade, com teto para bibliotecas grandes.
export function newsGames(games:Game[], favorites:string[], hidden:string[], now=Date.now(), sessions=new Map<number,number>()){
  const fav=new Set(favorites), hiddenSet=new Set(hidden);
  const played=(g:Game)=>Math.max(g.lastPlayed,sessions.get(g.appId)??0);
  const recent=now/1000-30*86400;
  return games.filter(g=>g.source==='steam'&&g.id==='steam:'+g.appId&&validApp(g.appId)&&!hiddenSet.has(g.id)&&
    (fav.has(g.id)||played(g)>=recent))
    .sort((a,b)=>Number(fav.has(b.id))-Number(fav.has(a.id))||played(b)-played(a))
    .slice(0,limit);
}

function validApp(app:unknown):app is number{
  return typeof app==='number'&&Number.isInteger(app)&&app>0&&app<=0xffffffff;
}
type Bulletin = NewsItem & { url:string };
interface NewsCache {
  deadline:number;
  failed:boolean;
  items:Bulletin[];
  pending?:Promise<NewsCache>;
}
// Alguns anúncios usam um identificador da comunidade diferente do ID do item do feed.
function articleURL(value:unknown,appId:number,gid:string){
  const canonical='https://store.steampowered.com/news/app/'+appId+'/view/'+gid;
  if(typeof value!=='string'||value.length>512)return canonical;
  try{
    const u=new URL(value);
    if(u.protocol!=='https:'||u.port||u.username||u.password||u.search||u.hash)return canonical;
    const store=new RegExp('^/news/app/'+appId+'/view/\\d{1,20}/?$');
    const community=new RegExp('^/(ogg|games)/'+appId+'/announcements/detail/\\d{1,20}/?$');
    if(u.hostname==='store.steampowered.com'&&store.test(u.pathname)||
        u.hostname==='steamcommunity.com'&&community.test(u.pathname))return u.href;
  }catch{ /* Uma URL inválida nunca segue para o navegador. */ }
  return canonical;
}
function parseNews(payload:Row,appId:number):Bulletin[]{
  const news=asRow(payload.appnews);
  if(news.appid!==appId||!Array.isArray(news.newsitems))throw new Error();
  return news.newsitems.slice(0,15).flatMap(raw=>{
    const row=asRow(raw), gid=row.gid, date=row.date;
    const title=label(row.title,220);
    if(typeof gid!=='string'||!/^\d{1,20}$/.test(gid)||!title||typeof date!=='number'||
        !Number.isSafeInteger(date)||date<=0||date>8_640_000_000_000)return [];
    const tags=Array.isArray(row.tags)?row.tags.map(tag=>label(tag,64).toLowerCase()):[];
    // A API mistura notícias externas com anúncios da comunidade. Só boletins oficiais entram no centro.
    if(row.feedname!=='steam_community_announcements'&&row.feed_type!==1)return [];
    const kind:NewsKind=tags.some(t=>['patchnotes','patch_notes','patchnote'].includes(t))?'patch':
      tags.includes('dlc')||/\bdlc\b/i.test(title)?'dlc':'event';
    return [{id:appId+'-'+gid,appId,title,date,kind,url:articleURL(row.url,appId,gid)}];
  });
}

export class SteamNews {
  private cache=new Map<number,NewsCache>();
  constructor(private readonly request:typeof fetch = fetch, private readonly now=Date.now) {}

  async read(games:Game[]):Promise<NewsResult>{
    const ids=[...new Set(games.map(g=>g.appId).filter(validApp))].slice(0,limit);
    const results:NewsCache[]=[];
    // Só quatro consultas por vez e cache compartilhado entre aberturas simultâneas.
    for(let i=0;i<ids.length;i+=4)results.push(...await Promise.all(ids.slice(i,i+4).map(id=>this.app(id))));
    const unique=new Map(results.flatMap(r=>r.items).map(item=>[item.id,item]));
    return {partial:results.some(r=>r.failed),items:[...unique.values()].sort((a,b)=>b.date-a.date)
      .map(({url,...item})=>item)};
  }

  private app(id:number):Promise<NewsCache>{
    const previous=this.cache.get(id);
    if(previous?.pending)return previous.pending;
    if(previous && previous.deadline>this.now())return Promise.resolve(previous);
    const entry:NewsCache=previous??{deadline:0,failed:false,items:[]};
    const query=new URLSearchParams({appid:String(id),count:'12',maxlength:'1',feeds:'steam_community_announcements'});
    entry.pending=Promise.resolve().then(async()=>{
      try {
        entry.items=parseNews(await json(await this.request(steam+'/ISteamNews/GetNewsForApp/v2/?'+query,options())),id);
        entry.failed=false;
      } catch { entry.failed=true; }
      entry.deadline=this.now()+(entry.failed?retryTTL:newsTTL);
      entry.pending=undefined;
      for(const [app,cached] of this.cache){
        if(this.cache.size<=128)break;
        if(!cached.pending&&app!==id)this.cache.delete(app);
      }
      return entry;
    });
    this.cache.set(id,entry);
    return entry.pending;
  }

  // Abrir publicação exige ID conhecido de um jogo que ainda pertence à seleção do usuário.
  link(id:unknown, eligible:Game[]){
    if(typeof id!=='string'||!/^[1-9]\d{0,9}-\d{1,20}$/.test(id))return;
    const appId=Number(id.split('-')[0]);
    if(!eligible.some(g=>g.appId===appId))return;
    return this.cache.get(appId)?.items.find(item=>item.id===id)?.url;
  }
}
