export const sectionNames = {
  continue: 'Continuar Jogando',
  favorites: 'Favoritos',
  recent: 'Recentes',
  never: 'Nunca Jogados',
};

export type SectionId = keyof typeof sectionNames;
export interface HomeSection { id: SectionId; enabled: boolean }

export const defaultSections = (Object.keys(sectionNames) as SectionId[]).map((id) => ({ id, enabled: true }));
export const cacheLimit = 500 * 1024 ** 2;

export function validSections(value: unknown): value is HomeSection[] {
  return Array.isArray(value) && value.length === defaultSections.length &&
    value.every((s) => typeof s?.id === 'string' && Object.hasOwn(sectionNames, s.id) && typeof s.enabled === 'boolean') &&
    new Set(value.map((s) => s.id)).size === value.length;
}
