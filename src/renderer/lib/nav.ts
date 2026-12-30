// Navegação espacial: escolhe o próximo elemento focável na direção pedida
// usando a geometria na tela. Elementos focáveis têm o atributo `data-nav`.
// `data-nav-group="x"` agrupa itens (ex.: uma fileira); ao entrar num grupo,
// o foco volta para o último item focado nele.
// `data-nav-line` marca uma barra: para os lados, o foco passa por todos os botões dela, na ordem,
// mesmo os que estão fora da parte visível da fila.
// `data-nav-layer` marca uma camada modal: só o que está na última camada navega.

export type Dir = 'up' | 'down' | 'left' | 'right';

const groupMemory = new Map<string, string>();

export function navRoot(): ParentNode {
  const layers = document.querySelectorAll('[data-nav-layer]');
  return layers.length ? layers[layers.length - 1] : document;
}

export function focusables(root: ParentNode = navRoot()): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('[data-nav]')].filter(
    (el) => !el.hasAttribute('disabled') && el.getClientRects().length > 0,
  );
}

export function focusEl(el: HTMLElement | null | undefined, smooth = true) {
  if (!el || el.hasAttribute('disabled')) return false;
  el.focus({ preventScroll: true });
  revealEl(el, smooth);
  return true;
}

/** Mantém o elemento visível dentro do seu contêiner rolável. */
export function revealEl(el: HTMLElement, smooth = true) {
  el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: smooth ? 'smooth' : 'instant' });
}

export function focusFirst(root?: ParentNode, smooth = true) {
  const list = focusables(root);
  const preferred = list.find((el) => el.hasAttribute('data-nav-default'));
  return focusEl(preferred ?? list[0], smooth);
}

export function focusByKey(key: string, smooth = true) {
  const el = navRoot().querySelector<HTMLElement>(`[data-nav-key="${CSS.escape(key)}"]`);
  return focusEl(el, smooth);
}

// ---- Memória de foco por tela: ao voltar, o foco volta onde estava ----
const screenMemory = new Map<string, string>();
let activeScreen = '';

export function enterScreen(screen: string, fallbackKey?: string) {
  activeScreen = screen;
  const saved = screenMemory.get(screen);
  if (saved && focusByKey(saved, false)) return;
  if (fallbackKey && focusByKey(fallbackKey, false)) return;
  focusFirst(undefined, false);
}

/** O foco se perdeu (a janela onde ele estava sumiu): volta ao último item da tela atual. */
export const restoreFocus = () => enterScreen(activeScreen);

document.addEventListener('focusin', (e) => {
  if ((e.target as HTMLElement).closest('dialog')) return;
  const key = (e.target as HTMLElement)?.dataset?.navKey;
  // Itens da barra superior não contam: ao voltar, o foco vai para o conteúdo
  if (key && activeScreen && !/^(tab|mode)-/.test(key)) screenMemory.set(activeScreen, key);
});

function current(): HTMLElement | null {
  const a = document.activeElement as HTMLElement | null;
  return a && a.hasAttribute('data-nav') ? a : null;
}

// Uma grade virtual pode precisar montar o destino antes de transferir o foco.
type GridMove = (key: string, dir: Dir) => boolean | undefined;
// Uma grade em diálogo pode cobrir a Biblioteca. Ao fechar, devolve a navegação à grade anterior.
const gridMoves: GridMove[] = [];

export function registerGridMove(handler: GridMove) {
  gridMoves.push(handler);
  return () => {
    const i = gridMoves.indexOf(handler);
    if (i >= 0) gridMoves.splice(i, 1);
  };
}

export function rememberedKey(screen: string) {
  return screenMemory.get(screen);
}

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;
interface Scroller { el: HTMLElement; x: boolean; y: boolean }

/** Áreas roláveis em volta de um elemento, da mais próxima à mais distante. Só as que têm mesmo o que rolar. */
function scrollFinder() {
  const known = new Map<HTMLElement, Scroller[]>();
  const around = (el: HTMLElement): Scroller[] => {
    const parent = el.parentElement;
    if (!parent) return [];
    const old = known.get(parent);
    if (old) return old;
    const x = parent.scrollWidth > parent.clientWidth + 2, y = parent.scrollHeight > parent.clientHeight + 2;
    const style = x || y ? getComputedStyle(parent) : null, rolls = (v?: string) => v === 'auto' || v === 'scroll';
    const here = { el: parent, x: x && rolls(style?.overflowX), y: y && rolls(style?.overflowY) };
    const all = here.x || here.y ? [here, ...around(parent)] : around(parent);
    known.set(parent, all);
    return all;
  };
  return around;
}

/** O que aparece da caixa dentro das áreas roláveis. null = está todo escondido pela rolagem. */
function clip(box: Box, areas: Scroller[]): Box | null {
  let { left, right, top, bottom } = box;
  for (const { el } of areas) {
    const a = el.getBoundingClientRect();
    left = Math.max(left, a.left); right = Math.min(right, a.right); top = Math.max(top, a.top); bottom = Math.min(bottom, a.bottom);
  }
  return right - left > 1 && bottom - top > 1 ? { left, right, top, bottom } : null;
}

export function move(dir: Dir): boolean {
  const cur = current();
  const gridMove = gridMoves.at(-1);
  if (cur?.dataset.navGroup === 'grid' && gridMove) {
    const handled = gridMove(cur.dataset.navKey!, dir);
    if (handled !== undefined) return handled;
  }
  const list = focusables();
  if (!cur || !list.includes(cur)) return focusFirst();

  // Caminho explícito: data-nav-up="chave" (também -down/-left/-right)
  const forced = cur.getAttribute(`data-nav-${dir}`);
  if (forced && focusByKey(forced)) return true;

  const r = cur.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const horizontal = dir === 'left' || dir === 'right';
  const line = horizontal && cur.closest('[data-nav-line]');
  if (line) {
    const items = list.filter(el => line.contains(el)), next = items[items.indexOf(cur) + (dir === 'right' ? 1 : -1)];
    if (next) return focusEl(next);
  }
  const sign = dir === 'right' || dir === 'down' ? 1 : -1;

  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  // O próximo da mesma área rolável, mesmo ainda escondido pela rolagem.
  let inside: HTMLElement | null = null;
  let insideScore = Infinity;

  // O que outra área rolável esconde não conta: na conta da geometria, estaria por baixo dos botões vizinhos.
  // Se ela não mostra nenhum botão, contam os escondidos, para dar para entrar nela.
  const around = scrollFinder();
  const own = around(cur).find(s => horizontal ? s.x : s.y)?.el;
  const showing = new Set<HTMLElement>();
  const places = list.filter(el => el !== cur).map(el => {
    const areas = around(el).filter(s => !s.el.contains(cur)), full = el.getBoundingClientRect(), box = clip(full, areas);
    if (box) for (const s of areas) showing.add(s.el);
    return { el, areas, full, box };
  });

  for (const { el, areas, full, box } of places) {
    if (horizontal && cur.dataset.navGroup?.startsWith('home-') && cur.dataset.navGroup !== el.dataset.navGroup) continue;
    if (!box && areas.some(s => showing.has(s.el))) continue;
    const b = box ?? full;
    const bx = (b.left + b.right) / 2;
    const by = (b.top + b.bottom) / 2;
    // O candidato precisa começar depois do centro do item atual. Usar a borda
    // (e não o centro) evita erro quando o item focado está ampliado (scale).
    const ahead =
      dir === 'right' ? b.left >= cx : dir === 'left' ? b.right <= cx : dir === 'down' ? b.top >= cy : b.bottom <= cy;
    if (!ahead) continue;
    const primary = Math.max(0, (horizontal ? bx - cx : by - cy) * sign);
    // Distância no eixo perpendicular: zero se os retângulos se sobrepõem
    const gap = horizontal
      ? Math.max(0, Math.max(b.top, r.top) - Math.min(b.bottom, r.bottom))
      : Math.max(0, Math.max(b.left, r.left) - Math.min(b.right, r.right));
    const ortho = horizontal ? Math.abs(by - cy) : Math.abs(bx - cx);
    const score = primary + gap * 4 + ortho * (horizontal ? 0.6 : 0.35);
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
    if (!gap && score < insideScore && own?.contains(el)) {
      insideScore = score;
      inside = el;
    }
  }
  // Só se sai de uma lista ou fila rolável depois do último item dela.
  if (inside && !own?.contains(best)) best = inside;
  if (!best) return false;

  // Entrando num grupo vindo de fora: volta para o item lembrado
  const group = best.dataset.navGroup;
  if (group && cur.dataset.navGroup !== group) {
    const remembered = groupMemory.get(group);
    if (remembered) best = list.find(el => el.dataset.navGroup === group && el.dataset.navKey === remembered) ?? best;
  }
  return focusEl(best);
}

export function activate() {
  const cur = current();
  if (!cur || !navRoot().contains(cur)) return false;
  cur.click();
  return true;
}

// Lembra o último item focado por grupo
document.addEventListener('focusin', (e) => {
  const el = e.target as HTMLElement;
  const group = el?.dataset?.navGroup;
  if (group && el.dataset.navKey) groupMemory.set(group, el.dataset.navKey);
});
