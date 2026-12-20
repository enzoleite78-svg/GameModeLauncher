import type { PauseInfo } from './pause';

// A ordem inclui os módulos ocultos, para preservar sua posição quando voltarem.
export const quickNames = { summary:'Resumo', system:'Sistema', pads:'Controles', battery:'Bateria do PC',
  network:'Rede', storage:'Armazenamento', actions:'Ajustes rápidos' } as const;
export type QuickModule = keyof typeof quickNames;
export const quickOrder: QuickModule[] = ['summary','system','actions','pads','battery','network','storage'];
export type QuickLayout = { order: QuickModule[]; hidden: QuickModule[] };
export const quickLayout: QuickLayout = { order: quickOrder, hidden: [] };
export function validQuickLayout(value: unknown): value is QuickLayout {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 2) return false;
  const { order, hidden } = value as QuickLayout;
  const valid = (list: unknown): list is QuickModule[] => Array.isArray(list) &&
    list.length <= quickOrder.length && new Set(list).size === list.length &&
    list.every(id => typeof id === 'string' && Object.hasOwn(quickNames,id));
  return valid(order) && order.length === quickOrder.length && valid(hidden);
}
export interface QuickMetrics {
  game?: PauseInfo;
  cpu?: number;
  ram: number;
  battery?: { percent?: number; charging: boolean };
  pads?: { player: number; type?: number; level?: number }[];
  network?: { kind: string; online?: boolean; ms?: number };
  disks?: { label: string; total: number; free: number }[];
  folders?: { captures?: number; saves?: number };
}
export type QuickAction = 'lower'|'raise'|'mute'|'capture'|'keyboard'|'mouse'|'home'|'settings'|'dnd'|'hud';
