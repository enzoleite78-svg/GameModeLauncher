import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { system32 } from './native/dll';
import { windowsText } from './native/windowsText';
import { noLinks } from './realPath';
import { epicItems } from './ownedStores';
import { epicId, gogId } from '../shared/stores';
import type { Game } from '../shared/types';

export type Installation = { store:'epic'|'gog'|'local'; key:string; name:string; dir:string; exe:string;
  /** Só nos jogos adicionados pela pessoa. */
  args?:string[]; cwd?:string;
  /** Epic: endereço completo (namespace, item e app), o mesmo dos atalhos que ela cria. */
  ref?:string;
  /** Jogo solto numa pasta geral (Downloads): vale só este .exe. */
  only?:boolean };
const registry = 'HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\GOG.com\\Games';
const nameOk = (s:unknown):s is string => typeof s==='string' && !!s.trim() && s.length<=300 && !/[\x00-\x1f]/.test(s);
const absolute = (s:unknown):s is string => typeof s==='string' && s.length<=1024 &&
  /^[A-Za-z]:[\\/]/.test(s) && !/[<>:"|?*\x00-\x1f]/.test(s.slice(2)) &&
  s.slice(3).split(/[\\/]/).filter(Boolean).every(part=>!/[. ]$/.test(part));

// Usa a semântica do Windows também nos testes dos parsers. A pasta raiz nunca é uma instalação.
export function gameExecutable(dir:string,file:string) {
  if(!absolute(dir) || !absolute(file) || path.win32.parse(dir).root===path.win32.normalize(dir) || !/\.exe$/i.test(file))return false;
  const relative=path.win32.relative(dir,file);
  return !!relative && relative!=='..' && !relative.startsWith('..\\') && !path.win32.isAbsolute(relative);
}

export function parseEpic(raw:unknown):Installation|undefined {
  if(!raw||typeof raw!=='object') return;
  const {AppName,DisplayName,InstallLocation,LaunchExecutable,bIsIncompleteInstall,MainGameAppName} = raw as Record<string,unknown>;
  if(!epicId(AppName)||!nameOk(DisplayName)||!absolute(InstallLocation)||bIsIncompleteInstall===true||
      MainGameAppName && MainGameAppName!==AppName ||
      typeof LaunchExecutable!=='string'||/[<>:"|?*\x00-\x1f]/.test(LaunchExecutable)||
      /^[\\/]/.test(LaunchExecutable)||LaunchExecutable.split(/[\\/]/).some(part=>/[. ]$/.test(part))) return;
  const dir=path.win32.normalize(InstallLocation);
  const exe=path.win32.join(dir,LaunchExecutable);
  if(gameExecutable(dir,exe))return {store:'epic',key:AppName,name:DisplayName.trim(),dir,exe};
}

export function parseGog(output:string):Installation[] {
  const result:Installation[]=[];
  let id='';
  let fields:Record<string,string>={};
  const flush=()=>{
    const {gamename,path:dir,exe,gameid}=fields;
    if(gogId(id)&&gameid===id&&nameOk(gamename)&&typeof dir==='string'&&typeof exe==='string'&&gameExecutable(dir,exe))
      result.push({store:'gog',key:id,name:gamename.trim(),dir:path.win32.normalize(dir),exe:path.win32.normalize(exe)});
  };
  for(const line of output.split(/\r?\n/)){
    if(/^HKEY_/i.test(line)){
      flush();
      const key=line.trim();
      id=key.toLowerCase().startsWith(registry.toLowerCase()+'\\')?key.slice(registry.length+1):'';
      fields={};
      continue;
    }
    const match=/^\s+(gameName|path|exe|gameID)\s+REG_SZ\s+(.+?)\s*$/i.exec(line);
    if(id&&match)fields[match[1].toLowerCase()]=match[2];
  }
  flush();
  return result;
}

// Lê somente fontes locais e inclui instalações cujo executável ainda existe e não passa por atalhos.
export async function usable(entry:Installation) {
  try {
    if(entry.store==='local')return (await fs.stat(entry.exe)).isFile();
    return gameExecutable(entry.dir,entry.exe) && await noLinks(entry.exe) && (await fs.lstat(entry.exe)).isFile();
  } catch { return false; }
}
/**
 * Epic nova (instalada na pasta do usuário): `installations.jsonl` é um diário, uma linha por mudança.
 * Vale a última de cada instalação; uma atualização em andamento não tira da lista o que já esteve completo.
 */
export function parseEpicJournal(text:string,names:Map<string,string>):Installation[] {
  const last=new Map<string,{row:Record<string,unknown>;complete:boolean}>();
  for(const line of text.split('\n')){
    let row:Record<string,unknown>;
    try{row=JSON.parse(line);}catch{continue;}
    const id=row?.installationId;
    if(typeof id!=='string')continue;
    last.set(id,{row,complete:row.complete===true||!!last.get(id)?.complete});
  }
  const result:Installation[]=[];
  for(const {row,complete} of last.values()){
    if(row.parentInstallationId||!epicId(row.namespace)||!epicId(row.itemId))continue;
    const entry=parseEpic({AppName:row.artifactId,DisplayName:names.get(String(row.itemId))??row.artifactId,InstallLocation:row.dir,
      LaunchExecutable:row.launchExecutable,bIsIncompleteInstall:!complete});
    if(entry)result.push({...entry,ref:[row.namespace,row.itemId,row.artifactId].join('%3A')});
  }
  return result;
}
async function epicHomeEntries(home:string){
  const file=path.join(home,'installations.jsonl');
  if((await fs.stat(file)).size>16*1024**2)return [];
  const names=new Map<string,string>();
  for(const item of (await epicItems(home).catch(()=>null))?.values()??[])if(nameOk(item.title))names.set(item.id,item.title);
  return parseEpicJournal(await fs.readFile(file,'utf8'),names);
}
async function epicEntries() {
  if(!process.env.ProgramData)return [];
  const dir=path.join(process.env.ProgramData,'Epic','EpicGamesLauncher','Data','Manifests');
  const result:Installation[]=[];
  if(!await noLinks(dir).catch(()=>false))return result;
  for await(const item of await fs.opendir(dir)){
    if(!item.isFile()||!item.name.toLowerCase().endsWith('.item'))continue;
    const file=path.join(dir,item.name);
    try {
      if(!await noLinks(file))continue;
      const data=await fs.open(file,'r');
      try{
        if((await data.stat()).size>1024**2)continue;
        const entry=parseEpic(JSON.parse((await data.readFile('utf8')).replace(/^\uFEFF/,'')));
        if(entry)result.push(entry);
      }finally{await data.close();}
    } catch { /* Manifesto de atualização incompleto não impede a leitura dos demais. */ }
  }
  return result;
}
async function gogEntries(){
  return new Promise<Installation[]>(resolve=>execFile(path.join(system32,'reg.exe'),['query',registry,'/s','/reg:64'],
    {shell:false,windowsHide:true,timeout:8000,maxBuffer:4*1024**2,encoding:'buffer'},
    (error,output)=>resolve(error?[]:parseGog(windowsText(output)))));
}

export async function scanStores(epic:boolean,gog:boolean,epicHome=''){
  const sources=await Promise.all([epic?epicEntries().catch(()=>[]):[],epic&&epicHome?epicHomeEntries(epicHome).catch(()=>[]):[],gog?gogEntries().catch(()=>[]):[]]);
  const entries=new Map<string,Installation>();
  for(const entry of sources.flat())if(await usable(entry))entries.set(entry.store+':'+entry.key,entry);
  return entries;
}
export const externalGame = (entry:Installation):Game => ({
  id:entry.store+':'+entry.key, source:entry.store, store:entry.store, appId:0, name:entry.name,
  installed:true,sizeBytes:0,playtimeMin:0,lastPlayed:0,
});

export function epicLaunch(key:unknown,ref?:string) {
  if(!epicId(key))throw new Error('Jogo inválido.');
  return 'com.epicgames.launcher://apps/'+(ref??key)+'?action=launch&silent=true';
}

export async function launchExternal(entry:Installation,open:(uri:string)=>Promise<void>,spawnGame=spawn,
  elevate?:(entry:Installation)=>Promise<void>){
  if(!await usable(entry))throw new Error('Instalação indisponível. Atualize a biblioteca.');
  if(entry.store==='epic')return open(epicLaunch(entry.key,entry.ref));
  // O executável validado permite jogar sem Galaxy. Argumentos do Registro nunca são interpretados.
  await new Promise<void>((resolve,reject)=>{
    const child=spawnGame(entry.exe,entry.args??[],{cwd:entry.cwd??entry.dir,shell:false,detached:true,stdio:'ignore'});
    // Jogos que pedem administrador: só o Windows pode mostrar essa confirmação.
    child.once('error',err=>(err as NodeJS.ErrnoException).code==='EACCES'&&elevate?elevate(entry).then(resolve,reject):reject(err));
    child.once('spawn',()=>{child.unref();resolve();});
  });
}

// Uma só enumeração por poll. Ignora clientes e escolhe a pasta mais específica quando há sobreposição.
export function processGame(entries:Map<string,Installation>,file:string){
  if(/^(?:steam|epicgameslauncher|galaxyclient|galaxyclientservice|unins\d*)\.exe$/i.test(path.win32.basename(file)))return;
  let best:string|undefined, depth=0;
  for(const [id,entry] of entries){
    if(entry.dir.length>depth&&(entry.only?entry.exe.toLowerCase()===file.toLowerCase():gameExecutable(entry.dir,file))){
      best=id;
      depth=entry.dir.length;
    }
  }
  return best;
}
