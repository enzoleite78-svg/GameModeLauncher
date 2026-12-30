// Foto de fundo da Biblioteca. O arquivo é aberto uma vez, fora da linha da interface, e vira uma imagem do tamanho da tela:
// depois disso, uma foto de 100 megapixels pesa o mesmo que uma pequena.
export const photoChanged = () => window.dispatchEvent(new Event('library-photo-changed'));

let kept: { id: string; canvas: Promise<HTMLCanvasElement> } | undefined;

async function open(id: string) {
  const url = 'gameimg://library/photo/' + id;
  const answer = await fetch(url);
  if (!answer.ok) throw new Error('foto');
  const blob = await answer.blob(), local = URL.createObjectURL(blob);
  try {
    // O tamanho já vem com a foto em pé, como o celular gravou.
    const img = new Image();
    await new Promise((done, fail) => { img.onload = done; img.onerror = fail; img.src = local; });
    const w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h) throw new Error('foto');
    const screenW = screen.width * devicePixelRatio, screenH = screen.height * devicePixelRatio;
    const scale = Math.min(1, Math.max(screenW / w, screenH / h), 7680 / Math.max(w, h));
    const width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale));
    const bitmap = await createImageBitmap(blob, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' });
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
    bitmap.close();
    return canvas;
  } finally { URL.revokeObjectURL(local); }
}

/** A mesma imagem serve para todas as visitas à Biblioteca. Só a foto atual fica guardada. */
export function libraryPhoto(id: string) {
  if (kept?.id !== id) {
    const canvas = open(id);
    kept = { id, canvas };
    canvas.catch(() => { if (kept?.canvas === canvas) kept = undefined; });
  }
  return kept.canvas;
}
