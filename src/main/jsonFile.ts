// Arquivo pequeno de estado: grava de uma vez só (temporário + troca) e um arquivo estragado vale como vazio.
import fs from 'node:fs';
import path from 'node:path';

export function readJson<T>(file: string): T | null {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) as T; } catch { return null; }
}
/** Síncrono de propósito: o registro precisa estar no disco antes da mudança que ele descreve. */
export function writeJson(file: string, value: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + '.tmp', fd = fs.openSync(temp, 'w');
  try { fs.writeSync(fd, JSON.stringify(value)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(temp, file);
}
export const dropFile = (file: string) => fs.rmSync(file, { force: true });
