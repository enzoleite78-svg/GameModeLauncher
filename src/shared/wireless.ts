export type WifiSecurity='open'|'wpa2'|'wpa3'|'other';
export interface WifiNetwork { id:string; name:string; security:WifiSecurity; signal?:number }
export interface WifiProfile { id:string; name:string }
export interface WifiAdapter { id:string; name:string; connection?:{ name:string; signal?:number };
  networks:WifiNetwork[]; profiles:WifiProfile[]; scanAvailable:boolean }
/** `id` é um token descartável; ausente quando o Windows não informou o aparelho por completo. */
export interface BluetoothDevice { id?:string; name:string; connected:boolean|null }
export interface FoundDevice { id:string; name:string }
export interface WirelessState {
  adapters:WifiAdapter[]; bluetooth:BluetoothDevice[]|null;
  /** Rádio Bluetooth: ligado, desligado ou null quando o PC não tem. */
  radio:boolean|null;
}
export type WirelessChange =
  | { kind:'connect'|'forget'|'join'; adapter:string; id:string }
  | { kind:'pair'|'unpair'; id:string }
  | { kind:'radio'; on:boolean }
  | { kind:'wifiSettings'|'bluetoothSettings' };
export interface WirelessReply {
  state?:WirelessState; found?:FoundDevice[];
  /** `pin`: o aparelho pede um código digitado. `note`: explicação curta antes de confirmar. */
  review?:{token:string;label:string;password:boolean;pin?:boolean;note?:string}; error?:string; message?:string;
}
