// Extrai a cor dominante (saturada) de uma capa para o brilho do foco.

const cache = new Map<string, string>();
const listeners = new Map<string, Set<(c: string) => void>>();

export const DEFAULT_GLOW = 'var(--glow-default)';

export function invalidateColor(key: string) {
  cache.delete(key);
}

export function getColor(key: string) {
  return cache.get(key);
}

export function subscribeColor(key: string, cb: (c: string) => void) {
  let set = listeners.get(key);
  if (!set) listeners.set(key, (set = new Set()));
  set.add(cb);
  return () => set!.delete(cb);
}

export function extractColor(key: string, img: HTMLImageElement) {
  if (cache.has(key)) return cache.get(key)!;
  let color = DEFAULT_GLOW;
  try {
    const w = 18;
    const h = 27;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    let r = 0, g = 0, b = 0, total = 0;
    for (let i = 0; i < d.length; i += 4) {
      const R = d[i], G = d[i + 1], B = d[i + 2];
      const max = Math.max(R, G, B);
      const min = Math.min(R, G, B);
      const sat = max ? (max - min) / max : 0;
      const lum = max / 255;
      const weight = sat * sat * (lum > 0.2 ? 1 : 0.15) + 0.002;
      r += R * weight;
      g += G * weight;
      b += B * weight;
      total += weight;
    }
    const [hh, ss] = rgbToHsl(r / total, g / total, b / total);
    color = ss < 0.12 ? DEFAULT_GLOW : `hsl(${Math.round(hh)} ${Math.round(Math.max(ss, 0.7) * 100)}% 60%)`;
  } catch {
    /* imagem sem CORS: mantém padrão */
  }
  cache.set(key, color);
  listeners.get(key)?.forEach((cb) => cb(color));
  return color;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}
