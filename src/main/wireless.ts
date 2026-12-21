import { randomUUID } from 'node:crypto';
import type { WirelessChange,WirelessReply,WirelessState } from '../shared/wireless';
import { Wifi,validPassword } from './wifi';

export const wirelessLinks={wifiSettings:'ms-settings:network-wifi',bluetoothSettings:'ms-settings:bluetooth'} as const;
interface Sources {
  wifi:Pick<Wifi,'interfaces'|'networks'|'profiles'|'join'|'known'>;
  bluetooth:()=>Promise<WirelessState['bluetooth']>;
  open:(key:keyof typeof wirelessLinks)=>Promise<void>;
}
const invalid={error:'A seleção expirou. Atualize a lista e tente novamente.'};
const unavailable={error:'O Windows não concluiu a operação. Confira as Configurações do Windows.'};

interface View {
  state?:WirelessState;
  pending?:Promise<WirelessReply>;
  review?:{token:string;expires:number;action:WirelessChange};
}

export class WirelessService {
  private owners=new Map<number,View>();
  private changing=false;

  constructor(private io:Sources){}

  private async load():Promise<WirelessState>{
    // A interface recebe tokens descartáveis e o Windows recebe nomes obtidos na própria leitura.
    const [interfaces,bluetooth]=await Promise.all([this.io.wifi.interfaces(),this.io.bluetooth()]);
    const adapters=await Promise.all(interfaces.slice(0,8).map(async adapter=>{
      const [scan,profiles]=await Promise.all([this.io.wifi.networks(adapter.name),this.io.wifi.profiles(adapter.name)]);
      return {...adapter,id:randomUUID(),scanAvailable:scan.available,
        networks:scan.networks.map(n=>({...n,id:randomUUID()})),
        profiles:profiles.map(name=>({id:randomUUID(),name}))};
    }));
    return {adapters,bluetooth};
  }

  release(owner:number){this.owners.delete(owner);}

  async command(owner:number,action:unknown,input?:unknown,secret?:unknown):Promise<WirelessReply>{
    let context=this.owners.get(owner);
    if(action==='cancel'){
      if(context)context.review=undefined;
      return {};
    }
    if(action==='state'){
      if(!context){
        context={};
        this.owners.set(owner,context);
      }
      const own=context;
      if(!own.pending)own.pending=this.load().then(state=>{
        own.state=state;
        own.review=undefined;
        return {state};
      }).catch(()=>unavailable).finally(()=>{own.pending=undefined;});
      return own.pending;
    }
    if(action==='review'){
      if(!input||typeof input!=='object'||this.changing)return invalid;
      const change=input as WirelessChange;
      if(change.kind==='wifiSettings'||change.kind==='bluetoothSettings'){
        try{await this.io.open(change.kind);return {};}
        catch{return unavailable;}
      }
      if(!context?.state || change.kind!=='join'&&change.kind!=='connect'&&change.kind!=='forget')return invalid;
      const adapter=context.state.adapters.find(a=>a.id===change.adapter);
      const network=adapter?.networks.find(n=>n.id===change.id);
      const profile=adapter?.profiles.find(p=>p.id===change.id);
      const name=change.kind==='join'?network?.name:profile?.name;
      if(!name || change.kind==='join'&&network?.security==='other')return invalid;
      const password=change.kind==='join'&&network?.security!=='open';
      const label=change.kind==='forget'?`Esquecer “${name}”?`:`Conectar a “${name}”?`;
      const token=randomUUID();
      context.review={token,expires:Date.now()+120000,action:change};
      return {review:{token,label,password}};
    }
    if(!context?.state)return invalid;
    const review=context.review;
    if(action!=='confirm'||!review||review.token!==input||review.expires<=Date.now()||this.changing)return invalid;
    context.review=undefined;
    const change=review.action;
    if(change.kind!=='join'&&change.kind!=='connect'&&change.kind!=='forget')return invalid;
    const adapter=context.state.adapters.find(a=>a.id===change.adapter);
    if(!adapter)return invalid;
    this.changing=true;
    try{
      if(change.kind==='join'){
        const password=secret??'';
        const network=adapter.networks.find(n=>n.id===change.id);
        if(!network || !validPassword(network.security,password)){
          return {error:'Confira a senha. Redes pessoais aceitam uma frase de 8 a 63 caracteres ASCII.'};
        }
        if(!await this.io.wifi.join(adapter.name,network,password))return unavailable;
      }else{
        const profile=adapter.profiles.find(n=>n.id===change.id);
        if(!profile||!await this.io.wifi.known(adapter.name,profile.name,change.kind==='forget'))return unavailable;
      }
      return {message:change.kind==='forget'?'Perfil removido.':'Conexão solicitada. Atualize para conferir o estado.'};
    }catch{return unavailable;}
    finally{this.changing=false;}
  }
}
