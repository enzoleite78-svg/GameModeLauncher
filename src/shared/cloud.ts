// Nuvem de saves (v1.7). A interface recebe textos prontos, ids e tokens; nenhum caminho volta para o main.
export type CloudStatus = 'synced' | 'upload' | 'download' | 'merge' | 'conflict' | 'strange' | 'empty' | 'no-save' | 'error' | 'offline' | 'gone' | 'unknown';
export type CloudChoice = 'local' | 'cloud';
export interface CloudSide { when: number; files: number; bytes: number; device: string }
export interface CloudResult { status: CloudStatus; detail: string; local?: CloudSide; cloud?: CloudSide }
export interface CloudSlot {
  /** Chave desta pasta no launcher: o jogo ou uma pasta do emulador. */
  key: string;
  label: string;
  /** sync-app = o GameModeSync deste PC já cuida dela. */
  owner: 'launcher' | 'sync-app' | 'none';
  status: CloudStatus;
  detail: string;
  busy: boolean;
  /** Última vez que ficou igual à nuvem. */
  at: number;
  folder?: string;
  /** Nome do registro na nuvem. */
  name?: string;
  local?: CloudSide;
  cloud?: CloudSide;
}
export interface CloudView {
  id: string;
  kind: 'steam' | 'slots' | 'unavailable';
  steam?: 'synced' | 'pending' | 'conflict' | 'off' | 'idle';
  slots: CloudSlot[];
  note?: string;
  account: CloudAccount;
}
export interface CloudAccount {
  state: 'no-key' | 'signed-out' | 'signing-in' | 'connected' | 'expired';
  name?: string; free?: number | null;
  /** O arquivo da chave foi escolhido por esta pessoa (dá para trocar). */
  ownKey: boolean;
}
export interface CloudOption { token: string; path: string; files: number; bytes: number; newest: number; from: 'emulator' | 'database' | 'picked'; problem?: string }
export interface CloudGame { id: string; name: string; same: boolean; when: number; bytes: number; device: string }
export interface CloudConnect { name: string; options: CloudOption[]; games: CloudGame[]; note?: string }
export interface CloudVersion { number: number; when: number; device: string; bytes: number; files: number; current: boolean; forever: boolean; reason: string }
export interface CloudEntry { key: string; name: string; status: CloudStatus; detail: string; busy: boolean; at: number }
export type CloudBadge = 'steam' | 'synced' | 'alert' | 'off';
/** Preferências, progresso, horas e conquistas do launcher na conta. */
export interface CloudAccountData { on: boolean; at: number; busy: boolean; error: string; folder: string }
export interface CloudOverview { account: CloudAccount; entries: CloudEntry[]; launcher: CloudAccountData; /** Pasta dos saves no Drive. */ folder: string; /** Aparelhos que seguram a mudança para a pasta nova. */ waiting: string[]; /** Pastas que o GameModeSync deste PC cuida. */ syncApp: number }
export interface CloudNotice { text: string; tone: 'info' | 'ok' | 'warn' }
