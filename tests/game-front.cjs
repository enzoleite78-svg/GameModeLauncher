const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {buildSync}=require('esbuild');
function load(entry){
  const mod={};
  const code=buildSync({entryPoints:['src/'+entry+'.ts'],bundle:true,platform:'node',external:['koffi','electron'],write:false}).outputFiles[0].text;
  new Function('module','require',code)(mod,require);
  return mod.exports;
}
const {GameFront}=load('main/gameFront');
const {GameFreeze,freezable}=load('main/gameFreeze');
const {stickDirection,validControllers,deviceFamily,deviceProfile,physicalButton,physicalLabel,defaultControllers}=load('shared/controllers');

function front(){
  const f={now:0,front:1,windows:[],pids:new Set(),steam:new Set([50]),log:[],under:[]};
  f.service=new GameFront({self:1,now:()=>f.now,foreground:()=>f.front,windows:pids=>f.windows.filter(w=>pids.has(w.pid)),steam:()=>f.steam,
    top:on=>f.log.push('top:'+on),focusSelf:()=>f.log.push('self'),focus:h=>{f.log.push('focus:'+h);return true;},yield:()=>f.log.push('yield'),behind:h=>f.under.push(h)},1e6);
  f.at=t=>{f.now=t;f.service.tick();};
  f.begin=(cover=true)=>f.service.begin(()=>f.pids,cover);
  return f;
}
test('por cima durante a abertura; a janela do jogo vem para a frente e a troca de janela também',()=>{
  const f=front();
  f.begin();
  f.front=50;f.at(500);               // diálogo da Steam pegou o foco
  assert.deepEqual(f.log,['top:true','self']);
  f.front=1;f.pids.add(9);f.windows=[{hwnd:7,pid:9,width:20,height:20}];
  f.at(1000);
  assert.equal(f.log.length,2,'janela minúscula é ignorada');
  f.windows=[{hwnd:7,pid:9,width:640,height:360}];f.at(1500);
  assert.deepEqual(f.log.slice(2),['top:false','focus:7']);
  f.front=9;f.at(2000);
  f.windows=[{hwnd:8,pid:9,width:1920,height:1080}];f.front=1;f.at(9000);
  assert.equal(f.log.at(-1),'focus:8');
  f.at(9500);f.at(10000);f.at(10500);
  assert.deepEqual(f.log.slice(-2),['focus:8','yield']);
  f.service.end();
});
test('jogo que pega o foco sozinho: o launcher sai de cima dele',()=>{
  const f=front();f.begin();
  f.pids.add(9);f.windows=[{hwnd:7,pid:9,width:1920,height:1080}];f.front=9;f.at(1000);
  assert.deepEqual(f.log,['top:true','top:false']);
  assert.deepEqual(f.under,[7]);
  f.windows=[{hwnd:8,pid:9,width:1920,height:1080}];f.at(2000);
  assert.deepEqual(f.under,[7,8]);
  f.front=1;f.windows=[];f.at(3000);
  assert.equal(f.under.length,2,'sem o jogo na frente, nada muda');
  f.service.end();
});
test('Alt+Tab do usuário não é desfeito e a cobertura acaba',()=>{
  const f=front();
  f.begin();f.front=77;f.at(1000);f.at(4000);
  assert.equal(f.log.at(-1),'top:false');
  f.pids.add(9);f.windows=[{hwnd:7,pid:9,width:640,height:360}];f.at(5000);
  assert.ok(!f.log.some(l=>l.startsWith('focus')));
  f.service.end();
  const g=front();g.begin();g.at(61_000);
  assert.equal(g.log.at(-1),'top:false');g.service.end();
});
test('jogo aberto por outro programa libera a tela depois de confirmado',()=>{
  const f=front();f.begin();f.at(1000);f.service.confirmed();f.at(5000);
  assert.deepEqual(f.log,['top:true']);
  f.at(11_500);
  assert.deepEqual(f.log.slice(1),['top:false','yield']);
  assert.equal(f.service.watching,false);
});
test('congela, registra, descongela e recupera depois de uma queda',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gml-freeze-'));
  const journal=path.join(dir,'j.json');
  const log=[];
  const created={1:'a',2:'b',3:'c'};
  const io={journal,created:p=>created[p],suspend:p=>{log.push('s'+p);return p!==2;},resume:p=>{log.push('r'+p);return true;}};
  const one=new GameFreeze(io);
  assert.ok(one.freeze([{pid:1,created:'a',file:''},{pid:2,created:'b',file:''},{pid:3,created:'outro',file:''}]));
  assert.deepEqual(log,['s1','s2']);
  assert.deepEqual(JSON.parse(fs.readFileSync(journal)),[{pid:1,created:'a'}]);
  new GameFreeze(io).recover();
  assert.deepEqual(log.slice(2),['r1']);
  assert.ok(!fs.existsSync(journal));
  one.thaw();one.thaw();
  assert.deepEqual(log.slice(2),['r1','r1']);
  assert.ok(!one.active);
  fs.rmSync(dir,{recursive:true});
});
test('o que o Windows não retoma fica no registro, é tentado de novo e não solta a pausa atual',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gml-freeze-')),journal=path.join(dir,'j.json'),log=[],created={1:'a',2:'b'};
  let ok=false,changes=0;
  const io={journal,created:p=>created[p],suspend:()=>true,resume:p=>{log.push(p);return ok;},changed:()=>changes++},a={pid:1,created:'a',file:''},b={pid:2,created:'b',file:''},saved=()=>JSON.parse(fs.readFileSync(journal)).map(x=>x.pid);
  try{
    const one=new GameFreeze(io);
    assert.ok(one.freeze([a]));assert.ok(!one.released([a]));
    one.thaw();assert.ok(!one.active);assert.ok(!one.released([a])&&!one.released());assert.deepEqual(saved(),[1]);
    assert.ok(!one.freeze([a]),'não congela duas vezes o mesmo');
    // Outro jogo congela por cima: a nova tentativa mexe só no antigo.
    assert.ok(one.released([b]));assert.ok(one.freeze([b]));assert.deepEqual(saved(),[1,2]);
    ok=true;log.length=0;const before=changes;t.mock.timers.tick(5001);
    assert.deepEqual(log,[1]);assert.ok(one.released([a])&&one.active);assert.deepEqual(saved(),[2]);assert.equal(changes,before+1);
    // O launcher caiu com o jogo preso: a próxima abertura tenta, e a seguinte também.
    ok=false;const two=new GameFreeze(io);two.recover();assert.ok(!two.released([b]));assert.deepEqual(saved(),[2]);
    ok=true;const three=new GameFreeze(io);three.recover();assert.ok(three.released());assert.ok(!fs.existsSync(journal));
    // O número foi para outro programa: nunca mexe nele.
    one.thaw();one.freeze([a]);created[1]='outro';log.length=0;one.thaw();assert.deepEqual(log,[]);assert.ok(one.released());
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('acesso negado: não conta como jogo preso, mas o próprio jogo nunca é dado como solto',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gml-freeze-')),journal=path.join(dir,'j.json'),log=[];
  t.mock.timers.enable({apis:['setTimeout']});
  t.mock.method(process,'kill',pid=>{if(pid===1)throw Object.assign(new Error(),{code:'EPERM'});return true;});
  try{
    fs.writeFileSync(journal,JSON.stringify([{pid:1,created:'a'},{pid:2,created:'b'}]));
    const now={};const one=new GameFreeze({journal,created:p=>now[p],suspend:()=>true,resume:p=>log.push(p)>0});one.recover();
    assert.ok(!one.released(),'o 2 ainda dá para abrir');now[2]='outro';t.mock.timers.tick(5001);assert.ok(one.released(),'só sobrou o negado');
    // Se for mesmo o nosso jogo, fechar ainda pede o segundo sim, e ele volta quando o acesso voltar.
    assert.ok(!one.released([{pid:1,created:'a'}]));assert.deepEqual(log,[]);
    now[1]='a';t.mock.timers.tick(5001);assert.deepEqual(log,[1]);assert.ok(one.released([{pid:1,created:'a'}]));assert.ok(!fs.existsSync(journal));
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('jogos com antitrapaça ou servidor não congelam',()=>{
  assert.ok(freezable(413150,['Stardew Valley.exe','Content']));
  assert.ok(!freezable(1,['EasyAntiCheat','Jogo.exe']));
  assert.ok(!freezable(1,['BattlEye']));
  assert.ok(!freezable(730,[]));
  assert.ok(freezable('gog:123',['bear.exe']));
});
test('o Windows congela e retoma um processo de verdade',{skip:process.platform!=='win32'},async()=>{
  const {suspendPid,resumePid}=load('main/native/freeze');
  const child=spawn(process.execPath,['-e','setInterval(()=>process.stdout.write("."),20)'],{stdio:['ignore','pipe','ignore']});
  let n=0;child.stdout.on('data',d=>{n+=d.length;});
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  try{
    while(!n)await wait(30);
    assert.ok(suspendPid(child.pid));await wait(120);
    const at=n;await wait(300);assert.equal(n,at);
    assert.ok(resumePid(child.pid));await wait(300);assert.ok(n>at);
    assert.ok(!suspendPid(process.pid));
  }finally{child.kill();}
});
test('uma direção por vez, com folga para soltar',()=>{
  assert.equal(stickDirection(.7,.65,.55),'right');
  assert.equal(stickDirection(.7,.75,.55,'right'),'right');
  assert.equal(stickDirection(.3,.9,.55,'right'),'down');
  assert.equal(stickDirection(.4,0,.55,'right'),'right');
  assert.equal(stickDirection(.3,0,.55,'right'),undefined);
});
test('nome e tipo do controle: Nintendo sempre mostra A para selecionar',()=>{
  const base={...defaultControllers};
  assert.ok(validControllers({...base,devices:{'xinput-1':{name:'GameSir G7 Pro',family:'nintendo'}}}));
  assert.ok(!validControllers({...base,devices:{'xinput-1':{name:''}}}));
  assert.ok(!validControllers({...base,devices:{'xinput-1':{family:'sega'}}}));
  const config={...base,devices:{'xinput-1':{family:'nintendo'}}};
  assert.equal(deviceFamily(config,'Xbox 360 Controller (XInput STANDARD GAMEPAD)',0),'nintendo');
  assert.equal(deviceFamily(config,'Xbox 360 Controller (XInput STANDARD GAMEPAD)',1),'xbox');
  for(const xinput of [true,false]){
    const p=deviceProfile(config,'nintendo',xinput);
    assert.equal(physicalLabel('nintendo',physicalButton(p,'accept'),xinput),'A');
    assert.equal(physicalLabel('nintendo',physicalButton(p,'back'),xinput),'B');
  }
});
