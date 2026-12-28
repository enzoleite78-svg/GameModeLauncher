import type { FpsAccessReply, FpsReading } from './fps';
import type { MeterSettings } from './meter';
import type { PauseInfo } from './pause';

// A ordem inclui os módulos ocultos, para preservar sua posição quando voltarem.
export const quickNames = { summary:'Resumo', meter:'Medidor na tela', system:'Sistema', pads:'Controles', battery:'Bateria do PC',
  console:'Início e saída', display:'Tela', power:'Energia', audio:'Áudio', wireless:'Wi-Fi e Bluetooth',
  network:'Rede', storage:'Armazenamento', actions:'Ajustes rápidos', cloud:'Saves na nuvem' } as const;
export type QuickModule = keyof typeof quickNames;
export const quickOrder: QuickModule[] = ['summary','meter','system','actions','pads','battery','network','storage','console','display','power','audio','wireless','cloud'];
/** `id` é um código da sessão, não o nome do aparelho no Windows. */
export interface AudioChoice { id: string; name: string; active: boolean }
export type QuickLayout = { order: QuickModule[]; hidden: QuickModule[] };
export const quickLayout: QuickLayout = { order: quickOrder, hidden: [] };
export function validQuickLayout(value: unknown): value is QuickLayout {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 2) return false;
  const { order, hidden } = value as QuickLayout;
  const valid = (list: unknown): list is QuickModule[] => Array.isArray(list) &&
    list.length <= quickOrder.length && new Set(list).size === list.length &&
    list.every(id => typeof id === 'string' && Object.hasOwn(quickNames,id));
  // Os sete módulos da v0.7 mantêm a ordem. Os módulos novos são acrescentados na leitura.
  return valid(order) && ['summary','system','actions','pads','battery','network','storage'].every(id=>order.includes(id as QuickModule)) && valid(hidden);
}
/** Leituras da placa de vídeo e da velocidade da CPU. O que faltar não está disponível neste PC. */
export interface PerformanceReadout {
  cpuMhz?: number;
  gpu?: number;
  vram?: { used: number; total?: number };
  gpuTemp?: number;
  gpuMhz?: number;
  gpuWatts?: number;
  fan?: { percent: number } | { rpm: number };
}
export interface QuickMetrics {
  /** Só o que a tela usa: nem pasta, nem processo. */
  game?: Pick<PauseInfo, 'title' | 'start'>;
  cpu?: number;
  ram: number;
  /** Ausente enquanto a primeira leitura não chega. */
  performance?: PerformanceReadout;
  /** Só existe com o medidor ligado num jogo. */
  fps?: FpsReading;
  battery?: { percent?: number; charging: boolean };
  pads?: { player: number; type?: number; level?: number }[];
  network?: { kind: string; online?: boolean; ms?: number };
  disks?: { label: string; total: number; free: number }[];
  folders?: { captures?: number; saves?: number };
}
export type QuickAction = 'lower'|'raise'|'mute'|'capture'|'keyboard'|'mouse'|'home'|'settings'|'discord'|'dnd'|'shelf';
/** Ajustes do medidor e a permissão do FPS, pelo mesmo canal: valem no launcher e por cima do jogo. */
export type MeterCommand = { meter: Partial<MeterSettings> } | { fps: 'state' | 'enable' | 'disable' };
export interface MeterReply { fpsAccess?: FpsAccessReply }
