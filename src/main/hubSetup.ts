import fs from 'node:fs/promises';
import path from 'node:path';
import { builtinPacks, validSettingsPatch, type Settings } from '../shared/settings';
import { noLinks } from './realPath';
import { hubTodoList, type HubTodo } from '../shared/hub';

// Escolhas feitas no GameModeHub, na instalação (v1.1) ou depois, em "Mudar as escolhas" (v1.8).
// O Hub instala o launcher e grava `hub-setup.json` na pasta de dados. O launcher lê
// o arquivo uma única vez, valida campo a campo e o renomeia, para nunca reaplicar.
// Chaves de API nunca vêm por aqui: cada app guarda as suas com o safeStorage.
export const HUB_FILE = 'hub-setup.json';
const LIMIT = 64 * 1024;

export interface HubChoices {
  settings: Partial<Settings>;
  /** Iniciar com o Windows (modo console). */
  startup?: boolean;
  /** Pasta inicial dos diálogos de ROMs. Nunca dispara leitura automática. */
  romFolder?: string;
  /** Pasta inicial do diálogo de importação. A revisão e a confirmação continuam obrigatórias. */
  importBackup?: string;
  /** Contas e passos que a pessoa quer fazer ao abrir. Só o nome: senha e chave nunca vêm por aqui. */
  todo?: HubTodo[];
}

const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const bool = (v: unknown) => typeof v === 'boolean' ? v : undefined;
// Caminho local absoluto do Windows (ou UNC), sem caracteres proibidos.
export function hubPath(v: unknown) {
  if (typeof v !== 'string' || v.length > 1024 || /[\x00-\x1f<>"|?*]/.test(v)) return undefined;
  if (!/^(?:[A-Za-z]:\\|\\\\[^\\]+\\[^\\]+)/.test(v) || v.slice(2).includes(':')) return undefined;
  return path.win32.normalize(v);
}

/** Cada campo inválido é ignorado sem invalidar os demais. */
export function parseHubSetup(raw: unknown): HubChoices | undefined {
  if (!plain(raw) || raw.version !== 1 || raw.app !== undefined && raw.app !== 'GameModeLauncher') return;
  const settings: Partial<Settings> = {};
  const put = <K extends keyof Settings>(key: K, value: unknown) => {
    if (value !== undefined && validSettingsPatch({ [key]: value })) settings[key] = value as Settings[K];
  };
  const consoleMode = plain(raw.console) ? raw.console : {};
  const integrations = plain(raw.integrations) ? raw.integrations : {};
  const look = plain(raw.look) ? raw.look : {};
  const updates = plain(raw.updates) ? raw.updates : {};
  put('returnAfterGame', bool(consoleMode.returnAfterGame));
  put('discordPresence', bool(integrations.discord));
  put('epicLibrary', bool(integrations.epic));
  put('gogLibrary', bool(integrations.gog));
  put('autoUpdate', bool(updates.auto));
  put('textScale', look.textScale);
  // v1.8: visual, música e o que acontece durante o jogo.
  const play = plain(raw.play) ? raw.play : {};
  put('discordTab', bool(integrations.discordTab));
  put('pcLayout', look.layout); put('retroLayout', look.layout);
  put('pcTheme', look.theme); put('retroTheme', look.theme);
  put('music', bool(look.music));
  put('autoHdr', bool(play.hdr));
  put('pauseFreeze', bool(play.freeze));
  put('achievementPopup', bool(play.achievements));
  // Só os pacotes de fábrica: um pacote do usuário ainda não existe no perfil novo.
  if (typeof look.soundPack === 'string' && Object.hasOwn(builtinPacks, look.soundPack)) put('soundPack', look.soundPack);
  const retro = plain(raw.retro) ? raw.retro : {};
  return {
    settings,
    startup: bool(consoleMode.startup),
    romFolder: hubPath(retro.romFolder),
    importBackup: hubPath(raw.importBackup),
    todo: hubTodoList(raw.accounts),
  };
}

/**
 * Lê e consome o arquivo, uma única vez. Quem já usa o launcher também recebe as escolhas (v1.8), porque foi ele
 * quem as mudou no Hub: só os campos presentes mudam, e jogos, contas e saves nunca passam por aqui.
 */
export async function consumeHubSetup(folder: string): Promise<HubChoices | undefined> {
  const file = path.join(folder, HUB_FILE);
  const stat = await fs.lstat(file).catch(() => undefined);
  if (!stat) return;
  if (!stat.isFile() || stat.size > LIMIT || !await noLinks(file).catch(() => false)) return;
  let choices: HubChoices | undefined;
  try { choices = parseHubSetup(JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''))); }
  catch { /* Quebrado: vai para ignored. */ }
  // Renomeia mesmo quando inválido, para um arquivo quebrado não ser relido a cada abertura.
  const target = path.join(folder, choices ? 'hub-setup.applied.json' : 'hub-setup.ignored.json');
  await fs.rm(target, { force: true }).catch(() => {});
  // Sem conseguir arquivar, não aplica: seria aplicado de novo a cada abertura.
  try { await fs.rename(file, target); } catch { return; }
  return choices;
}
