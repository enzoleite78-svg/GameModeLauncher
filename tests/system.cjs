const test=require('node:test');
const assert=require('node:assert/strict');
const {buildSync}=require('esbuild');
function load(entry) {
  const mod={};
  const output=buildSync({entryPoints:['src/main/'+entry+'.ts'],bundle:true,platform:'node',write:false,external:['koffi']}).outputFiles[0];
  new Function('module','require',output.text)(mod,require);
  return mod.exports;
}

const {SystemService}=load('system');
const {parsePowerPlans,changePowerPlan}=load('powerPlans');
const guid='381b4222-f694-41f0-9685-ff5bb260df2e';
const other='8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c';
const pt='Esquemas de Energia Existentes (* Ativo)\r\nGUID do Esquema de Energia: '+guid+'  (Equilibrado) *\r\nGUID do Esquema de Energia: '+other+' (Alto desempenho)';
const en='Existing Power Schemes (* Active)\nPower Scheme GUID: '+guid.toUpperCase()+' (Balanced) *\nPower Scheme GUID: '+other+' (High performance (AC))';
test('powercfg em português e inglês, inclusive nome com parênteses',()=>{
  assert.deepEqual(parsePowerPlans(pt),[{id:guid,name:'Equilibrado',active:true},{id:other,name:'Alto desempenho',active:false}]);
  assert.deepEqual(parsePowerPlans(en),[{id:guid,name:'Balanced',active:true},{id:other,name:'High performance (AC)',active:false}]);
});
test('powercfg só recebe parâmetros da lista atual',async()=>{
  const calls=[];
  const run=async args=>{calls.push(args);return args[0]==='/list'?pt:'';};
  assert.equal(await changePowerPlan('00000000-0000-0000-0000-000000000000',run),false);
  assert.deepEqual(calls,[['/list']]);
  assert.ok(await changePowerPlan(other,run));
  assert.deepEqual(calls.at(-1),['/setactive',other]);
});
function fixture(now,failKeep=false){
  const calls=[];
  const current={id:'1080',width:1920,height:1080,hz:60};
  const next={...current,id:'120',hz:120};
  const list={id:'screen',label:'TV',current,modes:[current,next],hdr:false};
  let off=false;
  const service=new SystemService({
    monitors:()=>[list],plans:async()=>parsePowerPlans(pt),
    plan:async id=>{calls.push(id);return true;},
    screen:(id,kind,value)=>({apply(){
      calls.push(['preview',kind,value]);
      return {keep:()=>{calls.push('keep');if(failKeep)throw Error('Driver indisponível');return true;},revert:()=>{calls.push('revert');return true;}};
    }}),
    consoleState:()=>({startup:false,returnAfterGame:true,shutdownOnMenuExit:off}),
    preference:async(kind,value)=>{off=value;calls.push([kind,value]);return true;},
    exit:async power=>{calls.push(['exit',power]);return true;},
    desktop:()=>{},open:async()=>{},report:(_,message)=>calls.push(message),
  },15000,now);
  return {service,calls,list};
}
test('prévia reverte exatamente ao prazo, mesmo sem respostas da interface',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let now=1000;
  const {service,calls}=fixture(()=>now);
  const request={kind:'mode',monitor:'screen',mode:'120'};
  const {review}=await service.command(1,'review',request);
  assert.deepEqual(calls,[]);
  assert.ok((await service.command(2,'confirm',review.token)).error);
  const {trial}=await service.command(1,'confirm',review.token);
  assert.equal(trial.expires,16000);
  assert.deepEqual(calls,[['preview','mode','120']]);
  now+=14999;t.mock.timers.tick(14999);
  assert.equal(calls.length,1);
  now++;t.mock.timers.tick(1);
  assert.equal(calls[1],'revert');
  assert.ok((await service.command(1,'keep',trial.token)).error);
});
test('HDR reverte ao fechar e resolução só grava depois de Manter',async()=>{
  const {service,calls}=fixture();
  const first=await service.command(1,'review',{kind:'hdr',monitor:'screen',enabled:true});
  await service.command(1,'confirm',first.review.token);
  service.release(1);
  assert.deepEqual(calls,[['preview','hdr',true],'revert']);
  const second=await service.command(2,'review',{kind:'mode',monitor:'screen',mode:'120'});
  const {trial}=await service.command(2,'confirm',second.review.token);
  assert.equal(calls.includes('keep'),false);
  await service.command(2,'keep',trial.token);
  assert.equal(calls.at(-1),'keep');
});
test('exceção ao gravar resolução ainda tenta reverter',async()=>{
  const {service,calls}=fixture(Date.now,true);
  const {review}=await service.command(1,'review',{kind:'mode',monitor:'screen',mode:'120'});
  const {trial}=await service.command(1,'confirm',review.token);
  const reply=await service.command(1,'keep',trial.token);
  assert.match(reply.error,/revertida/);
  assert.deepEqual(calls.slice(-2),['keep','revert']);
});
test('exit e preferências exigem confirmação, sem permitir GUID forjado',async()=>{
  const {service,calls}=fixture();
  assert.ok((await service.command(1,'review',{kind:'plan',id:'fake'})).error);
  let reply=await service.command(1,'review',{kind:'shutdownOnMenuExit',enabled:true});
  assert.deepEqual(calls,[]);
  await service.command(1,'confirm',reply.review.token);
  reply=await service.command(1,'review',{kind:'exit'});
  assert.match(reply.review.label,/desligar/);
  assert.ok((await service.command(2,'confirm',reply.review.token)).error);
  await service.command(1,'confirm',reply.review.token);
  assert.deepEqual(calls,[['shutdownOnMenuExit',true],['exit',true]]);
});
test('DEVMODEW usa largura, altura e frequência nos offsets de vídeo',()=>{
  const {decodeMode}=load('native/display');
  const data=Buffer.alloc(220);
  data.writeUInt32LE(2560,172);data.writeUInt32LE(1440,176);data.writeUInt32LE(120,184);
  assert.deepEqual(decodeMode(data),{id:'2560x1440x120',width:2560,height:1440,hz:120});
});
