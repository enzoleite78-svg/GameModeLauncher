// Apoio: compactados montados byte a byte, para testar também o que nenhum programa honesto gera.
const zlib = require('node:zlib');
const crc = b => zlib.crc32(b) >>> 0;
const u16 = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; }, u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; }, u64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
/** entries: { name, data?, link?, raw? (nome em bytes), utf8? (padrão true), deflate?, method?, password?, fake? (tamanho mentido) } */
exports.zip = (entries, { zip64 = false, comment = '' } = {}) => {
  const out = [], dir = []; let at = 0;
  for (const e of entries) {
    const folder = e.name.endsWith('/'), data = Buffer.from(e.link ?? e.data ?? ''), name = e.raw ?? Buffer.from(e.name), body = e.deflate ? zlib.deflateRawSync(data) : data;
    const flags = (e.utf8 === false ? 0 : 0x800) | (e.password ? 1 : 0), method = e.method ?? (e.deflate ? 8 : 0), size = e.fake ?? data.length;
    const x = zip64 ? Buffer.concat([u16(1), u16(16), u64(size), u64(body.length)]) : Buffer.alloc(0), n = v => zip64 ? 0xffffffff : v;
    const local = Buffer.concat([u32(0x04034b50), u16(45), u16(flags), u16(method), u32(0x5a210000), u32(crc(data)), u32(n(body.length)), u32(n(size)), u16(name.length), u16(x.length), name, x]);
    const y = zip64 ? Buffer.concat([u16(1), u16(24), u64(size), u64(body.length), u64(at)]) : x, mode = e.link ? 0o120777 : folder ? 0o40755 : 0o100644;
    dir.push(Buffer.concat([u32(0x02014b50), u16(3 << 8 | 45), u16(45), u16(flags), u16(method), u32(0x5a210000), u32(crc(data)), u32(n(body.length)), u32(n(size)), u16(name.length), u16(y.length), u16(0), u16(0), u16(0), u32((mode << 16 | (folder ? 16 : 0)) >>> 0), u32(n(at)), name, y]));
    out.push(local, body); at += local.length + body.length;
  }
  const d = Buffer.concat(dir), end = [];
  if (zip64) end.push(u32(0x06064b50), u64(44), u16(45), u16(45), u32(0), u32(0), u64(entries.length), u64(entries.length), u64(d.length), u64(at), u32(0x07064b50), u32(0), u64(at + d.length), u32(1));
  end.push(u32(0x06054b50), u16(0), u16(0), u16(zip64 ? 0xffff : entries.length), u16(zip64 ? 0xffff : entries.length), u32(zip64 ? 0xffffffff : d.length), u32(zip64 ? 0xffffffff : at), u16(comment.length), Buffer.from(comment));
  return Buffer.concat([...out, d, ...end]);
};
const vint = n => { n = BigInt(n); const o = []; do { let b = Number(n & 127n); n >>= 7n; if (n) b |= 128; o.push(b); } while (n); return Buffer.from(o); };
/** RAR 5 sem compressão. Em cada item: { name, data, link }. locked = cabeçalho cifrado. */
exports.rar5 = (entries, { locked = false, volume } = {}) => {
  const block = body => { const h = Buffer.concat([vint(body.length), body]); return Buffer.concat([u32(crc(h)), h]); }, out = [Buffer.from('526172211a070100', 'hex')];
  if (locked) out.push(block(Buffer.concat([vint(4), vint(0), vint(0), vint(0), Buffer.from([15]), Buffer.alloc(16)])));
  out.push(block(Buffer.concat([vint(1), vint(0), volume === undefined ? vint(0) : volume ? Buffer.concat([vint(3), vint(volume)]) : vint(1)])));
  for (const e of entries) {
    const folder = e.name.endsWith('/'), data = Buffer.from(e.data ?? ''), name = Buffer.from(folder ? e.name.slice(0, -1) : e.name);
    const link = e.link ? (t => Buffer.concat([vint(t.length + 0), t]))(Buffer.concat([vint(5), vint(e.hard ? 4 : 1), vint(0), vint(Buffer.byteLength(e.link)), Buffer.from(e.link)])) : null;
    const pass = e.password ? (t => Buffer.concat([vint(t.length), t]))(Buffer.concat([vint(1), vint(0), vint(0), Buffer.from([15]), Buffer.alloc(32)])) : null, extra = link ?? pass;
    out.push(block(Buffer.concat([vint(2), vint((extra ? 1 : 0) | (folder ? 0 : 2)), ...(extra ? [vint(extra.length)] : []), ...(folder ? [] : [vint(data.length)]), vint(folder ? 1 : 4), vint(e.fake ?? data.length), vint(folder ? 16 : 32), ...(folder ? [] : [u32(crc(data))]), vint((e.method ?? 0) << 7), vint(0), vint(name.length), name, ...(extra ? [extra] : [])])), folder ? Buffer.alloc(0) : data);
  }
  out.push(block(Buffer.concat([vint(5), vint(0), vint(0)])));
  return Buffer.concat(out);
};
/** RAR 4 sem compressão (método 0x30). */
exports.rar4 = (entries, { volume = false } = {}) => {
  const block = (type, flags, rest, add) => { const h = Buffer.concat([Buffer.from([type]), u16(flags), u16(7 + rest.length), rest]); return Buffer.concat([u16(crc(h) & 0xffff), h, add ?? Buffer.alloc(0)]); }, out = [Buffer.from('526172211a0700', 'hex'), block(0x73, volume ? 0x101 : 0, Buffer.alloc(6))];
  for (const e of entries) {
    const folder = e.name.endsWith('/'), data = Buffer.from(e.data ?? ''), name = Buffer.from((folder ? e.name.slice(0, -1) : e.name).replaceAll('/', '\\'));
    out.push(block(0x74, 0x8000 | (folder ? 0xe0 : 0) | (e.password ? 4 : 0), Buffer.concat([u32(data.length), u32(e.fake ?? data.length), Buffer.from([2]), u32(crc(data)), u32(0x5a210000), Buffer.from([20, 0x30]), u16(name.length), u32(folder ? 16 : 32), name]), data));
  }
  out.push(block(0x7b, 0x4000, Buffer.alloc(0)));
  return Buffer.concat(out);
};
/** 7z sem compressão, um bloco só. */
exports.sevenZip = entries => {
  const num = n => { if (n < 0x80) return Buffer.from([n]); const b = Buffer.alloc(9); b[0] = 0xff; b.writeBigUInt64LE(BigInt(n), 1); return b; };
  const files = entries.map(e => ({ ...e, folder: e.name.endsWith('/'), data: Buffer.from(e.data ?? '') })), full = files.filter(f => f.data.length), body = Buffer.concat(full.map(f => f.data)), empty = files.map(f => !f.data.length);
  const bits = list => { const b = Buffer.alloc(Math.ceil(list.length / 8)); list.forEach((v, i) => { if (v) b[i >> 3] |= 0x80 >> (i & 7); }); return b; }, prop = (id, b) => Buffer.concat([Buffer.from([id]), num(b.length), b]);
  const names = Buffer.concat([Buffer.from([0]), ...files.map(f => Buffer.from((f.folder ? f.name.slice(0, -1) : f.name) + '\0', 'utf16le'))]);
  const attrs = Buffer.concat([Buffer.from([1, 0]), ...files.map(f => u32(f.link ? ((0o120777 << 16 | 0x8000) >>> 0) : f.folder ? 16 : 32))]);
  const head = Buffer.concat([Buffer.from([1, 4, 6]), num(0), num(1), Buffer.from([9]), num(body.length), Buffer.from([0]),
    Buffer.from([7, 11, 1, 0, 1, 1, 0, 12]), num(body.length), Buffer.from([0]),
    Buffer.from([8, 13]), num(full.length), Buffer.from([9]), ...full.slice(0, -1).map(f => num(f.data.length)), Buffer.from([10, 1]), ...full.map(f => u32(crc(f.data))), Buffer.from([0, 0]),
    Buffer.from([5]), num(files.length), prop(14, bits(empty)), prop(15, bits(files.filter((_, i) => empty[i]).map(f => !f.folder))), prop(17, names), prop(21, attrs), Buffer.from([0, 0])]);
  const start = Buffer.concat([u64(body.length), u64(head.length), u32(crc(head))]);
  return Buffer.concat([Buffer.from('377abcaf271c0004', 'hex'), u32(crc(start)), start, body, head]);
};
