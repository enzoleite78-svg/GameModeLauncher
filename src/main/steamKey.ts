import { safeStorage } from 'electron';
import type { CatalogStore } from './catalog';

async function requireProtection() {
  if (!await safeStorage.isAsyncEncryptionAvailable() ||
      (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')) {
    throw new Error('Proteção indisponível');
  }
}

// Não propagar erros da plataforma ou o argumento recebido pelo IPC.
export async function saveSteamKey(catalog: CatalogStore, key: unknown) {
  try {
    if (typeof key !== 'string' || !/^[a-f0-9]{32}$/i.test(key)) throw new Error();
    await requireProtection();
    await catalog.saveEncryptedSteamKey(await safeStorage.encryptStringAsync(key));
    return key.slice(-4);
  } catch {
    throw new Error('Não foi possível proteger ou salvar a chave da Steam.');
  }
}

export async function readSteamKey(catalog: CatalogStore) {
  const encrypted = catalog.encryptedSteamKey;
  if (!encrypted) return null;
  try {
    await requireProtection();
    const { result } = await safeStorage.decryptStringAsync(Buffer.from(encrypted, 'base64'));
    if (!/^[a-f0-9]{32}$/i.test(result)) throw new Error();
    return result;
  } catch {
    throw new Error('Não foi possível acessar a chave protegida.');
  }
}

export async function steamKeySuffix(catalog: CatalogStore) {
  return (await readSteamKey(catalog))?.slice(-4) ?? null;
}
