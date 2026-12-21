export interface Friend {
  id: string;
  name: string;
  online: boolean;
  playing?: string;
  lastGame?: string;
}

export type FriendsResult =
  | { status:'ok'; friends:Friend[] }
  | { status:'private'|'no-key'|'no-player'|'unavailable' };

export type NewsKind = 'patch'|'event'|'dlc';
export interface NewsItem {
  id:string;
  appId:number;
  title:string;
  date:number;
  kind:NewsKind;
}
export type NewsResult = { items:NewsItem[]; partial:boolean };

export const newsNames:Record<NewsKind,string> = {
  patch:'Nota de atualização', event:'Evento', dlc:'DLC',
};
