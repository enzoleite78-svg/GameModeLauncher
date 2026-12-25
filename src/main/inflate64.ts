// Deflate64, a variação que o próprio Windows usa ao compactar arquivos com mais de 2 GB em .zip. Nem o Node nem o tar.exe
// a abrem. Só três coisas mudam do Deflate comum: a janela tem 64 KB, o código 285 leva 16 bits e há dois códigos de distância a mais.
const bases = (first: number, n: number, extra: (i: number) => number) => { const at: number[] = []; for (let i = 0, v = first; i < n; v += 2 ** extra(i++)) at.push(v); return at; };
const lenExtra = (i: number) => i < 8 ? 0 : i === 28 ? 16 : (i >> 2) - 1, distExtra = (i: number) => i < 4 ? 0 : (i >> 1) - 1;
const LEN = bases(3, 28, lenExtra).concat(3), DIST = bases(1, 32, distExtra), ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
const WINDOW = 65536, STEP = 256 * 1024, LONGEST = 65538;
const bad = () => new Error('Deflate64 com defeito.');

/** Tabela de 15 bits: código → símbolo e tamanho. */
function table(sizes: ArrayLike<number>) {
  const out = new Uint16Array(32768), next = new Uint16Array(17), count = new Uint16Array(16);
  for (let i = 0; i < sizes.length; i++) count[sizes[i]]++;
  count[0] = 0;
  for (let n = 1; n < 16; n++) next[n + 1] = (next[n] + count[n]) << 1;
  for (let i = 0; i < sizes.length; i++) {
    const n = sizes[i];
    if (!n) continue;
    let code = next[n]++, turned = 0;
    if (code >= 1 << n) throw bad();
    for (let b = 0; b < n; b++) { turned = turned << 1 | code & 1; code >>= 1; }
    for (let at = turned; at < 32768; at += 1 << n) out[at] = i << 4 | n;
  }
  return out;
}
const FIXED = [table(Array.from({ length: 288 }, (_, i) => i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)), table(Array(32).fill(5))];

export async function* inflate64(source: AsyncIterable<Buffer>): AsyncGenerator<Buffer> {
  const more = source[Symbol.asyncIterator]();
  let input: Buffer = Buffer.alloc(0), pos = 0, ended = false, bits = 0, held = 0;
  /** Garante bytes à frente. Depois do fim, zeros: o CRC de quem chama confere o resultado. */
  const fill = async (need: number) => {
    while (!ended && input.length - pos < need) { const r = await more.next(); if (r.done) ended = true; else { input = Buffer.concat([input.subarray(pos), r.value]); pos = 0; } }
    if (ended && pos > input.length + 8) throw bad();
  };
  const take = (n: number) => { while (held < n) { bits |= (input[pos++] ?? 0) << held; held += 8; } const v = bits & (1 << n) - 1; bits >>>= n; held -= n; return v; };
  const symbol = (t: Uint16Array) => { while (held < 15) { bits |= (input[pos++] ?? 0) << held; held += 8; } const v = t[bits & 32767], n = v & 15; if (!n) throw bad(); bits >>>= n; held -= n; return v >> 4; };
  const out = Buffer.allocUnsafe(WINDOW + STEP + LONGEST);
  let at = 0, sent = 0;
  const flush = () => {
    const part = Buffer.from(out.subarray(sent, at)), keep = Math.min(at, WINDOW);
    out.copyWithin(0, at - keep, at); at = sent = keep;
    return part;
  };
  try {
    for (let last = 0; !last;) {
      await fill(1024);
      last = take(1);
      const kind = take(2);
      if (kind === 0) {
        take(held % 8);
        let left = take(8) | take(8) << 8; const check = take(8) | take(8) << 8;
        if ((left ^ check) !== 0xffff) throw bad();
        while (left) {
          if (held) { out[at++] = take(8); left--; } else {
            await fill(1);
            const n = Math.min(left, input.length - pos);
            if (n <= 0) throw bad();
            input.copy(out, at, pos, pos + n); at += n; pos += n; left -= n;
          }
          if (at - sent >= STEP) yield flush();
        }
        continue;
      }
      let [codes, dists] = FIXED;
      if (kind === 3) throw bad();
      if (kind === 2) {
        const n = take(5) + 257, d = take(5) + 1, short = new Uint8Array(19), sizes = new Uint8Array(n + d);
        for (let i = 0, c = take(4) + 4; i < c; i++) short[ORDER[i]] = take(3);
        const t = table(short);
        for (let i = 0; i < n + d;) {
          const s = symbol(t);
          if (s < 16) { sizes[i++] = s; continue; }
          if (s === 16 && !i) throw bad();
          const v = s === 16 ? sizes[i - 1] : 0, r = s === 16 ? 3 + take(2) : s === 17 ? 3 + take(3) : 11 + take(7);
          if (i + r > n + d) throw bad();
          sizes.fill(v, i, i += r);
        }
        codes = table(sizes.subarray(0, n)); dists = table(sizes.subarray(n));
      }
      for (;;) {
        if (input.length - pos < 16) await fill(16);
        const s = symbol(codes);
        if (s < 256) out[at++] = s;
        else if (s === 256) break;
        else {
          if (s > 285) throw bad();
          const n = LEN[s - 257] + take(lenExtra(s - 257)), d = symbol(dists), far = DIST[d] + take(distExtra(d));
          if (far > at) throw bad();
          for (const end = at + n; at < end; at++) out[at] = out[at - far];
        }
        if (at - sent >= STEP) yield flush();
      }
    }
    if (at > sent) yield flush();
  } finally { await more.return?.(); }
}
