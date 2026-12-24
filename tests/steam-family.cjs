// Família da Steam: licenças, pacotes e nomes de mentira, nos mesmos formatos da Steam.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');
const mod = {};
new Function('module', 'require', buildSync({ entryPoints: ['src/main/steamFamily.ts'], bundle: true, platform: 'node', write: false }).outputFiles[0].text)(mod, require);
const { SteamFamily, readLicenses, readPackages, unlock } = mod.exports;
const ME = 1099, u32 = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((x, i) => b.writeUInt32LE(x, i * 4)); return b; };
const vi = n => { const o = []; do { o.push(n % 128 | (n > 127 ? 128 : 0)); n = Math.floor(n / 128); } while (n); return Buffer.from(o); };
const kv = o => Buffer.concat([...Object.entries(o).map(([k, v]) => Buffer.concat([Buffer.from([typeof v === 'object' ? 0 : typeof v === 'string' ? 1 : 2]), Buffer.from(k + '\0'), typeof v === 'object' ? kv(v) : typeof v === 'string' ? Buffer.from(v + '\0') : u32(v)])), Buffer.from([8])]);
const license = (id, owner) => { const b = Buffer.concat([vi(8), vi(id), vi(2 * 8 + 5), u32(1), vi(12 * 8), vi(owner)]); return Buffer.concat([vi(2 * 8 + 2), vi(b.length), b]); };
const licenses = (...rows) => unlock(Buffer.concat([vi(8), vi(1), ...rows.map(r => license(...r)), u32(0)]), ME); // embaralhar e desembaralhar é a mesma conta
const packages = (packs, magic = 0x06565528) => Buffer.concat([u32(magic, 1), ...Object.entries(packs).map(([id, apps]) => Buffer.concat([u32(Number(id)), Buffer.alloc((magic & 255) === 0x28 ? 32 : 24), kv({ [id]: { packageid: Number(id), appids: Object.fromEntries(apps.map((a, i) => [i, a])) } })])), u32(0xffffffff)]);
const info = apps => Buffer.concat([u32(0x07564428, 1), ...apps.map(([id, common]) => { const d = Buffer.concat([Buffer.alloc(60), kv({ appinfo: { common } })]); return Buffer.concat([u32(id, d.length), d]); }), u32(0)]);

test('família: só o que é de outra pessoa, com nome, sem DLC, ferramenta ou jogo que não se empresta', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'familia-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (f, b) => { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, b); };
  let account = String(ME); const family = new SteamFamily(() => dir, () => account);
  assert.equal(await family.read(), null, 'sem arquivos');
  put('userdata/1099/config/licensecache', licenses([1, ME], [2, 555], [3, 777]));
  put('appcache/packageinfo.vdf', packages({ 1: [10, 20], 2: [20, 30, 31, 32], 3: [33, 34], 9: [99] }));
  put('appcache/appinfo.vdf', info([[10, { name: 'Meu', type: 'Game' }], [20, { name: 'Dos dois', type: 'game' }], [30, { name: 'Emprestado', type: 'Game' }], [31, { name: 'Emprestado DLC', type: 'DLC' }], [32, { name: 'Alguma Soundtrack', type: 'Game' }], [33, { name: 'Só do dono', type: 'Game', exfgls: '1' }], [34, { name: 'Outro\u0001 jogo', type: 'game' }]]));
  const r = await family.read();
  assert.deepEqual([...r.ids].sort(), [30, 31, 32, 33, 34], 'o que também é meu não conta como da família');
  assert.deepEqual(r.games.map(g => [g.id, g.name, g.installed, g.family]), [['steam:30', 'Emprestado', false, true], ['steam:34', 'Outro  jogo', false, true]]);
  assert.equal(family.has(30), true); assert.equal(family.has(10), false); assert.equal(family.has(33), false);
  assert.equal(await family.read(), r, 'nada mudou: não lê de novo');
  account = '../x'; assert.equal(await family.read(), null); account = '1100'; assert.equal(await family.read(), null, 'outra conta');
  account = String(ME); put('userdata/1099/config/licensecache', Buffer.from('formato que não conheço')); assert.equal(await family.read(), null);
});
test('família: formatos antigos e estranhos não travam', () => {
  assert.deepEqual([...readPackages(packages({ 7: [1, 2] }, 0x06565527), new Set([7]))], [[7, [1, 2]]]);
  assert.throws(() => readPackages(u32(1, 2, 3), new Set()));
  assert.deepEqual(readLicenses(licenses([5, ME], [6, 4_000_000_000]), ME), [{ id: 5, shared: false }, { id: 6, shared: true }]);
});
