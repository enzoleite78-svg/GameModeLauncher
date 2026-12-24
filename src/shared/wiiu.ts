// O que falta instalar nos jogos do Wii U em pasta (v1.8).
export interface WiiUGame {
  /** needed = dá para instalar daqui; manual = só pelo Cemu; broken = falta o title.tik. */
  state: 'needed' | 'installing' | 'manual' | 'broken';
  percent: number;
  items: { label: string; version: number; manual: boolean }[];
}
export type WiiUStates = Record<string, WiiUGame>;
