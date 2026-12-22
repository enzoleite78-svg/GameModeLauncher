// IDs são a fronteira entre catálogo, interface e o mapa de instalações do processo principal.
export const storeNames = { steam: 'Steam', epic: 'Epic Games', gog: 'GOG', local: 'Fora da Steam' } as const;
export type Store = keyof typeof storeNames;
export const epicId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id);
export const gogId = (id: unknown): id is string => typeof id === 'string' && /^[1-9]\d{0,19}$/.test(id);
/** Jogo adicionado pela pessoa: `local:<uuid>`. */
export const localId = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);
export const externalId = (id: unknown): id is string => typeof id === 'string' &&
  (id.startsWith('epic:') && epicId(id.slice(5)) || id.startsWith('gog:') && gogId(id.slice(4)) || id.startsWith('local:') && localId(id.slice(6)));
export const storeOf = (id: string) => storeNames[id.split(':')[0] as Store] ?? 'Steam';
export const pcId = (id: unknown): id is string => externalId(id) ||
  typeof id === 'string' && /^steam:[1-9]\d{0,9}$/.test(id) && Number(id.slice(6)) <= 0xffffffff;
