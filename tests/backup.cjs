const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {EventEmitter}=require('node:events');
const {buildSync}=require('esbuild');
function load(entry){
  const mod={};
  const source=buildSync({entryPoints:['src/main/'+entry+'.ts'],bundle:true,platform:'node',write:false,external:['electron']}).outputFiles[0].text;
  new Function('module','require',source)(mod,name=>name==='electron'?{}:require(name));
  return mod.exports;
}
const {CatalogStore}=load('catalog');
const {BackupService,portable}=load('backup');
const {modStatus,openModApp}=load('modApps');
const game='r123456789abc', avatar='avatar-abcd1234.png', pack='user-abcd1234';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jMhkAAAAASUVORK5CYII=','base64');
const capture='2026-12-18_19-10-00.png';
const basic={version:1,library:null,userData:{favorites:[],progress:{}},migrated:true};
async function write(file,data){
  await fs.mkdir(path.dirname(file),{recursive:true});
  await fs.writeFile(file,data);
}
async function fixture(t){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'launcher-backup-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const source=path.join(root,'source'), target=path.join(root,'target'), dest=path.join(root,'export');
  await fs.mkdir(dest);
  const manual=path.join(root,'Manual.pdf');
  await write(manual,'%PDF-1.4\n');
  await write(path.join(source,'avatar',avatar),png);
  await write(path.join(source,'sounds',pack,'move.wav'),Buffer.from('RIFF....WAVE'));
  await write(path.join(source,'retroart',game,'front-42.png'),png);
  await write(path.join(source,'captures','Exemplo',capture),png);
  const when=new Date('2026-11-01T14:00:00Z');
  await fs.utimes(path.join(source,'captures','Exemplo',capture),when,when);
  await write(path.join(source,'captures','Exemplo','foto-pessoal.png'),png);
  const retro={systems:{},emulators:[],games:[],play:{},manuals:{[game]:manual},
    art:{[game]:{front:{file:'front-42.png',source:'manual',locked:true,w:1,h:1}}}};
  await write(path.join(source,'catalog.json'),JSON.stringify({...basic,avatar:'custom',customAvatar:avatar,retro,
    settings:{volume:20,soundPack:pack},encryptedSteamKey:'protegido-local',encryptedGridKey:'protegido-local',
    encryptedScreenCredentials:'protegido-local', encryptedRaCredentials:'YWJjZGVmZw==',
    soundPacks:[{name:'Meu pack',id:pack,sounds:['move']}]}));
  await write(path.join(target,'catalog.json'),JSON.stringify({...basic,settings:{volume:90},encryptedSteamKey:'chave-local-do-destino'}));
  const build=async dir=>{
    const catalog=new CatalogStore(dir);
    await catalog.load();
    return {catalog,service:new BackupService({root:dir,catalog,busy:()=>false,captureBase:()=>path.join(dir,'captures'),
      captureDirectories:()=>[path.join(dir,'captures','Exemplo')]})};
  };
  const a=await build(source),b=await build(target);
  return {a,b,source,target,dest,manual,root};
}
test('exportação em pasta, sem segredos ou caminhos locais, restaura mídia e preserva o estado anterior',async t=>{
  const {a,b,source,target,dest,manual}=await fixture(t);
  const clean=await a.service.export(dest,false);
  assert.equal(clean.summary.captures,0);
  assert.equal(clean.summary.files,4);
  assert.ok(clean.folder.endsWith('.launcher-backup'));
  const manifest=await fs.readFile(path.join(clean.folder,'manifest.json'),'utf8');
  assert.doesNotMatch(manifest,/encrypted|protegido-local|Manual\.pdf/);
  assert.ok(!manifest.includes(JSON.stringify(manual)));
  const full=await a.service.export(dest,true);
  assert.equal(full.summary.manuals,1);
  assert.equal(full.summary.captures,1);
  assert.equal(full.summary.files,5);
  const existing=path.join(target,'captures','Exemplo',capture);
  await write(existing,'captura local');
  const review=await b.service.review(full.folder);
  await assert.rejects(b.service.confirm('token errado'),/Confirmação vencida/);
  const accepted=await b.service.review(full.folder);
  assert.notEqual(accepted.token,review.token);
  await b.service.confirm(accepted.token);
  assert.equal(b.catalog.settings.volume,20);
  assert.equal(b.catalog.encryptedSteamKey,'chave-local-do-destino');
  assert.notEqual(b.catalog.settings.soundPack,pack);
  assert.deepEqual(await fs.readFile(path.join(target,'avatar',b.catalog.snapshot().customAvatar)),png);
  assert.equal((await fs.readFile(b.catalog.retro.manuals[game])).toString(),'%PDF-1.4\n');
  assert.deepEqual(await fs.readFile(path.join(target,'retroart',game,b.catalog.retro.art[game].front.file)),png);
  assert.equal((await fs.readFile(existing)).toString(),'captura local');
  const snapshots=await fs.readdir(path.dirname(existing));
  assert.equal(snapshots.length,2);
  const copy=snapshots.find(file=>file!==capture);
  assert.equal((await fs.stat(path.join(path.dirname(existing),copy))).mtimeMs,Date.parse('2026-11-01T14:00:00Z'));
  const points=await fs.readdir(path.join(target,'restore-points'));
  const prior=JSON.parse(await fs.readFile(path.join(target,'restore-points',points[0],'manifest.json'),'utf8'));
  assert.equal(prior.catalog.settings.volume,90);
  assert.deepEqual(await fs.readFile(path.join(source,'avatar',avatar)),png);
  await assert.rejects(b.service.confirm(accepted.token),/Confirmação vencida/);
});
test('recusa troca do manifesto depois da revisão, adulteração, travessia e credencial injetada',async t=>{
  const {a,b,dest,target}=await fixture(t);
  const {folder,manifest}=await a.service.export(dest,true);
  const ref=path.join(folder,'manifest.json');
  const review=await b.service.review(folder);
  await fs.writeFile(ref,JSON.stringify({...manifest,created:manifest.created+1}));
  await assert.rejects(b.service.confirm(review.token),/mudou/);
  await fs.writeFile(ref,JSON.stringify({...manifest,catalog:{...manifest.catalog,encryptedSteamKey:'injetada'}}));
  await assert.rejects(b.service.review(folder),/não portáteis/);
  await fs.writeFile(ref,JSON.stringify({...manifest,assets:[...manifest.assets,{name:'captures/../fora/2026-12-18_19-10-00.png',bytes:1,sha256:'1'.repeat(64)}]}));
  await assert.rejects(b.service.review(folder),/Nome de arquivo/);
  await fs.writeFile(ref,JSON.stringify(manifest));
  await fs.appendFile(path.join(folder,'avatar',avatar),'alterada');
  await assert.rejects(b.service.review(folder),/corrompido/);
  assert.equal(b.catalog.settings.volume,90);
  assert.deepEqual(await fs.readdir(target),['catalog.json']);
});
test('recusa atalho na mídia e não substitui arquivo externo',async t=>{
  const {a,b,dest,root}=await fixture(t);
  const {folder}=await a.service.export(dest,false);
  const outside=path.join(root,'fora');
  await write(path.join(outside,avatar),png);
  const moved=path.join(folder,'avatar');
  await fs.rename(moved,path.join(folder,'guardado'));
  await fs.symlink(outside,moved,'junction');
  await assert.rejects(b.service.review(folder),/indisponível/);
  assert.deepEqual(await fs.readFile(path.join(outside,avatar)),png);
});
test('rejeita revisão quando backup automático falha e mantém catálogo atual',async t=>{
  const {a,b,dest,target}=await fixture(t);
  const {folder}=await a.service.export(dest,false);
  const {token}=await b.service.review(folder);
  await write(path.join(target,'restore-points'),'bloqueio');
  await assert.rejects(b.service.confirm(token),/Pasta indisponível/);
  assert.equal(b.catalog.settings.volume,90);
});
test('falha ao aplicar catálogo desfaz somente cópias novas e mantém a cópia de segurança',async t=>{
  const {a,b,dest,target}=await fixture(t);
  const {folder}=await a.service.export(dest,true);
  const {token}=await b.service.review(folder);
  b.catalog.restorePortable=async()=>{throw new Error('escrita bloqueada');};
  await assert.rejects(b.service.confirm(token),/escrita bloqueada/);
  assert.equal(b.catalog.settings.volume,90);
  assert.deepEqual(await fs.readdir(path.join(target,'avatar')),[]);
  assert.deepEqual(await fs.readdir(path.join(target,'captures','Exemplo')),[]);
  assert.equal((await fs.readdir(path.join(target,'restore-points'))).length,1);
});
test('integrações verificam PE, não passam argumentos e revalidam instalação',async t=>{
  const {root}=await fixture(t);
  const exe=path.join(root,'Sync.exe');
  const contents=Buffer.alloc(68);
  contents.write('MZ');contents.writeUInt32LE(64,60);contents.write('PE',64);
  await write(exe,contents);
  const paths={sync:exe,hub:path.join(root,'ausente.exe')};
  assert.deepEqual(await modStatus(paths),{sync:'ready',hub:'missing'});
  const calls=[];
  await openModApp(paths,'sync',(file,args,options)=>{
    calls.push([file,args,options.cwd,options.shell]);
    const fake=new EventEmitter();
    fake.unref=()=>{};
    queueMicrotask(()=>fake.emit('spawn'));
    return fake;
  });
  assert.deepEqual(calls,[[exe,[],root,false]]);
  await fs.writeFile(exe,'não é um PE');
  await assert.rejects(openModApp(paths,'sync',()=>assert.fail('Não deve iniciar')));
  assert.equal(portable({...basic,modApps:paths}).modApps,undefined);
});
test('importação mantém os manuais locais de jogos que não estão no backup',async t=>{
  const {a,b,dest,root,target}=await fixture(t);
  // O destino já vinculou um manual próprio a outro jogo. O vínculo é da máquina, como as pastas.
  const other='r00000000abcd', local=path.join(root,'Local.pdf');
  await write(local,'%PDF-1.4\n');
  await write(path.join(target,'catalog.json'),JSON.stringify({...basic,
    retro:{systems:{},emulators:[],games:[],play:{},manuals:{[other]:local}}}));
  await b.catalog.load();
  const {folder}=await a.service.export(dest,false);
  const review=await b.service.review(folder);
  await b.service.confirm(review.token);
  assert.equal(b.catalog.retro.manuals[other],local);
  assert.equal((await fs.readFile(b.catalog.retro.manuals[game])).toString(),'%PDF-1.4\n');
});

test('GameModeSync junto com o launcher abre minimizado',async()=>{
  let sent;
  await openModApp({sync:process.execPath},'sync',(file,args)=>{sent=args;const c=new (require('node:events'))();c.unref=()=>{};setImmediate(()=>c.emit('spawn'));return c;},true);
  assert.deepEqual(sent,['--minimizado']);
});

// O que cada versão grava no manifesto: a 1.9 acrescentou emulatorPads e libraryPhotoFit; a marca dos argumentos não vai.
const pads={on:false,letters:{nintendo:true},profiles:{gc:{xbox:{map:{a:'east',x:'south'}}}}};
const complete={version:1,library:{steamId64:null,profile:null,games:[{id:'steam:10',source:'steam',appId:10,name:'Castelo Azul',installed:true,sizeBytes:5,playtimeMin:60,lastPlayed:1}]},
  userData:{favorites:['steam:10'],progress:{'steam:10':'playing'}},migrated:true,prefsMigrated:true,homeMotion:false,fullscreen:true,onboardingDone:true,avatar:'bolt',
  controllers:{profiles:{},shortcuts:{pause:'tap',quick:'y',mouse:'stick'},devices:{'xinput-1':{name:'Da sala',family:'nintendo'}}},settings:{volume:20,textScale:115},
  retro:{systems:{},emulators:[],games:[],play:{[game]:{favorite:true,sessions:[{start:1000,end:61000,durationMs:60000}]}},meta:{[game]:{title:'Rio Verde',source:'manual',locked:[]}},regionOrder:['Europe','USA','Brazil','World','Japan']}};
async function restored(t,catalog){
  const {b,root,target}=await fixture(t),folder=path.join(root,'Antigo.launcher-backup');
  const emulator={id:'emu-abcd1234',preset:'dolphin',name:'Dolphin',exe:path.join(root,'Dolphin.exe'),args:['-b','-e','{rom}'],workdir:null,systems:['gc']};
  await write(path.join(target,'catalog.json'),JSON.stringify({...basic,settings:{volume:90},retro:{systems:{},emulators:[emulator],games:[],play:{}}}));
  await b.catalog.load();
  const own=structuredClone(b.catalog.retro.emulators);
  await write(path.join(folder,'manifest.json'),JSON.stringify({version:1,created:Date.now(),catalog,assets:[]}));
  const review=await b.service.review(folder);
  await b.service.confirm(review.token);
  const again=new CatalogStore(target);
  await again.load();
  assert.equal(again.snapshot().readOnly,false);
  assert.deepEqual(again.retro.emulators,own,'os emuladores deste PC ficam');
  return again.backupState();
}
test('ida e volta de um catálogo completo não perde nem acrescenta nada',async t=>{
  const {a,b,source,target,dest}=await fixture(t);
  const catalog={...complete,emulatorPads:pads,settings:{...complete.settings,libraryPhotoFit:'contain'}};
  await write(path.join(source,'catalog.json'),JSON.stringify(catalog));
  await a.catalog.load();
  const {folder,manifest}=await a.service.export(dest,false);
  assert.deepEqual(manifest.catalog,catalog,'tudo o que é portátil foi, sem campo a mais');
  await b.service.confirm((await b.service.review(folder)).token);
  const again=new CatalogStore(target);
  await again.load();
  assert.deepEqual(portable(again.backupState()),catalog);
});
test('backups da 1.8.1, da 1.8.8 e o mínimo de antes continuam entrando',async t=>{
  const memory={franchiseMemory:{made:{}}};
  for(const [name,catalog] of Object.entries({'1.8.1':complete,'1.8.8':{...complete,...memory},'mínimo':{...basic,retro:{systems:{},games:[],emulators:[],play:{}}}})){
    const now=await restored(t,catalog);
    assert.deepEqual(portable(now),{...catalog,prefsMigrated:true},name);
  }
});
test('backup da 1.9 com campo ausente entra, e com campo inválido é recusado sem mudar nada',async t=>{
  const settings={...complete.settings,libraryPhotoFit:'contain'},retro={...complete.retro,argsVersion:1};
  assert.deepEqual((await restored(t,{...complete,settings})).emulatorPads,undefined);
  assert.deepEqual((await restored(t,{...complete,emulatorPads:pads})).emulatorPads,pads);
  assert.equal((await restored(t,{...complete,settings,retro})).settings.libraryPhotoFit,'contain','marca gravada por uma versão de teste');
  for(const bad of [{emulatorPads:{on:'sim',letters:{},profiles:{}}},{settings:{...settings,libraryPhotoFit:'esticada'}},{retro:{...retro,argsVersion:'x'}},{retro:{...retro,manuals:{[game]:'C:\\fora.pdf'}}}]){
    const {b,root,target}=await fixture(t),folder=path.join(root,'Ruim.launcher-backup'),before=await fs.readFile(path.join(target,'catalog.json'),'utf8');
    await write(path.join(folder,'manifest.json'),JSON.stringify({version:1,created:Date.now(),catalog:{...complete,...bad},assets:[]}));
    await assert.rejects(b.service.review(folder),JSON.stringify(bad));
    assert.equal(await fs.readFile(path.join(target,'catalog.json'),'utf8'),before);
  }
});
