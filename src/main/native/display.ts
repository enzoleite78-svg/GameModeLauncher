import { createHash } from 'node:crypto';
import { dll } from './dll';
import type { ScreenMode, SystemMonitor } from '../../shared/system';

const user=dll('user32');
const enumDevice=user?.('EnumDisplayDevicesW','int','str16','uint32','void *','uint32');
const enumMode=user?.('EnumDisplaySettingsExW','int','str16','uint32','void *','uint32');
const changeMode=user?.('ChangeDisplaySettingsExW','int32','str16','void *','void *','uint32','void *');
const configSize=user?.('GetDisplayConfigBufferSizes','int32','uint32','void *','void *');
const configPaths=user?.('QueryDisplayConfig','int32','uint32','void *','void *','void *','void *','void *');
const getInfo=user?.('DisplayConfigGetDeviceInfo','int32','void *');
const setInfo=user?.('DisplayConfigSetDeviceInfo','int32','void *');

const currentMode=0xffffffff, activePaths=2;
const readString=(buffer:Buffer,offset:number,bytes:number)=>buffer.toString('utf16le',offset,offset+bytes).split('\0',1)[0];
// DEVMODEW sem a área privada do driver. Resolução e taxa ficam nos offsets de vídeo.
export function decodeMode(buffer:Buffer):ScreenMode {
  const width=buffer.readUInt32LE(172),height=buffer.readUInt32LE(176),hz=buffer.readUInt32LE(184);
  return {id:[width,height,hz].join('x'),width,height,hz};
}
function rawMode(device:string,index:number) {
  const buffer=Buffer.alloc(220);
  buffer.writeUInt16LE(buffer.length,68);
  return enumMode?.(device,index,buffer,0) ? buffer : undefined;
}
function infoHeader(type:number,size:number,identity:Buffer) {
  const b=Buffer.alloc(size);
  b.writeUInt32LE(type);b.writeUInt32LE(size,4);
  identity.copy(b,8,0,12);
  return b;
}

// Liga o nome GDI da origem ao adaptador e ao ID do alvo ativo. Clones com
// mais de um alvo são ambíguos para HDR, então ficam indisponíveis.
function hdrTargets() {
  const targets=new Map<string,Buffer[]>();
  if(!configSize||!configPaths||!getInfo||!setInfo)return targets;
  for(let attempt=0;attempt<3;attempt++){
    const count=Buffer.alloc(4), modes=Buffer.alloc(4);
    if(configSize(activePaths,count,modes)!==0 || count.readUInt32LE()>128 || modes.readUInt32LE()>1024)return targets;
    const paths=Buffer.alloc(Math.max(1,count.readUInt32LE())*72);
    const modeInfo=Buffer.alloc(Math.max(1,modes.readUInt32LE())*64);
    const status=configPaths(activePaths,count,paths,modes,modeInfo,null);
    if(status===122)continue; // Topologia mudou entre as duas chamadas.
    if(status!==0)return targets;
    for(let i=0;i<count.readUInt32LE();i++){
      const offset=i*72;
      const source=infoHeader(1,84,paths.subarray(offset,offset+12));
      if(getInfo(source)!==0)continue;
      const name=readString(source,20,64);
      const list=targets.get(name)??[];
      list.push(Buffer.from(paths.subarray(offset+20,offset+32)));
      targets.set(name,list);
    }
    break;
  }
  return targets;
}
function hdrEnabled(target?:Buffer) {
  if(!target || !getInfo)return null;
  const buffer=infoHeader(9,32,target);
  if(getInfo(buffer)!==0)return null;
  const flags=buffer.readUInt32LE(20);
  return (flags&1) && !(flags&8) ? !!(flags&2) : null;
}
function setHdr(target:Buffer,enabled:boolean) {
  const buffer=infoHeader(10,24,target);
  buffer.writeUInt32LE(Number(enabled),20);
  return setInfo?.(buffer)===0;
}

function deviceAt(parent:string|null,index:number) {
  const buffer=Buffer.alloc(840);
  buffer.writeUInt32LE(840);
  return enumDevice?.(parent,index,buffer,0) ? buffer : undefined;
}
function monitors() {
  const result:{ display:SystemMonitor; device:string; raw:Buffer; target?:Buffer }[]=[];
  const targets=hdrTargets();
  for(let i=0;i<32;i++){
    const deviceInfo=deviceAt(null,i);
    if(!deviceInfo)break;
    if(!(deviceInfo.readUInt32LE(324)&1))continue;
    const device=readString(deviceInfo,4,64);
    const raw=rawMode(device,currentMode);
    if(!raw)continue;
    const current=decodeMode(raw);
    const list=targets.get(device);
    const target=list?.length===1?list[0]:undefined;
    const monitor=deviceAt(device,0);
    const label=monitor?readString(monitor,68,256):'';
    const identity=readString(deviceInfo,328,256)+'|'+(monitor?readString(monitor,328,256):'')+'|'+device;
    const id=createHash('sha256').update(identity).digest('hex').slice(0,24);
    result.push({device,raw,target,display:{id,label:label||'Monitor '+(result.length+1),current,modes:[],hdr:hdrEnabled(target)}});
  }
  return result;
}
function modesFor(device:string,raw:Buffer) {
  const found=new Map<string,{mode:ScreenMode;raw:Buffer}>();
  for(let i=0;i<4096;i++){
    const option=rawMode(device,i);
    if(!option)break;
    const mode=decodeMode(option);
    // A UI muda só resolução/taxa. Mantém profundidade, orientação e tipo de varredura.
    if(option.readUInt32LE(168)!==raw.readUInt32LE(168) || option.readUInt32LE(84)!==raw.readUInt32LE(84) ||
      option.readUInt32LE(180)!==raw.readUInt32LE(180) || mode.hz<=1)continue;
    if(!found.has(mode.id))found.set(mode.id,{mode,raw:option});
  }
  return found;
}
export function displayList():SystemMonitor[] {
  return monitors().map(({display,device,raw})=>({...display,modes:changeMode?
    [...modesFor(device,raw).values()].map(entry=>entry.mode).sort((a,b)=>a.width-b.width||a.height-b.height||a.hz-b.hz):[]}));
}
export interface DisplayTrial { revert():boolean; keep():boolean }
export function prepareDisplay(id:string,kind:'hdr'|'mode',value:string|boolean):{apply():DisplayTrial|undefined} | undefined {
  const entry=monitors().find(item=>item.display.id===id);
  if(!entry)return;
  if(kind==='hdr'){
    const {target,display:{hdr}}=entry;
    if(!target||hdr===null||typeof value!=='boolean'||value===hdr)return;
    return {apply(){
      if(!setHdr(target,value))return;
      return {revert:()=>setHdr(target,hdr),keep:()=>true};
    }};
  }
  if(!changeMode||typeof value!=='string'||value===entry.display.current.id)return;
  const candidate=modesFor(entry.device,entry.raw).get(value);
  if(!candidate)return;
  // Só aplica largura, altura e taxa. Preserva a posição relativa dos monitores.
  function packet(raw:Buffer){
    const buffer=Buffer.from(raw);
    buffer.writeUInt32LE(0x580000,72);
    return buffer;
  }
  const apply=(raw:Buffer,flags:number)=>changeMode(entry.device,packet(raw),null,flags,null)===0;
  return {apply(){
    if(!apply(candidate.raw,2) || !apply(candidate.raw,0))return;
    return {revert:()=>apply(entry.raw,0),keep:()=>apply(candidate.raw,1)};
  }};
}
