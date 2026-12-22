// Pasta única de saves (v1.5). A interface recebe só textos prontos e tokens; nenhum caminho volta para o main.
export type SaveHomeStatus = 'ready' | 'moved' | 'linkable' | 'linked' | 'unavailable';
export interface SaveHomeItem {
  id: string;
  status: SaveHomeStatus;
  /** Por que não dá, ou onde os saves estão agora. */
  note: string;
}
export interface SaveHomeState { root: string | null; items: SaveHomeItem[]; busy: boolean }
export interface SaveHomeReview {
  token: string;
  name: string;
  undo: boolean;
  config: string;
  moves: { label: string; from: string; to: string; files: number; bytes: number }[];
  /** Só o que falta copiar: arquivos idênticos no destino não contam. */
  copyFiles: number;
  copyBytes: number;
  free: number;
  /** Arquivos diferentes nos dois lados: vale o mais novo e o outro é guardado. */
  replaced: number;
  kept: number;
  changes: { key: string; before: string | null; after: string | null }[];
  /** Pastas que continuam no emulador e entram como atalho. */
  links: { name: string; target: string }[];
  notes: string[];
  running: boolean;
}
export interface SaveHomeResult { copied: number; replaced: number; kept: number; left: number; /** Atalhos que o Windows não deixou criar. */ unlinked: number }
export interface SaveHomeProgress { done: number; total: number }
