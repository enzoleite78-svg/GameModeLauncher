import { summarize, totals, type ShelfEntry } from '../shared/achievementShelf';

// Apenas no perfil temporário de captura. As imagens são geradas localmente pela biblioteca simulada.
export function captureShelf() {
  const lists = new Map<string, ShelfEntry[]>();
  const games = Array.from({ length: 1200 }, (_, i) => {
    const source = (['ra', 'rpcs3', 'steam'] as const)[i % 3];
    const key = String(i + 1);
    const title = ['Farol do Norte', 'Horizonte', 'Cidade Azul', 'Órbita', 'Noite Polar', 'Arquipélago'][i % 6] + ' ' + (1 + Math.floor(i / 6));
    const entries = ['Partida', 'Explorador', 'Caminho secreto', 'Primeira vitória', 'Novo recorde', 'Final perfeito'].map((name, j): ShelfEntry => ({
      name, description: 'Complete o desafio ' + (j + 1) + ' da campanha.', unlocked: j < 6 - i % 5,
      icon: 'gameimg://steam/' + (j * 61) + '/capsule',
      date: source !== 'steam' && j < 6 - i % 5 ? Date.UTC(2026, 5, 1 - i, j) : undefined,
      points: source === 'ra' ? 10 : undefined,
      grade: source === 'rpcs3' ? j === 5 ? 'platinum' : 'bronze' : undefined,
    }));
    lists.set(source + key, entries);
    return summarize({ source, key, title, cover: 'gameimg://steam/' + (i * 47) + '/capsule' }, entries);
  });
  return { games, totals: totals(games), sources: { steam: 'ok', ra: 'ok', rpcs3: 'ok' } as const,
    game: (source: string, key: string) => lists.get(source + key) ?? null };
}
