const test=require('node:test');
const assert=require('node:assert/strict');
const {buildSync}=require('esbuild');
function load(entry){
  const mod={};
  const source=buildSync({entryPoints:['src/main/'+entry+'.ts'],bundle:true,platform:'node',write:false,external:['electron']}).outputFiles[0].text;
  new Function('module','require',source)(mod,name=>name==='electron'?{}:require(name));
  return mod.exports;
}
const {AchievementWatcher,parseSteamProgress,parseRecent}=load('achievements');
const tick=()=>new Promise(r=>setImmediate(r));
const {popupHTML}=load('achievementPopup');

function steamWatcher(){
  const shown=[];
  let unlocked=['A'];
  const info=new Map([['A',{title:'Primeira'}],['B',{title:'Segunda',description:'Faça algo'}]]);
  const watcher=new AchievementWatcher({steam:async()=>({unlocked:new Set(unlocked),info}),retro:async()=>null,show:u=>shown.push(u)},1e9,1e9);
  return {watcher,shown,unlock:k=>{unlocked=[...unlocked,k];}};
}

test('a primeira leitura é a base: só anuncia o que foi desbloqueado depois, uma vez',async()=>{
  const {watcher,shown,unlock}=steamWatcher();
  watcher.start({kind:'steam',appId:10,game:'Jogo'});
  await tick();
  assert.equal(shown.length,0);
  unlock('B');
  await watcher.poll();
  await watcher.poll();
  assert.deepEqual(shown.map(u=>[u.title,u.description,u.game,u.source]),[['Segunda','Faça algo','Jogo','steam']]);
  watcher.stop();
});

test('ao trocar de partida a base recomeça; ao parar nada mais é anunciado',async()=>{
  const {watcher,shown,unlock}=steamWatcher();
  watcher.start({kind:'steam',appId:10,game:'Jogo'});
  await tick();
  watcher.stop();
  unlock('B');
  await watcher.poll();
  watcher.start({kind:'steam',appId:10,game:'Jogo'});
  await tick();
  assert.equal(shown.length,0);
  watcher.stop();
});

test('RetroAchievements: anuncia em ordem de desbloqueio e usa o ícone local',async()=>{
  const shown=[];
  let list=[{id:1,title:'Velha',description:'',game:'Sonic'}];
  const watcher=new AchievementWatcher({steam:async()=>null,retro:async()=>list,show:u=>shown.push(u)},1e9,1e9);
  watcher.start({kind:'retro',game:'Sonic'});
  await tick();
  list=[{id:3,title:'Terceira',description:'',game:'Sonic',badge:'99'},{id:2,title:'Segunda',description:'',game:'Sonic'},...list];
  await watcher.poll();
  assert.deepEqual(shown.map(u=>u.title),['Segunda','Terceira']);
  assert.equal(shown[1].icon,'gameimg://ra-badge/99.png');
  watcher.stop();
});

test('respostas das APIs: campos inválidos descartados sem derrubar o restante',()=>{
  const steam=parseSteamProgress({playerstats:{success:true,achievements:[{apiname:'A',achieved:1},{apiname:'B',achieved:0},{apiname:5,achieved:1}]}},
    {game:{availableGameStats:{achievements:[{name:'A',displayName:'Nome\nA',icon:'https://x/y/abc.jpg'}]}}},src=>src?'gameimg://achievement/1/abc.jpg':null);
  assert.deepEqual([...steam.unlocked],['A']);
  assert.equal(steam.info.get('A').title,'Nome A');
  assert.equal(parseSteamProgress({playerstats:{success:false}},null,()=>null),null);
  const recent=parseRecent([{AchievementID:'7',Title:'T',BadgeName:'../x',Points:5,GameTitle:'G'},{AchievementID:-1}]);
  assert.equal(recent.length,1);
  assert.equal(recent[0].badge,undefined);
  assert.equal(recent[0].points,5);
  assert.equal(parseRecent({erro:1}),null);
});

test('pop-up escapa o texto, aceita só ícone data: e silencia com volume zero',()=>{
  const html=popupHTML({source:'steam',title:'<img src=x onerror=alert(1)>',description:'',game:'J'},'javascript:alert(1)',0,'bottom-right');
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('javascript:'));
  assert.ok(html.includes('const v=0;'));
  assert.ok(popupHTML({source:'retro',title:'x',description:'',game:'J',points:10},undefined,1,'top-left').includes('10 pts'));
});

test('conjuntos da Steam: jogo base primeiro, DLC marcada, grupos vazios e de desenvolvedor fora',()=>{
  const {parseSets}=load('details');
  const a=(internal_name,groupid)=>({internal_name,groupid});
  const groups=[{groupid:2,localized_name:'Era Espacial',dlcappid:20,order:1},{groupid:0,localized_name:'',dlcappid:0,order:5},
    {groupid:1,localized_name:'Expansão',dlcappid:10,order:0},{groupid:3,localized_name:'Vazio',dlcappid:0,order:2},{groupid:4,localized_name:'Interno',developeronly:true}];
  const {sets,of}=parseSets({response:{groups,achievements:[a('B1',0),a('D1',1),a('D2',2),a('I',4)]}});
  assert.deepEqual(sets,[{name:'Jogo base',dlc:false},{name:'Expansão',dlc:true},{name:'Era Espacial',dlc:true}]);
  assert.deepEqual([...of],[['B1',0],['D1',1],['D2',2]]);
  assert.equal(parseSets({response:{groups:[groups[1]],achievements:[a('B1',0)]}}),null,'um conjunto só: sem filtro');
  for(const bad of [null,{},{response:{groups:'x'}},{response:{groups,achievements:null}}])assert.equal(parseSets(bad),null);
});
