// Uma ou duas telas no Wii U (Cemu), no 3DS (Azahar, Lime3DS e Citra) e no DS (melonDS 1.0 ou mais novo), v1.8.
// Muda só as linhas de tela e de controle da configuração, com cópia antes, e devolve cada uma quando o emulador fecha.
// Nunca toca em saves. Quem muda a pasta deles (saveHome.ts) usa outras linhas do mesmo arquivo: aqui elas são relidas na volta.
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ScreenChoice, ScreenKind } from '../shared/gameplay';
import type { Emulator } from '../shared/retro';
import type { Rect } from './native/screens';
import { azaharRoot, cemuRoot, decodeConfig, encodeConfig, melonRoot, readEntry, writeEntries, type Entry } from './saveLayouts';
import { dropFile, readJson, writeJson } from './jsonFile';

interface Undo {
  exe: string;
  cemu?: { settings?: { file: string; nodes: Record<string, string> }; pad?: { file: string; ours: string; before: string | null } };
  /** "Seção|chave" → linha de antes ('' = não existia) e a nossa. */
  ini?: { file: string; before: Record<string, string>; ours: Record<string, string> };
  toml?: { file: string; before: Entry[]; ours: Entry[] };
}
export const screenKind = (emu: Pick<Emulator, 'preset' | 'exe'> | null | undefined): ScreenKind | null => {
  if (!emu) return null;
  const exe = path.basename(emu.exe).toLowerCase();
  return emu.preset === 'cemu' || exe === 'cemu.exe' ? 'wiiu' : emu.preset === 'azahar' || /^(?:azahar|lime3ds|citra)/.test(exe) ? '3ds' : emu.preset === 'melonds' || /^melonds/.test(exe) ? 'ds' : null;
};
/** Título da segunda janela: a do GamePad no Cemu, a "Janela secundária" no Azahar e a [w2] no melonDS. */
export const isSecond = (kind: ScreenKind, title: string) => kind === 'ds' ? /^\[(?:p\d+:)?w2\] /.test(title) : kind === 'wiiu'
  ? !title.includes('[TitleId') && !title.startsWith('Cemu ') && (title.includes('- FPS:') || title.startsWith('GamePad View'))
  : /^(?:Azahar|Lime3DS|Citra)\b[^|]*\|.*\|[^|]+$/i.test(title);

const PAD_NODES = ['open_pad', 'pad_position', 'pad_size', 'pad_maximized'];
const node = (xml: string, name: string) => new RegExp(`<${name}>[\\s\\S]*?</${name}>`).exec(xml)?.[0] ?? '';
const tight = (s: string) => s.replace(/\s+/g, '');
async function replaceFile(file: string, text: string, like?: ReturnType<typeof decodeConfig>) {
  const temp = file + '.launcher-tmp';
  await fs.writeFile(temp, like ? encodeConfig({ ...like, text }) : text);
  await fs.rename(temp, file);
}
const readText = (file: string) => fs.readFile(file).then(decodeConfig, (err: NodeJS.ErrnoException) => { if (err.code === 'ENOENT') return null; throw err; });

/** Perfil de controle que a pessoa já criou no Cemu para GamePad ou Pro Controller. */
async function cemuProfile(root: string, pad: boolean, slot: number) {
  const dir = path.join(root, 'controllerProfiles'), found: { text: string; api: string }[] = [];
  for (const name of (await fs.readdir(dir).catch(() => [] as string[])).sort()) {
    if (!/\.xml$/i.test(name) || /^controller\d\.xml$/i.test(name)) continue;
    const text = (await readText(path.join(dir, name)).catch(() => null))?.text ?? '', get = (k: string) => new RegExp(`<${k}>(.*?)</${k}>`).exec(text)?.[1] ?? '';
    if (get('type').includes(pad ? 'GamePad' : 'Pro Controller')) found.push({ text, api: get('api') });
  }
  const rank = (api: string) => api === 'XInput' ? 0 : api === 'Keyboard' ? 2 : 1;
  const best = found.sort((a, b) => rank(a.api) - rank(b.api))[0];
  if (!best) return null;
  if (slot < 0 || best.api !== 'XInput' || best.text.match(/<controller>/g)?.length !== 1) return best.text;
  // O número é o do controle que confirmou a escolha na tela.
  return best.text.replace(/<uuid>\d<\/uuid>/g, `<uuid>${slot}</uuid>`).replace(/<display_name>Controller \d<\/display_name>/g, `<display_name>Controller ${slot + 1}</display_name>`);
}

// Botões padrão de um controle comum, para quem configurou o Azahar só com o teclado.
const stick = (x: number) => `axis_x:${x},axis_y:${x + 1},deadzone:0.100000`, trigger = (n: number) => `axis:${n},direction:+,threshold:0.5`;
const BUTTONS: Record<string, string> = { button_a: 'button:1', button_b: 'button:0', button_x: 'button:3', button_y: 'button:2', button_up: 'button:11', button_down: 'button:12', button_left: 'button:13',
  button_right: 'button:14', button_l: 'button:9', button_r: 'button:10', button_start: 'button:6', button_select: 'button:4', button_zl: trigger(4), button_zr: trigger(5), circle_pad: stick(0), c_stick: stick(2) };

function indexOf(lines: string[], section: string, key: string) {
  let inside = false;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith('[')) { inside = lines[i].trim() === `[${section}]`; continue; }
    if (inside && lines[i].startsWith(key + '=')) return i;
  }
  return -1;
}
const lineOf = (lines: string[], section: string, key: string) => lines[indexOf(lines, section, key)] ?? '';
const valueOf = (lines: string[], section: string, key: string) => { const l = lineOf(lines, section, key); return l ? l.slice(key.length + 1) : null; };
function put(lines: string[], section: string, key: string, line: string) {
  const i = indexOf(lines, section, key);
  if (!line) { if (i >= 0) lines.splice(i, 1); return; }
  if (i >= 0) { lines[i] = line; return; }
  let s = lines.findIndex(l => l.trim() === `[${section}]`);
  if (s < 0) { while (lines.length && !lines[lines.length - 1]) lines.pop(); s = lines.push(`[${section}]`) - 1; lines.push(''); }
  lines.splice(s + 1, 0, line);
}
/** O Azahar regrava os botões com as partes em outra ordem. */
const loose = (line: string) => line.slice(line.indexOf('=') + 1).replace(/"/g, '').split(',').sort().join(',');
const split = (k: string): [string, string] => [k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1)];

function azaharChanges(lines: string[], two: boolean) {
  const change: Record<string, string> = {};
  const layout = valueOf(lines, 'Layout', 'layout_option') ?? '0', want = two ? '4' : layout === '4' ? '2' : layout;
  if (layout !== want || two && valueOf(lines, 'Layout', 'layout_option\\default') === 'true') {
    change['Layout|layout_option\\default'] = 'layout_option\\default=false';
    change['Layout|layout_option'] = 'layout_option=' + want;
  }
  if (!two) return change;
  // O controle usado com a segunda tela pode não ser o que foi configurado: aceita qualquer um.
  const profile = `profiles\\${(Number(valueOf(lines, 'Controls', 'profile')) || 0) + 1}\\`;
  const now = Object.keys(BUTTONS).map(b => [b, valueOf(lines, 'Controls', profile + b) ?? ''] as const);
  const pad = now.some(([, v]) => v.includes('api:controller') && v.includes('engine:sdl'));
  if (!pad && now.some(([, v]) => v.includes('engine:') && !v.includes('engine:keyboard') && !v.includes('engine:analog_from_button'))) return change;
  for (const [button, value] of now) {
    let next = `api:controller,${BUTTONS[button]},engine:sdl,guid:0,maptype:all,port:0`;
    if (pad) {
      if (!value.includes('api:controller') || value.includes('maptype:all')) continue;
      const plain = value.replace(/^"|"$/g, '');
      next = plain.includes('maptype:') ? plain.replace(/maptype:[^,"]+/, 'maptype:all') : plain + ',maptype:all';
    }
    change[`Controls|${profile}${button}\\default`] = `${profile}${button}\\default=false`;
    change[`Controls|${profile}${button}`] = `${profile}${button}="${next}"`;
  }
  return change;
}

/** F24, que nenhum teclado tem: o atalho de tela cheia do melonDS, que vale para as duas janelas de uma vez. */
export const MELON_KEY = { qt: '16777287', windows: 0x87 };
/** Com -f só a primeira janela ficaria em tela cheia, e o atalho a tiraria de lá. */
export const MELON_DROP = ['-f', '--fullscreen'];
function melonChanges(text: string, two: boolean): Entry[] {
  const main = 'Instance0.Window0', other = 'Instance0.Window1', get = (section: string, key: string) => readEntry(text, 'ini', section, key);
  // ScreenSizing: 0 = as duas telas, 4 = só a de cima, 5 = só a de baixo.
  const want: Entry[] = two ? [{ section: main, key: 'ScreenSizing', raw: '4' }, { section: other, key: 'Enabled', raw: 'true' }, { section: other, key: 'ScreenSizing', raw: '5' },
    { section: 'Instance0.Keyboard', key: 'HK_FullscreenToggle', raw: MELON_KEY.qt }]
    : [...['4', '5'].includes(get(main, 'ScreenSizing') ?? '') ? [{ section: main, key: 'ScreenSizing', raw: '0' }] : [], ...get(other, 'Enabled') === 'true' ? [{ section: other, key: 'Enabled', raw: 'false' }] : []];
  return want.filter(e => get(e.section!, e.key) !== e.raw);
}

export class DualScreens {
  private undoing?: Promise<void>;
  private file: string;
  constructor(private dir: string, private roaming: string, private running: (exe: string) => boolean, private local = '') { this.file = path.join(dir, 'estado.json'); }
  get pending() { return readJson<Undo>(this.file)?.exe ?? null; }

  /** Com o emulador fechado, logo antes de abrir o jogo. */
  async apply(emu: Emulator, kind: ScreenKind, choice: ScreenChoice, slot: number, monitor: Rect | null) {
    if (this.running(emu.exe)) throw new Error(`Feche o ${emu.name} antes de trocar as telas.`);
    await this.restore();
    if (this.pending) throw new Error(`Não consegui devolver a configuração anterior do ${emu.name}. Feche o emulador e tente de novo.`);
    const undo: Undo = { exe: emu.exe }, two = choice === 'two';
    await fs.mkdir(this.dir, { recursive: true });
    const keep = (name: string, bytes: string | Buffer) => fs.writeFile(path.join(this.dir, name), bytes);
    try {
      if (kind === 'wiiu') await this.cemu(emu, undo, two, slot, monitor, keep);
      else if (kind === 'ds') await this.melon(emu, undo, two, keep);
      else await this.azahar(emu, undo, two, keep);
    } catch (err) { await this.restore(); throw err; }
  }

  private async cemu(emu: Emulator, undo: Undo, two: boolean, slot: number, monitor: Rect | null, keep: (name: string, b: string) => Promise<void>) {
    const root = await cemuRoot(emu.exe, this.roaming), file = path.join(root, 'settings.xml'), settings = await readText(file);
    if (!settings) throw new Error('Abra o Cemu uma vez e feche, para ele criar a configuração.');
    const nodes = Object.fromEntries(PAD_NODES.map(n => [n, node(settings.text, n)]).filter(([, v]) => v));
    const open = nodes.open_pad?.includes('true');
    if (nodes.open_pad && (two || open)) {
      let text = settings.text;
      const set = (n: string, inner: string) => { if (nodes[n]) text = text.replace(nodes[n], () => `<${n}>${inner}</${n}>`); };
      set('open_pad', String(two));
      if (two && monitor) {
        set('pad_position', `<x>${monitor.x + 40}</x><y>${monitor.y + 40}</y>`);
        set('pad_size', `<x>${Math.min(1280, monitor.width - 80)}</x><y>${Math.min(720, monitor.height - 80)}</y>`);
        set('pad_maximized', 'false');
      }
      await keep('settings-antes.xml', settings.text);
      undo.cemu = { settings: { file, nodes } };
      writeJson(this.file, undo);
      await replaceFile(file, text, settings);
    } else if (two) throw new Error('Esta versão do Cemu não tem a opção da tela do GamePad.');
    const ours = await cemuProfile(root, two, slot), pad = path.join(root, 'controllerProfiles', 'controller0.xml'), before = (await readText(pad))?.text ?? null;
    if (ours && (before === null || tight(before) !== tight(ours))) {
      if (before !== null) await keep('controller0-antes.xml', before);
      undo.cemu = { ...undo.cemu, pad: { file: pad, ours, before } };
      writeJson(this.file, undo);
      await replaceFile(pad, ours);
    }
  }

  private async azahar(emu: Emulator, undo: Undo, two: boolean, keep: (name: string, b: string) => Promise<void>) {
    const { root, name } = await azaharRoot(emu.exe, this.roaming), file = path.join(root, 'config', 'qt-config.ini'), config = await readText(file);
    if (!config) throw new Error(`Abra o ${name} uma vez e feche, para ele criar a configuração.`);
    const eol = config.text.includes('\r\n') ? '\r\n' : '\n', lines = config.text.split(/\r?\n/);
    const ours = azaharChanges(lines, two);
    if (!Object.keys(ours).length) return;
    // Estas o emulador muda sozinho ao abrir em tela cheia com duas janelas: só ficam anotadas para voltar.
    const extra = ['fullscreen', 'UILayout\\geometrySecondaryWindow'].flatMap(k => [`UI|${k}`, `UI|${k}\\default`]);
    const before = Object.fromEntries([...Object.keys(ours), ...extra].map(k => [k, lineOf(lines, ...split(k))]));
    await keep('qt-config-antes.ini', config.text);
    undo.ini = { file, before, ours };
    writeJson(this.file, undo);
    for (const [k, line] of Object.entries(ours)) put(lines, ...split(k), line);
    await replaceFile(file, lines.join(eol), config);
  }

  private async melon(emu: Emulator, undo: Undo, two: boolean, keep: (name: string, b: string) => Promise<void>) {
    const file = path.join(await melonRoot(emu.exe, this.local), 'melonDS.toml'), config = await readText(file);
    if (!config || !/^\s*\[Instance0/m.test(config.text)) throw new Error('Abra o melonDS uma vez e feche, para ele criar a configuração. As duas telas precisam da versão 1.0 ou mais nova.');
    const ours = melonChanges(config.text, two);
    if (!ours.length) return;
    await keep('melonDS-antes.toml', config.text);
    undo.toml = { file, ours, before: ours.map(e => ({ ...e, raw: readEntry(config.text, 'ini', e.section, e.key) })) };
    writeJson(this.file, undo);
    await replaceFile(file, writeEntries(config.text, 'ini', ours), config);
  }

  /** Devolve só as nossas linhas. Com o emulador ainda aberto, espera a próxima chamada: ele regravaria tudo ao fechar. */
  restore(): Promise<void> {
    return this.undoing ??= this.giveBack().finally(() => { this.undoing = undefined; });
  }
  private async giveBack() {
    const undo = readJson<Undo>(this.file);
    if (!undo || this.running(undo.exe)) return;
    const s = undo.cemu?.settings, pad = undo.cemu?.pad, ini = undo.ini;
    if (s) {
      const now = await readText(s.file);
      if (now) {
        let text = now.text;
        for (const [n, old] of Object.entries(s.nodes)) { const at = node(text, n); if (at) text = text.replace(at, () => old); }
        if (text !== now.text) await replaceFile(s.file, text, now);
      }
    }
    if (pad) {
      const now = await readText(pad.file);
      // Controle mudado dentro do Cemu durante o jogo: fica o da pessoa.
      if (now && tight(now.text) === tight(pad.ours)) { if (pad.before === null) await fs.rm(pad.file); else await replaceFile(pad.file, pad.before); }
    }
    if (ini) {
      const now = await readText(ini.file);
      if (now) {
        const eol = now.text.includes('\r\n') ? '\r\n' : '\n', lines = now.text.split(/\r?\n/);
        for (const [k, old] of Object.entries(ini.before)) {
          if (k.endsWith('\\default')) continue; // Vai com a linha do valor.
          const [section, key] = split(k), current = lineOf(lines, section, key), ours = ini.ours[k];
          if (ours && current && loose(current) !== loose(ours)) continue;
          put(lines, section, key, old);
          put(lines, section, key + '\\default', ini.before[k + '\\default'] ?? '');
        }
        const text = lines.join(eol);
        if (text !== now.text) await replaceFile(ini.file, text, now);
      }
    }
    if (undo.toml) {
      const { file, ours, before } = undo.toml, now = await readText(file);
      if (now) {
        // O que foi mudado dentro do melonDS durante o jogo fica como a pessoa deixou.
        const text = writeEntries(now.text, 'ini', before.filter((e, i) => readEntry(now.text, 'ini', e.section, e.key) === ours[i].raw));
        if (text !== now.text) await replaceFile(file, text, now);
      }
    }
    dropFile(this.file);
  }
}
