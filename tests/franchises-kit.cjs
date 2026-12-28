// Apoio dos testes das franquias: um arquivo de dados da Steam inventado. Cada jogo é [id, nome, franquia, estúdio, data].
/** appinfo no formato de um arquivo só, com as chaves no próprio lugar. */
exports.appinfo = function(apps) {
  const str = s => Buffer.concat([Buffer.from(s), Buffer.from([0])]), obj = o => Buffer.concat([...Object.entries(o).map(([k, v]) => typeof v === 'object' ? Buffer.concat([Buffer.from([0]), str(k), obj(v)]) : typeof v === 'number' ? (() => { const n = Buffer.alloc(4); n.writeInt32LE(v); return Buffer.concat([Buffer.from([2]), str(k), n]); })() : Buffer.concat([Buffer.from([1]), str(k), str(v)])), Buffer.from([8])]);
  const head = Buffer.alloc(8); head.writeUInt32LE(0x07564428);
  return Buffer.concat([head, ...apps.map(([id, name, series, studio, date]) => { const body = obj({ appinfo: { common: { name, type: 'Game', original_release_date: date, associations: { 0: { type: 'developer', name: studio }, ...(series && { 1: { type: 'franchise', name: series } }) } } } }), h = Buffer.alloc(68); h.writeUInt32LE(id); h.writeUInt32LE(60 + body.length, 4); return Buffer.concat([h, body]); }), Buffer.alloc(4)]);
};
