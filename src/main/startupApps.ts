// Programas que abrem com o Windows, só para leitura: o Modo Console pode continuar abrindo os que a pessoa marcar.
// O que não puder ser entendido com segurança não entra na lista.
import path from 'node:path';
import { modeToken } from './playMode';
import { executable } from './modApps';

export interface StartupEntry { place: string; name: string; command: string }
export interface StartupApp { id: string; name: string; file: string; args: string[] }

// Interpretadores e instaladores fazem o que o parâmetro mandar.
const RUNNERS = /^(?:cmd|powershell|pwsh|wscript|cscript|mshta|rundll32|regsvr32|msiexec|conhost|explorer|python\w*|node|java\w*|wsl|bash)\.exe$/i;

export function parseCommand(command: string, env: NodeJS.ProcessEnv): { file: string; args: string[] } | null {
  const vars = new Map(Object.entries(env).map(([k, v]) => [k.toLowerCase(), v ?? '']));
  const line = command.trim().replace(/%([^%]+)%/g, (all, name: string) => vars.get(name.toLowerCase()) ?? all);
  if (line.length > 2048 || /[%\x00-\x1f]/.test(line)) return null;
  const found = /^"([^"]+)"(?:\s+(.*))?$/.exec(line) ?? /^([^\s"]+)(?:\s+(.*))?$/.exec(line) ?? /^([^"]+?\.exe)(?:\s+(.*))?$/i.exec(line);
  // Caminho com espaço e sem aspas é ambíguo, a menos que só haja um ".exe".
  const plain = found && !line.startsWith('"') && /\s/.test(line) && !/\.exe$/i.test(found[1]) ? /^([^"]+?\.exe)(?:\s+(.*))?$/i.exec(line) : found;
  if (!plain || !/^[a-z]:\\[^"<>|*?]+\.exe$/i.test(plain[1])) return null;
  const rest = (plain[2] ?? '').trim();
  if (!line.startsWith('"') && /\s/.test(plain[1]) && /\.exe/i.test(rest)) return null;
  if (!rest) return { file: path.win32.normalize(plain[1]), args: [] };
  if (!/^(?:"[^"\\]*(?:\\[^"\\]+)*"|[^\s"]+)(?:\s+(?:"[^"\\]*(?:\\[^"\\]+)*"|[^\s"]+))*$/.test(rest)) return null;
  return { file: path.win32.normalize(plain[1]), args: [...rest.matchAll(/"([^"]*)"|[^\s"]+/g)].map(m => m[1] ?? m[0]) };
}

/** `own`: executáveis que nunca entram (o launcher). Nada do Windows entra. */
export async function startupApps(entries: StartupEntry[], own: string[], env = process.env, valid: (file: string) => Promise<boolean> = executable): Promise<StartupApp[]> {
  const windows = (env.SystemRoot ?? 'C:\\Windows').toLowerCase() + '\\', skip = new Set(own.map(f => f.toLowerCase())), found = new Map<string, StartupApp>();
  for (const e of entries) {
    const parsed = parseCommand(e.command, env), low = parsed?.file.toLowerCase();
    if (!parsed || !low || low.startsWith(windows) || skip.has(low) || RUNNERS.test(path.win32.basename(low)) || !await valid(parsed.file)) continue;
    const key = low + '\0' + parsed.args.join('\0');
    if (!found.has(key)) found.set(key, { id: modeToken(`${e.place}|${e.name}`), name: e.name.replace(/[\\/\x00-\x1f]/g, ' ').trim().slice(0, 60) || path.win32.basename(parsed.file, '.exe'), ...parsed });
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}
