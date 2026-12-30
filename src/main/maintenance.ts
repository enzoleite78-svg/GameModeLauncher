import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { release } from 'node:os';
import { validRestoreArea, type DiagnosticSummary, type RestoreArea } from '../shared/maintenance';
import type { Settings } from '../shared/settings';
import type { Catalog } from './catalog';
import { noLinks } from './realPath';
import { redact } from './diagnosticLog';

const settingsByArea: Record<RestoreArea, readonly (keyof Settings)[]> = {
  appearance: ['textScale', 'contrast', 'reduceMotion', 'fluidity', 'dimAfter', 'restAfter', 'hideClock', 'hideHints', 'focusGlow', 'glass', 'pixelShift'],
  controls: ['mouseSpeed', 'repeat', 'haptics', 'hapticStrength', 'keyboardTheme'],
  quick: ['quickLayout', 'quickInterval', 'quickOpacity', 'quickDim', 'doNotDisturb', 'meterLevel', 'meterItems', 'meterCorner', 'meterSize'],
  retro: [],
};

// A cópia guarda somente as preferências que vão ser trocadas, sem credenciais ou biblioteca.
export function resetArea(current: Catalog, area: RestoreArea) {
  const settings = { ...current.settings };
  const previous: Record<string, unknown> = { settings: {} };
  const old = previous.settings as Record<string, unknown>;
  for (const key of settingsByArea[area]) {
    if (Object.hasOwn(settings, key)) old[key] = settings[key];
    delete settings[key];
  }
  const next: Catalog = { ...current, settings };
  if (area === 'appearance') {
    previous.homeMotion = current.homeMotion;
    // O valor explícito evita que a migração do localStorage reaplique o ajuste antigo.
    next.homeMotion = true;
  } else if (area === 'controls') {
    previous.controllers = current.controllers;
    delete next.controllers;
    // Só as escolhas do launcher: os arquivos dos emuladores ficam como estão.
    previous.emulatorPads = current.emulatorPads;
    delete next.emulatorPads;
  } else if (area === 'retro' && current.retro) {
    const { profiles, versions, regionOrder, ...retro } = current.retro;
    const shaders: Record<string, string | null> = {};
    const systems = Object.fromEntries(Object.entries(retro.systems).map(([id, config]) => {
      const { shader, ...unchanged } = config;
      if (shader !== undefined) shaders[id] = shader;
      return [id, unchanged];
    }));
    previous.retro = { profiles, versions, regionOrder, shaders };
    next.retro = { ...retro, systems };
  }
  return { next, previous };
}

export async function saveResetBackup(userData: string, area: RestoreArea, previous: unknown) {
  let folder = userData;
  for (const part of ['restore-points', 'settings']) {
    if (!await noLinks(folder)) throw new Error('Pasta de restauração inválida.');
    folder = path.join(folder, part);
    await fs.mkdir(folder).catch(error => { if (error.code !== 'EEXIST') throw error; });
  }
  if (!await noLinks(folder) || !(await fs.lstat(folder)).isDirectory()) throw new Error('Pasta de restauração inválida.');
  const at = new Date().toISOString();
  const file = path.join(folder, `${at.replace(/[:.]/g, '-')}-${area}-${randomUUID()}.json`);
  const temporary = `${file}.tmp`;
  try {
    await fs.writeFile(temporary, JSON.stringify({ version: 1, at, area, previous }, null, 2), { flag: 'wx', flush: true });
    await fs.rename(temporary, file);
  } finally { await fs.rm(temporary, { force: true }); }
}

export class RestoreRequest {
  private pending?: { area: RestoreArea; token: string; until: number };
  constructor(private readonly now = Date.now) {}

  prepare(area: unknown) {
    if (!validRestoreArea(area)) throw new Error('Área inválida.');
    const token = randomUUID();
    this.pending = { area, token, until: this.now() + 120_000 };
    return token;
  }

  cancel() { this.pending = undefined; }

  use(token: unknown) {
    const pending = this.pending;
    if (!pending || typeof token !== 'string' || token !== pending.token) throw new Error('Confirmação inválida.');
    this.cancel();
    if (pending.until <= this.now()) throw new Error('Confirmação expirada.');
    return pending.area;
  }
}

// A GPU é reduzida ao nome/identificadores. Caminhos de drivers e a saída bruta do Chromium ficam de fora.
export function gpuLabel(info: unknown, homes: readonly string[]) {
  const devices = (info as { gpuDevice?: unknown } | null)?.gpuDevice;
  if (!Array.isArray(devices)) return 'Indisponível';
  const device = devices.find(item => item?.active === true) ?? devices[0];
  const name = [device?.deviceString, device?.vendorString].find(value => typeof value === 'string' && value.trim());
  const id = (value: unknown) => typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 0xffff ? value.toString(16).padStart(4, '0') : '';
  if (name) return redact(name.trim().slice(0, 160), homes).replace(/\n/g, ' ');
  const vendor = id(device?.vendorId), model = id(device?.deviceId);
  return vendor && model ? `${vendor}:${model}` : 'Indisponível';
}

export function windowsVersion() {
  if (process.platform !== 'win32') return 'Indisponível';
  const version = release();
  const build = Number(version.split('.')[2]);
  return version.startsWith('10.0.') && Number.isInteger(build) ? `${build >= 22000 ? '11' : '10'} (${version})` : version;
}

export function diagnosticText(summary: DiagnosticSummary, logs: string, homes: readonly string[]) {
  const lines = [
    'Diagnóstico do GameModeLauncher',
    `Versão: ${summary.version}`, `Electron: ${summary.electron}`, `Windows: ${summary.windows}`, `GPU: ${summary.gpu}`,
    `Jogos PC: ${summary.pc}`, `Jogos Retrô: ${summary.retro}`, `Modo seguro: ${summary.safe ? 'sim' : 'não'}`,
    ...Object.entries(summary.providers).map(([name, value]) => `${name}: ${value ? 'sim' : 'não'}`),
    '', 'Logs redigidos', logs,
  ];
  return lines.join('\n').split('\n').map(line => redact(line, homes)).join('\n') + '\n';
}
