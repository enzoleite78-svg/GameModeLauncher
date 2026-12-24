import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { noLinks } from './realPath';
import { validModApp, type ModApp, type ModStatus } from '../shared/backup';

export async function executable(file:unknown):Promise<boolean>{
  if(typeof file!=='string'||file.length>1024||!path.isAbsolute(file)||!/\.exe$/i.test(file))return false;
  try {
    if(!(await fs.lstat(file)).isFile()||!await noLinks(file))return false;
    const handle=await fs.open(file,'r');
    try{
      // Confere o cabeçalho PE do executável selecionado, sem invocar nem ler seu conteúdo.
      const start=Buffer.alloc(64);
      if((await handle.read(start,0,64,0)).bytesRead!==64||start.readUInt16LE()!==0x5a4d)return false;
      const offset=start.readUInt32LE(60);
      if(offset<64||offset>1024**2)return false;
      const pe=Buffer.alloc(4);
      return (await handle.read(pe,0,4,offset)).bytesRead===4&&pe.readUInt32LE()===0x4550;
    }finally{await handle.close();}
  }catch{return false;}
}

export async function modStatus(paths:Partial<Record<ModApp,string>>):Promise<ModStatus>{
  const status=async(id:ModApp)=>paths[id]===undefined?'unset':await executable(paths[id])?'ready':'missing';
  const [sync,hub]=await Promise.all([status('sync'),status('hub')]);
  return {sync,hub};
}

// Abre somente o executável escolhido. Nenhum save ou dado do jogo é enviado. `--minimizado` é a opção do
// GameModeSync para ficar só perto do relógio; se ele já estiver aberto, a segunda cópia sai sozinha.
export async function openModApp(paths:Partial<Record<ModApp,string>>,value:unknown,launch=spawn,minimized=false,sync=false,extra:string[]=[]){
  const file=validModApp(value)?paths[value]:undefined;
  if(!file||!await executable(file))throw new Error('Configure um executável válido nas Configurações.');
  await new Promise<void>((resolve,reject)=>{
    const child=launch(file,[...(minimized?['--minimizado']:[]),...(sync?['--sincronizar']:[]),...extra],{cwd:path.dirname(file),shell:false,detached:true,stdio:'ignore'});
    child.once('error',()=>reject(new Error('Não foi possível abrir o aplicativo.')));
    child.once('spawn',()=>{child.unref();resolve();});
  });
}
