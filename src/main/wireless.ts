import { randomUUID } from 'node:crypto';
import type { WirelessChange,WirelessReply,WirelessState } from '../shared/wireless';
import type { NearbyDevice,PairedDevice } from './bluetooth';
import type { ToolRun } from './bluetoothTool';
import { Wifi,validPassword } from './wifi';

export const wirelessLinks={wifiSettings:'ms-settings:network-wifi',bluetoothSettings:'ms-settings:bluetooth'} as const;
interface Sources {
  wifi:Pick<Wifi,'interfaces'|'networks'|'profiles'|'join'|'known'>;
  bluetooth:()=>Promise<PairedDevice[]|null>;
  // Ausente em modo seguro e nos testes que só cobrem o Wi-Fi.
  radio?:()=>Promise<boolean|null>;
  setRadio?:(on:boolean)=>Promise<boolean>;
  scan?:()=>Promise<NearbyDevice[]|null>;
  pair?:(id:string,code:(kind:string,pin:string)=>void)=>ToolRun;
  unpair?:(ids:string[])=>Promise<boolean>;
  open:(key:keyof typeof wirelessLinks)=>Promise<void>;
}
const invalid={error:'A seleção expirou. Atualize a lista e tente novamente.'};
const unavailable={error:'O Windows não concluiu a operação. Confira as Configurações do Windows.'};

interface View {
  state?:WirelessState;
  pending?:Promise<WirelessReply>;
  review?:{token:string;expires:number;action:WirelessChange};
  /** Endereços reais dos aparelhos, por token. Nunca chegam à interface. */
  paired:Map<string,PairedDevice>;
  nearby:Map<string,NearbyDevice>;
  scanning?:Promise<WirelessReply>;
  pairing?:Pairing;
}
/** Pareamento em andamento, parado à espera do código. */
interface Pairing { token:string; run:ToolRun; kind:string; stopped:boolean; next:()=>Promise<WirelessReply> }

export class WirelessService {
  private owners=new Map<number,View>();
  private changing=false;

  constructor(private io:Sources){}

  private async load(own:View):Promise<WirelessState>{
    // A interface recebe tokens descartáveis e o Windows recebe nomes obtidos na própria leitura.
    const [interfaces,paired,radio]=await Promise.all([this.io.wifi.interfaces(),this.io.bluetooth(),this.io.radio?.().catch(()=>null)??null]);
    own.paired=new Map((paired??[]).map(d=>[randomUUID(),d]));
    const bluetooth=paired&&[...own.paired].map(([id,d])=>({...(d.ids.length&&{id}),name:d.name,connected:d.connected}));
    const adapters=await Promise.all(interfaces.slice(0,8).map(async adapter=>{
      const [scan,profiles]=await Promise.all([this.io.wifi.networks(adapter.name),this.io.wifi.profiles(adapter.name)]);
      return {...adapter,id:randomUUID(),scanAvailable:scan.available,
        networks:scan.networks.map(n=>({...n,id:randomUUID()})),
        profiles:profiles.map(name=>({id:randomUUID(),name}))};
    }));
    return {adapters,bluetooth,radio};
  }

  release(owner:number){
    this.owners.get(owner)?.pairing?.run.stop();
    this.owners.delete(owner);
  }

  // Cada etapa termina no resultado ou num código que a pessoa precisa conferir ou digitar.
  private startPair(own:View,device:NearbyDevice):Promise<WirelessReply>{
    let wake:((reply:WirelessReply)=>void)|undefined;
    const code=(kind:string,pin:string)=>{
      const token=randomUUID();
      if(own.pairing)Object.assign(own.pairing,{token,kind});
      wake?.({review:{token,password:false,pin:kind==='ProvidePin',
        label:kind==='ProvidePin'?`Código de “${device.name}”`:kind==='DisplayPin'?`Digite ${pin} em “${device.name}”`:`O código ${pin} aparece em “${device.name}”?`,
        note:kind==='ProvidePin'?'Digite o código mostrado no aparelho ou no manual. Muitos usam 0000.':
          kind==='DisplayPin'?'Digite no aparelho, aperte Enter nele e confirme aqui.':'Confirme só se os dois códigos forem iguais.'}});
    };
    const run=this.io.pair!(device.ids[0],code);
    const end=run.done.then(({ok}):WirelessReply=>{
      this.changing=false;
      if(!ok&&own.pairing?.stopped)return {message:'Pareamento cancelado.'};
      return ok?{message:`“${device.name}” pareado.`}:{error:`Não foi possível parear “${device.name}”. Deixe o aparelho em modo de pareamento e tente de novo.`};
    });
    // O aparelho pode terminar antes da confirmação na tela: o resultado fica guardado até ser entregue.
    const next=async()=>{
      const reply=await Promise.race([end,new Promise<WirelessReply>(resolve=>{wake=resolve;})]);
      if(!reply.review)own.pairing=undefined;
      return reply;
    };
    own.pairing={token:'',run,kind:'',stopped:false,next};
    return next();
  }

  async command(owner:number,action:unknown,input?:unknown,secret?:unknown):Promise<WirelessReply>{
    let context=this.owners.get(owner);
    if(action==='cancel'){
      if(context)context.review=undefined;
      if(context?.pairing){
        const pairing=context.pairing;
        pairing.stopped=true;
        pairing.run.stop();
        return pairing.next();
      }
      return {};
    }
    if(action==='state'){
      if(!context){
        context={paired:new Map(),nearby:new Map()};
        this.owners.set(owner,context);
      }
      const own=context;
      if(!own.pending)own.pending=this.load(own).then(state=>{
        own.state=state;
        own.review=undefined;
        return {state};
      }).catch(()=>unavailable).finally(()=>{own.pending=undefined;});
      return own.pending;
    }
    if(action==='scan'){
      if(!context?.state||!this.io.scan||this.changing)return invalid;
      const own=context;
      return own.scanning??=this.io.scan().then((list):WirelessReply=>{
        if(!list)return {error:'O Windows não concluiu a busca. Confira se o Bluetooth está ligado.'};
        own.nearby=new Map(list.slice(0,60).map(d=>[randomUUID(),d]));
        return {found:[...own.nearby].map(([id,d])=>({id,name:d.name}))};
      }).catch(():WirelessReply=>unavailable).finally(()=>{own.scanning=undefined;});
    }
    if(action==='review'){
      if(!input||typeof input!=='object'||this.changing)return invalid;
      const change=input as WirelessChange;
      if(change.kind==='pair'||change.kind==='unpair'||change.kind==='radio'){
        if(!context?.state)return invalid;
        const device=change.kind==='pair'?context.nearby.get(change.id):change.kind==='unpair'?context.paired.get(change.id):undefined;
        if(change.kind==='radio'?typeof change.on!=='boolean'||context.state.radio===null||!this.io.setRadio:
          !device?.ids.length||!(change.kind==='pair'?this.io.pair:this.io.unpair))return invalid;
        const token=randomUUID();
        context.review={token,expires:Date.now()+120000,action:change};
        return {review:{token,password:false,
          label:change.kind==='radio'?change.on?'Ligar o Bluetooth?':'Desligar o Bluetooth?':change.kind==='pair'?`Parear “${device!.name}”?`:`Remover “${device!.name}”?`,
          note:change.kind==='radio'?change.on?undefined:'Controles, fones e teclados sem fio vão desconectar.':
            change.kind==='pair'?'Deixe o aparelho em modo de pareamento.':'Para usar de novo será preciso parear outra vez.'}};
      }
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
    if(action==='confirm'&&context.pairing&&context.pairing.token===input&&input){
      const {run,kind,next}=context.pairing;
      if(kind==='ProvidePin'&&(typeof secret!=='string'||!/^[\x20-\x7e]{1,16}$/.test(secret)))return {error:'Digite o código do aparelho.'};
      context.pairing.token='';
      const wait=next();
      if(kind!=='DisplayPin')run.reply('SIM'+(kind==='ProvidePin'?' '+secret:''));
      return wait;
    }
    const review=context.review;
    if(action!=='confirm'||!review||review.token!==input||review.expires<=Date.now()||this.changing)return invalid;
    context.review=undefined;
    const change=review.action;
    if(change.kind==='pair'){
      const device=context.nearby.get(change.id);
      if(!device)return invalid;
      this.changing=true;
      return this.startPair(context,device);
    }
    if(change.kind==='unpair'||change.kind==='radio'){
      this.changing=true;
      try{
        const ok=change.kind==='radio'?await this.io.setRadio!(change.on):await this.io.unpair!(context.paired.get(change.id)!.ids);
        return ok?{message:change.kind==='radio'?change.on?'Bluetooth ligado.':'Bluetooth desligado.':'Aparelho removido.'}:unavailable;
      }catch{return unavailable;}
      finally{this.changing=false;}
    }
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
