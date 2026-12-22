import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { externalId } from '../shared/stores';
import { gameKey, type RetroData } from '../shared/retro';
import { captureFile, folderName } from '../shared/settings';
import type { Game } from '../shared/types';
import type { Disk, StorageRow, StorageReport, StorageReview } from '../shared/storage';
import type { RetroSaves } from './retroSaves';
import type { ImageCache } from './imageCache';
import { noLinks } from './realPath';
import { folderBytes } from './quickPanel';

interface Sources {
  root:string; base():string; games():Game[]; retro():RetroData; disks():Promise<Disk[]>;
  saves:RetroSaves; cache:ImageCache; trash(file:string):Promise<void>;
  installed(id:number):boolean; uninstall(uri:string):Promise<void>;
}
type Entry = { file:string; bytes:number; stamp:string };
type Action = { row:StorageRow; files:Entry[]; kind:'cache'|'thumbs'|'shot'|'backup'|'steam'; game?:string; app?:number };
const sum = (items:{bytes:number}[]) => items.reduce((total,item)=>total+item.bytes,0);
const row = (title:string,bytes:number,count:number):StorageRow => ({id:randomUUID(),title,bytes,count});
const shotName = /^\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d(?: \(\d+\))?\.png$/;
const cacheName = /^(?:steam\/[1-9]\d*-(?:(?:hero|capsule|header)\.jpg|logo\.png)|achievements\/[1-9]\d*\/[\w-]{1,128}\.jpg|steamgriddb\/[a-f0-9]{64}|retroachievements\/\d{1,12}(?:_lock)?\.png)$/;

// Nem links nem arquivos substituídos entre a medição e a confirmação podem entrar na Lixeira.
async function inspect(file:string):Promise<Entry> {
  const s=await fs.lstat(file);
  if(!s.isFile() || s.nlink!==1 || !await noLinks(file)) throw new Error('Arquivo indisponível.');
  return {file,bytes:s.size,stamp:[s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs].join(':')};
}
async function entries(dir:string) {
  try {
    if (!await noLinks(dir)) throw new Error('Pasta inválida.');
    return await fs.readdir(dir,{withFileTypes:true});
  } catch(error) {
    if((error as NodeJS.ErrnoException).code==='ENOENT')return [];
    throw error;
  }
}

// Manuais são referências externas. Mede páginas ou PDF/CBZ uma vez, sem ler seu conteúdo.
async function manualBytes(retro:RetroData, unavailable:()=>void) {
  const paths=new Set<string>(Object.values(retro.manuals??{}));
  const stems=new Map<string,string|null>();
  for(const g of retro.games){
    const root=retro.systems[g.system]?.artDir;
    if(!root)continue;
    const stem=path.parse(g.path).name;
    const key=g.system+'/'+stem.toLowerCase();
    stems.set(key,stems.has(key)||retro.manuals?.[g.id]?null:path.join(root,'manuals',stem));
  }
  for(const stem of stems.values())if(stem){
    for(const ext of ['.cbz','.pdf',''])if(await fs.lstat(stem+ext).catch(()=>null)){paths.add(stem+ext);break;}
  }
  let total=0;
  for(const file of new Set([...paths].map(p=>process.platform==='win32'?p.toLowerCase():p))){
    if(!await noLinks(file).catch(()=>false)){unavailable();continue;}
    const stat=await fs.lstat(file);
    if(stat.isFile() && /\.(pdf|cbz)$/i.test(file))total+=stat.size;
    if(stat.isDirectory())for(const e of await entries(file)){
      if(e.isFile() && /\.(png|jpe?g|webp)$/i.test(e.name))total+=(await fs.lstat(path.join(file,e.name))).size;
    }
  }
  return total;
}

export class StorageService {
  private actions=new Map<string,Action>();
  private pending?:{token:string; until:number; actions:Action[]; base:string};
  private busy=false;
  private base='';
  private released=0;
  constructor(private src:Sources){}

  // Um inventário novo invalida as seleções anteriores. A interface nunca escolhe um caminho.
  async read():Promise<StorageReport>{
    if(this.busy)throw new Error('Aguarde a operação atual.');
    this.busy=true;
    this.pending=undefined;
    this.actions.clear();
    const version=this.released;
    try{return await this.scan();}finally{
      this.busy=false;
      if(this.released!==version)this.actions.clear();
    }
  }
  private async scan(){
    const {root,saves}=this.src;
    const retro=this.src.retro(), games=this.src.games();
    const base=this.base=this.src.base();
    let partial=false;
    const failed=()=>{partial=true;return [];};
    const register=(title:string,files:Entry[],kind:Action['kind'],game?:string)=>{
      const item=row(title,sum(files),files.length);
      if(files.length)this.actions.set(item.id,{row:item,kind,files,game});
      return item;
    };
    // Só formatos produzidos pelo launcher e profundidade conhecida. Nunca reciclar a pasta inteira.
    const collect=async(kind:'cache'|'thumbs')=>{
      const files:Entry[]=[];
      const visit=async(dir:string,prefix:string,depth:number)=>{
        for(const e of await entries(dir).catch(failed)){
          const file=path.join(dir,e.name), name=prefix+e.name;
          if(e.isDirectory() && depth>0)await visit(file,name+'/',depth-1);
          if(!e.isFile())continue;
          const [id,thumb,...rest]=name.split('/');
          if(kind==='cache'?!cacheName.test(name):rest.length||!(gameKey(id)||/^(?:epic_[A-Za-z0-9_-]{1,128}|gog_[1-9]\d{0,19}|local_[0-9a-f-]{36})$/.test(id)||/^[1-9]\d*$/.test(id))||
            !thumb?.endsWith('.jpg')||!captureFile(thumb.slice(0,-4)))continue;
          try{files.push(await inspect(file));}catch{partial=true;}
        }
      };
      await visit(path.join(root,kind==='cache'?'imgcache':'capthumbs'),'',kind==='cache'?2:1);
      return register(kind==='cache'?'Cache de imagens':'Miniaturas',files,kind);
    };
    const cache=await collect('cache'), thumbs=await collect('thumbs');
    const captures:StorageReport['captures']=[], backups:StorageReport['backups']=[];
    // Resolve somente pastas conhecidas. A base configurável também pode conter fotos pessoais.
    const folders=new Map<string,string>();
    for(const g of games){
      if(externalId(g.id))folders.set(path.join(base,'PC',g.id.split(':')[0],'jogo-'+g.id.split(':')[1]),g.name);
      else folders.set(path.join(base,folderName(g.name,g.appId)),g.name);
    }
    for(const g of retro.games)folders.set(path.join(base,'Retrô',folderName(g.title,0)),g.title+' · Retrô');
    // Lista a base uma vez em vez de tentar abrir uma pasta para cada jogo instalado.
    const known = new Set<string>();
    for(const parent of [base,path.join(base,'Retrô'),path.join(base,'PC','epic'),path.join(base,'PC','gog'),path.join(base,'PC','local')]){
      for(const e of await entries(parent).catch(failed))if(e.isDirectory())known.add(path.join(parent,e.name).toLowerCase());
    }
    for(const [dir,title] of folders){
      if(!known.delete(dir.toLowerCase()))continue;
      const shots:StorageRow[]=[];
      for(const e of await entries(dir).catch(failed)){
        if(!e.isFile()||!shotName.test(e.name)||!captureFile(e.name))continue;
        try{shots.push(register(e.name,[await inspect(path.join(dir,e.name))],'shot',dir));}
        catch{partial=true;}
      }
      if(shots.length)captures.push({...row(title,sum(shots),shots.length),shots:shots.sort((a,b)=>a.title.localeCompare(b.title))});
    }
    for(const e of await entries(path.join(root,'retro-saves')).catch(failed)){
      if(!e.isDirectory()||!gameKey(e.name))continue;
      const copies=await saves.inventory(e.name).catch(failed);
      const title=retro.games.find(g=>g.id===e.name)?.title??'Jogo ausente · '+e.name;
      if(copies.length)backups.push({...row(title,sum(copies),copies.length),
        old:register(title+' · backups automáticos antigos',copies.filter(c=>c.old),'backup',e.name)});
    }
    const installed=games.filter(g=>g.installed && Number.isSafeInteger(g.appId)&&g.appId>0).map(g=>{
      const item=row(g.name,Number.isSafeInteger(g.sizeBytes)&&g.sizeBytes>0?g.sizeBytes:0,1);
      this.actions.set(item.id,{row:item,kind:'steam',app:g.appId,files:[]});
      return {...item,unplayed:!g.playtimeMin&&!g.lastPlayed};
    }).sort((a,b)=>b.bytes-a.bytes);
    const art=await folderBytes(path.join(root,'retroart'),new AbortController().signal);
    const manuals=await manualBytes(retro,failed).catch(()=>{partial=true;return 0;});
    return {disks:await this.src.disks(),cache,thumbs,captures,backups,art:art??0,manuals,games:installed,partial:partial||art===undefined};
  }

  review(ids:unknown):StorageReview{
    this.pending=undefined;
    if(this.busy||!Array.isArray(ids)||!ids.length||ids.length>this.actions.size||new Set(ids).size!==ids.length)
      throw new Error('Seleção inválida.');
    const actions=ids.map(id=>{
      const action=this.actions.get(id);
      if(!action)throw new Error('Seleção vencida.');
      return action;
    });
    const first=actions[0];
    if(actions.length>1 && actions.some(a=>a.kind!=='shot'||a.game!==first.game))throw new Error('Seleção inválida.');
    const item=row(first.kind==='shot'?'Capturas selecionadas':first.row.title,sum(actions.map(a=>a.row)),
      actions.reduce((n,a)=>n+a.row.count,0));
    this.pending={token:item.id,actions,until:Date.now()+120000,base:this.base};
    return {...item,steam:first.kind==='steam'};
  }
  cancel(){this.pending=undefined;}
  // Ao sair da tela, libera também os caminhos do inventário de bibliotecas grandes.
  release(){this.cancel();this.actions.clear();this.released++;}

  // O protocolo da Steam só aceita um AppID do scan atual. Não executamos remoção de jogos.
  async confirm(token:unknown){
    const p=this.pending;
    this.cancel();
    if(this.busy||!p||token!==p.token||Date.now()>=p.until)throw new Error('Confirmação vencida.');
    this.busy=true;
    this.actions.clear();
    try{
      const a=p.actions[0],src=this.src;
      if(a.kind==='steam'){
        if(!a.app||!src.installed(a.app))throw new Error('Jogo indisponível.');
        await src.uninstall('steam://uninstall/'+a.app);
        return;
      }
      const recycle=async()=>{
        for(const item of p.actions)for(const entry of item.files){
          // Confere cada pasta imediatamente antes de enviá-la, mesmo em lotes demorados.
          const copies=a.kind==='backup'?await src.saves.inventory(a.game!,path.basename(entry.file)):[];
          if(item.kind==='shot'&&p.base!==src.base())throw new Error('Pasta alterada.');
          const now=item.kind==='backup'?copies.find(c=>c.old&&c.file===entry.file):await inspect(entry.file);
          if(!now||now.stamp!==entry.stamp||!await noLinks(entry.file))throw new Error('Seleção alterada.');
          await src.trash(entry.file);
        }
      };
      if(a.kind==='backup')await src.saves.cleanup(recycle);
      else if(a.kind==='cache')await src.cache.recycle(recycle);
      else await recycle();
    }finally{this.busy=false;}
  }
}
