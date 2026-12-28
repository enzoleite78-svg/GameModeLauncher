// Medidor por cima do jogo: níveis, itens e o que a janelinha mostra. A janela recebe só os textos prontos.
import type { FpsReading } from './fps';
import type { PerformanceReadout } from './quickPanel';

export const meterLevels = { off: 'Desligado', fps: 'Só FPS', basic: 'Básico', full: 'Completo', all: 'Tudo', custom: 'Personalizado' } as const;
export type MeterLevel = keyof typeof meterLevels;
/** Na ordem em que aparecem. O segundo texto é o nome curto, dentro do medidor. */
export const meterItems = {
  fps: ['FPS', 'FPS'], graph: ['Gráfico do tempo de quadro', 'Quadro'], cpu: ['Uso da CPU', 'CPU'], cpuMhz: ['Velocidade da CPU', 'Vel. CPU'],
  gpu: ['Uso da GPU', 'GPU'], gpuTemp: ['Temperatura da GPU', 'Temp. GPU'], gpuMhz: ['Velocidade da GPU', 'Vel. GPU'], gpuWatts: ['Consumo da GPU', 'Consumo'],
  fan: ['Ventoinha da GPU', 'Ventoinha'], vram: ['Memória de vídeo', 'Vídeo'], ram: ['Memória RAM', 'RAM'], battery: ['Bateria do PC', 'Bateria'], clock: ['Hora', 'Hora'],
} as const;
export type MeterItem = keyof typeof meterItems;
const every = Object.keys(meterItems) as MeterItem[];
const levels: Record<Exclude<MeterLevel, 'custom'>, MeterItem[]> = {
  off: [], fps: ['fps'], basic: ['fps', 'cpu', 'gpu', 'ram'], full: ['fps', 'graph', 'cpu', 'gpu', 'gpuTemp', 'vram', 'ram'], all: every,
};
export const meterCorners = { 'top-left': 'Em cima, à esquerda', 'top-right': 'Em cima, à direita', 'bottom-left': 'Embaixo, à esquerda', 'bottom-right': 'Embaixo, à direita' } as const;
export const meterSizes = { small: 'Pequena', medium: 'Média', large: 'Grande' } as const;
export interface MeterSettings { meterLevel: MeterLevel; meterItems: MeterItem[]; meterCorner: keyof typeof meterCorners; meterSize: keyof typeof meterSizes }
export const defaultMeter: MeterSettings = { meterLevel: 'off', meterItems: levels.basic, meterCorner: 'top-left', meterSize: 'medium' };

const own = (list: object, value: unknown) => typeof value === 'string' && Object.hasOwn(list, value);
export const isMeterKey = (key: string): key is keyof MeterSettings => Object.hasOwn(defaultMeter, key);
export function validMeter(key: keyof MeterSettings, value: unknown) {
  if (key === 'meterItems') return Array.isArray(value) && value.length <= every.length && new Set(value).size === value.length && value.every(v => own(meterItems, v));
  return own(key === 'meterLevel' ? meterLevels : key === 'meterCorner' ? meterCorners : meterSizes, value);
}
/** O que mostrar, sempre na mesma ordem. */
export const shownItems = (s: MeterSettings) => s.meterLevel === 'custom' ? every.filter(id => s.meterItems.includes(id)) : levels[s.meterLevel];

export const ghz = (mhz: number) => (mhz / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' GHz';
/** Como o Gerenciador de Tarefas: 1 GB = 1024³ bytes. */
export const gib = (n: number) => (n / 2 ** 30).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' GB';
export const fanText = (f: NonNullable<PerformanceReadout['fan']>) => 'percent' in f ? f.percent ? f.percent + '%' : 'Parada' : f.rpm ? f.rpm.toLocaleString('pt-BR') + ' RPM' : 'Parada';

export interface MeterValues { cpu?: number; ram?: number; battery?: { percent?: number }; performance?: PerformanceReadout; fps?: FpsReading; now: Date }
/** O que a janelinha recebe. */
export interface MeterFrame { rows: { id: MeterItem; name: string; value: string }[]; /** Tempo de cada quadro, em ms, do mais antigo ao mais novo. */ graph?: number[]; corner: MeterSettings['meterCorner']; size: MeterSettings['meterSize'] }
/** Item sem leitura não aparece. O FPS vira um traço só enquanto o jogo carrega ou está parado. */
export function meterRows(items: readonly MeterItem[], v: MeterValues): MeterFrame['rows'] {
  const p = v.performance ?? {}, percent = (n?: number) => n === undefined ? undefined : n + '%';
  const value: Record<MeterItem, string | 0 | undefined> = {
    fps: v.fps?.state === 'ready' ? String(v.fps.fps) : v.fps?.state === 'measuring' ? '—' : undefined, graph: undefined,
    cpu: percent(v.cpu), cpuMhz: p.cpuMhz && ghz(p.cpuMhz), gpu: percent(p.gpu), gpuTemp: p.gpuTemp && p.gpuTemp + ' °C', gpuMhz: p.gpuMhz && ghz(p.gpuMhz),
    gpuWatts: p.gpuWatts && p.gpuWatts + ' W', fan: p.fan && fanText(p.fan), vram: p.vram && gib(p.vram.used), ram: percent(v.ram), battery: percent(v.battery?.percent),
    clock: v.now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
  };
  return items.flatMap(id => { const text = value[id]; return text ? [{ id, name: meterItems[id][1], value: text }] : []; });
}

/** Medidas do desenho, em pixels. `meter.css` usa os mesmos números. */
export const meterFont = { small: 13, medium: 16, large: 21 } as const;
export const MARGIN = 12;
export function meterSize(frame: MeterFrame) {
  const font = meterFont[frame.size], tall = frame.rows.length * font * 1.4 + (frame.graph ? font * 3.2 : 0) + font;
  return { width: Math.ceil(font * (frame.rows.length === 1 && frame.rows[0].id === 'fps' && !frame.graph ? 6.5 : 13)), height: Math.ceil(tall) };
}
export interface Area { x: number; y: number; width: number; height: number }
/** Encosta no canto da tela do jogo e nunca passa da borda. */
export function meterBounds(frame: MeterFrame, area: Area): Area {
  const size = meterSize(frame), width = Math.min(size.width, area.width), height = Math.min(size.height, area.height);
  const gapX = Math.min(MARGIN, area.width - width), gapY = Math.min(MARGIN, area.height - height);
  return { width, height, x: Math.round(frame.corner.endsWith('left') ? area.x + gapX : area.x + area.width - width - gapX),
    y: Math.round(frame.corner.startsWith('top') ? area.y + gapY : area.y + area.height - height - gapY) };
}

/** Curva do gráfico numa caixa de `width` por `height`. A escala cobre pelo menos 33 ms (30 FPS). */
export function graphPath(times: readonly number[], width: number, height: number, slots = 120) {
  const top = Math.min(100, Math.max(33.4, ...times)), step = width / (slots - 1), from = slots - times.length;
  return times.map((t, i) => `${i ? 'L' : 'M'}${((from + i) * step).toFixed(1)} ${(height - Math.min(1, t / top) * height).toFixed(1)}`).join('');
}
export const meterText = {
  exclusive: 'Em tela cheia exclusiva o medidor não aparece. Se ele sumir num jogo, mude o vídeo do jogo para "janela sem borda".',
  remembered: 'Aparece sozinho em todo jogo, de PC e do Retrô, enquanto estiver ligado.',
} as const;
