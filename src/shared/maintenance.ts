export const restoreAreas = {
  appearance: { title: 'Aparência', detail: 'Texto, contraste, movimento, efeitos, descanso e fluidez.' },
  controls: { title: 'Controles', detail: 'Perfis, atalhos, repetição, vibração, velocidade do mouse e tema do teclado.' },
  quick: { title: 'Painel rápido', detail: 'Módulos, ordem, frequência, transparência e Não perturbe.' },
  retro: { title: 'Retrô', detail: 'Regiões, vínculos de versões, argumentos por jogo e shaders. A biblioteca, os emuladores cadastrados e as pastas ficam preservados.' },
} as const;
export type RestoreArea = keyof typeof restoreAreas;
export const validRestoreArea = (value: unknown): value is RestoreArea => typeof value === 'string' && Object.hasOwn(restoreAreas, value);

export interface DiagnosticSummary {
  version: string;
  electron: string;
  windows: string;
  gpu: string;
  pc: number;
  retro: number;
  safe: boolean;
  providers: Record<'Steam Web API' | 'SteamGridDB' | 'ScreenScraper' | 'RetroAchievements', boolean>;
}
