export const modNames = {sync:'Game Mod Sync',hub:'Game Mod Hub'} as const;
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
