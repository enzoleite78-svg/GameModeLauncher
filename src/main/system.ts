import { randomUUID } from 'node:crypto';
import type { DisplayTrial } from './native/display';
import type { PowerPlan,SystemChange,SystemMonitor,SystemReply,SystemState } from '../shared/system';

export const systemLinks={sound:'ms-settings:sound',displaySettings:'ms-settings:display',powerSettings:'ms-settings:powersleep',startupSettings:'ms-settings:startup'} as const;
type Link=keyof typeof systemLinks;
interface Sources {
  monitors():SystemMonitor[];
  plans():Promise<PowerPlan[]>;
  plan(id:string):Promise<boolean>;
  screen(monitor:string,kind:'mode'|'hdr',value:string|boolean):{apply():DisplayTrial|undefined}|undefined;
  consoleState():Pick<SystemState,'startup'|'returnAfterGame'|'shutdownOnMenuExit'|'demo'|'desktopless'>;
  preference(kind:'startup'|'returnAfterGame'|'shutdownOnMenuExit',value:boolean):Promise<boolean>;
  exit(shutdown:boolean):Promise<boolean>;
  /** Devolve o que deu errado, se algo deu. */
  desktop():Promise<string|void>;
  open(link:Link):Promise<void>;
  report(owner:number,error:string):void;
}
const unavailable={error:'Ajuste indisponível. Use as Configurações do Windows, se houver opção.'};
const refused={error:'A confirmação expirou ou o ajuste mudou. Escolha novamente.'};

export class SystemService {
  private review?:{owner:number;token:string;expire:number;apply:()=>Promise<SystemReply>};
  private trial?:{owner:number;token:string;expires:number;timer:ReturnType<typeof setTimeout>;io:DisplayTrial};
  private busy=false;
  private lostOwner?:number;

  constructor(private io:Sources,private duration=15000,private now=Date.now) {}

  async command(owner:number,action:unknown,input?:unknown):Promise<SystemReply>{
    if(action==='state')return {state:{...this.io.consoleState(),monitors:this.io.monitors(),plans:await this.io.plans()}};
    if(action==='cancel'){
      this.release(owner);
      return {};
    }
    if(action==='keep'||action==='revert'){
      const trial=this.trial;
      if(!trial||owner!==trial.owner||input!==trial.token)return refused;
      return this.end(trial,action==='keep'&&this.now()<trial.expires);
    }
    if(this.trial||this.busy)return {error:'Conclua o ajuste pendente antes de continuar.'};
    if(action==='confirm'){
      const review=this.review;
      if(!review||review.owner!==owner||input!==review.token||this.now()>=review.expire)return refused;
      this.review=undefined;
      this.busy=true;
      this.lostOwner=undefined;
      try{return await review.apply();}
      catch{return unavailable;}
      finally{this.busy=false;}
    }
    if(action!=='review'||!input||typeof input!=='object')return refused;
    this.busy=true;
    this.lostOwner=undefined;
    try{
      const item=input as SystemChange;
      return await this.prepare(owner,item);
    }finally{this.busy=false;}
  }

  private async prepare(owner:number,item:SystemChange):Promise<SystemReply>{
    const ask=(label:string,apply:()=>Promise<SystemReply>)=>{
      if(this.lostOwner===owner)return refused;
      const token=randomUUID();
      this.review={owner,token,expire:this.now()+30000,apply};
      return {review:{token,label}};
    };
    if(item.kind==='mode'||item.kind==='hdr'){
      const monitor=this.io.monitors().find(m=>m.id===item.monitor);
      const mode=item.kind==='mode'?monitor?.modes.find(m=>m.id===item.mode):undefined;
      if(!monitor || (item.kind==='mode'?!mode||mode.id===monitor.current.id:monitor.hdr===null||typeof item.enabled!=='boolean'||item.enabled===monitor.hdr))return refused;
      const value=mode?.id??(item.kind==='hdr'?item.enabled:false);
      const label=mode?`${monitor.label} · ${mode.width} × ${mode.height} a ${mode.hz} Hz`:
        `${value?'Ligar':'Desligar'} HDR em ${monitor.label}`;
      return ask(label,async()=>{
        // Nunca derruba a configuração atual se o monitor foi substituído durante a confirmação.
        const latest=this.io.monitors().find(m=>m.id===monitor.id);
        if(!latest||latest.current.id!==monitor.current.id||latest.hdr!==monitor.hdr)return refused;
        const io=this.io.screen(monitor.id,item.kind,value)?.apply();
        if(!io)return unavailable;
        const token=randomUUID(),expires=this.now()+this.duration;
        const timer=setTimeout(()=>{
          const trial=this.trial;
          if(trial?.token===token){
            const result=this.end(trial,false);
            this.io.report(owner,result.error??'A tela voltou ao ajuste anterior.');
          }
        },this.duration);
        this.trial={owner,token,expires,timer,io};
        return {trial:{token,expires}};
      });
    }
    if(item.kind==='plan'){
      const listed=(await this.io.plans()).find(p=>p.id===item.id);
      if(!listed||listed.active)return refused;
      return ask('Ativar o plano '+listed.name,async()=>await this.io.plan(listed.id)?{}:unavailable);
    }
    if(item.kind==='startup'||item.kind==='returnAfterGame'||item.kind==='shutdownOnMenuExit'){
      if(typeof item.enabled!=='boolean')return refused;
      const labels={startup:'Iniciar com o Windows',returnAfterGame:'Voltar ao launcher após o jogo',shutdownOnMenuExit:'Desligar ao sair pelo menu'};
      return ask(`${item.enabled?'Ligar':'Desligar'} “${labels[item.kind]}”`,async()=>
        await this.io.preference(item.kind,item.enabled)?{}:unavailable);
    }
    if(item.kind==='exit'){
      const shutdown=this.io.consoleState().shutdownOnMenuExit;
      return ask(shutdown?'Sair do launcher e desligar o PC?':'Sair do launcher?',async()=>await this.io.exit(shutdown)?{}:unavailable);
    }
    if(item.kind==='desktop')return ask('Voltar à área de trabalho?',async()=>{const error=await this.io.desktop();return error?{error}:{};});
    if(Object.hasOwn(systemLinks,item.kind)){
      await this.io.open(item.kind as Link);
      return {};
    }
    return refused;
  }

  private end(trial:NonNullable<SystemService['trial']>,keep:boolean):SystemReply{
    clearTimeout(trial.timer);
    this.trial=undefined;
    // Uma exceção do driver durante a gravação também exige tentar restaurar.
    try{if(keep&&trial.io.keep())return {};}catch{/* Tenta reverter abaixo. */}
    try{
      if(!trial.io.revert())return {error:'Não foi possível reverter a tela. Abra as Configurações de tela do Windows.'};
    }catch{return {error:'Não foi possível reverter a tela. Abra as Configurações de tela do Windows.'};}
    return keep?{error:'A tela foi revertida porque a gravação falhou.'}:{};
  }

  release(owner?:number){
    if(owner!==undefined)this.lostOwner=owner;
    if(owner===undefined || this.review?.owner===owner)this.review=undefined;
    if(this.trial&&(owner===undefined||this.trial.owner===owner)){
      const trial=this.trial;
      const reply=this.end(trial,false);
      if(reply.error)this.io.report(trial.owner,reply.error);
    }
  }
}
