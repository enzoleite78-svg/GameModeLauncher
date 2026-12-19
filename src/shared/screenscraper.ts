// Contrato de tela. Respostas do fornecedor, URLs externas e credenciais salvas ficam no main.
export const SCREEN_FIELDS = ['devid', 'devpassword', 'ssid', 'sspassword'] as const;
export type ScreenField = typeof SCREEN_FIELDS[number];
export type ScreenCredentials = Partial<Record<ScreenField, string>>;
export interface ScreenCandidate { id: number; title: string; year?: number; cover?: boolean }
export interface ScreenResult {
  state: 'idle' | 'confirm' | 'linked' | 'none' | 'error';
  message?: string;
  candidates?: ScreenCandidate[];
}
export interface ScreenBatch { running: boolean; done: number; total: number; message?: string }
export interface ScreenStatus {
  fields: ScreenCredentials;
  pausedUntil: number;
  pending: Record<string, ScreenResult['state']>;
  batch: ScreenBatch;
}
