const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {EventEmitter}=require('node:events');
const {buildSync}=require('esbuild');
function load(file){
  const mod={};
  new Function('module','require',buildSync({entryPoints:['src/'+file+'.ts'],bundle:true,platform:'node',write:false,
    external:['electron','koffi']}).outputFiles[0].text)(mod,require);
  return mod.exports;
}
const {parseEpic,parseEpicJournal,parseGog,gameExecutable,processGame,externalGame,launchExternal,epicLaunch}=load('main/stores');
const {normalizeSettings,validSettingsPatch}=load('shared/settings');
const {validBacklogs,emptyBacklog}=load('shared/backlog');
const epic={AppName:'Orbit_7',DisplayName:'Órbita Perdida',InstallLocation:'D:\\Epic\\Orbit',LaunchExecutable:'Binaries/Orbit.exe'};
const registry='HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\GOG.com\\Games';
const gog=id=>[registry+'\\'+id,'    gameName    REG_SZ    Jardim de Aço','    path    REG_SZ    D:\\GOG\\Jardim',
  '    exe    REG_SZ    D:\\GOG\\Jardim\\Jardim.exe','    gameID    REG_SZ    '+id].join('\r\n');

test('preferências opcionais e histórico com identidade estável',()=>{
  assert.equal(normalizeSettings(null).epicLibrary,false);
  assert.equal(normalizeSettings(null).gogLibrary,false);
  assert.equal(validSettingsPatch({epicLibrary:'true'}),false);
  assert.equal(validSettingsPatch({gogLibrary:true}),true);
  assert.ok(validBacklogs({'gog:123':emptyBacklog(),'epic:Orbit_7':emptyBacklog(),'steam:42':emptyBacklog()}));
  assert.ok(!validBacklogs({'epic:../../x':emptyBacklog()}));
});
test('manifesto Epic valida campos, execução e instalação incompleta',()=>{
  const entry=parseEpic(epic);
  assert.equal(entry.exe,'D:\\Epic\\Orbit\\Binaries\\Orbit.exe');
  assert.equal(externalGame(entry).id,'epic:Orbit_7');
  assert.equal(externalGame(entry).installDir,undefined);
  for(const patch of [{AppName:'abc?evil'},{DisplayName:' '},{InstallLocation:'D:\\'},{LaunchExecutable:'..\\bad.exe'},
    {LaunchExecutable:'C:\\evil.exe'},{LaunchExecutable:'x.exe -a'},{LaunchExecutable:'x.bat'},{bIsIncompleteInstall:true},
    {MainGameAppName:'BaseGame'}])assert.equal(parseEpic({...epic,...patch}),undefined);
  assert.equal(epicLaunch('Orbit_7'),'com.epicgames.launcher://apps/Orbit_7?action=launch&silent=true');
  assert.throws(()=>epicLaunch('x/../../y'));
});
test('diário da Epic nova: última linha, atualização em andamento, complementos e nome do catálogo',()=>{
  const row=(over={})=>JSON.stringify({installationId:'A1',complete:true,dir:'D:\\Epic\\Orbit',namespace:'ns',itemId:'item1',artifactId:'Orbit',launchExecutable:'Bin/Orbit.exe',...over});
  const parse=lines=>parseEpicJournal(lines.join('\n'),new Map([['item1','Órbita Perdida']]));
  const [game,...rest]=parse(['{"version":1}','ruim',row(),row({installationId:'B2',parentInstallationId:'A1',artifactId:'Dlc'}),row({complete:false})]);
  assert.equal(rest.length,0);
  assert.deepEqual([game.name,game.key,game.exe],['Órbita Perdida','Orbit','D:\\Epic\\Orbit\\Bin\\Orbit.exe']);
  assert.equal(epicLaunch(game.key,game.ref),'com.epicgames.launcher://apps/ns%3Aitem1%3AOrbit?action=launch&silent=true');
  assert.deepEqual(parse([row({complete:false})]),[],'primeira instalação ainda baixando');
  assert.deepEqual(parse([row(),'{"installationId":"A1"}']),[],'removido');
  assert.deepEqual(parse([row({launchExecutable:'..\\x.exe'}),row({installationId:'C',namespace:'a/b'})]),[]);
});
test('consulta GOG separa chaves e rejeita tipo, id e executável divergentes',()=>{
  const parsed=parseGog(gog('123')+'\n\n'+gog('456').replace('456\r','987\r').replace('    456','    456'));
  assert.deepEqual(parsed.map(e=>e.key),['123']);
  assert.deepEqual(parseGog(gog('123').replace('exe    REG_SZ','exe    REG_EXPAND_SZ')),[]);
  assert.deepEqual(parseGog(gog('123').replace('Jardim\\Jardim.exe','Jardim2\\Jardim.exe')),[]);
});
test('processo pertence à pasta estrita e clientes não viram partidas',()=>{
  const a=parseEpic(epic), b={...parseGog(gog('123'))[0],dir:'D:\\Epic\\Orbit\\Other'};
  const entries=new Map([['epic:Orbit_7',a],['gog:123',b]]);
  assert.equal(processGame(entries,'d:\\epic\\ORBIT\\bin\\game.exe'),'epic:Orbit_7');
  assert.equal(processGame(entries,'D:\\Epic\\Orbit\\Other\\bin\\game.exe'),'gog:123');
  assert.equal(processGame(entries,'D:\\Epic\\OrbitOld\\game.exe'),undefined);
  assert.equal(processGame(entries,'D:\\Epic\\Orbit\\EpicGamesLauncher.exe'),undefined);
  assert.ok(!gameExecutable('D:\\Epic\\Orbit','E:\\Orbit\\game.exe'));
});
test('lançamento revalida a instalação e usa URI fixa ou spawn sem shell',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'launcher-stores-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const exe=path.join(dir,'jogo.exe');
  await fs.writeFile(exe,'fixture');
  const calls=[];
  const open=async uri=>calls.push(uri);
  const run=(file,args,options)=>{
    calls.push([file,args,options.cwd,options.shell]);
    const child=new EventEmitter();
    child.unref=()=>{};
    queueMicrotask(()=>child.emit('spawn'));
    return child;
  };
  await launchExternal({store:'epic',key:'Orbit_7',dir,exe},open,run);
  await launchExternal({store:'gog',key:'123',dir,exe},open,run);
  assert.deepEqual(calls,[epicLaunch('Orbit_7'),[exe,[],dir,false]]);
  await fs.unlink(exe);
  await assert.rejects(launchExternal({store:'gog',key:'123',dir,exe},open,run));
  assert.equal(calls.length,2);
});
