// Onde cada chave é criada. Endereços oficiais, abertos no navegador do usuário.
export const keyPages = {
  steam: 'https://steamcommunity.com/dev/apikey',
  grid: 'https://www.steamgriddb.com/profile/preferences/api',
  retro: 'https://retroachievements.org/settings',
  screen: 'https://www.screenscraper.fr/',
} as const;
export type KeyProvider = keyof typeof keyPages;
