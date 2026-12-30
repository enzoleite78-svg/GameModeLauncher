const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {buildSync}=require('esbuild');
// Compila os módulos para verificar a lógica sem controle físico conectado.
function load(entry){
  const module={};
  new Function('module','require',buildSync({entryPoints:['src/'+entry+'.ts'],bundle:true,platform:'node',write:false}).outputFiles[0].text)(module,require);
  return module.exports;
}
const {defaultControllers,defaultProfile,validControllers,physicalButton,physicalLabel,remap}=load('shared/controllers');
test('valida limites, famílias e atalhos exclusivos',()=>{
  const config=structuredClone(defaultControllers);
  config.profiles.xbox=defaultProfile('xbox');
  assert.ok(validControllers(config));
  for(const [key,bad] of Object.entries({stick:.41,trigger:.04,delay:Infinity,interval:15,speed:49,exponent:0,bindings:[0,0,2,3,4,5,8,9]})){
    assert.equal(validControllers({...config,profiles:{xbox:{...config.profiles.xbox,[key]:bad}}}),false);
  }
  assert.equal(validControllers({...config,shortcuts:{pause:'tap',quick:'tap',mouse:'stick'}}),false);
  assert.equal(validControllers({...config,profiles:{unknown:defaultProfile('xbox')}}),false);
});
test('Nintendo troca A/B e glyphs e remapear troca os slots',()=>{
  const profile={...defaultProfile('xbox'),confirm:'nintendo'};
  assert.equal(physicalButton(profile,'accept'),1);
  assert.equal(physicalLabel('xbox',physicalButton(profile,'accept')),'B');
  const next=remap(profile,'accept',3);
  assert.equal(physicalButton(next,'accept'),3);
  assert.equal(physicalButton(next,'y'),1);
  assert.equal(physicalButton(next,'back'),0);
});
test('catálogo carrega perfil antigo e recusa conflito sem perder a gravação',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'controller-catalog-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const {CatalogStore}=load('main/catalog');
  const file=path.join(dir,'catalog.json');
  await fs.writeFile(file,JSON.stringify({version:1,library:null,migrated:true,userData:{favorites:[],progress:{}}}));
  const catalog=new CatalogStore(dir);await catalog.load();
  assert.deepEqual(catalog.controllers,defaultControllers);
  const value={...defaultControllers,profiles:{nintendo:defaultProfile('nintendo')}};
  await catalog.saveControllers(value);
  await assert.rejects(catalog.saveControllers({...value,shortcuts:{pause:'tap',quick:'tap',mouse:'stick'}}));
  const reopened=new CatalogStore(dir);await reopened.load();
  assert.deepEqual(reopened.controllers,value);
});
test('XInput usa remapeamento, último jogador e atalhos personalizados',()=>{
  const {NativeInput}=load('main/native/input');
  const config={profiles:{xbox:{...defaultProfile('xbox'),confirm:'nintendo'}},shortcuts:{pause:'rb',quick:'tap',mouse:'stick'}};
  const p=player=>({player,x:0,y:0,guide:false,buttons:0});
  const pads=[p(1),p(2)],actions=[];
  const input=new NativeInput(()=>pads,()=>true,()=>false,()=>actions.push('pause'),a=>actions.push(a),undefined,undefined,
    ()=>actions.push('quick'),()=>config);
  input.tick(0);
  pads[0].buttons=8192;input.tick(50);
  pads[1].buttons=4096;input.tick(100);
  assert.equal(input.activePlayer,2);
  pads[0].buttons=0;pads[1].buttons=0;input.tick(130);
  assert.deepEqual(actions,['accept','back']);
  pads[1].guide=true;input.tick(180);pads[1].guide=false;input.tick(200);
  pads[1].guide=true;pads[1].buttons=512;input.tick(220);pads[1].guide=false;input.tick(240);
  assert.deepEqual(actions,['accept','back','quick','pause']);
});

// Revisão das etapas 2–4: a zona morta não é o limite de navegação.
test('analógico só navega além da metade do curso útil, no XInput e na Gamepad API',()=>{
  const {navThreshold}=load('shared/controllers');
  assert.ok(Math.abs(navThreshold(defaultProfile('xbox'))-.55)<.01);
  const {NativeInput}=load('main/native/input');
  const pad={player:1,x:0,y:0,rx:0,ry:0,lt:0,rt:0,guide:false,buttons:0},sent=[];
  const input=new NativeInput(()=>[pad],()=>true,()=>false,()=>{},a=>sent.push(a));
  input.tick(0);
  pad.x=.3;input.tick(20);pad.x=0;input.tick(40);
  assert.deepEqual(sent,[]);
  pad.x=.7;input.tick(60);
  assert.deepEqual(sent,['right']);
});
test('Guide segurado avisa o launcher e Guide + Y não vira Y na Gamepad API',()=>{
  const {NativeInput}=load('main/native/input');
  const pad={player:1,x:0,y:0,rx:0,ry:0,lt:0,rt:0,guide:false,buttons:0},held=[];
  const input=new NativeInput(()=>[pad],()=>false,()=>true,()=>{},()=>{},undefined,undefined,()=>{},
    ()=>defaultControllers,()=>false,on=>held.push(on));
  input.tick(0);pad.guide=true;input.tick(100);input.tick(200);pad.guide=false;input.tick(300);
  assert.deepEqual(held,[true,false]);

  // Launcher em foco: o renderer recebe o aviso e ignora o Y do mesmo controle.
  const code=buildSync({entryPoints:['src/renderer/lib/input.ts'],bundle:true,platform:'node',write:false}).outputFiles[0].text;
  const frames=new Map(),events={},actions=[];
  let id=0,guide;
  const gamepad={index:0,connected:true,id:'Xbox 360 Controller (XInput STANDARD GAMEPAD)',axes:[0,0,0,0],buttons:[]};
  const globals={
    location:{hash:''},window:{addEventListener:(k,h)=>events[k]=h,api:{onGuide:cb=>guide=cb}},
    document:{documentElement:{dataset:{}},hasFocus:()=>true},
    navigator:{getGamepads:()=>[gamepad]},
    requestAnimationFrame:fn=>{frames.set(++id,fn);return id;},cancelAnimationFrame:n=>frames.delete(n),
  };
  const mod={};
  new Function('module','require',...Object.keys(globals),code)(mod,require,...Object.values(globals));
  mod.exports.onAction(a=>actions.push(a));
  const tick=()=>{const fn=frames.get(id);frames.clear();fn(100);};
  const press=(i,on)=>{gamepad.buttons=Array.from({length:17},(_,n)=>({pressed:n===i&&on,value:n===i&&on?1:0}));};
  events.gamepadconnected({gamepad});
  gamepad.axes=[.3,0,0,0];tick();
  assert.deepEqual(actions,[]);
  gamepad.axes=[0,0,0,0];
  guide(true);press(3,true);tick();press(3,false);tick();guide(false);
  assert.deepEqual(actions,[]);
  press(3,true);tick();
  assert.deepEqual(actions,['y']);
});

// "Aperte o botão": o React é de mentira, só para rodar a espera quadro a quadro.
function waiting(hash=''){
  const code=buildSync({stdin:{contents:"export {useNextButton} from './components/padCapture';export {onFrontAction} from './lib/input';",resolveDir:'src/renderer',loader:'ts'},
    bundle:true,platform:'node',external:['react'],write:false}).outputFiles[0].text;
  const w={now:0,focus:true,done:[],left:8},gamepad={index:0,connected:true,id:'Xbox',axes:[0,0,0,0],buttons:[]};
  let frame;
  const react={useState:v=>[v,n=>{w.left=n;}],useRef:v=>({current:v}),useEffect:fn=>{fn();}};
  const globals={location:{hash},window:{addEventListener(){},api:{onInputBlock:cb=>{w.block=cb;}}},document:{documentElement:{dataset:{}},hasFocus:()=>w.focus},
    navigator:{getGamepads:()=>[gamepad]},performance:{now:()=>w.now},requestAnimationFrame:fn=>{frame=fn;return 1;},cancelAnimationFrame(){}};
  const mod={};
  new Function('module','require',...Object.keys(globals),code)(mod,name=>name==='react'?react:require(name),...Object.values(globals));
  w.front=mod.exports.onFrontAction;
  mod.exports.useNextButton(t=>w.done.push(t));
  /** Segura o botão (-1 é nenhum) por um tempo, em quadros de 100 ms. */
  w.hold=(b,ms=200)=>{gamepad.buttons=Array.from({length:17},(_,i)=>({pressed:i===b,value:i===b?1:0}));for(let t=0;t<ms&&!w.done.length;t+=100){w.now+=100;frame();}};
  return w;
}
test('a espera pelo botão pega o próximo aperto ao soltar e desiste sozinha em 8 s',()=>{
  const a=waiting();
  a.hold(0);assert.deepEqual(a.done,[],'o que já estava apertado não vale');
  a.hold(-1);a.hold(1);assert.deepEqual(a.done,[]);a.hold(-1);assert.deepEqual(a.done,['B']);
  const b=waiting();b.hold(-1,7900);assert.deepEqual(b.done,[]);b.hold(-1,200);assert.deepEqual(b.done,[null]);
});
test('a espera pelo botão ignora o aperto feito no jogo ou no aviso, e o tempo para',()=>{
  for(const [name,leave,back] of [['sem foco',w=>{w.focus=false;},w=>{w.focus=true;}],['aviso',w=>{w.off=w.front(()=>{});},w=>w.off()]]){
    const w=waiting();
    w.hold(-1,1000);w.hold(0);leave(w);w.hold(-1);
    assert.deepEqual(w.done,[],name+': apertado antes de sair');
    const left=w.left;w.hold(1);w.hold(-1,20000);w.hold(1);
    assert.deepEqual(w.done,[],name);assert.equal(w.left,left,name+': o tempo para');
    back(w);w.hold(1);w.hold(-1);assert.deepEqual(w.done,[],name+': ainda apertado na volta');
    w.hold(2);w.hold(-1);assert.deepEqual(w.done,['X'],name);
  }
});
test('no modo mouse a espera pelo botão não lê o controle e desiste em 8 s; saindo dele a tempo, volta a valer',()=>{
  const a=waiting();a.hold(-1);a.block(true);a.hold(1);a.hold(-1,7000);assert.deepEqual(a.done,[]);
  a.hold(1,1000);assert.deepEqual(a.done,[null],'desiste sem escolher');
  const b=waiting();b.hold(-1);b.hold(0);b.block(true);b.hold(-1);b.hold(1);b.block(false);b.hold(1);b.hold(-1);assert.deepEqual(b.done,[],'ainda apertado na volta');
  b.hold(2);b.hold(-1);assert.deepEqual(b.done,['X']);
  const c=waiting();c.block(true);c.focus=false;c.hold(-1,20000);assert.deepEqual(c.done,[],'sem o foco o tempo para também no modo mouse');
});
test('no menu do botão Home a espera pelo botão vale mesmo sem o foco',()=>{
  const w=waiting('#overlay');w.focus=false;w.block(true);
  w.hold(-1);w.hold(1);w.hold(-1);assert.deepEqual(w.done,['B']);
});
