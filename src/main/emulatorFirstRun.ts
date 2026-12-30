// O mínimo para um emulador recém-baixado guardar tudo na própria pasta e abrir o jogo direto, sem o assistente da primeira
// vez, que pede mouse. Só entra em pacote que o launcher acabou de baixar, antes de a pasta aparecer no lugar: configuração da
// pessoa nunca é tocada. Conferido no código-fonte oficial das versões de 29/12/2026.
import { presetById } from '../shared/retro';

const ini = (sections: Record<string, Record<string, string>>) => Object.entries(sections).map(([name, keys]) => `[${name}]\n` + Object.entries(keys).map(([k, v]) => `${k} = ${v}\n`).join('')).join('\n');
/** Teclado de fábrica do PCSX2 e do DuckStation. Quem cuida do controle é emulatorPads.ts, que reconhece estas linhas. */
const keyboard = (arrow: string, enter: string) => Object.fromEntries(Object.entries({ Up: 'Up' + arrow, Right: 'Right' + arrow, Down: 'Down' + arrow, Left: 'Left' + arrow, Triangle: 'I', Circle: 'L', Cross: 'K', Square: 'J', Select: 'Backspace', Start: enter,
  L1: 'Q', L2: '1', L3: '2', R1: 'E', R2: '3', R3: '4', LUp: 'W', LDown: 'S', LLeft: 'A', LRight: 'D', RUp: 'T', RDown: 'G', RLeft: 'F', RRight: 'H' }).map(([k, v]) => [k, 'Keyboard/' + v]));
const keys = (list: Record<string, string>) => Object.fromEntries(Object.entries(list).map(([k, v]) => [k, v.split('+').map(x => 'Keyboard/' + x).join(' & ')]));

/** Caminho dentro da pasta do emulador → conteúdo. null = pasta vazia. */
const FILES: Record<string, Record<string, string | null>> = {
  // Sem a segunda parte ele pergunta, no meio do jogo, se pode mandar estatísticas de uso.
  dolphin: { 'portable.txt': '', 'User/Config/Dolphin.ini': ini({ Core: { SIDevice0: '6' }, Analytics: { Enabled: 'False', PermissionAsked: 'True' } }) },
  cemu: { 'portable/settings.xml': '<?xml version="1.0" encoding="UTF-8"?>\n<content>\n    <mlc_path></mlc_path>\n</content>\n' },
  azahar: { 'user/config/qt-config.ini': '[Controls]\ncontroller_hotkey_maptype\\default=true\nprofile\\default=true\nprofile=0\nprofiles\\1\\name\\default=false\nprofiles\\1\\name=Default\nprofiles\\size=1\n' },
  melonds: { portable: null },
  mgba: { 'portable.ini': '' },
  // 1 = primeira vez: ele mesmo completa os controles de fábrica, que já incluem o do Xbox.
  mesen: { 'settings.json': '{"ConfigUpgrade":1}\n' },
  duckstation: { 'portable.txt': '', 'settings.ini': ini({ Main: { SettingsVersion: '3', SetupWizardIncomplete: 'false' }, Pad1: { Type: 'AnalogController', ...keyboard('Arrow', 'Enter') },
    Hotkeys: keys({ FastForward: 'Tab', TogglePause: 'Space', Screenshot: 'F10', ToggleFullscreen: 'F11', OpenPauseMenu: 'Escape', LoadSelectedSaveState: 'F1', SaveSelectedSaveState: 'F2', SelectPreviousSaveStateSlot: 'F3', SelectNextSaveStateSlot: 'F4' }) }) },
  pcsx2: { 'portable.txt': '', 'inis/PCSX2.ini': ini({ UI: { SettingsVersion: '1', SetupWizardIncomplete: 'false' }, Pad1: { Type: 'DualShock2', ...keyboard('', 'Return') },
    Hotkeys: keys({ ToggleFullscreen: 'Alt+Return', Screenshot: 'F8', LoadStateFromSlot: 'F3', SaveStateToSlot: 'F1', NextSaveStateSlot: 'F2', PreviousSaveStateSlot: 'Shift+F2', OpenPauseMenu: 'Escape', ToggleFrameLimit: 'F4', TogglePause: 'Space', ToggleTurbo: 'Tab', HoldTurbo: 'Period' }) }) },
  vita3k: { portable: null },
  xemu: { 'xemu.toml': '[general]\nshow_welcome = false\n' },
  xenia: { 'portable.txt': '' },
};
export const firstRun = (preset: string): [string, string | null][] => Object.entries(FILES[preset] ?? {});

/** Feitos com o Visual C++ da Microsoft, que não vem no pacote. */
const RUNTIME_USERS = new Set(['azahar', 'dolphin', 'duckstation', 'pcsx2', 'vita3k', 'xenia']);
export const RUNTIME_FILES = ['vcruntime140.dll', 'vcruntime140_1.dll', 'msvcp140.dll', 'msvcp140_atomic_wait.dll'];
export const needsRuntime = (preset: string) => RUNTIME_USERS.has(preset);
export const runtimeNote = (preset: string) => `O ${presetById(preset)!.name} pede o Visual C++ da Microsoft, que não está neste PC. Instale pela página oficial da Microsoft.`;
