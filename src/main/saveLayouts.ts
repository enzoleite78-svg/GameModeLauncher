// Onde cada emulador guarda os saves e qual opção DELE muda a pasta (v1.5). Conferido no código-fonte oficial
// de cada um. Só leitura: quem copia e grava é saveHome.ts.
import fs from 'node:fs/promises';
import { isUtf8 } from 'node:buffer';
import path from 'node:path';
import type { Emulator } from '../shared/retro';

export type ConfigFormat = 'ini' | 'yaml' | 'xml' | 'line';
export interface Entry { section: string | null; key: string; /** Texto como fica no arquivo; null = sem a linha. */ raw: string | null }
export interface Place {
  label: string;
  kind: 'saves' | 'states' | 'all';
  /** Pasta de hoje. null = ao lado das ROMs. */
  from: string | null;
  /** Subpasta dentro da pasta do emulador. */
  sub: string;
  /** Só estes nomes, no primeiro nível (expressão regular). */
  only?: string;
}
/** Pasta que o emulador não deixa mudar: entra na pasta única como atalho. */
export interface Link { name: string; target: string }
export interface Layout {
  links?: Link[];
  folder: string;
  config: string;
  format: ConfigFormat;
  /** O arquivo de configuração pode não existir ainda. */
  create: boolean;
  places: Place[];
  /** Linhas a gravar, dada a pasta do emulador dentro da pasta única. */
  entries: (base: string) => Entry[];
  /** Pasta para "Abrir pasta", relativa à do emulador. */
  open?: string;
  notes: string[];
}
export interface Machine {
  documents: string; roaming: string; local: string;
  registry: (key: string, value: string) => Promise<string | null>;
  env?: (name: string) => string | undefined;
}

const slash = (p: string) => p.replace(/\\/g, '/');
const exists = (p: string) => fs.stat(p).then(() => true, () => false);
const isDir = (p: string) => fs.stat(p).then(s => s.isDirectory(), () => false);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ONCE = 'Abra o emulador uma vez e feche, para ele criar a configuração.';

// ---------- Leitura e edição linha a linha: o resto do arquivo fica byte a byte igual ----------

export interface TextFile { text: string; encoding: 'utf8' | 'latin1'; bom: boolean }
export function decodeConfig(bytes: Buffer): TextFile {
  if (bytes.includes(0)) throw new Error('A configuração do emulador não parece um arquivo de texto.');
  const encoding = isUtf8(bytes) ? 'utf8' : 'latin1';
  const text = bytes.toString(encoding), bom = text.startsWith('\uFEFF');
  return { text: bom ? text.slice(1) : text, encoding, bom };
}
export function encodeConfig(file: TextFile) {
  if (file.encoding === 'latin1' && /[^\x00-\xff]/.test(file.text)) throw new Error('A configuração usa uma codificação antiga. Escolha uma pasta sem acentos.');
  return Buffer.from((file.bom ? '\uFEFF' : '') + file.text, file.encoding);
}

const rowsOf = (text: string) => [...text.matchAll(/([^\r\n]*)(\r?\n|$)/g)].map(m => ({ content: m[1], end: m[2] }))
  .filter((r, i, all) => r.content || r.end || i < all.length - 1);
const rowPattern = (format: ConfigFormat, key: string) => format === 'yaml'
  ? new RegExp(`^(["']?${escapeRe(key)}["']?\\s*:\\s*)(.*?)(\\s*)$`)
  : new RegExp(`^(\\s*${escapeRe(key)}\\s*=\\s*)(.*?)(\\s*)$`);
const xmlPattern = (key: string) => new RegExp(`<${key}\\s*/>|<${key}>([^<]*)</${key}>`);

/** Texto atual de uma chave, como está no arquivo. */
export function readEntry(text: string, format: ConfigFormat, section: string | null, key: string): string | null {
  if (format === 'line') return text.split(/\r?\n/)[0] ?? '';
  if (format === 'xml') { const m = xmlPattern(key).exec(text); return m ? m[1] ?? '' : null; }
  const re = rowPattern(format, key);
  let current: string | null = null, found: string | null = null;
  for (const { content } of rowsOf(text)) {
    const head = format === 'ini' && /^\s*\[(.+)\]\s*$/.exec(content);
    if (head) { current = head[1]; continue; }
    if (current !== section) continue;
    const m = re.exec(content);
    if (m) found = m[2];
  }
  return found;
}

/** Troca, acrescenta ou retira só as chaves pedidas. */
export function writeEntries(text: string, format: ConfigFormat, entries: Entry[]): string {
  if (format === 'line') return entries[0].raw ?? '';
  if (format === 'xml') {
    for (const { key, raw } of entries) {
      if (!xmlPattern(key).test(text)) throw new Error(ONCE);
      text = text.replace(xmlPattern(key), () => `<${key}>${raw ?? ''}</${key}>`);
    }
    return text;
  }
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const rows = rowsOf(text);
  const spaced = format === 'yaml' ? ': ' : rows.some(r => /^\s*[^#;[=\s][^=]*\S\s+=/.test(r.content)) || !rows.length ? ' = ' : '=';
  for (const { section, key, raw } of entries) {
    const re = rowPattern(format, key);
    let current: string | null = null, last = section === null ? rows.length - 1 : -1, found = false;
    for (let i = 0; i < rows.length; i++) {
      const head = format === 'ini' && /^\s*\[(.+)\]\s*$/.exec(rows[i].content);
      if (head) { current = head[1]; if (current === section) last = i; continue; }
      if (current !== section) continue;
      if (rows[i].content.trim()) last = i;
      const m = re.exec(rows[i].content);
      if (!m) continue;
      found = true;
      if (raw === null) { rows.splice(i--, 1); last = Math.min(last, i); }
      else rows[i].content = m[1] + raw + m[3];
    }
    if (found || raw === null) continue;
    if (last < 0 && section !== null) {
      if (rows.length && !rows[rows.length - 1].end) rows[rows.length - 1].end = eol;
      rows.push({ content: `[${section}]`, end: eol });
      last = rows.length - 1;
    }
    if (last >= 0 && !rows[last].end) rows[last].end = eol;
    rows.splice(last + 1, 0, { content: (format === 'yaml' ? `"${key}"` : key) + spaced + raw, end: eol });
  }
  return rows.map(r => r.content + r.end).join('');
}

// ---------- Valores no formato de cada um ----------

const xmlEscape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const xmlUnescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
/** QSettings (3DS): acento vira \xNN, e um dígito hexadecimal logo depois também precisa virar. */
export function qtEscape(value: string) {
  let out = '', afterHex = false;
  for (const unit of slash(value).split('')) {
    const code = unit.charCodeAt(0);
    if (code > 126 || afterHex && /[0-9a-f]/i.test(unit)) { out += '\\x' + code.toString(16); afterHex = true; }
    else { out += unit; afterHex = false; }
  }
  return /[;,="]|^\s|\s$/.test(value) ? `"${out}"` : out;
}
export const qtUnescape = (raw: string) => raw.replace(/^"(.*)"$/, '$1')
  .replace(/\\(?:x([0-9a-f]{1,4})|(.))/gi, (_, hex, char) => hex ? String.fromCharCode(parseInt(hex, 16)) : char);
export const unquote = (raw: string) => raw.trim().replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');

/** O emulador pode regravar o mesmo caminho de outro jeito (barras, aspas, relativo). */
export function sameValue(config: string, a: string | null, b: string | null) {
  if (a === b) return true;
  if (a === null || b === null) return false;
  const at = (raw: string) => path.resolve(path.dirname(config), unquote(raw.includes('\\x') ? qtUnescape(raw) : xmlUnescape(raw)));
  return !path.relative(at(a), at(b));
}

async function readText(file: string) {
  try { return decodeConfig(await fs.readFile(file)).text; }
  catch (err) { if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null; throw err; }
}
async function required(file: string) {
  const text = await readText(file);
  if (text === null) throw new Error(ONCE);
  return text;
}

/** Pasta de dados do RPCS3: portable/, RPCS3_CONFIG_DIR ou a do .exe. */
export async function rpcs3Root(exe: string, env: (name: string) => string | undefined = name => process.env[name]) {
  const portable = path.join(path.dirname(exe), 'portable');
  if (await isDir(portable)) return portable;
  const custom = env('RPCS3_CONFIG_DIR');
  // O RPCS3 corta depois da última barra.
  return custom ? path.dirname(custom + (/[\\/]$/.test(custom) ? 'x' : '')) : path.dirname(exe);
}

type Finder = (emu: Emulator, pc: Machine) => Promise<Layout>;

/** PCSX2 e DuckStation: as duas pastas têm opção própria. */
async function twoFolders(folder: string, root: string, config: string, saves: [string, string, string], states: [string, string, string]): Promise<Layout> {
  const text = await required(config);
  const at = ([section, key, fallback]: [string, string, string]) =>
    path.resolve(root, unquote(readEntry(text, 'ini', section, key) || fallback));
  return { folder, config, format: 'ini', create: false, notes: [],
    places: [{ label: 'Memory cards', kind: 'saves', from: at(saves), sub: 'Memory Cards' }, { label: 'Save states', kind: 'states', from: at(states), sub: 'Save States' }],
    entries: base => [{ section: saves[0], key: saves[1], raw: path.join(base, 'Memory Cards') }, { section: states[0], key: states[1], raw: path.join(base, 'Save States') }] };
}

export async function pcsx2Root(exe: string, documents: string) {
  const app = path.dirname(exe);
  if (await exists(path.join(app, 'portable.txt'))) return path.resolve(app, (await readText(path.join(app, 'portable.txt')) ?? '').trim());
  return await exists(path.join(app, 'portable.ini')) ? app : path.join(documents, 'PCSX2');
}
const pcsx2: Finder = async (emu, pc) => {
  const root = await pcsx2Root(emu.exe, pc.documents);
  return twoFolders('PCSX2', root, path.join(root, 'inis', 'PCSX2.ini'), ['Folders', 'MemoryCards', 'memcards'], ['Folders', 'Savestates', 'sstates']);
};

export async function duckstationRoot(exe: string, pc: Machine) {
  const app = path.dirname(exe), documents = path.join(pc.documents, 'DuckStation');
  return await exists(path.join(app, 'portable.txt')) || await exists(path.join(app, 'settings.ini')) ? app
    : await isDir(documents) ? documents : path.join(pc.local, 'DuckStation');
}
const duckstation: Finder = async (emu, pc) => {
  const root = await duckstationRoot(emu.exe, pc);
  return twoFolders('DuckStation', root, path.join(root, 'settings.ini'), ['MemoryCards', 'Directory', 'memcards'], ['Folders', 'SaveStates', 'savestates']);
};

const retroarch: Finder = async (emu, pc) => {
  const app = path.dirname(emu.exe), beside = path.join(app, 'retroarch.cfg');
  const config = await exists(beside) ? beside : path.join(pc.roaming, 'RetroArch', 'retroarch.cfg');
  const text = await required(config);
  const get = (key: string) => { const raw = readEntry(text, 'ini', null, key); return raw === null ? null : unquote(raw); };
  const find = (key: string, content: string, fallback: string) => {
    const value = get(key);
    // Vazio, ou "na pasta do conteúdo", quer dizer ao lado da ROM.
    if (get(content) === 'true' || value === '') return null;
    if (value === null || value === 'default') return path.join(app, fallback);
    if (value.startsWith(':')) return path.join(app, value.slice(1));
    if (value.startsWith('~')) return path.join(path.dirname(pc.documents), value.slice(1));
    return path.resolve(path.dirname(config), value);
  };
  return { folder: 'RetroArch', config, format: 'ini', create: false,
    places: [{ label: 'Saves', kind: 'saves', from: find('savefile_directory', 'savefiles_in_content_dir', 'saves'), sub: 'Saves' },
      { label: 'Save states', kind: 'states', from: find('savestate_directory', 'savestates_in_content_dir', 'states'), sub: 'Save States' }],
    entries: base => [
      { section: null, key: 'savefile_directory', raw: `"${path.join(base, 'Saves')}"` },
      { section: null, key: 'savestate_directory', raw: `"${path.join(base, 'Save States')}"` },
      ...(['savefiles_in_content_dir', 'savestates_in_content_dir'].filter(k => get(k) === 'true').map(key => ({ section: null, key, raw: '"false"' }))),
    ],
    notes: ['As subpastas por núcleo do RetroArch continuam iguais dentro da pasta nova.'] };
};

// Os saves do melonDS ficam ao lado da ROM enquanto a opção está vazia.
export async function melonRoot(exe: string, local: string) {
  const app = path.dirname(exe), portable = path.join(app, 'portable');
  return await isDir(portable) ? portable : await exists(path.join(app, 'melonDS.toml')) ? app : path.join(local, 'melonDS');
}
const melonds: Finder = async (emu, pc) => {
  const app = path.dirname(emu.exe), root = await melonRoot(emu.exe, pc.local);
  const config = path.join(root, 'melonDS.toml'), text = await required(config);
  const at = (key: string) => { const raw = unquote(readEntry(text, 'ini', 'Instance0', key) ?? ''); return raw ? path.resolve(app, raw) : null; };
  return { folder: 'melonDS', config, format: 'ini', create: false, notes: [],
    places: [{ label: 'Saves', kind: 'saves', from: at('SaveFilePath'), sub: 'Saves' }, { label: 'Save states', kind: 'states', from: at('SavestatePath'), sub: 'Save States' }],
    entries: base => [{ section: 'Instance0', key: 'SaveFilePath', raw: `"${slash(path.join(base, 'Saves'))}"` }, { section: 'Instance0', key: 'SavestatePath', raw: `"${slash(path.join(base, 'Save States'))}"` }] };
};

const mgba: Finder = async (emu, pc) => {
  const app = path.dirname(emu.exe), portable = await readText(path.join(app, 'portable.ini'));
  const root = portable === null ? path.join(pc.roaming, 'mGBA') : path.resolve(app, readEntry(portable, 'ini', 'portable', 'path') || '.');
  if (!await isDir(root)) throw new Error(ONCE);
  const config = path.join(root, 'config.ini'), text = await readText(config) ?? '';
  const at = (key: string) => { const raw = readEntry(text, 'ini', 'ports.qt', key); return raw ? path.resolve(root, raw) : null; };
  return { folder: 'mGBA', config, format: 'ini', create: true, notes: [],
    places: [{ label: 'Saves', kind: 'saves', from: at('savegamePath'), sub: 'Saves' }, { label: 'Save states', kind: 'states', from: at('savestatePath'), sub: 'Save States' }],
    entries: base => [{ section: 'ports.qt', key: 'savegamePath', raw: slash(path.join(base, 'Saves')) }, { section: 'ports.qt', key: 'savestatePath', raw: slash(path.join(base, 'Save States')) }] };
};

/** Pasta de usuário do Dolphin, na mesma ordem em que ele procura. */
export async function dolphinUser(exe: string, pc: Machine) {
  const app = path.dirname(exe), key = 'HKCU\\Software\\Dolphin Emulator';
  const local = await pc.registry(key, 'LocalUserConfig');
  if (await exists(path.join(app, 'portable.txt')) || local && Number(local) !== 0) return path.join(app, 'User');
  const custom = await pc.registry(key, 'UserConfigPath');
  if (custom) return path.resolve(custom);
  const documents = path.join(pc.documents, 'Dolphin Emulator');
  return await exists(documents) ? documents : path.join(pc.roaming, 'Dolphin Emulator');
}

const dolphin: Finder = async (emu, pc) => {
  const user = await dolphinUser(emu.exe, pc), config = path.join(user, 'Config', 'Dolphin.ini');
  const text = await required(config);
  const get = (section: string, key: string) => readEntry(text, 'ini', section, key) || '';
  const places: Place[] = [], cards: { slot: string; name: string; ext: string }[] = [];
  for (const slot of ['A', 'B']) {
    // Pasta padrão: GC/JAP/Card A. Pasta escolhida: <pasta>/JPN. O Dolphin acrescenta a região sozinho.
    const custom = get('Core', `GCIFolder${slot}Path`).replace(/[\\/]+$/, '').replace(/[\\/](?:USA|EUR|JPN|DEV)$/, '');
    for (const [old, region] of [['USA', 'USA'], ['EUR', 'EUR'], ['JAP', 'JPN'], ['DEV', 'DEV']])
      places.push({ label: `GameCube, cartão ${slot} (${region})`, kind: 'saves', from: custom ? path.join(custom, region) : path.join(user, 'GC', old, 'Card ' + slot), sub: path.join('GameCube', 'Card ' + slot, region) });
    const card = get('Core', `Memcard${slot}Path`);
    const { dir, name, ext } = card ? path.parse(card) : { dir: path.join(user, 'GC'), name: 'MemoryCard' + slot, ext: '.raw' };
    const stem = name.replace(/\.(?:USA|EUR|JAP|DEV)$/, '');
    cards.push({ slot, name: stem, ext });
    places.push({ label: `GameCube, memory card ${slot}`, kind: 'saves', from: dir, sub: 'GameCube', only: `^${escapeRe(stem)}\\.(?:USA|EUR|JAP|DEV)(?:\\.\\d+)?${escapeRe(ext)}$` });
  }
  if (cards[0].name.toLowerCase() === cards[1].name.toLowerCase()) throw new Error('Os dois memory cards do Dolphin usam o mesmo nome. Ajuste isso no Dolphin antes.');
  const nand = get('General', 'NANDRootPath');
  places.push({ label: 'Wii (memória do console)', kind: 'saves', from: nand ? path.resolve(nand) : path.join(user, 'Wii'), sub: 'Wii' });
  return { folder: 'Dolphin', config, format: 'ini', create: false, places,
    entries: base => [
      ...cards.flatMap(c => [
        { section: 'Core', key: `GCIFolder${c.slot}Path`, raw: slash(path.join(base, 'GameCube', 'Card ' + c.slot)) },
        { section: 'Core', key: `Memcard${c.slot}Path`, raw: slash(path.join(base, 'GameCube', `${c.name}.USA${c.ext}`)) },
      ]),
      { section: 'General', key: 'NANDRootPath', raw: slash(path.join(base, 'Wii')) },
    ],
    links: [{ name: 'Save States', target: path.join(user, 'StateSaves') }], notes: [] };
};

/** Pasta de configuração do Cemu: portátil, ao lado do programa ou em AppData. */
export async function cemuRoot(exe: string, roaming: string) {
  const app = path.dirname(exe), portable = path.join(app, 'portable');
  return await isDir(portable) ? portable : await exists(path.join(app, 'settings.xml')) ? app : path.join(roaming, 'Cemu');
}
const cemu: Finder = async (emu, pc) => {
  const app = path.dirname(emu.exe), root = await cemuRoot(emu.exe, pc.roaming);
  const config = path.join(root, 'settings.xml'), raw = readEntry(await required(config), 'xml', null, 'mlc_path');
  if (raw === null) throw new Error(ONCE);
  return { folder: 'Cemu', config, format: 'xml', create: false,
    places: [{ label: 'Memória do Wii U (mlc01)', kind: 'all', from: raw ? path.resolve(app, xmlUnescape(raw)) : path.join(root, 'mlc01'), sub: 'mlc01' }],
    entries: base => [{ section: null, key: 'mlc_path', raw: xmlEscape(slash(path.join(base, 'mlc01'))) }],
    open: path.join('mlc01', 'usr', 'save'),
    notes: ['O Cemu só muda a memória do Wii U inteira. Atualizações e DLCs instaladas vão junto com os saves, que ficam em mlc01/usr/save.'] };
};

const rpcs3: Finder = async (emu, pc) => {
  const root = await rpcs3Root(emu.exe, pc.env), folder = path.join(root, 'config'), old = path.join(root, 'vfs.yml');
  if (!await isDir(folder) && !await exists(old)) throw new Error(ONCE);
  const config = await isDir(folder) ? path.join(folder, 'vfs.yml') : old;
  const text = await readText(config) ?? '';
  const get = (key: string) => unquote(readEntry(text, 'yaml', null, key) ?? '');
  const own = get('$(EmulatorDir)') || root;
  const value = get('/dev_hdd0/') || '$(EmulatorDir)dev_hdd0/';
  return { folder: 'RPCS3', config, format: 'yaml', create: true,
    places: [{ label: 'HD do PS3 (dev_hdd0)', kind: 'all', from: path.resolve(root, value.replace(/\$\(EmulatorDir\)/g, () => own.replace(/[\\/]*$/, '/'))), sub: 'dev_hdd0' }],
    entries: base => [{ section: null, key: '/dev_hdd0/', raw: `"${slash(path.join(base, 'dev_hdd0'))}/"` }],
    open: path.join('dev_hdd0', 'home', '00000001', 'savedata'),
    notes: ['O RPCS3 só muda o HD do PS3 inteiro. Jogos e atualizações instalados nele vão junto, além dos troféus.'],
    links: [{ name: 'Save States', target: path.join(root, 'savestates') }] };
};

/** Pasta do Azahar, Lime3DS ou Citra: "user" ao lado do programa ou AppData. */
export async function azaharRoot(exe: string, roaming: string) {
  const base = path.basename(exe).toLowerCase(), name = base.startsWith('citra') ? 'Citra' : base.startsWith('lime3ds') ? 'Lime3DS' : 'Azahar';
  const local = path.join(path.dirname(exe), 'user');
  return { name, root: await isDir(local) ? local : path.join(roaming, name) };
}
const azahar: Finder = async (emu, pc) => {
  const { name, root } = await azaharRoot(emu.exe, pc.roaming);
  const config = path.join(root, 'config', 'qt-config.ini'), text = await required(config), section = 'Data%20Storage';
  const get = (key: string) => readEntry(text, 'ini', section, key + '\\default') === 'true' ? null : readEntry(text, 'ini', section, key);
  const custom = get('use_custom_storage') === 'true';
  const at = (key: string, fallback: string) => { const raw = custom && get(key); return raw ? path.resolve(qtUnescape(raw)) : path.join(root, fallback); };
  const pair = (key: string, raw: string): Entry[] => [{ section, key: key + '\\default', raw: 'false' }, { section, key, raw }];
  return { folder: name, config, format: 'ini', create: false,
    places: [{ label: 'Cartão SD do 3DS', kind: 'all', from: at('sdmc_directory', 'sdmc'), sub: 'sdmc' }, { label: 'Memória do 3DS', kind: 'all', from: at('nand_directory', 'nand'), sub: 'nand' }],
    entries: base => [...pair('use_custom_storage', 'true'), ...pair('nand_directory', qtEscape(path.join(base, 'nand') + '/')), ...pair('sdmc_directory', qtEscape(path.join(base, 'sdmc') + '/'))],
    open: 'sdmc',
    notes: ['Os saves do 3DS ficam no cartão SD virtual, junto com jogos e atualizações instalados.'],
    links: [{ name: 'Save States', target: path.join(root, 'states') }] };
};

const ppsspp: Finder = async (emu, pc) => {
  const app = path.dirname(emu.exe), config = path.join(app, 'installed.txt'), text = await readText(config);
  const line = text === null ? null : readEntry(text, 'line', null, '');
  return { folder: 'PPSSPP', config, format: 'line', create: true,
    places: [{ label: 'Cartão de memória do PSP', kind: 'all', from: line === null ? path.join(app, 'memstick') : line ? path.resolve(app, line) : path.join(pc.documents, 'PPSSPP'), sub: '' }],
    entries: base => [{ section: null, key: 'Pasta do cartão de memória', raw: slash(base) }],
    open: path.join('PSP', 'SAVEDATA'),
    notes: ['As configurações e os save states do PPSSPP ficam no mesmo cartão e vão junto.'] };
};

// ---------- Sem opção própria (ou só com a pasta inteira do emulador): atalho para onde os saves moram ----------

export interface LinkOnly { folder: string; links: Link[]; /** Saves e save states na mesma pasta. */ merged?: boolean }
type LinkFinder = (app: string, pc: Machine) => Promise<LinkOnly>;
const firstDir = async (...dirs: string[]) => { for (const d of dirs) if (await isDir(d)) return d; return null; };
const NO_SAVES = 'Ainda não encontrei a pasta de saves. Abra um jogo nele e salve uma vez.';
const single = (folder: string, name: string, target: string | null): LinkOnly => {
  if (!target) throw new Error(NO_SAVES);
  return { folder, links: [{ name, target }] };
};

const LINKERS: Record<string, LinkFinder> = {
  ryujinx: async (app, pc) => single('Ryujinx', 'Saves', await firstDir(path.join(app, 'portable', 'bis', 'user', 'save'), path.join(pc.roaming, 'Ryujinx', 'bis', 'user', 'save'))),
  xenia: async (app, pc) => single('Xenia', 'Saves', await firstDir(path.join(app, 'content'), path.join(pc.documents, 'Xenia', 'content'))),
  flycast: async app => ({ ...single('Flycast', 'VMU e Save States', await firstDir(path.join(app, 'data'))), merged: true }),
  vita3k: async (app, pc) => {
    const saves = ['ux0', 'user', '00', 'savedata'], portable = path.join(app, 'portable');
    const root = await isDir(portable) ? portable : app;
    const custom = unquote(readEntry(await readText(path.join(root, 'config.yml')) ?? '', 'yaml', null, 'pref-path') ?? '');
    return single('Vita3K', 'Saves', await firstDir(...(custom ? [path.resolve(root, custom, ...saves)] : []), path.join(portable, 'fs', ...saves), path.join(pc.roaming, 'Vita3K', 'Vita3K', ...saves)));
  },
  xemu: async (app, pc) => {
    const beside = path.join(app, 'xemu.toml');
    const text = await readText(beside) ?? await readText(path.join(pc.roaming, 'xemu', 'xemu', 'xemu.toml')) ?? '';
    const raw = readEntry(text, 'ini', 'sys.files', 'hdd_path') ?? '';
    const disk = raw.startsWith('"') ? unquote(raw).replace(/\\(.)/g, '$1') : unquote(raw);
    // Os saves ficam dentro do arquivo do HD virtual.
    return single('xemu', 'HD do Xbox', disk && path.isAbsolute(disk) && await exists(disk) ? path.dirname(disk) : null);
  },
  mesen: async (app, pc) => {
    const beside = path.join(app, 'settings.json'), root = await exists(beside) ? app : path.join(pc.documents, 'Mesen2');
    let own: Record<string, unknown> = {};
    try { own = JSON.parse(await readText(path.join(root, 'settings.json')) ?? '{}')?.Preferences ?? {}; } catch { /* usa as pastas padrão */ }
    const at = (kind: string, fallback: string) => own['Override' + kind] === true && typeof own[kind] === 'string' && own[kind] ? path.resolve(root, own[kind] as string) : path.join(root, fallback);
    return both('Mesen', at('SaveDataFolder', 'Saves'), at('SaveStateFolder', 'SaveStates'));
  },
  snes9x: async app => {
    const text = await readText(path.join(app, 'snes9x.conf')) ?? '';
    const at = (key: string) => path.resolve(app, unquote(new RegExp(`^\\s*Dir:${key}\\s*=\\s*(.*?)\\s*(?:#.*)?$`, 'm').exec(text)?.[1] || '.\\Saves'));
    return both('Snes9x', at('SRAM'), at('Savestates'));
  },
};
async function both(folder: string, saves: string, states: string): Promise<LinkOnly> {
  const links = [{ name: 'Saves', target: saves }, ...(path.relative(saves, states) ? [{ name: 'Save States', target: states }] : [])];
  const found = [];
  for (const link of links) if (await isDir(link.target)) found.push(link);
  if (!found.length) throw new Error(NO_SAVES);
  return { folder, links: found, ...(links.length < 2 && { merged: true }) };
}

export async function findLinks(emu: Emulator, pc: Machine): Promise<LinkOnly | null> {
  const find = emu.preset ? LINKERS[emu.preset] : undefined;
  return find ? find(path.dirname(emu.exe), pc) : null;
}

const FINDERS: Record<string, Finder> = { pcsx2, duckstation, retroarch, melonds, mgba, dolphin, cemu, rpcs3, azahar, ppsspp };
// Argumentos que trocam a pasta por fora: a configuração deixaria de valer.
const OVERRIDES: Record<string, RegExp> = {
  pcsx2: /^-{1,2}(?:portable|datapath)$/i, dolphin: /^(?:-u|--user)(?:=|$)/, cemu: /^(?:-m|--?mlc)(?:=|$)/,
  retroarch: /^(?:-c|-s|-S|--config|--appendconfig|--save|--savestate)(?:=|$)/, duckstation: /^-{1,2}(?:portable|datadir|settings)$/i,
};

export const movedByArgs = (emu: Emulator) => emu.args.some(a => OVERRIDES[emu.preset ?? '']?.test(a));

export async function findLayout(emu: Emulator, pc: Machine): Promise<Layout> {
  const find = emu.preset ? FINDERS[emu.preset] : undefined;
  if (!find) throw new Error('Este emulador ainda não tem suporte à pasta única.');
  if (movedByArgs(emu)) throw new Error('Os argumentos deste emulador já escolhem uma pasta. Tire essa opção antes.');
  return find(emu, pc);
}
