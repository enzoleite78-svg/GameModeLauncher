import fs from 'node:fs/promises';
import path from 'node:path';
import { noLinks, realEntry } from './realPath';
import { createHash } from 'node:crypto';
import { type BiosResult, type BiosSpec } from '../shared/bios';
import { validArgs, validShader, type Emulator } from '../shared/retro';
import { readLimited } from './retroArt';

export function contained(root: string, file: string) {
  const rel = path.relative(root, file);
  return !!rel && !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep);
}

const shaderRoot = (emu: Emulator) => path.join(path.dirname(emu.exe), 'shaders');

// A checagem se repete ao lançar: uma pasta pode ter sido movida desde a seleção.
export async function resolveShader(emu: Emulator, file: unknown) {
  if (emu.preset !== 'retroarch' || typeof file !== 'string' || !validShader(file) ||
      !validArgs(['--set-shader', file], 'retroarch', false)) return null;
  const root = shaderRoot(emu);
  if (!contained(root, file) || path.relative(root, file).split(path.sep).length > 4) return null;
  try {
    // noLinks aceita unidade de rede ou subst; a contenção compara os dois caminhos já resolvidos.
    if (!await noLinks(root) || !await noLinks(file)) return null;
    const actualRoot = await fs.realpath(root);
    const actualFile = await fs.realpath(file);
    return contained(actualRoot, actualFile) && (await fs.stat(actualFile)).isFile() ? actualFile : null;
  } catch { return null; }
}

export async function listShaders(emu: Emulator) {
  if (emu.preset !== 'retroarch') return [];
  const root = shaderRoot(emu);
  if (await noLinks(root).then(ok => !ok, () => true)) return [];
  const found: { token: string; label: string; file: string }[] = [];
  let examined = 0;
  // Limita a travessia inteira e ignora atalhos. Somente presets viram opções.
  async function walk(dir: string, depth: number): Promise<void> {
    const handle = await fs.opendir(dir).catch(() => null);
    if (!handle) return;
    for await (const entry of handle) {
      if (++examined > 12000 || found.length >= 3000) return;
      const file = path.join(dir, entry.name);
      const type = await realEntry(dir, entry);
      if (type.isDirectory() && depth < 3) await walk(file, depth + 1);
      if (type.isFile() && validShader(file) && validArgs(['--set-shader', file], 'retroarch', false)) {
        const label = path.relative(root, file);
        found.push({ token: createHash('sha256').update(file).digest('hex'), label, file });
      }
    }
  }
  await walk(root, 0);
  return found.sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
}

// Lê somente candidatos documentados dentro das pastas escolhidas. Um MD5 não reconhecido não impede lançar.
export async function checkBios(specs: readonly BiosSpec[], roots: readonly string[]): Promise<BiosResult[]> {
  const output: BiosResult[] = [];
  for (const spec of specs) {
    let state: BiosResult['state'] = 'missing';
    for (const root of roots) {
      const base = await fs.realpath(root).catch(() => null);
      if (!base) continue;
      const expected = path.join(base, spec.file);
      const dirs = spec.anyBin ? [...new Set([path.dirname(expected), base])] : [];
      const files = spec.anyBin ? [] : [...new Set([expected, path.join(base, path.basename(expected))])];
      for (const dir of dirs) {
        if (path.relative(dir, await fs.realpath(dir).catch(() => base))) continue;
        const handle = await fs.opendir(dir).catch(() => null);
        if (!handle) continue;
        let count = 0;
        for await (const item of handle) {
          if (++count > 400) break;
          if (/\.bin$/i.test(item.name) && (await realEntry(dir, item)).isFile()) files.push(path.join(dir, item.name));
        }
      }
      for (const file of files) {
        const real = await fs.realpath(file).catch(() => null);
        if (!real || !contained(base, real) || path.relative(file, real)) continue;
        if (!(await fs.lstat(real).catch(() => null))?.isFile()) continue;
        const bytes = await readLimited(real, 16 * 1024 ** 2).catch(() => null);
        if (bytes && spec.md5.includes(createHash('md5').update(bytes).digest('hex'))) { state = 'ok'; break; }
        state = 'different';
      }
      if (state === 'ok') break;
    }
    output.push({ file: spec.file, label: spec.label, required: spec.required, state });
  }
  return output;
}
