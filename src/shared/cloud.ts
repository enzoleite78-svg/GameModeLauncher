// Nuvem de saves (v1.7). A interface recebe textos prontos, ids e tokens; nenhum caminho volta para o main.
export type CloudStatus = 'synced' | 'upload' | 'download' | 'merge' | 'conflict' | 'strange' | 'empty' | 'no-save' | 'error' | 'offline' | 'gone' | 'unknown';
/** local-anyway = fica o deste PC mesmo sem vaga entre as versões para sempre; só depois do aviso. */
export type CloudPick = 'local' | 'cloud' | 'local-anyway';
/** steam-ok = a pessoa leu que a situação da Steam não é conhecida e quer trazer mesmo assim. mirror-on e mirror-off = muda quem cuida do save, só a pedido. */
export type CloudChoice = CloudPick | 'steam-ok' | 'mirror-on' | 'mirror-off';
export interface CloudSide { when: number; files: number; bytes: number; device: string }
export interface CloudResult { status: CloudStatus; detail: string; local?: CloudSide; cloud?: CloudSide; /** Sem vaga para guardar para sempre o save da nuvem, se ele perder a escolha. */ full?: boolean; /** Nada mudou: falta a pessoa confirmar sem a situação da Steam (`steam-ok`) e repetir. */ unsure?: boolean }
export interface CloudSlot {
  /** Chave desta pasta no launcher: o jogo ou uma pasta do emulador. */
  key: string;
  label: string;
  /** sync-app = o GameModeSync deste PC já cuida dela. */
  owner: 'launcher' | 'sync-app' | 'none';
  /** O GameModeSync cuidava dela, mas não está mais neste PC. */
  abandoned?: boolean;
  status: CloudStatus;
  detail: string;
  busy: boolean;
  /** Última vez que ficou igual à nuvem. */
  at: number;
  folder?: string;
  /** Nome do registro na nuvem. */
  name?: string;
  local?: CloudSide;
  cloud?: CloudSide;
  full?: boolean;
  /** Cuidado que vale para esta pasta, com a sincronização ligada. */
  warn?: string;
  /** Modo cópia: o Drive só guarda e nunca é trazido sozinho. */
  mirror?: boolean;
  /** Mudança de modo que a página do jogo pode oferecer. */
  offer?: 'mirror' | 'normal';
  /** Modo cópia com a nuvem da Steam desligada: ninguém traz o save sozinho. */
  steamOff?: boolean;
}
/** O que dá para afirmar sobre o GameModeSync. linked = o deste PC usa esta mesma nuvem; away = só em outro aparelho; other = o deste PC usa outra; unsure = está aqui, mas ainda não dá para saber. */
export interface CloudSyncApp { state: 'linked' | 'away' | 'other' | 'unsure' | 'missing'; /** Aparelhos com ele nesta nuvem. */ devices: string[] }
export interface CloudView {
  id: string;
  kind: 'steam' | 'slots' | 'unavailable';
  steam?: 'synced' | 'pending' | 'conflict' | 'off' | 'idle';
  slots: CloudSlot[];
  note?: string;
  account: CloudAccount;
  /** Sem isso, ainda não conferi. */
  sync?: CloudSyncApp;
}
export interface CloudAccount {
  state: 'no-key' | 'signed-out' | 'signing-in' | 'connected' | 'expired';
  name?: string; free?: number | null;
  /** O arquivo da chave foi escolhido por esta pessoa (dá para trocar). */
  ownKey: boolean;
}
export interface CloudOption { token: string; path: string; files: number; bytes: number; newest: number; from: 'emulator' | 'database' | 'picked'; problem?: string; /** É a pasta certa: a tela já marca. Sem isso, a pessoa escolhe. */ sure?: boolean; /** De onde veio um palpite. */ hint?: string; /** Quantos .zip e .7z há na pasta. Só quando houver. */ packs?: number }
/** `match`, só nos de mesmo nome: pelo código da Steam, só pelo nome, ou código diferente (é outro jogo). */
export interface CloudGame { id: string; name: string; same: boolean; when: number; bytes: number; files: number; device: string; match?: 'code' | 'name' | 'other' }
/** `name`: como se chamaria um registro novo. `many`: há mais de uma pasta e só a escolhida entra. */
export interface CloudConnect { name: string; options: CloudOption[]; games: CloudGame[]; note?: string; mirror: boolean; many: boolean; sync?: CloudSyncApp }
/** Trocar a pasta da nuvem. `fresh`: nome de uma pasta nova. `direct` falso: só dá para trocar abrindo o GameModeSync. */
export interface CloudSwap { name: string; fresh: string; games: CloudGame[]; direct: boolean }
/** Uma pasta de saves de um emulador, na tela que liga tudo de uma vez. */
export interface CloudPlace {
  token: string; key: string; emulator: string; label: string; path: string; files: number; bytes: number; newest: number;
  /** Pasta da nuvem que parece ser desta. */
  match: string | null;
  problem?: string;
  /** Quantos .zip e .7z há na pasta: podem ser jogos. Só quando houver. */
  packs?: number;
}
export interface CloudPlan {
  account: CloudAccount;
  /** Ainda fora da nuvem. */
  places: CloudPlace[];
  /** Pastas que já existem na nuvem e estão livres. */
  games: CloudGame[];
  /** Já ligadas: pelo launcher ou pelo GameModeSync deste PC. */
  done: { emulator: string; label: string; by: 'launcher' | 'sync-app'; key: string; /** Pasta (registro) na nuvem. */ name: string; folder: string }[];
  /** Pastas que o emulador deveria ter e o launcher não achou: a pessoa mostra onde estão. */
  missing: { id: string; slug: string; emulator: string; label: string }[];
  /** Emuladores sem pasta encontrada. */
  notes: { emulator: string; text: string }[];
}
/** Resultado do teste de integridade. */
export interface CloudTest { tone: 'ok' | 'wait' | 'alert'; title: string; lines: { tone: 'ok' | 'wait' | 'alert'; text: string }[] }
export interface CloudVersion { number: number; when: number; device: string; bytes: number; files: number; current: boolean; forever: boolean; reason: string }
export interface CloudEntry { key: string; name: string; status: CloudStatus; detail: string; busy: boolean; at: number; local?: CloudSide; cloud?: CloudSide; mirror?: boolean }
/** Uma pasta que o GameModeSync cuida, conferida pelo launcher sem mexer nela. */
export interface CloudFolder { id: string; name: string; status: CloudStatus; detail: string; at: number }
/** `online`: a comparação com a nuvem foi feita agora. */
export interface CloudFolders { app: 'none' | 'open' | 'closed' | 'gone'; online: boolean; folders: CloudFolder[] }
/** asked = ele está conferindo; opened = foi aberto agora; old = a versão dele ainda não aceita o pedido. */
export type CloudAsk = 'asked' | 'opened' | 'old'
/** `waiting`: a pasta está no GameModeSync, mas ainda não subiu deste PC. */
export type CloudBadge = 'steam' | 'synced' | 'alert' | 'off' | 'waiting';
/** Preferências, progresso, horas e conquistas do launcher na conta. */
export interface CloudAccountData { on: boolean; at: number; busy: boolean; error: string; folder: string }
export interface CloudOverview { account: CloudAccount; entries: CloudEntry[]; launcher: CloudAccountData; /** Pasta dos saves no Drive. */ folder: string; /** Aparelhos que seguram a mudança para a pasta nova. */ waiting: string[]; /** Pastas que o GameModeSync deste PC cuida. */ syncApp: number; /** Ele saiu deste PC e ninguém está enviando essas pastas. */ syncGone: boolean }
export interface CloudAdopted { linked: number; /** Precisam de uma escolha da pessoa. */ review: number; /** Ficaram para ligar à mão. */ left: string[] }
export interface CloudNotice { text: string; tone: 'info' | 'ok' | 'warn' }
