const assert=require('node:assert/strict');
const test=require('node:test');
const {buildSync}=require('esbuild');
// Datas de teste têm fuso explícito para reproduzir dias de 23 e 25 horas no Windows.
process.env.TZ='America/New_York';
function load(file, mocks={}){
  const mod={};
  const code=buildSync({entryPoints:[file],bundle:true,platform:'node',write:false,external:['electron','koffi']}).outputFiles[0].text;
  new Function('module','require',code)(mod,name=>mocks[name]??require(name));
  return mod.exports;
}
const {calculateStatistics}=load('src/main/statistics.ts');
const hour=3600000;
const at=(y,m,d,h=0,min=0)=>+new Date(y,m-1,d,h,min);
const game=(id,sessions,extra={})=>({id,title:id,platform:'Steam',retro:false,sessions,...extra});
const session=(start,end)=>({start,end});
test('sessão cruza domingo e segunda, mês e meia-noite do fuso local',()=>{
  const data=calculateStatistics([game('Steam',[
    session(at(2026,5,31,23,30),at(2026,6,1,1,30)),
  ])],at(2026,6,1,12));
  assert.deepEqual(data.weeks.slice(-2).map(x=>x.ms),[hour/2,1.5*hour]);
  assert.deepEqual(data.months.slice(-2).map(x=>x.ms),[hour/2,1.5*hour]);
  assert.equal(data.totals.pc,2*hour);
  assert.equal(data.streak,2);
});
test('horário de verão mede 23 e 25 horas, sem adicionar uma hora artificial',()=>{
  assert.equal(calculateStatistics([game('março',[session(at(2026,3,8),at(2026,3,9))])],
    at(2026,3,10)).months.at(-1).ms,23*hour);
  assert.equal(calculateStatistics([game('novembro',[session(at(2026,11,1),at(2026,11,2))])],
    at(2026,11,3)).months.at(-1).ms,25*hour);
});
test('mês vazio e horas importadas da Steam não fabricam sessões ou retrospectiva',()=>{
  const data=calculateStatistics([game('PC',[],{steamMinutes:600,progress:'none'})],at(2026,6,12));
  assert.equal(data.months.at(-1).ms,0);
  assert.deepEqual(data.totals,{pc:0,retro:0,steamMinutes:600});
  assert.equal(data.backlog.queued,1);
  assert.equal(data.streak,0);
  assert.equal(data.monthly,undefined);
  assert.equal(data.yearly,undefined);
});
test('duas sessões em dias distintos liberam o mês e dois meses liberam o ano',()=>{
  const now=at(2026,6,12);
  const pc=game('PC',[session(at(2026,6,8),at(2026,6,8,2)),session(at(2026,6,9),at(2026,6,9,3))],
    {favorite:true,progress:'beaten',franchise:'Série'});
  const retro=game('Retrô',[session(at(2026,5,8),at(2026,5,8,1))],{retro:true,platform:'SNES',genre:'Aventura',studio:'Estúdio'});
  const partial=calculateStatistics([pc],now);
  assert.equal(partial.monthly.favorite,'PC');
  assert.equal(partial.monthly.ms,5*hour);
  assert.equal(partial.yearly,undefined);
  const data=calculateStatistics([pc,retro,game('Outro',[],{progress:'abandoned'})],now);
  assert.deepEqual(data.backlog,{finished:1,abandoned:1,queued:0});
  assert.equal(data.yearly.ms,6*hour);
  assert.equal(data.yearly.firstSeen,2);
  assert.equal(data.yearly.finishedNow,1);
  assert.deepEqual(data.yearly.genres,[{label:'Aventura',ms:hour}]);
  assert.deepEqual(data.yearly.franchises,[{label:'Série',ms:5*hour}]);
  assert.equal(data.totals.retro,hour);
  assert.equal(data.streak,0);
});
test('meia-noite final não marca o dia seguinte e sessões futuras ou inválidas são ignoradas',()=>{
  const now=at(2026,6,8,12);
  const g=game('PC',[session(at(2026,6,7,23),at(2026,6,8)),session(at(2026,6,10),at(2026,6,10,1)),
    session(at(2026,6,8),at(2026,6,7))]);
  const data=calculateStatistics([g],now);
  assert.equal(data.streak,1);
  assert.equal(data.totals.pc,hour);
  assert.equal(data.weeks.at(-1).ms,0);
});
test('resumo Steam lê só o cache da conta e ignora arquivo inválido sem rede',async t=>{
  const fs=require('node:fs/promises'), path=require('node:path'), os=require('node:os');
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'launcher-stats-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const cache=path.join(root,'game-details');
  await fs.mkdir(cache);
  const a='76561197960265741', b='76561197960265742';
  const data={status:'ok',items:[{name:'Teste',description:'',unlocked:true,icon:null}]};
  await fs.writeFile(path.join(cache,'achievements-'+a+'-42.json'),JSON.stringify({time:Date.now(),data}));
  await fs.writeFile(path.join(cache,'achievements-'+b+'-42.json'),JSON.stringify({time:Date.now(),data}));
  await fs.writeFile(path.join(cache,'achievements-'+a+'-43.json'),'truncado');
  const {GameDetails}=load('src/main/details.ts',{electron:{}});
  const service=new GameDetails(root,{});
  assert.deepEqual(await service.cachedTotals(a),{unlocked:1,total:1,games:1});
  assert.deepEqual(await service.cachedTotals(null),{unlocked:0,total:0,games:0});
});
test('RetroAchievements agrega somente progresso da conta atual sem baixar ou ler ROM',async t=>{
  const fs=require('node:fs/promises'), path=require('node:path'), os=require('node:os');
  const {createHash,randomBytes}=require('node:crypto');
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'launcher-ra-stats-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const current='Jogador de Teste', other='Outro jogador', hash=name=>createHash('sha256').update(name.toLowerCase()).digest('hex');
  const data={items:[{name:'Teste',description:'',unlocked:true,icon:null},{name:'Ainda bloqueada',unlocked:false}]};
  for(const name of [current,other]){
    await fs.writeFile(path.join(root,'progress-3-42-'+hash(name)+'.json'),JSON.stringify({version:1,at:1,data}));
  }
  const {RetroAchievements}=load('src/main/retroAchievements.ts',{electron:{}});
  const service=new RetroAchievements({root,credentials:async()=>({username:current,key:randomBytes(16).toString('hex')}),
    game:()=>assert.fail('Não deve acessar a ROM'),transport:()=>assert.fail('Não deve acessar a rede')});
  assert.deepEqual(await service.cachedTotals(),{unlocked:1,total:2,games:1});
});
