// A caixa escolhida na mão: analógico direito ou arrastar com o mouse giram a caixa; parada, ela volta à pose da vitrine.
// Escreve direto no elemento, fora do React: gira a cada quadro sem redesenhar a tela.
import { rightStick } from './input';

const HOME = 22, REST = 5000, SPEED = 230, TILT = 170;
const clamp = (n: number, max: number) => Math.max(-max, Math.min(max, n));

/** Liga o giro na tela da vitrine. Devolve a limpeza. */
export function boxPose(root: HTMLElement) {
  let item: HTMLElement | null = null, x = 0, y = HOME, last = 0, before = 0, frame = 0;
  let drag: { id: number; x: number; y: number; moved: boolean } | null = null, dragged = 0;
  const box = () => item?.querySelector<HTMLElement>('.rp-case') ?? null;

  function release() {
    const el = box();
    if (el && item!.classList.contains('is-held')) {
      // Volta pelo caminho mais curto, mesmo depois de várias voltas.
      const near = ((y - HOME + 180) % 360 + 360) % 360 - 180 + HOME;
      el.style.transform = `rotateX(${x}deg) rotateY(${near}deg)`;
      void el.offsetWidth;
      item!.classList.remove('is-held');
      el.style.transform = '';
    }
    root.classList.remove('is-holding');
    item = null; x = 0; y = HOME; drag = null;
  }
  function turn(dx: number, dy: number, now: number) {
    const current = root.querySelector<HTMLElement>('.rp-item[aria-current]');
    if (!current) return;
    if (current !== item) { release(); item = current; }
    y += dx; x = clamp(x + dy, 88); last = now;
    const el = box();
    if (!el) return;
    item.classList.add('is-held'); root.classList.add('is-holding');
    el.style.transform = `rotateX(${x.toFixed(2)}deg) rotateY(${y.toFixed(2)}deg)`;
  }
  function tick(now: number) {
    frame = requestAnimationFrame(tick);
    const dt = Math.min(50, now - before) / 1000;
    before = now;
    if (item && !item.hasAttribute('aria-current')) release();
    if (document.querySelector('dialog[open], [data-nav-layer]')) return;
    const stick = rightStick();
    // Como empurrar a caixa com o dedo: para a direita ela vira para a direita, para cima mostra embaixo.
    if (stick.x || stick.y) turn(stick.x * Math.abs(stick.x) * SPEED * dt, -stick.y * Math.abs(stick.y) * TILT * dt, now);
    else if (item && !drag && now - last > REST) release();
  }
  const down = (e: PointerEvent) => {
    if (e.button || !(e.target as Element).closest('.rp-item[aria-current] .rp-box')) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
  };
  const move = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 7) return;
    const held = drag;
    turn(dx * .45, -dy * .45, performance.now());
    drag = held; held.moved = true; held.x = e.clientX; held.y = e.clientY;
  };
  const up = () => { if (drag?.moved) dragged = performance.now(); drag = null; };
  // Soltar depois de girar não abre o jogo.
  const click = (e: MouseEvent) => { if (performance.now() - dragged < 80 && e.detail) { e.preventDefault(); e.stopPropagation(); } };
  root.addEventListener('pointerdown', down);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  root.addEventListener('click', click, true);
  frame = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(frame); release();
    root.removeEventListener('pointerdown', down);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    root.removeEventListener('click', click, true);
  };
}
