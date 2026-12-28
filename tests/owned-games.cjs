// Jogos da conta que não estão no PC: leitura da resposta, cache por conta e falhas.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');
const mod = {};
new Function('module', 'require', buildSync({ entryPoints: ['src/main/ownedGames.ts'], bundle: true, platform: 'node', write: false }).outputFiles[0].text)(mod, require);
const { OwnedGames, parseOwned } = mod.exports;
const player = '76561197960265741', other = '76561197960265742', key = 'a'.repeat(32);
const body = games => ({ response: { game_count: games.length, games } });

test('aceita só jogos com nome e número válidos e descarta ferramentas', () => {
  const list = parseOwned(body([{ appid: 10, name: 'Jogo \u0000A', playtime_forever: 61.5, rtime_last_played: 5 }, { appid: 11, name: 'Proton 9.0' },
    { appid: -1, name: 'x' }, { appid: 12 }, null, { appid: 228980, name: 'Steamworks' }]));
  assert.deepEqual(list, [{ id: 'steam:10', source: 'steam', store: 'steam', appId: 10, name: 'Jogo  A', installed: false, sizeBytes: 0, playtimeMin: 61, lastPlayed: 5 }]);
  assert.equal(parseOwned({ response: {} }), null);
});

test('cache por conta, chave só no cabeçalho e última lista quando a rede falha', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'owned-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'owned.json');
  let calls = 0, fail = false, now = 1000;
  const request = async (url, opts) => {
    calls++;
    assert.ok(!url.includes(key)); assert.equal(opts.headers['x-webapi-key'], key); assert.equal(opts.redirect, 'error');
    if (fail) throw new Error('sem rede');
    return Response.json(body([{ appid: 10, name: new URL(url).searchParams.get('steamid') }]));
  };
  const service = new OwnedGames(file, request, () => now);
  assert.equal((await service.read(player, null)).status, 'no-key');
  assert.equal((await service.read(player, key)).games[0].name, player);
  assert.equal(service.has(10), true); assert.equal(service.has(11), false);
  await service.read(player, key);
  assert.equal(calls, 1);
  // Outra instância lê o arquivo; sem chave, a lista guardada ainda serve.
  assert.equal((await new OwnedGames(file, request, () => now).read(player, null)).status, 'ok');
  // Só o que está guardado, sem perguntar à Steam, e nunca o de outra conta.
  assert.equal((await new OwnedGames(file, request, () => now).cached(player)).length, 1); assert.deepEqual(await new OwnedGames(file, request, () => now).cached(other), []); assert.equal(calls, 1);
  fail = true; now += 13 * 3600_000;
  assert.equal((await service.read(player, key)).status, 'ok');
  assert.equal((await service.read(other, key)).status, 'unavailable');
  assert.ok(!(await fs.readFile(file, 'utf8')).includes(key));
});

test('perfil privado', async () => {
  const service = new OwnedGames(path.join(os.tmpdir(), 'owned-inexistente', 'x.json'), async () => Response.json({ response: {} }));
  assert.equal((await service.read(player, key)).status, 'private');
});
