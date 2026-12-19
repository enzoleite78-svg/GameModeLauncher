// A interface vê nomes relativos, resumo do backup e um token de confirmação.
export const SAVE_KINDS = ['saves', 'states'] as const;
export type SaveKind = typeof SAVE_KINDS[number];
export interface SaveFile { kind: SaveKind; name: string; size: number; mtime: number }
export interface SaveBackup {
  id: string;
  at: number;
  reason: 'manual' | 'automatic' | 'before-restore';
  count: number;
  size: number;
}
export interface SaveView { files: SaveFile[]; backups: SaveBackup[]; folders: SaveKind[]; playing: boolean }
export interface SaveReview { token: string; changes: { kind: SaveKind; name: string; replace: boolean }[] }
