// IDs e tokens são opacos para a interface. Os nomes do dispositivo e buffers ficam no main.
export interface ScreenMode { id:string; width:number; height:number; hz:number }
export interface SystemMonitor { id:string; label:string; current:ScreenMode; modes:ScreenMode[]; hdr:boolean|null }
export interface PowerPlan { id:string; name:string; active:boolean }
export interface SystemState { demo?:boolean; monitors:SystemMonitor[]; plans:PowerPlan[]; startup:boolean|null; returnAfterGame:boolean; shutdownOnMenuExit:boolean; /** Modo Console: a área de trabalho está fechada. */ desktopless?:boolean }
export type SystemChange =
  | { kind:'mode'; monitor:string; mode:string }
  | { kind:'hdr'; monitor:string; enabled:boolean }
  | { kind:'plan'; id:string }
  | { kind:'startup'|'returnAfterGame'|'shutdownOnMenuExit'; enabled:boolean }
  | { kind:'exit'|'sound'|'displaySettings'|'powerSettings'|'startupSettings'|'desktop' };
export interface SystemReply {
  state?:SystemState;
  review?:{token:string; label:string};
  trial?:{token:string; expires:number};
  error?:string;
}
