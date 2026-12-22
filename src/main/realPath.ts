import fs from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import path from 'node:path';

// Confirma que nenhum trecho do caminho é atalho (symlink ou junction).
// Comparar só com fs.realpath falha em unidades de rede mapeadas e em unidades `subst`:
// o Windows devolve o caminho UNC ou a pasta original, e o arquivo legítimo seria recusado.
// Quando o realpath difere, cada trecho é conferido com lstat. Só um atalho de verdade recusa.
// Um caminho inexistente rejeita a promessa, como o fs.realpath fazia nos pontos de chamada.
export async function noLinks(target: string): Promise<boolean> {
  const full = path.resolve(target);
  if (!path.relative(full, await fs.realpath(full))) return true;
  const { root } = path.parse(full);
  let current = root;
  for (const part of path.relative(root, full).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    if ((await fs.lstat(current)).isSymbolicLink()) return false;
  }
  return true;
}

/**
 * Tipo verdadeiro de um item listado. O OneDrive marca arquivos comuns com um ponto de nova análise, e a listagem
 * do Node os chama de atalho; o lstat distingue. Atalhos de verdade continuam sendo atalhos.
 */
export async function realEntry(dir: string, entry: Dirent): Promise<Pick<Dirent, 'isFile' | 'isDirectory' | 'isSymbolicLink'>> {
  return entry.isSymbolicLink() ? await fs.lstat(path.join(dir, entry.name)).catch(() => entry) : entry;
}
