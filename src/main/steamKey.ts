import { safeStorage } from 'electron';
import type { CatalogStore } from './catalog';

async function requireProtection() {
  if (!await safeStorage.isAsyncEncryptionAvailable() ||
      (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')) {
    throw new Error('Proteção indisponível');
  }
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
