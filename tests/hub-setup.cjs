const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {buildSync}=require('esbuild');
function load(entry){
  const mod={};
  const source=buildSync({entryPoints:['src/main/'+entry+'.ts'],bundle:true,platform:'node',write:false,external:['electron']}).outputFiles[0].text;
  new Function('module','require',source)(mod,name=>name==='electron'?{}:require(name));
  return mod.exports;
}
const {parseHubSetup,consumeHubSetup}=load('hubSetup');
const {CatalogStore}=load('catalog');

test('escolhas do GameModeHub: campos válidos aplicados, inválidos ignorados um a um',()=>{
  const choices=parseHubSetup({version:1,
    console:{startup:true,returnAfterGame:'sim'},
    integrations:{discord:true,epic:false,gog:1,sync:true},
    retro:{romFolder:'D:\\ROMs'},
    look:{soundPack:'arcade',textScale:999},
    updates:{auto:false},
    importBackup:'..\\fora',
    steamKey:'nunca-aceita'});
  assert.deepEqual(choices.settings,{discordPresence:true,epicLibrary:false,autoUpdate:false,soundPack:'arcade'});
  assert.equal(choices.startup,true);
  assert.equal(choices.romFolder,'D:\\ROMs');
  assert.equal(choices.importBackup,undefined);
  assert.ok(!JSON.stringify(choices).includes('nunca-aceita'));
  assert.equal(parseHubSetup({version:2}),undefined);
  assert.equal(parseHubSetup({version:1,app:'GameModeOn'}),undefined,'arquivo de outro programa');
  const now=parseHubSetup({version:1,app:'GameModeLauncher',play:{hdr:true,freeze:'x',achievements:false},look:{layout:'vitrine',theme:'roxo',music:false},accounts:['retro','steam','steam','senha',{}]});
  assert.deepEqual(now.settings,{pcLayout:'vitrine',retroLayout:'vitrine',music:false,autoHdr:true,achievementPopup:false});
  assert.deepEqual(now.todo,['steam','retro']);assert.equal(parseHubSetup({version:1}).todo,undefined);assert.deepEqual(parseHubSetup({version:1,accounts:[]}).todo,[]);
  // Pacote do usuário ainda não existe num perfil novo.
  assert.deepEqual(parseHubSetup({version:1,look:{soundPack:'user-abcd1234'}}).settings,{});
});

test('arquivo é lido uma vez e arquivado; quebrado vira ignored',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'hub-setup-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const file=path.join(dir,'hub-setup.json');
  await fs.writeFile(file,JSON.stringify({version:1,integrations:{discord:true}}));
  assert.deepEqual((await consumeHubSetup(dir)).settings,{discordPresence:true});
  assert.equal(await consumeHubSetup(dir),undefined);
  assert.ok(await fs.stat(path.join(dir,'hub-setup.applied.json')));
  await fs.writeFile(file,JSON.stringify({version:1,integrations:{discord:false}}));
  // Quem já usa também recebe: foi a própria pessoa que mudou no Hub.
  assert.deepEqual((await consumeHubSetup(dir)).settings,{discordPresence:false});
  await assert.rejects(fs.stat(file));
  // JSON quebrado também é arquivado, para não ser relido a cada abertura.
  await fs.writeFile(file,'{quebrado');
  assert.equal(await consumeHubSetup(dir),undefined);
  assert.ok(await fs.stat(path.join(dir,'hub-setup.ignored.json')));
  await assert.rejects(fs.stat(file));
});

test('sugestões do Hub ficam no catálogo validadas e sobrevivem à releitura',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'hub-catalog-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const catalog=new CatalogStore(dir);
  await catalog.load();
  const rom=path.join(dir,'ROMs');
  await catalog.saveHubSuggestions({romFolder:rom,importBackup:undefined});
  assert.throws(()=>catalog.saveHubSuggestions({romFolder:'relativo'}));
  const again=new CatalogStore(dir);
  await again.load();
  assert.deepEqual(again.hubSuggestions,{romFolder:rom});
});
