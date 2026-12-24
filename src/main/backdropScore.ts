// Nota de um fundo (v1.8): quanto da área que aparece na tela tem desenho de verdade.
// Um banner largo da loja, cortado para a TV, muitas vezes deixa só um degradê vazio no meio.

/** Amostra pequena (`w` × `h`, 4 bytes por ponto, em qualquer ordem de cor) já cortada como na tela. */
export function backdropScore(pixels: Uint8Array, w: number, h: number) {
  const cols = 8, rows = 5;
  let filled = 0, bright = 0, color = 0, total = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x0 = Math.floor(c * w / cols), x1 = Math.floor((c + 1) * w / cols), y0 = Math.floor(r * h / rows), y1 = Math.floor((r + 1) * h / rows);
    let n = 0, sum = 0, square = 0, sat = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * w + x) * 4, a = pixels[i], b = pixels[i + 1], d = pixels[i + 2], light = (a + 2 * b + d) / 4;
      n++; sum += light; square += light * light; sat += Math.max(a, b, d) - Math.min(a, b, d);
    }
    if (!n) continue;
    const mean = sum / n, spread = Math.sqrt(Math.max(0, square / n - mean * mean));
    // À esquerda e embaixo ficam o texto e as capas, sobre uma sombra: ali o desenho quase não aparece.
    const weight = (c < 3 ? .5 : 1) * (r === rows - 1 ? .5 : 1);
    filled += weight * Math.min(1, spread / 14); bright += weight * Math.min(1, mean / 45); color += weight * Math.min(1, sat / n / 60); total += weight;
  }
  return total ? (filled * .7 + bright * .15 + color * .15) / total : 0;
}
/** A arte nova precisa ser claramente melhor para tomar o lugar da original. */
export const better = (next: number, now: number | null) => now === null ? next > .2 : next > now + .06;
