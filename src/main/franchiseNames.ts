// Comparação de títulos para as artes e as franquias, sem carregar o Electron no catálogo.
// Normalização do BoxShelf (main/covers.js e main/lbindex.js, https://github.com/sassiestrhihno/boxshelf-source, GPL-3.0).
import { createHash } from 'node:crypto';
import type { Franchise, FranchiseMemory } from '../shared/organization';
import { pcId } from '../shared/stores';

const ROMAN: Record<string, number> = { ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, xi: 11, xii: 12, xiii: 13, xiv: 14, xv: 15, xvi: 16 };
const ROMAN_RE = new RegExp('\\b(' + Object.keys(ROMAN).sort((a, b) => b.length - a.length).join('|') + ')\\b', 'g');
/** Título comparável: sem acento, artigo, pontuação nem algarismo romano. */
export function norm(s: string) {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/\.?['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').replace(/\b(the|a|an)\b/g, ' ').replace(ROMAN_RE, r => String(ROMAN[r])).replace(/\s+/g, ' ').trim();
}
export const bare = (s: string) => s.replace(/\s*[([][^)\]]*[)\]]/g, '').trim();

export const tidy = (s: string) => norm(s.replace(/[™®©]/g, ''));
export const seriesKey = (s: string) => { const all = tidy(s); return all.replace(/ (franchise|series|saga|collection)$/, '') || all; };
export const most = (f: { gameIds: string[] }, ids: Set<string>) => { const n = f.gameIds.filter(id => ids.has(id)).length; return n > 1 && n * 2 > f.gameIds.length; };
/** Sempre o mesmo id para o mesmo nome: dois PCs da conta chegam à mesma franquia. */
export function franchiseId(key: string) {
  const h = createHash('sha1').update('franquia:' + key).digest('hex');
  return `series:${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}
/**
 * A pessoa mexeu na franquia do robô? `put` é o que ele pôs, na ordem em que pôs: nome trocado, jogo tirado, outra ordem ou jogo que ele nunca põe.
 * Jogo do PC que ela pôs no fim não dá para saber: fica anotado igual aos do robô. Um jogo antigo que o robô encaixou no meio conta como mudança, e na dúvida a franquia fica.
 */
export const editedGroup = (f: Franchise, put: string[]) => franchiseId(seriesKey(f.name)) !== f.id || f.gameIds.join('\n') !== put.join('\n') || !f.gameIds.every(pcId);
/** O outro PC pode ter criado o grupo antes de receber a lista das franquias apagadas. */
export function erasedGroup(f: Franchise, gone: FranchiseMemory['gone']) {
  const key = seriesKey(f.name), ids = new Set(f.gameIds);
  return Object.values(gone ?? {}).some(old => seriesKey(old.name) === key || most(old, ids));
}
