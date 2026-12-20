import { dll } from './dll';

// A união de INPUT começa após o discriminador e o alinhamento do ponteiro.
const send = dll('user32')?.('SendInput', 'uint32', 'uint32', 'void *', 'int');
export const inputAvailable = !!send;
const size = process.arch === 'ia32' ? 28 : 40;
const offset = size === 28 ? 4 : 8;

export function mouse(flags: number, x = 0, y = 0, data = 0) {
  const buffer = Buffer.alloc(size);
  [x, y, data, flags].forEach((value, i) => buffer.writeInt32LE(value, offset + i * 4));
  return send?.(1, buffer, size) === 1;
}

const keys: Record<string, number> = {
  Enter: 13, Backspace: 8, Tab: 9, Left: 37, Up: 38, Right: 39, Down: 40, Escape: 27,
};

// A ponte aceita uma tecla da lista ou um caractere. Emite pressionar e soltar
// na mesma chamada para preservar a ordem das duas unidades UTF-16 de um emoji.
export function typeKey(token: string) {
  const vk = Object.hasOwn(keys, token) ? keys[token] : 0;
  if (!vk && (token.length > 2 || [...token].length !== 1 || token.charCodeAt(0) < 32)) return false;
  const count = vk ? 2 : token.length * 2;
  const buffer = Buffer.alloc(count * size);
  for (let i = 0; i < count; i++) {
    const base = i * size;
    buffer.writeUInt32LE(1, base);
    buffer.writeUInt16LE(vk, base + offset);
    if (!vk) buffer.writeUInt16LE(token.charCodeAt(i >> 1), base + offset + 2);
    buffer.writeUInt32LE((vk ? 0 : 4) | (i % 2) * 2, base + offset + 4);
  }
  return send?.(count, buffer, size) === count;
}
