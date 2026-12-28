const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');

function load(entry) {
  const module = {};
  const { text } = buildSync({entryPoints:['src/'+entry+'.ts'],bundle:true,platform:'node',write:false,external:['koffi']}).outputFiles[0];
  new Function('module','require',text)(module,require);
  return module.exports;
}
const { QuickPanelService, cpuTimes, cpuUsage, networkKind, diskReadout, folderBytes } = load('main/quickPanel');
const { normalizeSettings,validSettingsPatch } = load('shared/settings');
const still={read(){},stop(){}};
const settle=()=>new Promise(resolve=>setTimeout(resolve,25));

test('CPU mede a diferença entre leituras e RAM não depende da rede',()=>{
  const before=cpuTimes([{times:{user:20,idle:80,nice:0,sys:0,irq:0}}]);
  const after=cpuTimes([{times:{user:50,idle:150,nice:0,sys:0,irq:0}}]);
  assert.equal(cpuUsage(before,after),30);
  assert.equal(cpuUsage(before,before),undefined);
  assert.equal(cpuUsage(undefined,after),undefined);
});
test('adaptador, espaço livre e preferências têm limites definidos',()=>{
  assert.equal(networkKind({'Wi-Fi':[{internal:false}]}),'Wi-Fi');
  assert.equal(networkKind({Ethernet:[{internal:false}]}),'Ethernet');
  assert.equal(networkKind({lo:[{internal:true}]}),'Sem adaptador ativo');
  assert.deepEqual(diskReadout({blocks:100,bavail:7,bsize:4096}),{total:409600,free:28672});
  const layout=normalizeSettings(null).quickLayout;
  assert.ok(validSettingsPatch({quickLayout:{order:[...layout.order].reverse(),hidden:['network']},quickInterval:5,quickOpacity:70}));
  assert.ok(!validSettingsPatch({quickLayout:{order:layout.order,hidden:['rede']}}));
  assert.ok(!validSettingsPatch({quickInterval:3}));
});
test('armazenamento respeita cancelamento e mantém contagem em cache por cinco minutos',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'quick-panel-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  await fs.writeFile(path.join(dir,'a'),Buffer.alloc(8));
  const service=new QuickPanelService({
    game:()=>undefined,battery:()=>undefined,pads:()=>[],storage:()=>({roots:[],captures:dir,saves:path.join(dir,'ausente')}),
    probe:async()=>true,performance:still,
  });
  const stopped=new AbortController();stopped.abort();
  assert.equal(await folderBytes(dir,stopped.signal),undefined);
  service.open();service.snapshot(0);await settle();
  assert.deepEqual(service.snapshot(1000).folders,{captures:8,saves:0});
  await fs.writeFile(path.join(dir,'b'),Buffer.alloc(7));
  await settle();
  assert.equal(service.snapshot(2000).folders.captures,8);
  await settle();service.snapshot(301000);await settle();
  assert.equal(service.snapshot(302000).folders.captures,15);
  service.close();await settle();
});
test('sensores do painel param ao fechar e o HUD não consulta rede, controles ou discos',async()=>{
  let controllers=0, disks=0, probes=0, aborted=false, reads=0, stops=0;
  const service=new QuickPanelService({
    game:()=>undefined,battery:()=>undefined,pads:()=>{controllers++;return [];},
    storage:()=>{disks++;return {roots:[],captures:'-',saves:'-'};},
    performance:{read(){reads++;return {gpu:12};},stop(){stops++;}},
    probe:signal=>{probes++;return new Promise(resolve=>signal.addEventListener('abort',()=>{aborted=true;resolve(false);},{once:true}));},
  });
  assert.equal(service.snapshot(0),undefined);
  service.basic();
  assert.deepEqual([controllers,disks,probes,reads],[0,0,0,0]);
  service.open();service.snapshot(0);assert.deepEqual(service.snapshot(9000).performance,{gpu:12});
  assert.equal(probes,1);
  service.close();service.close();assert.ok(aborted);assert.deepEqual([reads,stops],[2,1]);
  await settle();
  assert.equal(service.snapshot(20000),undefined);
  assert.deepEqual([controllers,disks,probes],[2,1,1]);
});
test('Guide + Y abre só o painel e consome a soltura do Guide',()=>{
  const {NativeInput}=load('main/native/input');
  const pad={player:1,guide:true,buttons:32768,rx:0,ry:0};
  let quick=0,pause=0;
  const input=new NativeInput(()=>[pad],()=>false,()=>false,()=>pause++,()=>{},undefined,undefined,()=>quick++);
  input.tick(0);input.tick(100);pad.guide=false;input.tick(200);
  assert.deepEqual([quick,pause],[1,0]);
});
