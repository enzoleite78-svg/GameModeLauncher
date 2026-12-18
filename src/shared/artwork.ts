export const artNames = { capsule: 'Capa', hero: 'Fundo', logo: 'Logo' };
export type ArtType = keyof typeof artNames;
export type Artwork = Partial<Record<ArtType, number>>;
export type ArtOptions =
  | { status: 'ok'; items: { token: string; width: number; height: number }[] }
  | { status: 'no-key' | 'invalid' | 'limit' | 'empty' | 'error' };

