// Programas abertos que o Modo Jogo pode fechar e reabrir (v1.8). A lista só mostra o que é seguro: nada do Windows,
// de drivers, antivírus, anti-cheat, jogos, nem Steam, GameModeSync, GameModeOn ou o próprio launcher.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { askClose, fileInfo, insideGame, processFiles, topWindows } from './native/windows';

export interface Program { exe: string; name: string; window: boolean }

const PROTECTED = new Set(['explorer', 'winlogon', 'csrss', 'dwm', 'services', 'svchost', 'lsass', 'system', 'smss', 'wininit', 'idle', 'registry', 'taskmgr',
  'searchhost', 'startmenuexperiencehost', 'shellexperiencehost', 'sihost', 'ctfmon', 'audiodg', 'fontdrvhost', 'lockapp', 'textinputhost', 'runtimebroker',
  'securityhealthsystray', 'msmpeng', 'applicationframehost', 'systemsettings', 'widgets', 'widgetservice', 'phoneexperiencehost', 'searchapp', 'dllhost', 'electron']);
const HIDDEN = ['gamemode', 'steam', 'gameoverlayui', 'vgc', 'vgtray', 'easyanticheat', 'beservice', 'emusync', 'nvcontainer', 'nvidia', 'radeonsoftware', 'amdow', 'gameinput', 'winrtutil',
  'hidhide', 'usbip', 'wusbip', 'fvcontainer', 'nvdisplay', 'nvbackend', 'lghub', 'logioptions', 'razer', 'icue', 'steelseries', 'amdrsserv', 'rtkaud', 'igfx', 'vmmem', 'wsl',
  'python', 'powershell', 'pwsh', 'cmd', 'windowsterminal', 'openconsole', 'conhost', 'node', 'sunshine', 'moonlight'];
const COMPANIES = /\b(?:microsoft|logitech|razer|corsair|steelseries|nvidia|advanced micro devices|amd inc|intel|realtek|qualcomm|mediatek|broadcom|synaptics|elan|conexant|waves audio|nahimic|a-volute|dolby|dts|fortemedia|easy anti-cheat|easyanticheat|battleye|avast|avg technologies|kaspersky|bitdefender|mcafee|norton|eset|malwarebytes|avira|trend micro|sophos|panda security)\b/i;
const MICROSOFT_OK = new Set(['msedge', 'ms-teams', 'teams', 'onedrive', 'code']);
// Pedaços de outros programas: fechar o principal já fecha estes.
const HELPER = /helper|service|update|crash|report|broker|daemon|agent|tray$|host$|webview|hook|elevat|install|setup|\bcef\b|renderer/i;

const stem = (file: string) => path.basename(file).replace(/\.exe$/i, '').toLowerCase();
/** Aplicativos como o Discord mudam de pasta a cada atualização ("app-1.0.9"). */
export const sameProgram = (file: string) => file.toLowerCase().replace(/\\app-[\d.]+\\/, '\\app-*\\');

export function mayClose(file: string, company: string, games: string[]) {
  const name = stem(file), low = file.toLowerCase(), windows = (process.env.SystemRoot ?? 'C:\\Windows').toLowerCase() + '\\';
  if (PROTECTED.has(name) || HIDDEN.some(h => name.startsWith(h)) || name.includes('hook')) return false;
  if (low.startsWith(windows) || /\\(?:driverstore|drivers)\\/.test(low)) return false;
  if (games.some(dir => insideGame(dir, file) || low.startsWith(dir.toLowerCase().replace(/\\*$/, '\\')))) return false;
  if (MICROSOFT_OK.has(name)) return true;
  if (/\\windowsapps\\microsoft|\\program files(?: \(x86\))?\\(?:windows|microsoft)|\\microsoft\\/.test(low)) return false;
  return !COMPANIES.test(company);
}

export function openPrograms(games: string[]): Program[] {
  const running = processFiles(() => true), files = new Map(running.map(p => [p.pid, p.file]));
  const windowed = new Set(topWindows(new Set(files.keys())).filter(w => w.title && !w.owned).map(w => files.get(w.pid)!.toLowerCase()));
  const found = new Map<string, Program>();
  for (const { file } of running) {
    const key = sameProgram(file), window = windowed.has(file.toLowerCase());
    if (found.has(key) || file.toLowerCase() === process.execPath.toLowerCase() || !window && HELPER.test(stem(file))) continue;
    const info = fileInfo(file);
    if (!mayClose(file, info.company, games)) continue;
    found.set(key, { exe: file, window, name: info.name && info.name.length <= 60 ? info.name : path.basename(file).replace(/\.exe$/i, '') });
  }
  return [...found.values()].sort((a, b) => Number(b.window) - Number(a.window) || a.name.localeCompare(b.name, 'pt-BR')).slice(0, 60);
}

const pidsOf = (exe: string) => processFiles(f => sameProgram(f) === sameProgram(exe));
export const isOpen = (exe: string) => pidsOf(exe).length > 0;
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
/** Pede para fechar como no X da janela e só força depois de 4 segundos. */
export async function closeProgram(exe: string): Promise<boolean> {
  const list = pidsOf(exe);
  if (!list.length) return true;
  for (const w of topWindows(new Set(list.map(p => p.pid)))) askClose(w.hwnd);
  for (let i = 0; i < 16; i++) { await wait(250); if (!isOpen(exe)) return true; }
  // Confere de novo na hora: um PID pode ter passado para outro programa.
  for (const p of pidsOf(exe)) { try { process.kill(p.pid); } catch { /* Já saiu, ou o Windows não deixou. */ } }
  await wait(500);
  return !isOpen(exe);
}
export async function openProgram(exe: string): Promise<boolean> {
  let file = exe;
  if (!fs.existsSync(file)) {
    const m = /^(.*)\\app-[\d.]+\\([^\\]+)$/i.exec(exe);
    const newest = m && fs.existsSync(m[1]) ? fs.readdirSync(m[1]).filter(d => /^app-[\d.]+$/i.test(d) && fs.existsSync(path.join(m[1], d, m[2])))
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))[0] : undefined;
    if (!m || !newest) return false;
    file = path.join(m[1], newest, m[2]);
  }
  return new Promise(done => {
    try {
      const p = spawn(file, [], { cwd: path.dirname(file), shell: false, detached: true, stdio: 'ignore' });
      p.once('spawn', () => { p.unref(); done(true); });
      p.once('error', () => done(false));
    } catch { done(false); }
  });
}
