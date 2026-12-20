const {test}=require('node:test'), assert=require('node:assert/strict');
const {buildSync}=require('esbuild');
const mod={};
new Function('module','require',buildSync({entryPoints:['src/main/mouseMode.ts'],bundle:true,platform:'node',external:['koffi'],write:false}).outputFiles[0].text)(mod,require);
test('SendInput conserva pares UTF-16 e limita as teclas externas',()=>{
 const m={}, packets=[];
 const source=buildSync({entryPoints:['src/main/native/sendInput.ts'],bundle:true,platform:'node',external:['./dll'],write:false}).outputFiles[0].text;
 new Function('module','require',source)(m,()=>({dll:()=>()=> (count,b,size)=>{packets.push([b,size]);return count;}}));
 assert.ok(m.exports.typeKey('🎮'));const [data,size]=packets[0], offset=size===40?8:4;
 assert.equal(data.length,size*4);assert.equal(data.readUInt16LE(offset+2),'🎮'.charCodeAt(0));
 assert.equal(data.readUInt32LE(size+offset+4),6);
 assert.ok(m.exports.typeKey('Tab'));assert.ok(!m.exports.typeKey('atalho inválido'));
});
// A combinação longa é exclusiva e não produz um segundo pause na soltura.
test('Guide com analógico direito consome o controle do launcher',()=>{
 const m={};
 new Function('module','require',buildSync({entryPoints:['src/main/native/input.ts'],bundle:true,platform:'node',write:false}).outputFiles[0].text)(m,require);
 let active=false,toggles=0;
 const p={player:1,rx:.8,ry:0,guide:true,buttons:0};
 const service=new m.exports.NativeInput(()=>[p],()=>active,()=>false,()=>toggles++,()=>assert.fail(),()=>active=true,()=>active);
 service.tick(0);service.tick(601);p.guide=false;service.tick(630);
 assert.ok(active);assert.equal(toggles,0);
});
test('envio externo exige modo teclado e a mesma janela ainda ativa',async()=>{
 const mod={};const sent=[];
 const src=buildSync({entryPoints:['src/main/overlay.ts'],bundle:true,platform:'node',
   external:['electron','./native/windows','./native/sendInput'],write:false}).outputFiles[0].text;
 new Function('module','require',src)(mod,id=>id==='./native/sendInput'?{typeKey:key=>{sent.push(key);return true;}}:
   id==='electron'||id==='./native/windows'?{}:require(id));
 const menu=new mod.exports.Overlay({},'url',()=>undefined,()=>{});
 menu.window={};
 assert.ok((await menu.command('type','A')).error);
 menu.mode='keyboard';let active=false;menu.targetWindow={active:()=>active};
 assert.ok((await menu.command('type','B')).error);
 active=true;await menu.command('type','ç');assert.deepEqual(sent,['ç']);
});
// O coletor registra os eventos sem mover o ponteiro durante a suíte.
test('zona morta, curva, clique, arraste, rolagem e saída por B',()=>{
 const {MouseMode,curve}=mod.exports, events=[];
 const mode=new MouseMode((...args)=>{events.push(args);return true;});
 assert.equal(curve(.15),0);assert.ok(Math.abs(curve(.575)-.25)<.001);
 const pad={x:1,y:0,rx:1,ry:0,buttons:4096|16384|256|512,rt:0};
 mode.tick(pad,-2,16);assert.deepEqual(events,[]);
 mode.tick({...pad,buttons:0,rx:0},-1,16);mode.tick(pad,0,16);assert.deepEqual(events.map(e=>e[0]),[1,4096,2,8,16,128,256,128,256]);
 pad.buttons=8192;pad.rt=1;assert.ok(mode.tick(pad,10,16));assert.equal(mode.tick(pad,1010,16),false);
 mode.stop();assert.equal(events.at(-1)[0],4);
});
