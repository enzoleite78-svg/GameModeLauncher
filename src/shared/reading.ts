// Revistas, guias e manuais (v1.4). Os endereços ficam no processo principal: a interface recebe só ids e tokens.
export const READING_KINDS = ['magazine', 'guide', 'manual'] as const;
export type ReadingKind = typeof READING_KINDS[number];
/** Uma publicação já baixada. `page` é a última página aberta (começa em 0). */
export interface ReadingItem { id: string; kind: 'magazine' | 'guide'; title: string; pages: number; added: number; page: number }
export interface ReadingResult { token: string; title: string; year?: string; pages?: number; owned?: boolean }
export interface ReadingResults { items: ReadingResult[]; more: boolean; message?: string }
export interface ReadingStatus {
  /** Título em andamento. Ausente = nada baixando. */
  title?: string; done: number; total: number; waiting: number; message?: string;
}
/** Resposta de um download: começou, ou a publicação traz várias edições para escolher. */
export interface ReadingStart { parts?: ReadingResult[] }

export function validReading(v: unknown): v is ReadingItem {
  const i = v as ReadingItem;
  return !!i && typeof i === 'object' && /^[a-f0-9]{24}$/.test(i.id) && (i.kind === 'magazine' || i.kind === 'guide') && typeof i.title === 'string' && !!i.title && i.title.length <= 200 &&
    Number.isInteger(i.pages) && i.pages > 0 && i.pages <= 500 && Number.isFinite(i.added) && Number.isInteger(i.page) && i.page >= 0 && i.page < i.pages;
}
