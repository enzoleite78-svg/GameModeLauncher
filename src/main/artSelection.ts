import { artNames, type ArtType } from '../shared/artwork';

export interface Selection { id: number; url: string }
export type Selections = Record<string, Partial<Record<ArtType, Selection>>>;

export function validTarget(appId: number, kind: unknown): kind is ArtType {
  return Number.isInteger(appId) && appId > 0 && appId <= 0xffffffff &&
    typeof kind === 'string' && Object.hasOwn(artNames, kind);
}

export function cdnImage(url: unknown): url is string {
  return typeof url === 'string' && /^https:\/\/cdn2\.steamgriddb\.com\/(?:[\w-]+\/){1,3}[\w-]+(?:\.thumb)?\.(?:png|jpe?g|webp)$/i.test(url);
}

export function validArt(appId: number, kind: unknown, art: Selection | null) {
  return validTarget(appId, kind) && (art === null ||
    (Number.isSafeInteger(art?.id) && art.id > 0 && cdnImage(art.url)));
}

export function validSelections(value: Selections) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.entries(value).every(([id, items]) => /^[1-9]\d*$/.test(id) && items && typeof items === 'object' &&
      !Array.isArray(items) && Object.entries(items).every(([kind, art]) => art && validArt(Number(id), kind, art)));
}

