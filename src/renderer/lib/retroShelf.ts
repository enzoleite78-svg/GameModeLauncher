// Filtros da tela inicial do Retrô: Últimos jogados, Favoritos e um por console.
import { SYSTEMS, type RetroData } from '../../shared/retro';
import type { RetroGroup } from '../../shared/retroVersions';

/** Fim da última sessão de um jogo; 0 quando ele nunca foi jogado. */
export function lastSession(play: RetroData['play'], id?: string) {
  return id ? play[id]?.sessions.reduce((last, s) => Math.max(last, s.end), 0) ?? 0 : 0;
}

/** Última sessão de cada caixa. Jogar qualquer versão do jogo conta para a caixa dele. */
export function lastSessions(play: RetroData['play'], groups: RetroGroup[]) {
  return new Map(groups.map(g => [g.primary.id, Math.max(...g.games.map(v => lastSession(play, v.id)))]));
}

const order = new Intl.Collator('pt-BR', { numeric: true });

/** `fresh`: a visita aos jogos recém-adicionados, em que o primeiro filtro reúne todos eles. */
export function shelfFilters<T extends { id: string; title: string }>({ items, shelf, favorite, played, fresh = false }: {
  items: T[]; shelf: (item: T) => string; favorite: (item: T) => boolean; played: (item: T) => number; fresh?: boolean;
}) {
  const byName = [...items].sort((a, b) => order.compare(a.title, b.title));
  const consoles = new Map<string, T[]>();
  for (const item of byName) { const id = shelf(item), list = consoles.get(id); if (list) list.push(item); else consoles.set(id, [item]); }
  const recent = byName.filter(i => played(i) > 0).sort((a, b) => played(b) - played(a));
  const systems = SYSTEMS.filter(s => consoles.has(s.id));
  const lists: { id: string; name: string; list: T[] }[] = [
    fresh ? { id: 'new', name: 'Novos', list: byName } : { id: 'recent', name: 'Últimos jogados', list: recent },
    { id: 'fav', name: 'Favoritos', list: byName.filter(favorite) },
    ...systems.map(s => ({ id: s.id, name: s.name, list: consoles.get(s.id)! })),
  ].filter(f => f.list.length);
  const first = lists[0]?.id;
  return {
    filters: lists.map(({ id, name, list }) => ({ id, name, count: list.length })),
    /** Onde a tela abre: quem nunca jogou começa no primeiro console. */
    start: first === 'fav' ? systems[0].id : first,
    select: (id: string): T[] => lists.find(f => f.id === id)?.list ?? [],
  };
}
