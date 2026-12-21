const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {buildSync}=require('esbuild');
function load(file){
  const mod={};
  new Function('module','require',buildSync({entryPoints:['src/'+file+'.ts'],bundle:true,platform:'node',write:false,
    external:['electron','koffi']}).outputFiles[0].text)(mod,require);
  return mod.exports;
}
const {StorageService}=load('main/storage');
const {RetroSaves}=load('main/retroSaves');
const {ImageCache}=load('main/imageCache');
const {normalizeSettings,validSettingsPatch}=load('shared/settings');
const {lowSpace}=load('shared/storage');
const game='r123456789abc';
// Todos os arquivos ficam no perfil temporário. A Lixeira e o cliente Steam são espiões.
async function fixture(t){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'launcher-storage-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const write=async(name,data='abc')=>{
    const file=path.join(root,name);
    await fs.mkdir(path.dirname(file),{recursive:true});
    await fs.writeFile(file,data);return file;
  };
  const games=[{appId:1,installed:true,name:'Um',sizeBytes:20},{appId:2,installed:true,name:'Dois',sizeBytes:99},
    {appId:3,installed:false,name:'Fora',sizeBytes:200}];
  const calls=[];
  const src={root,games:()=>games,retro:()=>({games:[{id:game,title:'Retro',system:'gba',path:'a.gba'}],systems:{},
    manuals:{[game]:path.join(root,'guia.pdf')}}),base:()=>path.join(root,'Fotos'),disks:async()=>[],
    cache:new ImageCache(path.join(root,'imgcache')),saves:new RetroSaves(path.join(root,'retro-saves'),{},()=>false),
    trash:async file=>{calls.push(file);},installed:id=>id===2,uninstall:async uri=>{calls.push(uri);}};
  await src.cache.size();
  await write('guia.pdf','manual');
  return {src,service:new StorageService(src),write,calls,root};
}
test('alerta validado, padrão 10%, limite estrito e desligado',()=>{
  assert.equal(normalizeSettings({diskWarning:13}).diskWarning,10);
  assert.equal(normalizeSettings({diskWarning:0}).diskWarning,0);
  assert.ok(!validSettingsPatch({diskWarning:'5'}));
  assert.ok(validSettingsPatch({diskWarning:15}));
  const d={total:100,free:10};
  assert.ok(!lowSpace(d,10)&&!lowSpace(d,0)&&lowSpace(d,15));
});
test('ordem por tamanho, Steam só por id instalado, sem caminho e sem repetição',async t=>{
  const {service,calls,root}=await fixture(t);
  const info=await service.read();
  assert.deepEqual(info.games.map(g=>g.bytes),[99,20]);
  assert.equal(info.manuals,6);
  assert.ok(!JSON.stringify(info).includes(path.basename(root)));
  assert.throws(()=>service.review(['steam://uninstall/2']));
  const p=service.review([info.games[0].id]);
  assert.equal(p.steam,true);
  await service.confirm(p.id);
  await assert.rejects(service.confirm(p.id));
  const q=service.review([(await service.read()).games[1].id]);
  await assert.rejects(service.confirm(q.id));
  assert.deepEqual(calls,['steam://uninstall/2']);
});
test('capturas por jogo, total, cancelamento, alterações e seleção exclusiva',async t=>{
  const {service,calls,write}=await fixture(t);
  const names=['Um/2026-10-01_12-30-00.png','Um/2026-10-02_12-30-00.png','Dois/2026-10-01_12-30-00.png'];
  const photos=[];
  for(const name of names)photos.push(await write('Fotos/'+name));
  await write('Fotos/Um/foto.png');
  await write('Fotos/Retrô/Retro/2026-10-01_12-30-00.png');
  const {captures}=await service.read();
  assert.equal(captures.length,3);
  const ids=captures[0].shots.map(s=>s.id);
  assert.equal(ids.length,2);
  assert.throws(()=>service.review([...ids,ids[0]]));
  assert.throws(()=>service.review([...ids,captures[1].shots[0].id]));
  const p=service.review(ids);
  assert.equal(p.bytes,6);
  service.cancel();await assert.rejects(service.confirm(p.id));
  const q=service.review(ids);
  await fs.appendFile(photos[0],'novo');
  await assert.rejects(service.confirm(q.id));
  const fresh=await service.read();
  await service.confirm(service.review([fresh.captures[0].shots[1].id]).id);
  assert.deepEqual(calls,[photos[1]]);
});
test('cache e miniaturas só aceitam formatos conhecidos e ignoram junction',async t=>{
  const {service,root,calls,write}=await fixture(t);
  const art=await write('imgcache/steam/42-logo.png');
  await write('imgcache/steam/save.sav');
  await write('externo/123.png');
  await fs.symlink(path.join(root,'externo'),path.join(root,'imgcache','retroachievements'),'junction');
  const thumb=await write('capthumbs/42/foto.png.jpg');
  await write('retroart/abc/capa.jpg');
  const data=await service.read();
  assert.equal(data.art,3);assert.equal(data.cache.bytes,3);
  assert.throws(()=>service.review([data.cache.id,data.thumbs.id]));
  await service.confirm(service.review([data.cache.id]).id);
  await service.confirm(service.review([(await service.read()).thumbs.id]).id);
  assert.deepEqual(calls,[art,thumb]);
});
test('preserva manual, pré-restauração, automático mais recente e pasta com arquivo extra',async t=>{
  const {service,write,calls}=await fixture(t);
  const folders=[];
  for(const [i,reason] of ['automatic','automatic','manual','before-restore','automatic'].entries()){
    const at=1750000000000+i;
    const dir='retro-saves/'+game+'/'+at+'-01234567';
    const file=await write(dir+'/manifest.json',JSON.stringify({version:1,game,at,reason,files:[
      {name:'a.sav',kind:'saves',mtime:1,sha1:'a'.repeat(40),size:3}]}));
    await write(dir+'/0');
    folders.push(path.dirname(file));
    if(i===1)await write(dir+'/pessoal.sav');
  }
  const b=(await service.read()).backups[0];
  assert.equal(b.old.count,1);
  assert.throws(()=>service.review([b.id]));
  const p=service.review([b.old.id]);
  await service.confirm(p.id);
  assert.deepEqual(calls,[folders[0]]);
  const q=service.review([(await service.read()).backups[0].old.id]);
  await fs.writeFile(path.join(folders[0],'extra'),'x');
  await assert.rejects(service.confirm(q.id));
  assert.equal(calls.length,1);
});
