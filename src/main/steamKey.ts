import { safeStorage } from 'electron';
import { SCREEN_FIELDS, type ScreenCredentials } from '../shared/screenscraper';
import { validRaKey, validRaUser, type RaAccount } from '../shared/retroAchievements';
import type { CatalogStore } from './catalog';

async function requireProtection() {
  if (!await safeStorage.isAsyncEncryptionAvailable() ||
      (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')) {
    throw new Error('Proteção indisponível');
  }
}

/** Cifra e abre textos do próprio launcher (conta da nuvem). */
export const protect = async (text: string) => { await requireProtection(); return (await safeStorage.encryptStringAsync(text)).toString('base64'); };
export const unprotect = async (text: string) => { await requireProtection(); return (await safeStorage.decryptStringAsync(Buffer.from(text, 'base64'))).result; };

// A dupla de desenvolvedor é obrigatória. A conta pessoal é opcional, sempre em par.
function screenCredentials(raw: unknown): ScreenCredentials | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const result: ScreenCredentials = {};
  for (const key of SCREEN_FIELDS) {
    const value = Object.hasOwn(raw, key) ? (raw as ScreenCredentials)[key] : '';
    if (typeof value !== 'string' || value.length > 256 || /[\x00-\x1f\x7f]/.test(value)) return null;
    if (value.trim()) result[key] = value;
  }
  return result.devid && result.devpassword && Boolean(result.ssid) === Boolean(result.sspassword) ? result : null;
}

export async function readScreenCredentials(catalog: CatalogStore) {
  if (!catalog.encryptedScreenCredentials) return null;
  try {
    await requireProtection();
    const { result } = await safeStorage.decryptStringAsync(Buffer.from(catalog.encryptedScreenCredentials, 'base64'));
    const credentials = screenCredentials(JSON.parse(result));
    if (!credentials) throw new Error();
    return credentials;
  } catch { throw new Error('Não foi possível acessar as credenciais protegidas.'); }
}

export async function saveScreenCredentials(catalog: CatalogStore, raw: unknown) {
  try {
    if (raw === null) { await catalog.saveEncryptedScreenCredentials(null); return; }
    const credentials = screenCredentials(raw);
    if (!credentials) throw new Error();
    await requireProtection();
    await catalog.saveEncryptedScreenCredentials(await safeStorage.encryptStringAsync(JSON.stringify(credentials)));
  } catch { throw new Error('Informe os pares completos de credenciais. Se o erro persistir, verifique a proteção do sistema.'); }
}

// IDs mostram o final (para o usuário reconhecer a conta); senhas nunca mostram nenhum caractere.
export async function screenSuffixes(catalog: CatalogStore): Promise<ScreenCredentials> {
  const credentials = await readScreenCredentials(catalog);
  return Object.fromEntries(Object.entries(credentials ?? {}).map(([key, value]) =>
    [key, key.endsWith('password') ? '••••' : '••••' + value.slice(value.length - Math.min(4, value.length - 1))]));
}

export interface RaCredentials { username: string; key: string }

// Valida antes de cifrar e depois de ler. Toda falha vira texto fixo, sem ecoar credenciais.
function parseRa(raw: unknown): RaCredentials | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const { username, key } = raw as RaCredentials;
  return typeof username === 'string' && /^[a-z0-9_-]{1,64}$/i.test(username) &&
    typeof key === 'string' && /^[a-z0-9_-]{16,128}$/i.test(key) ? { username, key } : null;
}

export async function saveRaCredentials(catalog: CatalogStore, raw: unknown) {
  try {
    if (raw === null) { await catalog.saveEncryptedRaCredentials(null); return; }
    const credentials = parseRa(raw);
    // Ao abrir, a conta antiga continua valendo; ao salvar, só entra o que o site aceita.
    if (!credentials || !validRaKey(credentials.key) || !validRaUser(credentials.username)) throw new Error();
    await requireProtection();
    await catalog.saveEncryptedRaCredentials(await safeStorage.encryptStringAsync(JSON.stringify(credentials)));
  } catch { throw new Error('Não foi possível proteger ou salvar as credenciais do RetroAchievements.'); }
}

export async function readRaCredentials(catalog: CatalogStore) {
  const stored = catalog.encryptedRaCredentials;
  if (!stored) return null;
  try {
    await requireProtection();
    const { result } = await safeStorage.decryptStringAsync(Buffer.from(stored, 'base64'));
    const credentials = parseRa(JSON.parse(result));
    if (!credentials) throw new Error();
    return credentials;
  } catch { throw new Error('Não foi possível acessar as credenciais do RetroAchievements.'); }
}

/** O que a tela pode saber da conta: nunca a chave. */
export async function raAccount(catalog: CatalogStore): Promise<RaAccount | null> {
  const credentials = await readRaCredentials(catalog);
  if (!credentials) return null;
  const { username, key } = credentials, wrong = !validRaKey(key) ? 'key' : !validRaUser(username) ? 'user' : undefined;
  return { mask: '••••' + username.slice(Math.max(1, username.length - 4)), ...(wrong && { wrong }) };
}

type Provider = 'steam' | 'grid';
function validKey(key: unknown, provider: Provider): key is string {
  return typeof key === 'string' && (provider === 'steam' ? /^[a-f0-9]{32}$/i : /^[a-z0-9_-]{16,128}$/i).test(key);
}

// Não propagar erros da plataforma ou o argumento recebido pelo IPC.
export async function saveSteamKey(catalog: CatalogStore, key: unknown, provider: Provider = 'steam') {
  try {
    if (!validKey(key, provider)) throw new Error();
    await requireProtection();
    await catalog.saveEncryptedSteamKey(await safeStorage.encryptStringAsync(key), provider);
    return key.slice(-4);
  } catch {
    throw new Error('Não foi possível proteger ou salvar a chave.');
  }
}

export async function readSteamKey(catalog: CatalogStore, provider: Provider = 'steam') {
  const encrypted = provider === 'grid' ? catalog.encryptedGridKey : catalog.encryptedSteamKey;
  if (!encrypted) return null;
  try {
    await requireProtection();
    const { result } = await safeStorage.decryptStringAsync(Buffer.from(encrypted, 'base64'));
    if (!validKey(result, provider)) throw new Error();
    return result;
  } catch {
    throw new Error('Não foi possível acessar a chave protegida.');
  }
}

export async function steamKeySuffix(catalog: CatalogStore, provider: Provider = 'steam') {
  return (await readSteamKey(catalog, provider))?.slice(-4) ?? null;
}
