// ZIP dos pacotes da nuvem (v1.7). Escreve e lê em fluxo, sem ZIP64: a pasta de saves tem limite de 2 GB.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { crc32, createDeflateRaw, createInflateRaw } from 'node:zlib';

const LIMIT = 0xffff_fffe;

/** Grava os arquivos num ZIP e confere o SHA-256 de cada um enquanto lê. */
export async function writeZip(target: string, entries: { name: string; file: string; sha256: string }[]) {
  const out = await fs.open(target, 'w');
  const central: Buffer[] = [];
  let at = 0;
  const put = async (b: Buffer) => { await out.write(b, 0, b.length, at); at += b.length; };
  try {
    for (const { name, file, sha256 } of entries) {
      const label = Buffer.from(name, 'utf8'), start = at;
      const head = Buffer.alloc(30);
      head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x800, 6); head.writeUInt16LE(8, 8); head.writeUInt16LE(0x21, 12);
      head.writeUInt16LE(label.length, 26);
      await put(head); await put(label);
      const hash = createHash('sha256');
      let crc = 0, size = 0, packed = 0;
      const deflate = createDeflateRaw();
      await pipeline(createReadStream(file), async function* (source) {
        for await (const chunk of source as AsyncIterable<Buffer>) { hash.update(chunk); crc = crc32(chunk, crc); size += chunk.length; yield chunk; }
      }, deflate, async source => { for await (const chunk of source as AsyncIterable<Buffer>) { packed += chunk.length; await put(chunk); } });
      if (hash.digest('hex') !== sha256) throw new Error('O save mudou durante o envio. Feche o jogo e tente de novo.');
      if (at > LIMIT || size > LIMIT) throw new Error('Os saves são grandes demais para a nuvem.');
      head.writeUInt32LE(crc >>> 0, 14); head.writeUInt32LE(packed, 18); head.writeUInt32LE(size, 22);
      await out.write(head, 0, 30, start);
      const row = Buffer.alloc(46);
      row.writeUInt32LE(0x02014b50, 0); row.writeUInt16LE(20, 4); head.copy(row, 6, 4, 30); row.writeUInt32LE(start, 42);
      central.push(row, label);
    }
    const dir = Buffer.concat(central), end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
    if (entries.length > 0xfffe) throw new Error('Arquivos demais.');
    await put(dir); await put(end);
    await out.sync();
  } finally { await out.close(); }
}

interface Entry { method: number; packed: number; size: number; offset: number; flags: number; time: Date }
/** Índice de um ZIP. A lista fica no fim do arquivo. */
export async function readZip(file: string) {
  const handle = await fs.open(file, 'r');
  try {
    const { size } = await handle.stat(), tail = Buffer.alloc(Math.min(size, 65_557));
    await handle.read(tail, 0, tail.length, size - tail.length);
    const e = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
    if (e < 0) throw new Error('A cópia da nuvem está estragada.');
    const count = tail.readUInt16LE(e + 10), length = tail.readUInt32LE(e + 12), start = tail.readUInt32LE(e + 16);
    if (start + length > size || count === 0xffff) throw new Error('A cópia da nuvem está estragada.');
    const dir = Buffer.alloc(length), map = new Map<string, Entry>();
    await handle.read(dir, 0, length, start);
    for (let i = 0, n = 0; n < count; n++) {
      if (i + 46 > length || dir.readUInt32LE(i) !== 0x02014b50) throw new Error('A cópia da nuvem está estragada.');
      const name = dir.readUInt16LE(i + 28), time = dir.readUInt16LE(i + 12), date = dir.readUInt16LE(i + 14);
      map.set(dir.toString('utf8', i + 46, i + 46 + name).replace(/\\/g, '/'), { flags: dir.readUInt16LE(i + 8), method: dir.readUInt16LE(i + 10),
        packed: dir.readUInt32LE(i + 20), size: dir.readUInt32LE(i + 24), offset: dir.readUInt32LE(i + 42),
        time: new Date(1980 + (date >> 9), (date >> 5 & 15) - 1, date & 31, time >> 11, time >> 5 & 63, (time & 31) * 2) });
      i += 46 + name + dir.readUInt16LE(i + 30) + dir.readUInt16LE(i + 32);
    }
    return map;
  } finally { await handle.close(); }
}

/** Tira um arquivo do ZIP e confere tamanho e SHA-256. */
export async function extract(zip: string, entry: Entry, target: string, expected: { sha256: string; size: number }) {
  if (entry.flags & 1 || entry.method !== 0 && entry.method !== 8 || entry.size !== expected.size) throw new Error('A cópia da nuvem está estragada.');
  const handle = await fs.open(zip, 'r');
  let data: number;
  try {
    const head = Buffer.alloc(30);
    await handle.read(head, 0, 30, entry.offset);
    if (head.readUInt32LE(0) !== 0x04034b50) throw new Error('A cópia da nuvem está estragada.');
    data = entry.offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
  } finally { await handle.close(); }
  const hash = createHash('sha256');
  let size = 0;
  // O tamanho anunciado é o teto: um pacote estragado não enche o disco.
  const check = new Transform({ transform(chunk: Buffer, _, done) {
    size += chunk.length;
    hash.update(chunk);
    done(size > expected.size ? new Error('A cópia da nuvem está estragada.') : null, chunk);
  } });
  if (!entry.packed) await fs.writeFile(target, '');
  else {
    const source = createReadStream(zip, { start: data, end: data + entry.packed - 1 }), sink = createWriteStream(target);
    if (entry.method === 8) await pipeline(source, createInflateRaw(), check, sink); else await pipeline(source, check, sink);
  }
  if (size !== expected.size || hash.digest('hex') !== expected.sha256) throw new Error('A cópia da nuvem está estragada.');
}
