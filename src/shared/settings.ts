// Preferências da v0.4 (acessibilidade, fluidez, OLED, áudio, haptics, aba Detalhes).
// Validadas aqui e no processo principal; a interface só aplica após a gravação confirmada.

import { validBackground, type LibraryBackground } from './libraryBackground';
import { defaultMeter, isMeterKey, validMeter, type MeterSettings } from './meter';
import { quickLayout, validQuickLayout, quickOrder, type QuickLayout } from './quickPanel';

export const options = {
  diskWarning: [0,5,10,15,20],
  // v1.1: canto do pop-up de conquistas.
  achievementCorner: ['bottom-right','bottom-left','top-right','top-left'],
  quickInterval: [1,2,5],
  quickOpacity: [70,85,100],
  keyboardTheme: ['Vidro escuro','Neon','Retrô clássico','Pastel translúcido','Azul console','Roxo vapor'],
  mouseSpeed: [8,16,24,32],
  textScale: [100, 115, 130],
  repeat: ['slow', 'normal', 'fast'],
  fluidity: ['eco', 'balanced', 'performance'],
  dimAfter: [0, 2, 5, 10],
  restAfter: [0, 15, 30],
  focusGlow: ['low', 'normal', 'high'],
  glass: ['low', 'normal', 'high'],
  volume: [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100],
  // v1.3: música de fundo do modo PC.
  musicVolume: [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100],
  // Fundo da Biblioteca do modo PC: véu por cima dele e som do vídeo.
  libraryDim: ['soft', 'medium', 'strong'],
  libraryVideoVolume: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100],
  libraryPhotoFit: ['cover', 'contain'],
  hapticStrength: ['low', 'normal', 'high'],
  // v1.4: desenho e cores de cada modo.
  pcLayout: ['classic', 'vitrine'],
  retroLayout: ['classic', 'vitrine'],
  pcTheme: ['dark', 'light'],
  retroTheme: ['dark', 'light'],
  menuPlace: ['top', 'side'],
  retroBox: ['small', 'medium', 'large'],
} as const;

type Choice<K extends keyof typeof options> = (typeof options)[K][number];

/** Medidor por cima do jogo: `meterLevel`, `meterItems`, `meterCorner` e `meterSize` (shared/meter.ts). */
export interface Settings extends MeterSettings {
  // v1.1: atualização automática, Steam em segundo plano, Discord e pop-up de conquistas.
  autoUpdate: boolean;
  steamSilentStart: boolean;
  discordPresence: boolean;
  // v1.3: jogo congelado enquanto o menu do botão Home está aberto; launcher por cima durante a abertura.
  pauseFreeze: boolean;
  launchOnTop: boolean;
  // v1.3: capas do Retrô buscadas sozinhas para jogos novos.
  retroAutoArt: boolean;
  /** Robô de fundos dos jogos do PC. */
  pcAutoArt: boolean;
  // v1.2: aba do Discord no topo do modo PC.
  discordTab: boolean;
  // v1.2: DualSense e Switch Pro lidos por HID (com giroscópio). Desligado: nenhum handle aberto.
  hidDirect: boolean;
  achievementPopup: boolean;
  achievementCorner: Choice<'achievementCorner'>;
  /** v1.7: nuvem de saves antes de abrir, ao fechar e de tempos em tempos. */
  cloudAuto: boolean;
  /** Franquias da Biblioteca: o robô cria e completa as dele. */
  autoFranchises: boolean;
  epicLibrary: boolean;
  gogLibrary: boolean;
  returnAfterGame: boolean;
  shutdownOnMenuExit: boolean;
  diskWarning: Choice<'diskWarning'>;
  quickLayout: QuickLayout;
  quickInterval: Choice<'quickInterval'>;
  quickOpacity: Choice<'quickOpacity'>;
  quickDim: boolean;
  doNotDisturb: boolean;
  keyboardTheme: Choice<'keyboardTheme'>;
  mouseSpeed: Choice<'mouseSpeed'>;
  textScale: Choice<'textScale'>;
  contrast: boolean;
  reduceMotion: boolean;
  repeat: Choice<'repeat'>;
  fluidity: Choice<'fluidity'>;
  trailerAutoplay: boolean;
  dimAfter: Choice<'dimAfter'>;
  restAfter: Choice<'restAfter'>;
  hideClock: boolean;
  hideHints: boolean;
  focusGlow: Choice<'focusGlow'>;
  glass: Choice<'glass'>;
  pixelShift: boolean;
  sound: boolean;
  consoleSound: boolean;
  volume: Choice<'volume'>;
  soundPack: string;
  music: boolean;
  musicVolume: Choice<'musicVolume'>;
  /** Fundo da Biblioteca do modo PC. Os arquivos ficam em userData/library-video.json e library-photo.json. */
  libraryBackground: LibraryBackground;
  libraryDim: Choice<'libraryDim'>;
  libraryVideoVolume: Choice<'libraryVideoVolume'>;
  libraryVideoMuted: boolean;
  /** Foto: preencher a tela ou mostrar inteira. */
  libraryPhotoFit: Choice<'libraryPhotoFit'>;
  haptics: boolean;
  hapticStrength: Choice<'hapticStrength'>;
  pcLayout: Choice<'pcLayout'>;
  retroLayout: Choice<'retroLayout'>;
  pcTheme: Choice<'pcTheme'>;
  retroTheme: Choice<'retroTheme'>;
  /** Menu do layout Vitrine: em cima ou na lateral. O Clássico é sempre em cima. */
  menuPlace: Choice<'menuPlace'>;
  /** Tamanho das caixas do Retrô, na fileira e na grade. */
  retroBox: Choice<'retroBox'>;
  /** Vitrine do PC com caixas em 3D. Desligado = capas planas. */
  pcBox3d: boolean;
  /** v1.8: liga o HDR antes do jogo e desliga depois. */
  autoHdr: boolean;
  /** v1.8: pergunta entre uma e duas telas no Wii U e no 3DS. */
  twoScreens: boolean;
  /** v1.8: botões extras do controle nos jogos do Retrô. */
  extraButtons: boolean;
  /** Abrir o GameModeSync minimizado junto com o launcher. */
  syncStart: boolean;
  detailsURL: string | null;
}

export const defaultSettings: Settings = {
  ...defaultMeter,
  autoUpdate:true, steamSilentStart:false, discordPresence:false, discordTab:true, pauseFreeze:true, launchOnTop:true, retroAutoArt:true, pcAutoArt:true, hidDirect:false, achievementPopup:true, achievementCorner:'bottom-right',
  cloudAuto:true, autoFranchises:true, epicLibrary:false, gogLibrary:false,
  returnAfterGame:true, shutdownOnMenuExit:false,
  diskWarning: 10, quickLayout, quickInterval: 2, quickOpacity: 100, quickDim: true, doNotDisturb: false,
  keyboardTheme: 'Vidro escuro', mouseSpeed: 16, textScale: 100, contrast: false, reduceMotion: false, repeat: 'normal',
  fluidity: 'balanced', trailerAutoplay: true,
  dimAfter: 0, restAfter: 0, hideClock: false, hideHints: false, focusGlow: 'normal', glass: 'normal', pixelShift: false,
  sound: true, consoleSound: true, volume: 70, soundPack: 'default', music: true, musicVolume: 30, libraryBackground: 'default', libraryDim: 'soft', libraryVideoVolume: 50, libraryVideoMuted: false, libraryPhotoFit: 'cover', haptics: false, hapticStrength: 'normal',
  pcLayout: 'classic', retroLayout: 'classic', pcTheme: 'dark', retroTheme: 'dark', menuPlace: 'top', retroBox: 'medium', pcBox3d: false, syncStart: false,
  autoHdr: false, twoScreens: true, extraButtons: true,
  detailsURL: null,
};

export interface MusicTrack { id: string; ext: 'mp3' | 'wav' | 'ogg'; name: string }
export const validMusic = (m: unknown): m is MusicTrack => {
  const t = m as MusicTrack;
  return !!t && typeof t === 'object' && /^[0-9a-f]{8}$/.test(t.id) && ['mp3', 'wav', 'ogg'].includes(t.ext) &&
    typeof t.name === 'string' && t.name.length > 0 && t.name.length <= 120;
};

export const builtinPacks = { default: 'Padrão', arcade: 'Fliperama', soft: 'Suave' } as const;
export const packSounds = ['move', 'select', 'back', 'open', 'launch', 'capture', 'mode'] as const;
export type PackSound = (typeof packSounds)[number];
export interface SoundPack { id: string; name: string; sounds: PackSound[] }

const booleans = ['autoFranchises','libraryVideoMuted','pcAutoArt','autoHdr','twoScreens','extraButtons','pcBox3d','syncStart','autoUpdate','steamSilentStart','discordPresence','discordTab','pauseFreeze','launchOnTop','retroAutoArt','hidDirect','achievementPopup','cloudAuto','epicLibrary','gogLibrary','returnAfterGame','shutdownOnMenuExit','quickDim', 'doNotDisturb', 'contrast', 'reduceMotion', 'trailerAutoplay', 'hideClock', 'hideHints', 'pixelShift', 'sound', 'music', 'haptics'] as const;

/** Endereço da aba Detalhes: só https, sem credenciais, normalizado. */
export function detailsURL(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password || !url.hostname) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function packId(value: unknown): value is string {
  return typeof value === 'string' && (Object.hasOwn(builtinPacks, value) || /^user-[a-z0-9]{8}$/.test(value));
}

function validValue(key: string, value: unknown) {
  if (key === 'quickLayout') return validQuickLayout(value);
  if (isMeterKey(key)) return validMeter(key, value);
  if (key === 'consoleSound' || (booleans as readonly string[]).includes(key)) return typeof value === 'boolean';
  if (Object.hasOwn(options, key)) return (options[key as keyof typeof options] as readonly unknown[]).includes(value);
  if (key === 'soundPack') return packId(value);
  if (key === 'libraryBackground') return validBackground(value);
  if (key === 'detailsURL') return value === null || detailsURL(value) === value;
  return false;
}

export function validSettingsPatch(value: unknown): value is Partial<Settings> {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.entries(value).every(([key, v]) => Object.hasOwn(defaultSettings, key) && validValue(key, v));
}

/** Completa com os padrões e descarta campos inválidos (catálogos antigos ou editados à mão). */
export function normalizeSettings(value: unknown): Settings {
  const result = { ...defaultSettings };
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, v] of Object.entries(value)) {
      if (Object.hasOwn(defaultSettings, key) && validValue(key, v)) (result as Record<string, unknown>)[key] = v;
    }
  }
  const order=[...result.quickLayout.order,...quickOrder.filter(id=>id!=='meter'&&!result.quickLayout.order.includes(id))];
  // O medidor é novo: entra logo antes do Sistema, sem mudar a ordem que a pessoa escolheu.
  if(!order.includes('meter'))order.splice(order.indexOf('system'),0,'meter');
  result.quickLayout={...result.quickLayout,order};
  return result;
}

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/** Nome de pasta seguro para o Windows. */
export function folderName(name: string, appId: number) {
  const clean = [...name.normalize('NFC')].filter(c => c.charCodeAt(0) >= 32 && !'<>:"/\\|?*™®©'.includes(c)).join('')
    .replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '');
  return !clean || RESERVED.test(clean) ? `Jogo ${appId}` : clean;
}

export function captureFile(name: unknown): name is string {
  return typeof name === 'string' && name.length <= 120 && /^[\w\- ().]+\.(png|jpe?g)$/i.test(name) && !name.startsWith('.');
}

export function captureName(date: Date) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}_${p(date.getHours())}-${p(date.getMinutes())}-${p(date.getSeconds())}`;
}
