import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { system32 } from './native/dll';
import { windowsText } from './native/windowsText';
import type { WifiSecurity } from '../shared/wireless';

const field=(text:string)=>text.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
const signalOf=(text:string)=>{
  const match=/^(\d{1,3})\s*%$/.exec(text);
  return match?Math.min(100,Number(match[1])):undefined;
};
const safeName=(name:string)=>name.length>0 && name.length<=256 && !/[\x00-\x1f\x7f*?]/.test(name);
interface Discovered {name:string;security:WifiSecurity;signal?:number}
export interface Interface { name:string; connection?:{ name:string; signal?:number } }

export function parseInterfaces(text:string):Interface[] {
  const adapters:Interface[]=[];
  let entry:Interface|undefined;
  let connected=false;
  for(const line of text.split(/\r?\n/)){
    const row=/^\s*([^:]+?)\s*:\s*(.*?)\s*$/.exec(line);
    if(!row)continue;
    const key=field(row[1]), value=row[2];
    if((key==='name'||key==='nome')&&safeName(value)){
      entry={name:value};adapters.push(entry);connected=false;
    }else if(entry&&(key==='state'||key==='estado')){
      connected=/^(connected|conectad[oa])$/i.test(value);
    }else if(entry&&connected&&key==='ssid'&&value)entry.connection={name:value};
    else if(entry?.connection&&(key==='signal'||key==='sinal'))entry.connection.signal=signalOf(value);
  }
  return adapters;
}

export function parseNetworks(text:string):Discovered[] {
  const networks=new Map<string,Discovered>();
  let name='';
  let auth='';
  let encrypted='';
  let signal:number|undefined;
  function push(){
    if(!name || !safeName(name) || Buffer.byteLength(name,'utf8')>32)return;
    const security:WifiSecurity=/wpa3.*(?:personal|pessoal|sae)/.test(auth)?'wpa3':
      /wpa2.*(?:personal|pessoal|psk)/.test(auth)&&/ccmp|aes/.test(encrypted)?'wpa2':
      /^(?:open|aberto|aberta)$/.test(auth)&&/^(?:none|nenhum|nenhuma)$/.test(encrypted)?'open':'other';
    const key=name+'\0'+security;
    const existing=networks.get(key);
    if(!existing || (signal??-1)>(existing.signal??-1))networks.set(key,{name,security,signal});
  }
  for(const line of text.split(/\r?\n/)){
    const row=/^\s*([^:]+?)\s*:\s*(.*?)\s*$/.exec(line);
    if(!row)continue;
    const key=field(row[1]),value=row[2];
    if(/^ssid\s+\d+$/.test(key)){
      push();name=value;auth='';encrypted='';signal=undefined;
    } else if(key==='authentication'||key==='autenticacao')auth=field(value);
    else if(key==='encryption'||key==='criptografia'||key==='cifra')encrypted=field(value);
    else if(key==='signal'||key==='sinal'){
      const level=signalOf(value);
      if(level!==undefined)signal=Math.max(signal??0,level);
    }
  }
  push();
  return [...networks.values()].sort((a,b)=>(b.signal??0)-(a.signal??0)||a.name.localeCompare(b.name,'pt-BR')).slice(0,100);
}

export function parseProfiles(text:string) {
  const names=new Set<string>();
  for(const line of text.split(/\r?\n/)){
    const row=/^\s*([^:]+?)\s*:\s*(.*?)\s*$/.exec(line);
    if(!row||!safeName(row[2]))continue;
    const label=field(row[1]).trim();
    // Perfis de política de grupo apenas aparecem na leitura. Não entram na lista mutável.
    if(/^(?:all user profile|current user profile|user profile|perfil do usuario atual|perfil (?:de )?todos os usuarios|perfil do usuario)$/.test(label))names.add(row[2]);
  }
  return [...names].slice(0,100);
}

export type Netsh=(args:string[])=>Promise<string|undefined>;
export const netsh:Netsh=args=>new Promise(resolve=>{
  if(process.platform!=='win32'){resolve(undefined);return;}
  execFile(path.join(system32,'netsh.exe'),['wlan',...args],{
    shell:false,windowsHide:true,timeout:8000,maxBuffer:512000,encoding:'buffer',
  },(error,stdout)=>resolve(error?undefined:windowsText(stdout)));
});
const xml=(value:string)=>value.replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c]!));
export function validPassword(security:WifiSecurity,secret:unknown):secret is string {
  return typeof secret==='string' && (
    security==='open'&&secret==='' ||
    (security==='wpa2'||security==='wpa3')&&/^[\x20-\x7e]{8,63}$/.test(secret) ||
    security==='wpa2'&&/^[0-9a-f]{64}$/i.test(secret)
  );
}
export function profileXml(profile:string,network:Discovered,password:string) {
  if(!validPassword(network.security,password))throw new Error('Formato da senha indisponível.');
  const auth=network.security==='open'?'open':network.security==='wpa3'?'WPA3SAE':'WPA2PSK';
  const key=auth==='open'?'':`<sharedKey><keyType>${password.length===64?'networkKey':'passPhrase'}</keyType><protected>false</protected><keyMaterial>${xml(password)}</keyMaterial></sharedKey>`;
  // Manual impede que o perfil recém-criado troque de rede antes do comando confirmado.
  return `<?xml version="1.0" encoding="UTF-8"?>
<WLANProfile xmlns="http://www.microsoft.com/networking/WLAN/profile/v1"><name>${xml(profile)}</name>
<SSIDConfig><SSID><hex>${Buffer.from(network.name,'utf8').toString('hex').toUpperCase()}</hex><name>${xml(network.name)}</name></SSID></SSIDConfig>
<connectionType>ESS</connectionType><connectionMode>manual</connectionMode>
<MSM><security><authEncryption><authentication>${auth}</authentication><encryption>${auth==='open'?'none':'AES'}</encryption>
<useOneX>false</useOneX></authEncryption>${key}</security></MSM></WLANProfile>`;
}

export class Wifi {
  constructor(private userData:string, private run:Netsh=netsh) {}
  async interfaces(){return parseInterfaces(await this.run(['show','interfaces'])??'');}
  async networks(name:string){
    const text=await this.run(['show','networks','mode=bssid','interface='+name]);
    const available=!!text && /(?:^\s*SSID\s+\d+\s*:|\b(?:there (?:is|are)|ha|existem|existe)\s+\d+\s+(?:networks?|redes?))/im.test(field(text));
    return {networks:available?parseNetworks(text!):[],available};
  }
  async profiles(name:string){return parseProfiles(await this.run(['show','profiles','interface='+name])??'');}
  async known(adapter:string,profile:string,remove:boolean){
    if(!(await this.interfaces()).some(a=>a.name===adapter) || !(await this.profiles(adapter)).includes(profile))return false;
    const command=remove?['delete','profile']:['connect'];
    const output=await this.run([...command,'name='+profile,'interface='+adapter]);
    return accepted(output,remove?'forget':'connect');
  }
  async join(adapter:string,network:Discovered,password:string){
    if(!validPassword(network.security,password))return undefined;
    if(!(await this.interfaces()).some(a=>a.name===adapter))return false;
    // Um nome exclusivo evita sobrescrever um perfil do usuário com o mesmo SSID.
    const profile=network.name+' · '+randomUUID().slice(0,8);
    const dir=await fs.mkdtemp(path.join(this.userData,'wifi-'));
    const file=path.join(dir,'profile.xml');
    let imported=false;
    try{
      await fs.writeFile(file,profileXml(profile,network,password),{encoding:'utf8',flag:'wx',mode:0o600});
      imported=accepted(await this.run(['add','profile','filename='+file,'interface='+adapter,'user=current']),'add');
    }finally{
      // Não encaminha stdout, stderr ou o caminho do arquivo ao renderer.
      await fs.unlink(file).catch(error=>{if(error.code!=='ENOENT')throw error;});
      await fs.rmdir(dir);
    }
    if(!imported)return false;
    const output=await this.run(['connect','name='+profile,'interface='+adapter]);
    if(accepted(output,'connect'))return true;
    // O perfil com a senha foi criado só para esta tentativa. Se o Windows recusou o pedido,
    // removemos para não acumular perfis "SSID · xxxx" a cada nova tentativa.
    await this.run(['delete','profile','name='+profile,'interface='+adapter]);
    return false;
  }
}
function accepted(output:string|undefined,action:'add'|'forget'|'connect'){
  if(!output)return false;
  const value=field(output);
  // Alguns erros do netsh têm código zero. Só textos de sucesso conhecidos confirmam a solicitação.
  const success={
    add:/\b(?:added on interface|adicionado (?:na|a) interface|foi adicionado)\b/,
    forget:/\b(?:deleted from interface|(?:excluido|removido) d[aeo] interface)\b/,
    connect:/\b(?:connection request was completed successfully|solicitacao de conexao (?:foi )?concluida com sucesso|pedido de ligacao foi concluido com exito)\b/,
  };
  return success[action].test(value);
}
