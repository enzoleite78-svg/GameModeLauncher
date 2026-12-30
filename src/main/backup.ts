import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { emptyRetro, gameKey } from '../shared/retro';
import { captureFile } from '../shared/settings';
import type { BackupReview, BackupSummary } from '../shared/backup';
import { validateCatalog, type Catalog, type CatalogStore } from './catalog';
import { imageKind, AVATAR_LIMIT } from './avatar';
import { validAvatar } from '../shared/avatars';
import { soundKind, SOUND_LIMIT } from './soundPacks';
import { inspectManual, MANUAL_LIMIT, MAX_PAGES, PAGE_LIMIT } from './retroManual';
import { IMAGE_LIMIT, imageInfo, readLimited } from './retroArt';
import { noLinks } from './realPath';

const manifestLimit=24*1024**2;
const maxFiles=12000, maxBytes=4*1024**3;
const folderSuffix='.launcher-backup';
const stamp=()=>new Date().toISOString().replace(/[:.]/g,'-');
const digest=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
const plain=(raw:unknown):raw is Record<string,unknown>=>!!raw&&typeof raw==='object'&&!Array.isArray(raw);
const tidy=<T>(object:T):T=>JSON.parse(JSON.stringify(object));
const imageExt=(file:string)=>file.split('.').pop()?.toLowerCase().replace(/^jpeg$/,'jpg');
const captureName=/^\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d(?: \(\d+\))?\.png$/i;
const imageName=/\.(png|jpe?g|webp)$/i;
const id=()=>randomBytes(4).toString('hex');

interface Asset { name:string; bytes:number; sha256:string; modified?:number }
interface Manifest { version:1; created:number; catalog:Catalog; assets:Asset[] }
interface Checked { manifest:Manifest; hash:string; summary:BackupSummary }

// O pacote leva somente dados portáteis. Instalações, comandos e credenciais são vínculos da máquina.
export function portable(raw:Catalog):Catalog {
  const {version,organization,franchiseMemory,collections,homeSections,homeMotion,fullscreen,onboardingDone,avatar,controllers,emulatorPads,
    settings,prefsMigrated,customAvatar,soundPacks,selections,backlogs,userData,migrated}=raw;
  const library=raw.library&&{
    steamId64:raw.library.steamId64,
    profile:raw.library.profile&&{steamId64:raw.library.profile.steamId64,name:raw.library.profile.name,hasAvatar:raw.library.profile.hasAvatar},
    games:raw.library.games.map(({id,source,appId,name,installed,sizeBytes,playtimeMin,lastPlayed})=>
      ({id,source,appId,name,installed,sizeBytes,playtimeMin,lastPlayed})),
  };
  const {meta,art,artHidden,versions,regionOrder,play}=raw.retro??emptyRetro();
  // A marca dos argumentos é dos emuladores deste PC, que ficam de fora.
  const {argsVersion:_,...empty}=emptyRetro();
  return tidy({version,organization,franchiseMemory,collections,homeSections,homeMotion,fullscreen,onboardingDone,avatar,controllers,emulatorPads,
    settings,prefsMigrated,customAvatar,soundPacks,selections,backlogs,userData,migrated,library,
    retro:{...empty,meta,art,artHidden,versions,regionOrder,play}});
}

const safePart=(part:string)=>!!part&&part.length<=120&&!/^[.]|[. ]$|[<>:"\\|?*\x00-\x1f]/.test(part)&&
  !/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(part);
const partsOf=(name:string)=>{
  const parts=name.split('/');
  if(parts.length<2||parts.length>6||!parts.every(safePart))throw new Error('Nome de arquivo inválido no backup.');
  return parts;
};
function pathFor(root:string,name:string){return path.join(root,...partsOf(name));}

// Confere o ancestral existente antes de criar diretórios, para não escrever através de junctions.
async function ensureDir(dir:string):Promise<void>{
  const st=await fs.lstat(dir).catch((error:NodeJS.ErrnoException)=>{
    if(error.code==='ENOENT')return undefined;
    throw error;
  });
  if(!st){
    const parent=path.dirname(dir);
    if(parent===dir)throw new Error('Unidade indisponível.');
    await ensureDir(parent);
    await fs.mkdir(dir).catch((error:NodeJS.ErrnoException)=>{if(error.code!=='EEXIST')throw error;});
  }
  if(!(await fs.lstat(dir)).isDirectory()||!await noLinks(dir))throw new Error('Pasta indisponível ou atalho.');
}
async function checkedBytes(file:string,limit:number){
  const st=await fs.lstat(file);
  if(!st.isFile()||st.size>limit||!await noLinks(file))throw new Error('Arquivo indisponível ou acima do limite.');
  return readLimited(file,limit);
}

function declared(catalog:Catalog){
  const images=new Set<string>(),sounds=new Set<string>();
  if(catalog.customAvatar)images.add('avatar/'+catalog.customAvatar);
  for(const [game,kinds] of Object.entries(catalog.retro?.art??{})){
    for(const ref of Object.values(kinds))if(ref)images.add('retroart/'+game+'/'+ref.file);
  }
  for(const pack of catalog.soundPacks??[])for(const sound of pack.sounds)sounds.add('sounds/'+pack.id+'/'+sound);
  return {images,sounds};
}

function mediaType(name:string):'avatar'|'art'|'sound'|'manual'|'page'|'capture'{
  const p=partsOf(name);
  if(/^avatar\/avatar-[a-z0-9]{8}\.(png|jpg|webp|gif)$/.test(name))return 'avatar';
  if(p[0]==='retroart'&&p.length===3&&gameKey(p[1])&&imageName.test(p[2]))return 'art';
  if(/^sounds\/user-[a-z0-9]{8}\/(move|select|back|open|launch|capture|mode)\.(wav|ogg)$/.test(name))return 'sound';
  if(p[0]==='manuals'&&gameKey(p[1])){
    if(p.length===3&&/^book\.(pdf|cbz)$/.test(p[2]))return 'manual';
    if(p.length===4&&p[2]==='pages'&&/^\d{4}\.(png|jpg|webp)$/.test(p[3]))return 'page';
  }
  if(p[0]==='captures'&&p.length>=3&&captureFile(p.at(-1))&&captureName.test(p.at(-1)!))return 'capture';
  throw new Error('Tipo de arquivo não permitido no backup.');
}
const limits={avatar:AVATAR_LIMIT,art:IMAGE_LIMIT,sound:SOUND_LIMIT,manual:MANUAL_LIMIT,page:PAGE_LIMIT,capture:32*1024**2};
async function assetBytes(root:string,item:Asset){
  const kind=mediaType(item.name),file=pathFor(root,item.name);
  const bytes=await checkedBytes(file,limits[kind]);
  if(bytes.length!==item.bytes||digest(bytes)!==item.sha256)throw new Error('Um arquivo do backup mudou ou está corrompido.');
  const ext=imageExt(item.name);
  if(kind==='sound'&&soundKind(bytes)!==ext || (kind==='avatar'||kind==='capture'||kind==='page')&&imageKind(bytes)!==ext ||
      kind==='art'&&(!imageInfo(bytes)||imageKind(bytes)!==ext))throw new Error('Arquivo de mídia inválido.');
  if(kind==='manual')await inspectManual(file,false);
  return bytes;
}

async function verify(root:string):Promise<Checked>{
  if(!root.toLowerCase().endsWith(folderSuffix)||!await noLinks(root))throw new Error('Escolha uma pasta .launcher-backup.');
  const bytes=await checkedBytes(path.join(root,'manifest.json'),manifestLimit);
  const raw:unknown=JSON.parse(bytes.toString());
  if(!plain(raw)||raw.version!==1||typeof raw.created!=='number'||!Number.isSafeInteger(raw.created)||
      raw.created<=0||raw.created>8640000000000000||!Array.isArray(raw.assets)||raw.assets.length>maxFiles)
    throw new Error('Manifesto de backup incompatível.');
  const catalog=validateCatalog(raw.catalog);
  // Cópias feitas pelas versões de teste da 1.9 levavam esta marca.
  if(catalog.retro)delete catalog.retro.argsVersion;
  if(!isDeepStrictEqual(catalog,portable(catalog))||
     catalog.fullscreen!==undefined&&typeof catalog.fullscreen!=='boolean'||
     catalog.onboardingDone!==undefined&&typeof catalog.onboardingDone!=='boolean'||
     catalog.avatar!==undefined&&!validAvatar(catalog.avatar))
    throw new Error('O catálogo contém dados não portáteis ou inválidos.');
  const {images,sounds}=declared(catalog);
  const seen=new Set<string>(), manuals=new Map<string,{pages:number; book:boolean; bytes:number}>();
  let size=0,captures=0;
  for(const item of raw.assets as Asset[]){
    if(!plain(item)||typeof item.name!=='string'||typeof item.sha256!=='string'||!/^[a-f0-9]{64}$/.test(item.sha256)||
      typeof item.bytes!=='number'||!Number.isSafeInteger(item.bytes)||item.bytes<=0)throw new Error('Arquivo inválido no manifesto.');
    const kind=mediaType(item.name),lower=item.name.toLowerCase();
    if(item.modified!==undefined&&(kind!=='capture'||!Number.isSafeInteger(item.modified)||item.modified<0||item.modified>8_640_000_000_000_000))
      throw new Error('Data de captura inválida.');
    if(seen.has(lower)||item.bytes>limits[kind]||(size+=item.bytes)>maxBytes)throw new Error('Backup excede o limite ou tem nomes duplicados.');
    seen.add(lower);
    if((kind==='avatar'||kind==='art')&&!images.delete(item.name)||
      kind==='sound'&&!sounds.delete(item.name.slice(0,-4)))throw new Error('Mídia sem referência no catálogo.');
    if(kind==='manual'||kind==='page'){
      const game=item.name.split('/')[1];
      const set=manuals.get(game)??{pages:0,book:false,bytes:0};
      set.bytes+=item.bytes;
      if(kind==='manual'){if(set.book)throw new Error('Manual duplicado.');set.book=true;}
      else set.pages++;
      if(set.book&&set.pages||set.pages>MAX_PAGES||set.bytes>MANUAL_LIMIT)throw new Error('Manual incompatível.');
      manuals.set(game,set);
    }
    if(kind==='capture')captures++;
  }
  if(images.size||sounds.size)throw new Error('Há arquivos de mídia faltando no backup.');
  const manifest={version:1 as const,created:raw.created,catalog,assets:raw.assets as Asset[]};
  for(const asset of manifest.assets)await assetBytes(root,asset);
  return {manifest,hash:digest(bytes),summary:{created:manifest.created,games:catalog.library?.games.length??0,
    manuals:manuals.size,captures,files:manifest.assets.length,bytes:size}};
}

interface Options {
  root:string;
  catalog:CatalogStore;
  captureBase:()=>string;
  captureDirectories:()=>string[];
  busy:()=>boolean;
}

export class BackupService {
  private current?:{token:string;root:string;hash:string;until:number};
  private active=false;
  constructor(private readonly options:Options){}

  get writing(){return this.active;}

  async export(parent:string,includeCaptures:boolean){
    return this.exclusive(()=>this.create(parent,includeCaptures));
  }

  private async create(parent:string,includeCaptures:boolean){
    const {catalog,root}=this.options;
    const original=catalog.backupState(), data=portable(original);
    const dest=path.join(parent,'Launcher-'+stamp()+'-'+id()+folderSuffix);
    if(!await noLinks(parent))throw new Error('Pasta de destino inválida.');
    await fs.mkdir(dest);
    const assets:Asset[]=[];
    let size=0;
    try{
      const copy=async(name:string,source:string)=>{
        const kind=mediaType(name);
        const bytes=await checkedBytes(source,limits[kind]);
        if(assets.length>=maxFiles||(size+=bytes.length)>maxBytes)throw new Error('Backup excede o limite.');
        const target=pathFor(dest,name);
        await ensureDir(path.dirname(target));
        await fs.writeFile(target,bytes,{flag:'wx'});
        const modified=kind==='capture'?Math.floor((await fs.lstat(source)).mtimeMs):undefined;
        assets.push({name,bytes:bytes.length,sha256:digest(bytes),modified});
      };
      const {images,sounds}=declared(data);
      for(const name of images)await copy(name,pathFor(root,name));
      for(const stem of sounds){
        const wav=pathFor(root,stem+'.wav');
        const ext=await fs.lstat(wav).then(()=>'.wav',()=>'.ogg');
        await copy(stem+ext,pathFor(root,stem+ext));
      }
      for(const [game,file] of Object.entries(original.retro?.manuals??{})){
        if(!gameKey(game)||!await noLinks(file))throw new Error('O manual usa um atalho.');
        const st=await fs.lstat(file);
        if(st.isDirectory()){
          const index=await inspectManual(file,true);
          if(index.kind!=='folder')throw new Error('Manual inválido.');
          for(const [i,page] of index.pages.entries()){
            const name='manuals/'+game+'/pages/'+String(i+1).padStart(4,'0')+'.'+imageExt(page);
            await copy(name,path.join(file,page));
          }
        }else{
          const ext=path.extname(file).toLowerCase();
          await copy('manuals/'+game+'/book'+ext,file);
        }
      }
      if(includeCaptures){
        const base=this.options.captureBase();
        for(const dir of new Set(this.options.captureDirectories())){
          const rel=path.relative(base,dir);
          if(!rel||rel.startsWith('..')||path.isAbsolute(rel)||!await noLinks(dir).catch(()=>false))continue;
          for(const file of await fs.readdir(dir,{withFileTypes:true})){
            if(file.isFile()&&captureName.test(file.name))await copy(
              'captures/'+rel.split(path.sep).join('/')+'/'+file.name,path.join(dir,file.name));
          }
        }
      }
      const manifest:Manifest={version:1,created:Date.now(),catalog:data,assets};
      await fs.writeFile(path.join(dest,'manifest.json'),JSON.stringify(manifest),{flag:'wx',flush:true});
      return {folder:dest,...await verify(dest)};
    }catch(error){
      // Só remove a pasta exclusiva criada nesta operação. Nunca limpa o destino escolhido.
      if(await noLinks(dest).catch(()=>false))await fs.rm(dest,{recursive:true,force:true}).catch(()=>{});
      throw error;
    }
  }

  async review(root:string):Promise<BackupReview>{
    return this.exclusive(async()=>{
      this.current=undefined;
      const checked=await verify(root);
      const token=randomUUID();
      this.current={root,token,hash:checked.hash,until:Date.now()+120000};
      return {...checked.summary,token};
    });
  }
  cancel(){this.current=undefined;}

  async confirm(token:unknown){
    return this.exclusive(async()=>{
      const approved=this.current;
      this.cancel();
      if(!approved||token!==approved.token||Date.now()>approved.until)throw new Error('Confirmação vencida.');
      if(this.options.busy()||this.options.catalog.snapshot().readOnly)throw new Error('Feche os jogos para importar.');
      const checked=await verify(approved.root);
      if(checked.hash!==approved.hash)throw new Error('O backup mudou depois da revisão.');
      const {root,catalog}=this.options;
      await catalog.flush();
      const revision=catalog.backupRevision();
      const history=path.join(root,'restore-points');
      await ensureDir(history);
      // O estado anterior é publicado antes de criar qualquer arquivo definitivo no perfil.
      await this.create(history,false);
      if(this.options.busy())throw new Error('Feche os jogos para importar.');
      const data=checked.manifest.catalog, batch=randomUUID();
      const created=new Map<string,{dev:number;ino:number;mtime:number;size:number}>();
      const packs=new Map((data.soundPacks??[]).map(pack=>[pack.id,'user-'+id()]));
      const manuals:Record<string,string>={};
      try{
        for(const asset of checked.manifest.assets){
          const bytes=await assetBytes(approved.root,asset);
          const [category,a,b,c]=partsOf(asset.name);
          let target:string;
          if(category==='avatar'){
            data.customAvatar='avatar-'+id()+path.extname(a);
            target=path.join(root,category,data.customAvatar);
          }else if(category==='sounds'){
            target=path.join(root,category,packs.get(a)!,b);
          }else if(category==='retroart'){
            const name=batch.replaceAll('-','')+'-'+digest(bytes).slice(0,24)+path.extname(b).toLowerCase();
            // Um arquivo compartilhado por mais de um slot é materializado só uma vez.
            for(const ref of Object.values(data.retro?.art?.[a]??{}))if(ref.file===b)ref.file=name;
            target=path.join(root,category,a,name);
          }else if(category==='manuals'){
            const dir=path.join(root,'imported-manuals',batch,a);
            target=b==='pages'?path.join(dir,'pages',c):path.join(dir,b);
            manuals[a]=b==='pages'?path.dirname(target):target;
          }else{
            const local=partsOf(asset.name).slice(1);
            const name=local.pop()!;
            const dir=path.join(this.options.captureBase(),...local);
            target=path.join(dir,name);
            // A cópia importada nunca substitui uma captura local com o mesmo nome.
            while(await fs.lstat(target).then(()=>true,()=>false)){
              const n=1+randomBytes(4).readUInt32LE();
              target=path.join(dir,path.parse(name).name.replace(/ \(\d+\)$/,'')+' ('+n+').png');
            }
          }
          if(created.has(target))continue;
          await ensureDir(path.dirname(target));
          let entered=false;
          try{
            const file=await fs.open(target,'wx');
            entered=true;
            try{
              await file.writeFile(bytes);
              if(asset.modified!==undefined){const date=new Date(asset.modified);await file.utimes(date,date);}
              await file.sync();
            }
            finally{
              try{const st=await file.stat();created.set(target,{dev:st.dev,ino:st.ino,mtime:st.mtimeMs,size:st.size});}
              finally{await file.close();}
            }
          } catch(error){
            if(entered||category!=='captures')throw error;
            // Uma captura criada durante a cópia também impede sobrescrita.
            throw new Error('A pasta de capturas mudou durante a importação.');
          }
        }
        for(const manual of Object.values(manuals))await inspectManual(manual,(await fs.lstat(manual)).isDirectory());
        if(data.settings?.soundPack&&packs.has(data.settings.soundPack))data.settings.soundPack=packs.get(data.settings.soundPack);
        for(const pack of data.soundPacks??[])pack.id=packs.get(pack.id)!;
        if(this.options.busy())throw new Error('Feche os jogos para importar.');
        await catalog.restorePortable(data,revision,manuals);
        return checked.summary;
      }catch(error){
        // Desfaz só arquivos novos que ainda apontam para o mesmo conteúdo escrito pela transação.
        for(const [file,original] of [...created].reverse()){
          const st=await fs.lstat(file).catch(()=>null);
          if(st?.isFile()&&st.dev===original.dev&&st.ino===original.ino&&st.mtimeMs===original.mtime&&st.size===original.size&&
              await noLinks(file).catch(()=>false))await fs.unlink(file).catch(()=>{});
        }
        throw error;
      }
    });
  }

  private async exclusive<T>(work:()=>Promise<T>){
    if(this.active)throw new Error('Aguarde a operação de backup.');
    this.active=true;
    try{return await work();}finally{this.active=false;}
  }
}
