// Depois de npm run build: pack do usuário servido pelo gameimg, decodificável e com fallback.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function wav() {
  const samples = 400, data = Buffer.alloc(samples);
  for (let i = 0; i < samples; i++) data[i] = 128 + Math.round(60 * Math.sin(i / 3));
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + samples, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(8000, 24);
  h.writeUInt32LE(8000, 28); h.writeUInt16LE(1, 32); h.writeUInt16LE(8, 34); h.write('data', 36); h.writeUInt32LE(samples, 40);
  return Buffer.concat([h, data]);
}
module.exports.wav = wav;

if (require.main === module || process.type === 'browser') require('./electron-ui.cjs')(__filename, async ({ js, wait, catalog }) => {
  const get = url => js(`fetch(${JSON.stringify(url)}).then(r => r.status + ' ' + (r.headers.get('content-type') || ''))`);
  assert.equal((await catalog()).settings.soundPack, 'user-abcdef12');
  assert.equal(await get('gameimg://sound/user-abcdef12/move'), '200 audio/wav');
  assert.match(await get('gameimg://sound/user-abcdef12/select'), /^404/, 'som ausente no pack');
  assert.match(await get('gameimg://sound/user-00000000/move'), /^404/, 'pack desconhecido');
  assert.match(await get('gameimg://sound/user-abcdef12/..%2Fcatalog'), /^404/);
  assert.ok(await js("fetch('gameimg://sound/user-abcdef12/move').then(r => r.arrayBuffer()).then(b => new AudioContext().decodeAudioData(b)).then(a => a.duration > 0)"));
  await js("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))");
  await js("window.__debug.settings({ soundPack: 'arcade', volume: 30, haptics: true, hapticStrength: 'high' })");
  await wait(200);
  const s = (await catalog()).settings;
  assert.deepEqual([s.soundPack, s.volume, s.haptics, s.hapticStrength], ['arcade', 30, true, 'high']);
  await assert.rejects(js("window.__debug.settings({ soundPack: 'user-zzz' })"));
  console.log('Sound packs OK');
}, dir => {
  fs.mkdirSync(path.join(dir, 'sounds', 'user-abcdef12'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'sounds', 'user-abcdef12', 'move.wav'), wav());
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ version: 1, library: null, migrated: true, onboardingDone: true,
    userData: { favorites: [], progress: {} }, soundPacks: [{ id: 'user-abcdef12', name: 'Teste', sounds: ['move'] }],
    settings: { soundPack: 'user-abcdef12' } }));
});
