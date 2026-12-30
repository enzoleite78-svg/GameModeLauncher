// Pastas de saves dos emuladores em um lugar só (v1.9). A interface recebe nomes curtos, ids e tokens; nunca um caminho.
import type { CloudAccount, CloudPlan } from './cloud';

/**
 * ok = achada; new = o emulador já diz onde vai ser, mas ela só nasce no primeiro save; beside = os saves ficam ao lado dos jogos;
 * moved = o console ainda aponta para uma pasta que não existe mais; missing = não achei: a pessoa mostra.
 */
export type FolderSituation = 'ok' | 'new' | 'beside' | 'moved' | 'missing';
/**
 * on = o launcher envia; sync-app = o GameModeSync cuida (só aviso); sync-gone = ele cuidava e saiu deste PC; off = fora da nuvem;
 * old = ligada a uma pasta que o emulador não usa mais: a nuvem parou nela até a pessoa ligar de novo; none = não se aplica (sem pasta).
 */
export type FolderCloud = 'on' | 'sync-app' | 'sync-gone' | 'off' | 'old' | 'none';
export interface EmulatorFolder {
  slug: string;
  /** "Memory cards", "Save states"… */
  label: string;
  state: FolderSituation;
  cloud: FolderCloud;
  /** Nome curto: "PCSX2 › memcards". */
  name?: string;
  /** Quantos saves há nela. `more`: parou de contar. */
  saves: number; more?: boolean;
  /** Última mudança (ms). 0 = sem saves. */
  newest: number;
  /** Chave da ligação na nuvem, para `cloudDisconnect` e `cloudSwap`. */
  key: string;
  /** Texto pronto do que falta. Vazio = nada. */
  need: string;
  /** Mostrar o botão "Escolher pasta". */
  choose: boolean;
}
export interface EmulatorFolders {
  id: string; name: string;
  /** ok = nada a fazer; todo = dá para arrumar ou ligar; wait = só falta salvar uma vez; alert = precisa da pessoa; forgotten = ela mandou esquecer. */
  state: 'ok' | 'todo' | 'wait' | 'alert' | 'forgotten';
  folders: EmulatorFolder[];
  /** Aviso do emulador inteiro (programa que sumiu, saves dentro do HD virtual…). */
  note?: string;
}
export interface EmulatorFoldersView {
  account: CloudAccount | null;
  emulators: EmulatorFolders[];
  /** "Arrumar tudo" tem o que fazer. */
  todo: boolean;
}
export interface EmulatorFoldersFix {
  view: EmulatorFoldersView;
  /** Consoles que ganharam uma pasta, e os que apontavam para uma que não existe mais. */
  filled: string[]; moved: string[];
  /** Lista única do que falta ligar, com a conta ligada. Cada item vai para `cloudConnect(token, match ou null)`. */
  plan: CloudPlan | null;
  /** As pastas foram arrumadas, mas não deu para ler a nuvem. */
  cloudError?: string;
}
export interface FolderOption { token: string; name: string; saves: number; newest: number }
export type FolderPick =
  /** Pronto. `adjusted`: a pessoa apontou para perto e o launcher achou a certa. */
  | { status: 'done'; label: string; name: string; saves: number; adjusted: boolean; view: EmulatorFoldersView;
    /** Consoles que ficaram com a pasta que já tinham, e o aviso pronto para mostrar. */ kept?: string[]; note?: string }
  /** Há mais de uma possível: ela escolhe com `emulatorFolderUse(token)`. */
  | { status: 'pick'; options: FolderOption[] }
  /** `suggestion`: a pasta certa. `anyway`: não reconheci, mas ela pode insistir. */
  | { status: 'wrong'; why: string; suggestion?: FolderOption; anyway?: FolderOption };

// ---------- API para a tela (window.api) ----------
//  emulatorFolders()                    → EmulatorFoldersView. Rápida e só lê: não abre a internet. Repita em `onRetroChanged` e `onCloudChanged`.
//  emulatorFoldersFix()                 → EmulatorFoldersFix. O botão "Arrumar tudo". Nada é movido nem ligado: a nuvem sai como proposta em `plan`.
//  emulatorFolderChoose(emulador, slug) → FolderPick | null. Abre o seletor do Windows. null = a pessoa fechou.
//  emulatorFolderUse(token)             → FolderPick. Aceita uma `option`, `suggestion` ou `anyway` (valem 10 minutos).
//  Ligar: para cada item de `plan.places` sem `problem`, `cloudConnect(token, match ?? null)`. Resposta `conflict` abre a escolha de sempre.
//  Pasta com `cloud: 'old'`: a nuvem está parada nela e nada é trocado sozinho. Com o sim da pessoa, `cloudDisconnect(key)` e "Arrumar tudo" de novo; ela volta na lista com `match`. A cópia da nuvem não se perde.
//  Teste de tela: com EMULATOR_FOLDERS_DEMO=1 num perfil de teste (ou na captura), estas chamadas devolvem os dados abaixo.

const folder = (slug: string, label: string, state: FolderSituation, cloud: FolderCloud, more: Partial<EmulatorFolder> = {}): EmulatorFolder =>
  ({ slug, label, state, cloud, saves: 0, newest: 0, key: 'emu:demo:' + slug, need: '', choose: state === 'missing', ...more });
const WHEN = Date.UTC(2026, 11, 20, 21, 30);
/** Proposta de mentira do "Arrumar tudo": uma pasta comum e uma com arquivos compactados. */
export const DEMO_FOLDERS_PLAN: CloudPlan = { account: { state: 'connected', name: 'conta de teste', ownKey: false }, games: [], done: [], missing: [], notes: [], places: [
  { token: 'demo-1', key: 'emu:emu-demo0002:gamecube', emulator: 'Dolphin', label: 'Saves do GameCube', path: 'Dolphin Emulator › GC', files: 5, bytes: 320_000, newest: WHEN, match: null },
  { token: 'demo-2', key: 'emu:emu-demo0005:saves', emulator: 'Emulador antigo', label: 'Saves', path: 'Emulador antigo › saves', files: 40, bytes: 90_000_000, newest: WHEN, match: null, packs: 12 },
] };
/** Dados de mentira: um de cada situação. */
export const DEMO_EMULATOR_FOLDERS: EmulatorFoldersView = { account: { state: 'connected', name: 'conta de teste', ownKey: false }, todo: true, emulators: [
  { id: 'emu-demo0001', name: 'PCSX2', state: 'ok', folders: [folder('saves', 'Memory cards', 'ok', 'on', { name: 'PCSX2 › memcards', saves: 2, newest: WHEN }), folder('states', 'Save states', 'ok', 'sync-app', { name: 'PCSX2 › sstates', saves: 14, newest: WHEN, need: 'O GameModeSync já cuida desta pasta.' })] },
  { id: 'emu-demo0002', name: 'Dolphin', state: 'todo', folders: [folder('gamecube', 'Saves do GameCube', 'ok', 'off', { name: 'Dolphin Emulator › GC', saves: 5, newest: WHEN, need: 'Ainda fora da nuvem.' }), folder('wii', 'Saves do Wii', 'moved', 'old', { name: 'Dolphin Emulator › Wii', saves: 3, newest: WHEN, need: 'A nuvem parou: ela ainda olha a pasta antiga. Ligue de novo com a certa.' })] },
  { id: 'emu-demo0003', name: 'Azahar', state: 'wait', folders: [folder('saves', 'Saves do 3DS', 'ok', 'on', { name: 'Azahar › sdmc', saves: 7, newest: WHEN }), folder('states', 'Save states', 'new', 'none', { need: 'Aparece sozinha quando você usar pela primeira vez.' })] },
  { id: 'emu-demo0004', name: 'melonDS', state: 'alert', folders: [folder('saves', 'Saves', 'beside', 'none', { need: 'Os saves ficam ao lado dos jogos. Use "Guardar saves na minha pasta" para a nuvem poder cuidar deles.' })] },
  { id: 'emu-demo0005', name: 'Emulador antigo', state: 'alert', folders: [folder('saves', 'Saves', 'missing', 'none', { need: 'Não achei a pasta. Mostre onde ela fica.' })] },
  { id: 'emu-demo0006', name: 'xemu', state: 'ok', folders: [], note: 'O xemu guarda os saves dentro do HD virtual, que é grande demais para a nuvem.' },
  { id: 'emu-demo0007', name: 'Snes9x', state: 'forgotten', folders: [], note: 'Você mandou esquecer as pastas deste emulador.' },
] };
