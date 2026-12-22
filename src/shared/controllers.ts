import { pcId } from './stores';
import { gameKey } from './retro';
// Perfis alteram apenas as ações do launcher. Os índices são do mapeamento padrão da Gamepad API.
export const families = ['xbox','playstation','nintendo','generic'] as const;
export type Family = typeof families[number];
export const actions = ['accept','back','x','y','lb','rb','select','start'] as const;
export type ButtonAction = typeof actions[number];
export const standard = [0,1,2,3,4,5,8,9] as const;
export const nativeButtons = [4096,8192,16384,32768,256,512,32,16] as const;
export const gestures = ['tap','y','stick','x','lb','rb'] as const;
export type Gesture = typeof gestures[number];
export const shortcutActions = ['pause','quick','mouse'] as const;
export type Shortcuts = Record<typeof shortcutActions[number],Gesture>;
export const defaultShortcuts: Shortcuts = {pause:'tap',quick:'y',mouse:'stick'};
export const gestureNames: Record<Gesture,string> = {tap:'Guide curto',y:'Guide + Y',stick:'Guide + analógico direito',x:'Guide + X',lb:'Guide + LB',rb:'Guide + RB'};
export const shortcutMasks: Partial<Record<Gesture,number>> = {y:32768,x:16384,lb:256,rb:512};

export interface ControllerProfile {
  stick: number;
  trigger: number;
  delay: number;
  interval: number;
  speed: number;
  exponent: number;
  confirm: 'xbox'|'nintendo';
  bindings: number[];
}
export interface Controllers {
  games?: Record<string, GameControls>;
  profiles: Partial<Record<Family, ControllerProfile>>;
  shortcuts: Shortcuts;
}
// Campo ausente herda o valor global, inclusive em catálogos anteriores à v1.2.
export interface GameControls {
  haptics?: boolean;
  mouseOnPause?: boolean;
  pause?: Gesture;
  quick?: Gesture;
}

export function gameShortcuts(base: Shortcuts, game: GameControls): Shortcuts {
  let pause = game.pause ?? base.pause;
  let quick = game.quick ?? base.quick;
  // Gesto do jogo igual ao global herdado da outra ação (o perfil global mudou depois):
  // a ação herdada fica com o gesto global da que foi trocada, como numa troca.
  if (pause === quick) {
    if (game.pause === undefined) pause = base.quick;
    else quick = base.pause;
  }
  // Se um dos atalhos usar o gesto do mouse, o mouse recebe o gesto que ficou livre.
  const mouse = [base.mouse, base.pause, base.quick].find(g => g !== pause && g !== quick)!;
  return { pause, quick, mouse };
}

// A sessão confirmada usa o appId, o ID da loja ou o prefixo retro: dos atalhos globais.
export function sessionControls(config: Controllers, session: number | string) {
  const id = typeof session === 'number' ? 'steam:' + session : session.replace(/^retro:/, '');
  const game = session ? config.games?.[id] : undefined;
  return {
    config: game ? { ...config, shortcuts: gameShortcuts(config.shortcuts, game) } : config,
    haptics: game?.haptics,
    mouseOnPause: game?.mouseOnPause ?? false,
  };
}
export const defaultControllers: Controllers = {profiles:{},shortcuts:defaultShortcuts};
export function defaultProfile(family:Family):ControllerProfile {
  return {stick:.15,trigger:.15,delay:360,interval:85,speed:16,exponent:2,
    confirm:family==='nintendo'?'nintendo':'xbox',bindings:[...standard]};
}
export function profileFor(value:Controllers,family:Family) {
  return value.profiles[family] ?? defaultProfile(family);
}
// A zona morta só descarta ruído. Para navegar, o analógico precisa passar da
// metade do curso útil além dela (zona 0,15 → 0,55, o limite anterior à v0.7).
// Usar a zona morta direto faria um toque leve ou o drift mover o foco sozinho.
export const navThreshold=(profile:{stick:number})=>profile.stick+(1-profile.stick)*.47;
type RecordValue = Record<string,unknown>;
const record = (x:unknown): x is RecordValue => !!x && typeof x==='object' && !Array.isArray(x);
const range=(x:unknown,lo:number,hi:number) => typeof x==='number' && Number.isFinite(x) && x>=lo && x<=hi;
export function validProfile(p:unknown):p is ControllerProfile {
  return record(p) && Object.keys(p).length===8 &&
    range(p.stick,.05,.4) && range(p.trigger,.05,.4) && range(p.delay,150,750) && range(p.interval,40,220) &&
    range(p.speed,4,48) && range(p.exponent,1,3) && (p.confirm==='xbox'||p.confirm==='nintendo') &&
    Array.isArray(p.bindings) && p.bindings.length===standard.length &&
    new Set(p.bindings).size===standard.length && standard.every(i=>(p.bindings as unknown[]).includes(i));
}
export function validControllers(c:unknown):c is Controllers {
  if(!record(c)||Object.keys(c).some(k=>!['profiles','shortcuts','games'].includes(k))||!record(c.profiles)||!record(c.shortcuts))return false;
  const shortcuts=c.shortcuts;
  if (c.games !== undefined) {
    if (!record(c.games) || Object.keys(c.games).length > 2000) return false;
    for (const [id, game] of Object.entries(c.games)) {
      if ((!pcId(id) && !gameKey(id)) || !record(game)) return false;
      for (const [key, value] of Object.entries(game)) {
        if (key === 'haptics' || key === 'mouseOnPause') {
          if (typeof value !== 'boolean') return false;
        } else if ((key !== 'pause' && key !== 'quick') || !(gestures as readonly unknown[]).includes(value)) return false;
      }
      // Só os dois gestos escolhidos no jogo precisam diferir: o herdado se ajusta em gameShortcuts,
      // para que mudar o perfil global nunca seja recusado por causa de um jogo.
      if (game.pause !== undefined && game.pause === game.quick) return false;
    }
  }
  return Object.entries(c.profiles).every(([key,value])=>(families as readonly string[]).includes(key)&&validProfile(value)) &&
    Object.keys(shortcuts).length===3 && shortcutActions.every(a=>(gestures as readonly unknown[]).includes(shortcuts[a])) &&
    new Set(Object.values(shortcuts)).size===3;
}
export function controllerFamily(name:string):Family {
  if (/xbox|xinput|045e/i.test(name)) return 'xbox';
  if (/054c|playstation|dualsense|dualshock/i.test(name)) return 'playstation';
  if (/057e|nintendo|pro controller|joy-con/i.test(name)) return 'nintendo';
  return /wireless controller/i.test(name) ? 'playstation' : 'generic';
}
export function physicalButton(profile:ControllerProfile,action:ButtonAction) {
  // Nintendo confirma no botão leste. O remapeamento e os glyphs usam a mesma função.
  const index=actions.indexOf(action);
  return profile.bindings[profile.confirm==='nintendo'&&index<2 ? 1-index : index];
}
export function remap(profile:ControllerProfile,action:ButtonAction,button:number):ControllerProfile {
  if (!(standard as readonly number[]).includes(button))return profile;
  const bindings=[...profile.bindings];
  const from=bindings.indexOf(physicalButton(profile,action)), to=bindings.indexOf(button);
  [bindings[from],bindings[to]]=[bindings[to],bindings[from]];
  return {...profile,bindings};
}
export function physicalLabel(family:Family,button:number) {
  const labels:Record<Family,string[]> = {
    xbox:['A','B','X','Y','LB','RB','⧉','≡'], generic:['A','B','X','Y','LB','RB','⧉','≡'],
    nintendo:['B','A','Y','X','L','R','−','+'], playstation:['✕','○','□','△','L1','R1','⧉','≡'],
  };
  return labels[family][(standard as readonly number[]).indexOf(button)] ?? String(button+1);
}
export interface ControllerStatus { player:number; type?:number; level?:number; active:boolean; axes?:number[]; buttons?:number[] }
export const hapticPower={low:.25,normal:.55,high:.9};
export const hapticDuration={select:40,launch:180,capture:90};
export type Haptic = keyof typeof hapticDuration;
