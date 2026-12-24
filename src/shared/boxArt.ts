// Motor de artes do Retrô (v1.3): o que a interface enxerga. Endereços e arquivos ficam no processo principal.
import type { ArtKind } from './retro';

/** Artes que o motor sabe procurar. */
export const FOUND_KINDS = ['front', 'media', 'back', 'spine', 'logo', 'hero'] as const satisfies readonly ArtKind[];
export type FoundKind = typeof FOUND_KINDS[number];

export interface BoxArtStatus {
  phase: 'idle' | 'base' | 'art';
  /** Base: 0 a 100. Artes: jogos já vistos. */
  done: number;
  total: number;
  /** Imagens guardadas nesta rodada. */
  saved: number;
  /** Quando a base de cartuchos e discos foi baixada (ms). */
  baseAt?: number;
  message?: string;
}
export interface BoxArtOption { token: string; label: string; source: 'libretro' | 'LaunchBox' | 'GameTDB' }
export interface BoxArtOptions { items: BoxArtOption[]; base: boolean; message?: string; /** Nome usado na busca, para corrigir em vez de escrever do zero. */ title: string; /** Nada com o nome exato: são títulos parecidos. */ similar?: boolean }
