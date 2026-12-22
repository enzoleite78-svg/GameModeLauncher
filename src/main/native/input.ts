import { deviceProfile, menuRepeat, stickDirection, actions, defaultControllers, nativeButtons, navThreshold, physicalButton, profileFor, shortcutMasks, standard, type Controllers, type Family, type Gesture } from '../../shared/controllers';
import type { Action } from '../../renderer/lib/input';
import type { Pad } from './xinput';

export const shortcut = 'Control+Shift+Home';
const directions: [number,Action][] = [[1,'up'],[2,'down'],[4,'left'],[8,'right']];

// Guarda as bordas por jogador. Desconectar não equivale a soltar Guide.
// Uma ação mantida ao abrir o menu só vale depois de soltar e apertar de novo.
export class NativeInput {
  private guides = new Map<number, number>();
  private held = new Map<Action, number>();
  private chord = new Set<number>();
  private routing = false;
  private stick?: Action;
  activePlayer?:number;
  private signature = new Map<number,number>();
  private timer?: NodeJS.Timeout;
  constructor(private read: () => Pad[], private open: () => boolean, private focused: () => boolean,
    private toggle: () => void, private send: (action: Action) => void, private mouseChord?: (player: number) => void, private consume?:(pads:Pad[],now:number)=>boolean, private quick?:()=>void,
    private configuration:()=>Controllers=()=>defaultControllers, private externalMode=()=>false,
    private guideChanged?:(held:boolean)=>void) {}
  // Avisa o launcher em foco que Guide está segurado: Guide + Y não vira Y avulso lá.
  private guideHeld=false;
  /** v1.3: tipo do controle (Xbox, PlayStation, Nintendo) para usar o perfil certo. */
  family: (pad: Pad) => Family = () => 'xbox';
  /** v1.2: falso quando a janela focada já lê os controles HID pela Gamepad API (sem ação dobrada). */
  routeDirect: () => boolean = () => true;

  get interval() { return this.open() ? 1000 / 60 : 100; }

  start() {
    this.stop();
    // Compensa a fração de milissegundo que setTimeout arredonda para baixo.
    let next = performance.now();
    const poll = () => {
      const now = performance.now();
      this.tick(now);
      next = Math.max(next, now - 2) + this.interval;
      this.timer = setTimeout(poll, Math.max(1, Math.round(next - performance.now())));
    };
    poll();
  }
  stop() { clearTimeout(this.timer); }

  tick(now: number) {
    const pads = this.read();
    const anyGuide=pads.some(p=>p.guide);
    if(anyGuide!==this.guideHeld){this.guideHeld=anyGuide;this.guideChanged?.(anyGuide);}
    const config=this.configuration();
    const profiles=new Map(pads.map(p=>[p.player,deviceProfile(config,this.family(p),!p.direct)]));
    let fired=false;
    const dispatch=(gesture:Gesture,player:number)=>{
      if(gesture===config.shortcuts.pause)this.toggle();
      else if(gesture===config.shortcuts.quick)this.quick?.();
      else if(gesture===config.shortcuts.mouse)this.mouseChord?.(player);
      fired=true;
    };
    for (const id of this.guides.keys()) if (!pads.some(p => p.player === id)) {this.guides.delete(id);this.chord.delete(id);}
    for (const p of pads) {
      const start = this.guides.get(p.player);
      if (p.guide && start === undefined) this.guides.set(p.player, now);
      if (!this.externalMode() && p.guide && !this.chord.has(p.player)) {
        const gesture=(Object.keys(shortcutMasks) as Gesture[]).find(key=>
          Object.values(config.shortcuts).includes(key) && !!(p.buttons & (shortcutMasks[key] ?? 0)));
        const stick=start!==undefined && now-start>=600 && Math.hypot(p.rx,p.ry)>.55;
        if (gesture || stick && Object.values(config.shortcuts).includes('stick')) {
          this.chord.add(p.player);
          dispatch(gesture ?? 'stick',p.player);
        }
      }
      if (!p.guide && start !== undefined) {
        this.guides.delete(p.player);
        if (!this.chord.delete(p.player) && now-start<600) {
          // Guide continua sendo a saída de emergência, qualquer que seja o mapa do pause.
          if(this.externalMode()){this.toggle();fired=true;}
          else if(Object.values(config.shortcuts).includes('tap'))dispatch('tap',p.player);
        }
      }
    }
    // Seleciona o último controle com borda de ação. Soltar botões do outro não rouba prioridade.
    const oldPlayer=this.activePlayer;
    for(const player of this.signature.keys())if(!pads.some(p=>p.player===player))this.signature.delete(player);
    const routed=this.routeDirect()?pads:pads.filter(p=>!p.direct);
    if(!routed.some(p=>p.player===this.activePlayer))this.activePlayer=undefined;
    for(const p of routed){
      const profile=profiles.get(p.player)!, limit=navThreshold(profile);
      const movement=(p.x < -limit ? 1:0)|(p.x > limit ? 2:0)|(p.y < -limit ? 4:0)|(p.y > limit ? 8:0);
      const activity=(p.buttons??0)|(movement<<16)|((p.lt>profile.trigger?1:0)<<20)|((p.rt>profile.trigger?1:0)<<21)|((Math.hypot(p.rx,p.ry)>profile.stick?1:0)<<22);
      if(activity & ~(this.signature.get(p.player)??0))this.activePlayer=p.player;
      this.signature.set(p.player,activity);
    }
    if (this.consume?.(pads,now) || !this.open() || this.focused() || fired) {
      this.routing = false;
      this.stick = undefined;
      this.held.clear();
      return;
    }
    const active = new Set<Action>();
    if(oldPlayer!==this.activePlayer)this.held.clear();
    const profile=profiles.get(this.activePlayer ?? 0) ?? profileFor(config,'xbox');
    const limit=navThreshold(profile);
    for (const p of routed.filter(p=>p.player===this.activePlayer)) {
      for (const [mask, action] of directions) if (p.buttons & mask) active.add(action);
      for(const action of actions)if(p.buttons & nativeButtons[(standard as readonly number[]).indexOf(physicalButton(profile,action))])active.add(action);
      this.stick=stickDirection(p.x,p.y,limit,this.stick);
      if(this.stick)active.add(this.stick);
    }
    for (const action of this.held.keys()) if (!active.has(action)) this.held.delete(action);
    for (const action of active) {
      const next = this.held.get(action);
      if (next !== undefined && now < next) continue;
      if (this.routing) this.send(action);
      const repeat = this.routing && ['up', 'down', 'left', 'right'].includes(action);
      this.held.set(action, repeat ? now + (next === undefined ? Math.max(profile.delay, menuRepeat.delay) : Math.max(profile.interval, menuRepeat.interval)) : Infinity);
    }
    this.routing = true;
  }
}
