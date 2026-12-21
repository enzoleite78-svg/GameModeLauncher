import fs from 'node:fs/promises';
import path from 'node:path';
import { builtinPacks, validSettingsPatch, type Settings } from '../shared/settings';
import { noLinks } from './realPath';

// Escolhas feitas no GameModeHub antes da primeira abertura (v1.1).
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
  if (!plain(raw) || raw.version !== 1) return;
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
  // Só os pacotes de fábrica: um pacote do usuário ainda não existe no perfil novo.
  if (typeof look.soundPack === 'string' && Object.hasOwn(builtinPacks, look.soundPack)) put('soundPack', look.soundPack);
  const retro = plain(raw.retro) ? raw.retro : {};
  return {
    settings,
    startup: bool(consoleMode.startup),
    romFolder: hubPath(retro.romFolder),
    importBackup: hubPath(raw.importBackup),
  };
}

/**
 * Lê e consome o arquivo. Com o onboarding já concluído, o perfil existente prevalece:
 * o arquivo é só arquivado, sem aplicar nada.
 */
export async function consumeHubSetup(folder: string, fresh: boolean): Promise<HubChoices | undefined> {
  const file = path.join(folder, HUB_FILE);
  const stat = await fs.lstat(file).catch(() => undefined);
  if (!stat) return;
  if (!stat.isFile() || stat.size > LIMIT || !await noLinks(file).catch(() => false)) return;
  let choices: HubChoices | undefined;
  if (fresh) {
    try { choices = parseHubSetup(JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''))); }
    catch { choices = undefined; }
  }
  // Renomeia mesmo quando inválido, para um arquivo quebrado não ser relido a cada abertura.
  const target = path.join(folder, fresh ? 'hub-setup.applied.json' : 'hub-setup.ignored.json');
  await fs.rm(target, { force: true }).catch(() => {});
  await fs.rename(file, target).catch(() => {});
  return choices;
}
