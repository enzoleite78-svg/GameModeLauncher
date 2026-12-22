// Ponte entre o launcher e o Museu (estante 3D) — v0.5, PLAN.md etapa 5.
//
// O Museu vem do BoxShelf (https://github.com/sassiestrhihno/boxshelf-beta), GPL-3.0, usado com crédito;
// licença em public/museum/LICENSE-BoxShelf-GPL-3.0.txt. Os arquivos ficam em src/renderer/public/museum/
// (servidos como estáticos pelo Vite, fora do bundle React) e são cópia de retro3d/museu/boxshelf/ + retro3d/consoleModels.js.
// Alterações no museum.js ficam marcadas com "Launcher (alteração)". Hoje são duas: o gancho window.MuseuConsole
// (consoles 3D do launcher) e data.rack === false (sem estante de revistas).
//
// Este arquivo:
//  - `loadMuseum()`: carrega os scripts uma vez, em ordem, e as fontes Lexend.
//  - `museumData()`: transforma os jogos do catálogo nas prateleiras do Museu (mesmo formato do protótipo).
//  - estilos de caixa por console (tabela do protótipo, que vem do app.js do BoxShelf).
import type { ReadingItem } from '../../shared/reading';
import type { ModelInfo } from '../../shared/types';
import { SYSTEMS, displayTitle, retroArtUrl, shelfOf, type RetroData, type RetroGame } from '../../shared/retro';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
declare global {
  interface Window { Museum?: Any; ConsoleModels?: Any; BS3D?: Any; BS_SYSTEMS_EXTRA?: Any; Perf?: Any; MuseuConsole?: Any }
}

const SCRIPTS = ['perf.js', 'vendor/three.bundle.js', 'consolefit.js', 'inspect3d.js', 'systems-extra.js', 'museum.js', 'consoleModels.js'];
let loading: Promise<boolean> | null = null;

/** Carrega o Museu (uma vez). Resolve false se faltar WebGL ou algum script não carregar. */
export function loadMuseum(): Promise<boolean> {
  loading ??= (async () => {
    const style = document.createElement('style');
    style.textContent = [400, 500, 600].map(w =>
      `@font-face{font-family:Lexend;font-weight:${w};src:url(./museum/fonts/lexend-latin-${w}-normal.woff2) format('woff2')}`).join('');
    document.head.append(style);
    for (const src of SCRIPTS) {
      await new Promise<void>((resolve, reject) => {
        const s = document.createElement('script');
        s.src = './museum/' + src;
        s.async = false;
        s.onload = () => resolve();
        s.onerror = () => reject(new Error(src));
        document.head.append(s);
      });
    }
    installConsoleHook();
    return !!window.Museum?.available();
  })().catch(err => { console.error('[museu] não carregou', err); return false; });
  return loading;
}

/** Contêiner fixo do canvas. Fica fora do React: o Museu guarda o canvas entre aberturas. */
export function museumHost() {
  let el = document.getElementById('museum');
  if (!el) {
    el = document.createElement('div');
    el.id = 'museum';
    document.body.prepend(el);
  }
  return el;
}

// ---- consoles 3D do launcher no lugar do console genérico (mesmo gancho do protótipo) ----
// Escala real: 1 unidade do Museu = altura de uma caixa de DVD (190 mm); reduz só se não couber no espaço.
// Modelos .glb do usuário (etapa 6) entram aqui com prioridade; ver `glbModels`.
export const glbModels = new Map<string, Any>();
/** O que já está em glbModels: chave → mtime carregado (não recarrega o mesmo arquivo a cada abertura). */
const loaded = new Map<string, number>();

/**
 * Carrega os .glb do usuário ANTES do Museum.open (o gancho MuseuConsole é síncrono e o loadGLB é assíncrono;
 * escolhemos pré-carregar em vez de devolver um Group vazio e preencher depois — mais simples e sem "pulo" na tela).
 * Só os consoles que aparecem na estante. Falhou → fica de fora e o console procedural aparece; devolve os nomes que falharam.
 */
export async function preloadModels(models: Record<string, ModelInfo>, systems: string[]) {
  const failed: string[] = [];
  const { THREE, RoundedBoxGeometry: RB, GLTFLoader } = window.BS3D;
  await Promise.all(systems.flatMap(id => (['console', 'controle'] as const).map(async part => {
    const key = part === 'controle' ? id + '-controle' : id, mtime = models[id]?.[part];
    if (!mtime) { glbModels.delete(key); loaded.delete(key); return; }
    if (loaded.get(key) === mtime && glbModels.has(key)) return;
    const o = models[id].options, opts = part === 'controle' ? { ...o.controle, controle: true } : { girar: o.girar, escala: o.escala };
    try {
      const url = `gameimg://model/${id}${part === 'controle' ? '/controle' : ''}?v=${mtime}`;
      glbModels.set(key, await window.ConsoleModels.loadGLB(url, id, THREE, RB, GLTFLoader, opts));
      loaded.set(key, mtime);
    } catch (err) {
      console.warn('[museu] modelo .glb falhou, usando o procedural:', key, err);
      glbModels.delete(key); loaded.delete(key);
      failed.push(key);
    }
  })));
  return failed;
}

function installConsoleHook() {
  window.MuseuConsole = (r: Any, w: number, h: number, d: number) => {
    if (!r.consoleId || !window.ConsoleModels) return null;
    const THREE = window.BS3D.THREE, RB = window.BS3D.RoundedBoxGeometry;
    const own = glbModels.get(r.consoleId);
    const m = own ? own.clone(true) : window.ConsoleModels.build(r.consoleId, THREE, RB);
    const s = m.userData.size, real = 1 / .19;
    const f = Math.min(real, w * .92 / s.x, h * .92 / s.y, d / s.z);
    m.scale.setScalar(m.userData.base * f);
    const padOwn = glbModels.get(r.consoleId + '-controle');
    const pad = padOwn ? padOwn.clone(true) : window.ConsoleModels.buildController(r.consoleId, THREE, RB);
    if (!pad) return m;
    const ps = pad.userData.size, pf = Math.min(real, w * .4 / ps.x);
    pad.scale.setScalar(pad.userData.base * pf);
    pad.position.set(w * .3, 0, d / 2 - ps.z * pf / 2);
    pad.rotation.y = -.25;
    const g = new THREE.Group();
    m.position.z = -d * .08;
    g.add(m, pad);
    return g;
  };
}

// ---- estilos de caixa: cópia exata da tabela STYLE de retro3d/museu/museu.html (que segue o app.js do BoxShelf) ----
const base = { rc: .065, re: .26, edge: .03, spineInk: '#ffffff' };
const S = (id: string, o: Any) => Object.assign({ id }, base, o);
const keep = (id: string, caseColor: string, caseSide: string, label: string, glow: string, hue: number, extra?: Any) =>
  S(id, Object.assign({ hue, ratio: .787, depth: .089, caseColor, caseSide, band: { bg: caseColor, fg: '#ffffff', label },
    spineBand: { bg: caseColor, fg: '#ffffff', label }, tint: [caseColor, '#080a12'], glow }, extra));
const STYLE: Record<string, Any> = {
  ps2: S('ps2', { rc: .035, re: .2, hue: 226, ratio: .711, depth: .104, caseColor: '#0f1d55', caseSide: '#0a1440', band: { bg: '#0f1d55', fg: '#dfe6ff', label: 'PS2' }, spineBand: { bg: '#0f1d55', fg: '#dfe6ff', label: 'PS2' }, tint: ['#1b2a7a', '#070b24'], glow: '#8fa6ff' }),
  ps3: keep('ps3', '#203553', '#16263f', 'PS3', '#7ab4ff', 221, { depth: .1 }),
  psp: S('psp', { rc: .055, re: .24, hue: 235, ratio: .589, depth: .14, caseColor: '#101014', caseSide: '#07070a', band: { bg: '#0a0a0d', fg: '#ffffff', label: 'PSP' }, spineBand: { bg: '#0a0a0d', fg: '#ffffff', label: 'PSP' }, tint: ['#4a4f63', '#0b0c12'], glow: '#cfd6ff' }),
  vita: S('vita', { rc: .055, re: .24, hue: 230, ratio: .69, depth: .12, h: .72, caseColor: '#0d1220', caseSide: '#070a12', band: { bg: '#1a2a6a', fg: '#ffffff', label: 'PS VITA' }, spineBand: { bg: '#1a2a6a', fg: '#ffffff', label: 'VITA' }, tint: ['#24346e', '#080b18'], glow: '#9fb6ff' }),
  x360: keep('x360', '#1a7f1a', '#0f5a12', 'XBOX 360', '#7ee87e', 115, { ratio: .711, depth: .104 }),
  gc: S('gc', { rc: .03, re: .2, hue: 258, ratio: .712, depth: .105, edge: .022, caseColor: '#16161b', caseSide: '#0b0b0e', spineInk: '#e8e8f0', band: { bg: '#26262e', fg: '#c3c3cf', label: 'GAMECUBE' }, spineBand: { bg: '#2c2c35', fg: '#c3c3cf', label: 'GCN' }, tint: ['#3a2a86', '#120d2c'], glow: '#9d8cff' }),
  wii: S('wii', { rc: .04, re: .22, hue: 205, ratio: .711, depth: .104, caseColor: '#f2f3f5', caseSide: '#d9dbe0', spineInk: '#4a4f58', band: { bg: '#ffffff', fg: '#8e949e', label: 'Wii' }, spineBand: { bg: '#ffffff', fg: '#8e949e', label: 'Wii' }, tint: ['#2f7bff', '#0b2a7a'], glow: '#9fd0ff' }),
  wiiu: S('wiiu', { rc: .04, re: .22, hue: 194, ratio: .711, depth: .104, caseColor: '#1d8fd1', caseSide: '#146ea6', band: { bg: '#1d8fd1', fg: '#ffffff', label: 'Wii U' }, spineBand: { bg: '#ffffff', fg: '#1d8fd1', label: 'Wii U' }, tint: ['#0f6fb0', '#04203a'], glow: '#6fd0ff' }),
  switch: S('switch', { rc: .06, re: .28, hue: 355, ratio: .612, depth: .096, edge: .035, caseColor: '#d8101f', caseSide: '#a30a16', band: { bg: '#d8101f', fg: '#ffffff', label: 'SWITCH' }, spineBand: { bg: '#d8101f', fg: '#ffffff', label: 'SW' }, tint: ['#7a2bd6', '#2a0b4e'], glow: '#ff6470' }),
  n3ds: S('n3ds', { rc: .05, re: .24, hue: 352, ratio: 1.107, depth: .089, h: .64, caseColor: '#f4f4f6', caseSide: '#dcdde2', spineInk: '#3a3d45', band: { bg: '#ffffff', fg: '#d40f2a', label: 'NINTENDO 3DS' }, spineBand: { bg: '#ffffff', fg: '#d40f2a', label: '3DS' }, tint: ['#c0182e', '#3a0710'], glow: '#ff7a8a' }),
};
/** id do console no launcher → id de estilo do BoxShelf (systems-extra.js), quando o nome difere. */
const EXTRA_ID: Record<string, string> = { ps1: 'psx', md: 'megadrive', sms: 'mastersystem', dc: 'dreamcast', pce: 'pcengine', ports: 'dos' };
export function styleOf(id: string) {
  const X = window.BS_SYSTEMS_EXTRA?.style ?? {};
  return STYLE[id] ?? X[EXTRA_ID[id] ?? id] ?? X.psx;
}
/** Mídia que o Museu desenha dentro da caixa. */
const MEDIA: Record<string, string> = {
  ps1: 'disc', ps2: 'disc', ps3: 'disc', psp: 'umd', vita: 'cart', xbox: 'disc', x360: 'disc', gc: 'disc', wii: 'disc', wiiu: 'disc',
  nes: 'cart', snes: 'cart', n64: 'cart', switch: 'cart', gb: 'cart', gbc: 'cart', gba: 'cart', nds: 'cart', n3ds: 'cart',
  sms: 'cart', md: 'cart', saturn: 'disc', dc: 'disc', pce: 'cart', arcade: 'cart', ports: 'disc',
};

// ---- capas geradas (só cor e título; nenhuma arte de jogo) ----
const generated = new Map<string, string>();
function fakeCover(title: string, st: Any, seed: number) {
  const key = title + '|' + st.id;
  const hit = generated.get(key);
  if (hit) {
    generated.delete(key);
    generated.set(key, hit);
    return hit;
  }
  const c = document.createElement('canvas');
  c.width = 512; c.height = Math.round(512 / (st.ratio || .71));
  const x = c.getContext('2d')!;
  const h1 = ((st.hue ?? 200) + seed * 47) % 360, h2 = (h1 + 40) % 360;
  const g = x.createLinearGradient(0, 0, c.width, c.height);
  g.addColorStop(0, `hsl(${h1} 55% 40%)`); g.addColorStop(1, `hsl(${h2} 50% 13%)`);
  x.fillStyle = g; x.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 6; i++) {
    x.fillStyle = `hsla(${(h1 + i * 30) % 360} 80% 70% / .12)`;
    x.beginPath(); x.arc((seed * 97 + i * 131) % c.width, (seed * 53 + i * 89) % c.height, 60 + i * 25, 0, 7); x.fill();
  }
  const band = st.band;
  if (band) { x.fillStyle = band.bg; x.fillRect(0, 0, c.width, 56); x.fillStyle = band.fg; x.font = '600 30px Lexend, sans-serif'; x.fillText(band.label, 22, 39); }
  x.fillStyle = '#fff'; x.font = '600 46px Lexend, sans-serif'; x.textAlign = 'center';
  const lines: string[] = []; let ln = '';
  for (const w of title.split(' ')) { const t = ln ? ln + ' ' + w : w; if (x.measureText(t).width > c.width - 60 && ln) { lines.push(ln); ln = w; } else ln = t; }
  lines.push(ln);
  lines.slice(0, 5).forEach((l, i) => x.fillText(l, c.width / 2, c.height * .5 + i * 54));
  const url = c.toDataURL('image/jpeg', .85);
  generated.set(key, url);
  // Só a vizinhança recente precisa ser reaproveitada quando se percorre uma estante grande.
  if (generated.size > 128) generated.delete(generated.keys().next().value!);
  return url;
}

const hash = (s: string) => [...s].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7);
const hoursText = (ms: number) => !ms ? null : ms >= 36e5 ? `${(ms / 36e5).toFixed(1).replace('.', ',')}h jogadas` : `${Math.round(ms / 6e4)} min jogados`;

/** Estantes de revistas e guias: a série é o nome sem número nem data, para juntar as edições numa caixa só. */
export const rackItems = (items: ReadingItem[]) => items.map(i => ({ id: i.id, kind: i.kind, title: i.title,
  series: i.title.replace(/[([].*$/, '').replace(/[\s,#–-]*(issue|edição|edicao|vol\.?|nº|n°|no\.?)?\s*[#nº°]*\s*\d.*$/i, '').trim() || i.title }));
export const readingPage = (item: ReadingItem, page: number) => `gameimg://reading/page/${item.id}/${page + 1}`;

/**
 * Prateleiras do Museu: uma por console com jogos (na ordem de SYSTEMS; Ports e Recomps por último).
 * Cada jogo leva `id` = id do catálogo (a ficha e o lançamento usam esse id).
 */
export function museumData(games: RetroGame[], data: RetroData, reading: ReadingItem[] = []) {
  const rows = SYSTEMS.map(sys => {
    const list = games.filter(g => shelfOf(g) === sys.id && !g.hidden).sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
    if (!list.length) return null;
    const st = styleOf(sys.id);
    return {
      id: sys.id, name: sys.name, style: st, consoleId: sys.model,
      games: list.map(g => {
        const p = data.play[g.id];
        const ms = p?.sessions.reduce((n, s) => n + s.durationMs, 0) ?? 0;
        return {
          ...museumArt(g, data), id: g.id, _g: g, hours: hoursText(ms), plays: p?.sessions.length ?? 0, added: g.added,
          manual: false, media: MEDIA[sys.id] ?? 'disc', mediaSize: .889, fav: !!p?.favorite,
        };
      }),
      console: { model: null, own: true },
    };
  }).filter(Boolean);
  return Object.assign(rows, { mail: false, owner: '', hist: {}, favs: [], lib: rackItems(reading), rack: true, tv: false, walkIn: false });
}

/**
 * Troca o título de caixas que já estão na estante SEM reabrir o Museu (reabrir voltaria à primeira prateleira
 * e soltaria a caixa da mão). Usa `Museum.refreshArt` do BoxShelf: a lombada impressa e a capa gerada são refeitas
 * com o nome novo; capa de imagem real continua igual. `titles`: id do jogo → título novo.
 */
export function museumArt(game: RetroGame, data: RetroData) {
  const title = displayTitle(data, game);
  const meta = data.meta?.[game.id];
  const hidden = data.artHidden?.[game.id] ?? [];
  const cover = retroArtUrl(data, game.id, 'front') ?? (!hidden.includes('front') && game.cover
    ? `gameimg://retro/${game.id}/cover?v=${game.mtime}` : undefined);
  return {
    title, front: () => cover ?? fakeCover(title, styleOf(shelfOf(game)), hash(game.id) % 17),
    spine: retroArtUrl(data, game.id, 'spine') ?? null, back: retroArtUrl(data, game.id, 'back') ?? null,
    disc: retroArtUrl(data, game.id, 'media') ?? null, boxFull: !!retroArtUrl(data, game.id, 'full'),
    year: meta?.year ?? null, dev: meta?.dev ?? (game.missing ? 'Indisponível agora' : null),
    pub: meta?.pub ?? null, genre: meta?.genre ?? game.tags[0] ?? null, rating: meta?.rating ?? null,
  };
}

// Usa refreshArt para trocar os campos no objeto da caixa sem reconstruir a prateleira.
export function refreshBoxes(games: Map<string, RetroGame>, data: RetroData) {
  const M = window.Museum;
  if (!games.size || !M?.isActive?.()) return;
  M.refreshArt([...games.keys()], (g: Any) => {
    const game = games.get(String(g.id));
    if (!game) return null;
    const { spine, back, disc, boxFull, ...fields } = museumArt(game, data);
    if (g.title !== fields.title && !spine && !g.spine) g.spine = '\u0000';
    Object.assign(g, fields);
    return { spine, back, disc, boxFull };
  });
}

/** Nível de desempenho do Museu a partir do perfil de fluidez do launcher. */
export const perfLevel = (fluidity: string) => fluidity === 'eco' ? 'low' : fluidity === 'performance' ? 'high' : 'balanced';
