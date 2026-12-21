export type WifiSecurity='open'|'wpa2'|'wpa3'|'other';
export interface WifiNetwork { id:string; name:string; security:WifiSecurity; signal?:number }
export interface WifiProfile { id:string; name:string }
export interface WifiAdapter { id:string; name:string; connection?:{ name:string; signal?:number };
  networks:WifiNetwork[]; profiles:WifiProfile[]; scanAvailable:boolean }
export interface BluetoothDevice { name:string; connected:boolean|null }
export interface WirelessState {
  adapters:WifiAdapter[]; bluetooth:BluetoothDevice[]|null;
}
export type WirelessChange =
  | { kind:'connect'|'forget'|'join'; adapter:string; id:string }
  | { kind:'wifiSettings'|'bluetoothSettings' };
export interface WirelessReply {
  state?:WirelessState; review?:{token:string;label:string;password:boolean}; error?:string; message?:string;
}
