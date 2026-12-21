import path from 'node:path';
import { execFile } from 'node:child_process';
import { dll,system32 } from './native/dll';
import type { PowerPlan } from '../shared/system';

// A parte traduzida da saída é irrelevante. A estrela identifica o plano ativo.
const guid='[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const line=new RegExp('\\b('+guid+')\\s*\\((.*)\\)\\s*(\\*)?\\s*$','i');
export function parsePowerPlans(text:string):PowerPlan[]{
  const out=new Map<string,PowerPlan>();
  for(const row of text.split(/\r?\n/)){
    const match=line.exec(row);
    if(!match)continue;
    const id=match[1].toLowerCase();
    out.set(id,{id,name:match[2].trim().slice(0,160),active:!!match[3]});
  }
  return [...out.values()];
}
const decodeNative=dll('kernel32')?.('MultiByteToWideChar','int','uint32','uint32','void *','int','void *','int');
function decode(buffer:Buffer){
  // Usa a página OEM do Windows quando powercfg não retorna UTF-8.
  const parsed=buffer.toString('utf8');
  if(!parsed.includes('\uFFFD')||!decodeNative)return parsed;
  const output=Buffer.alloc(buffer.length*2);
  const chars=decodeNative(1,0,buffer,buffer.length,output,buffer.length);
  return chars?output.toString('utf16le',0,chars*2):parsed;
}
function powercfg(args:string[]){
  return new Promise<string|undefined>(resolve=>{
    if(process.platform!=='win32'){resolve(undefined);return;}
    execFile(path.join(system32,'powercfg.exe'),args,{shell:false,windowsHide:true,timeout:5000,maxBuffer:65536,encoding:'buffer'},
      (err,stdout)=>resolve(err?undefined:decode(stdout)));
  });
}
export async function listPowerPlans(){return parsePowerPlans(await powercfg(['/list'])??'');}
export async function changePowerPlan(id:string,run:typeof powercfg=powercfg){
  // Reconsulta na hora de ativar. Uma entrada arbitrária nunca vira argumento do processo.
  const available=parsePowerPlans(await run(['/list'])??'');
  if(!available.some(plan=>plan.id===id))return false;
  return (await run(['/setactive',id]))!==undefined;
}
