// Apps irmãos do GameModeLauncher (v1.1): o antigo GameModeHub passou a se chamar GameModeOn.
// Os IDs internos continuam 'sync' e 'hub' para não invalidar catálogos já salvos.
export const modNames = {sync:'GameModeSync',hub:'GameModeOn'} as const;
export type ModApp = keyof typeof modNames;
export type ModStatus = Record<ModApp,'ready'|'missing'|'unset'>;
export const validModApp = (value:unknown):value is ModApp => value==='sync'||value==='hub';

export interface BackupSummary {
  created:number;
  games:number;
  manuals:number;
  captures:number;
  files:number;
  bytes:number;
}
export type BackupReview = BackupSummary & { token:string };
