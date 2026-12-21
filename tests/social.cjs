const test=require('node:test');
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {buildSync}=require('esbuild');
const bundle=buildSync({entryPoints:['src/main/social.ts'],bundle:true,platform:'node',write:false}).outputFiles[0].text;
const mod={};
new Function('module','require',bundle)(mod,require);
const {SteamFriends,SteamNews,newsGames}=mod.exports;
const a='76561197960265741', b='76561197960265742', c='76561197960265743';
const key=()=>randomBytes(16).toString('hex');
const reply=data=>Response.json(data);
const roster=ids=>reply({friendslist:{friends:ids.map(steamid=>({steamid}))}});
const summaries=players=>reply({response:{players}});
const game=(id,lastPlayed=0,source='steam')=>({id:source+':'+id,appId:id,source,lastPlayed});
const stamp=1720000000;
const news=(id,items)=>reply({appnews:{appid:id,newsitems:items}});
const post=(gid,title,tags=[],extra={})=>({gid,title,tags,date:stamp,feedname:'steam_community_announcements',...extra});

test('amigos usam header, lotes e cache de dois minutos; atualiza o último jogo observado',async()=>{
  let now=0,playing=true,calls=0;
  const secret=key();
  const ids=Array.from({length:101},(_,i)=>String(BigInt(b)+BigInt(i)));
  const service=new SteamFriends(async (url,options)=>{
    calls++;
    assert.equal(options.headers['x-webapi-key'],secret);
    assert.ok(!url.includes(secret));
    assert.equal(options.redirect,'error');
    const u=new URL(url);
    if(u.pathname.includes('GetFriendList'))return roster(ids);
    const batch=u.searchParams.get('steamids').split(',');
    assert.ok(batch.length<=100);
    return summaries(batch.map(id=>({steamid:id,personaname:id,personastate:id===b?1:0,
      gameextrainfo:playing&&id===b?'Jardim':undefined})));
  },()=>now);
  const first=service.read(a,secret);
  assert.equal(first,service.read(a,secret));
  const result=await first;
  assert.equal(result.friends[0].playing,'Jardim');
  assert.equal(calls,3);
  now=119999;
  assert.equal(await service.read(a,secret),result);
  now++;
  playing=false;
  assert.equal((await service.read(a,secret)).friends[0].lastGame,'Jardim');
  assert.equal(calls,6);
  assert.equal((await service.read(c,secret)).friends[0].lastGame,undefined);
  assert.equal(calls,9);
});
test('401 é privado, falhas não expõem credencial ou dados de conta anterior',async()=>{
  let status=401;
  const secret=key();
  const service=new SteamFriends(async()=>status===401?new Response('',{status}):reply({echo:secret}));
  assert.deepEqual(await service.read(a,secret),{status:'private'});
  service.clear();status=200;
  assert.deepEqual(await service.read(a,secret),{status:'unavailable'});
  let resolve;
  const deferred=new SteamFriends(()=>new Promise(r=>resolve=r));
  const pending=deferred.read(a,secret);
  deferred.clear();
  resolve(roster([]));
  assert.deepEqual(await pending,{status:'unavailable'});
});

test('seleção combina favoritos, recentes e sessões locais, excluindo ocultos e outras lojas',()=>{
  const games=[game(1),game(2,stamp-10),game(3,stamp-100*86400),game(4,stamp-5),
    game(5,stamp-4,'gog'),game(6)];
  assert.deepEqual(newsGames(games,['steam:1'],['steam:4'],stamp*1000,new Map([[6,stamp]]))
    .map(g=>g.appId),[1,6,2]);
  assert.equal(newsGames(Array.from({length:30},(_,i)=>game(i+1,stamp)),[],[],stamp*1000).length,24);
});

test('notícias sem chave, classificação, cache por seis horas e link por ID autorizado',async()=>{
  let now=0,calls=0,failure=false;
  const service=new SteamNews(async (url,options)=>{
    calls++;
    assert.ok(!options.headers);
    const app=Number(new URL(url).searchParams.get('appid'));
    if(failure)throw new Error('offline');
    return news(app,[post('4','Patch',['patchnotes'],{url:'https://example.invalid'}),
      post('5','Festival',[],{url:'https://steamcommunity.com/ogg/42/announcements/detail/999'}),post('6','DLC do Vale'),post('7','Artigo externo',[],{feedname:'site'})]);
  },()=>now);
  const games=[game(42)];
  const [result,second]=await Promise.all([service.read(games),service.read(games)]);
  assert.deepEqual(result,second);
  assert.equal(calls,1);
  assert.deepEqual(result.items.map(i=>i.kind),['patch','event','dlc']);
  assert.ok(!JSON.stringify(result).includes('http'));
  assert.equal(service.link('42-4',games),'https://store.steampowered.com/news/app/42/view/4');
  assert.equal(service.link('42-4',[]),undefined);
  assert.equal(service.link('42-5',games),'https://steamcommunity.com/ogg/42/announcements/detail/999');
  assert.equal(service.link('https://example.invalid',games),undefined);
  now=21600000-1;
  assert.deepEqual(await service.read(games),result);
  now++;failure=true;
  const stale=await service.read(games);
  assert.equal(calls,2);
  assert.equal(stale.partial,true);
  assert.deepEqual(stale.items,result.items);
});
