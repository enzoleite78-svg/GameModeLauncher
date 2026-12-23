const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const { load, world } = require('./cloud-kit.cjs');
test('Fundo do Wii U e do 3DS: só imagem de verdade, uma por console, e volta ao padrão', async () => {
  const { ScreenArt } = load(['screenArt']), w = world();
  try {
    const dir = w.at('fundos'), a = new ScreenArt(dir), png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(9)]);
    assert.deepEqual(a.all, { wiiu: '', '3ds': '', ds: '' });
    await assert.rejects(a.save('wiiu', Buffer.from('texto')), /PNG/); assert.throws(() => fs.readdirSync(dir));
    await a.save('wiiu', png); const first = a.url('wiiu'); await a.save('wiiu', png); assert.notEqual(a.url('wiiu'), first); assert.equal(fs.readdirSync(dir).length, 1);
    assert.equal(new ScreenArt(dir).url('wiiu'), a.url('wiiu'), 'lembra ao reabrir');
    assert.equal((await a.serve(new URL(a.url('wiiu')))).status, 200); assert.equal((await a.serve(new URL(first))).status, 404); assert.equal((await a.serve(new URL('gameimg://screen/..%2Fcatalog.json'))).status, 404);
    assert.equal(await a.serve(new URL('gameimg://avatar/self')), null);
    await assert.rejects(a.clear('ps2'), /inválido/); await a.clear('wiiu'); assert.deepEqual([a.url('wiiu'), fs.readdirSync(dir)], ['', []]);
  } finally { w.end(); }
});
