const test=require('node:test');
const assert=require('node:assert/strict');
const {buildSync}=require('esbuild');
const mod={};
new Function('module','require',buildSync({entryPoints:['src/main/steamQuiet.ts'],bundle:true,platform:'node',write:false}).outputFiles[0].text)(mod,require);
const {SteamQuiet,passiveWindow,steamProcess}=mod.exports;

test('só reconhece steam.exe e steamwebhelper.exe dentro da pasta da Steam',()=>{
  const dir='C:\\Program Files (x86)\\Steam';
  assert.ok(steamProcess(dir,dir+'\\steam.exe'));
  assert.ok(steamProcess(dir,dir+'\\bin\\cef\\cef.win7x64\\steamwebhelper.exe'));
  assert.ok(!steamProcess(dir,'C:\\Outro\\steam.exe'));
  assert.ok(!steamProcess(dir,dir+'\\steamapps\\common\\Jogo\\jogo.exe'));
});

test('minimiza só janelas passivas; diálogos com dono nunca',()=>{
  assert.ok(passiveWindow({title:'Steam',owned:false}));
  assert.ok(passiveWindow({title:'Lista de amigos',owned:false}));
  assert.ok(!passiveWindow({title:'Steam',owned:true}));
  assert.ok(!passiveWindow({title:'Conflito no Steam Cloud',owned:false}));
});

test('avisa uma única vez de diálogo que fica aberto e para no prazo',()=>{
  let now=0;
  const minimized=[],warned=[];
  let list=[{hwnd:1,title:'Steam',owned:false},{hwnd:2,title:'Conflito no Steam Cloud',owned:true},{hwnd:3,title:'Preparando para iniciar',owned:false}];
  const quiet=new SteamQuiet({steamPids:()=>new Set([10]),windows:()=>list,minimize:h=>minimized.push(h),attention:t=>warned.push(t),now:()=>now},1e9,6000);
  quiet.watch(30000);
  assert.deepEqual(minimized,[1]);
  now=3000;
  list=list.filter(w=>w.hwnd!==3); // janela curta some sozinha
  quiet.tick();
  now=6500;quiet.tick();
  now=9000;quiet.tick();
  assert.deepEqual(warned,['Conflito no Steam Cloud']);
  assert.equal(quiet.attentionWindow,2);
  now=40000;quiet.tick();
  const before=minimized.length;
  quiet.tick();
  assert.equal(minimized.length,before);
});

test('sem Steam aberta não consulta janelas',()=>{
  let asked=false;
  const quiet=new SteamQuiet({steamPids:()=>new Set(),windows:()=>{asked=true;return [];},minimize(){},attention(){},now:()=>0},1e9);
  quiet.watch(1000);
  assert.equal(asked,false);
  quiet.stop();
});
