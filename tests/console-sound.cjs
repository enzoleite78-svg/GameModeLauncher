const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { buildSync } = require('esbuild');

function load(entry, mocks = {}) {
  const module = {};
  const code = buildSync({ entryPoints: [entry], bundle: true, write: false,
    platform: 'node', external: Object.keys(mocks) }).outputFiles[0].text;
  new Function('module', 'require', code)(module, name => Object.hasOwn(mocks, name) ? mocks[name] : require(name));
  return module.exports;
}

const { ConsoleSounds, CONSOLE_SOUND_LIMIT, consoleSoundKind } =
  load('src/main/consoleSounds.ts', { electron: {} });
const { CatalogStore } = load('src/main/catalog.ts', { electron: {} });
const { emptyRetro, validRetro } = load('src/shared/retro.ts');
const { defaultSettings, validSettingsPatch } = load('src/shared/settings.ts');
const wav = Buffer.from('RIFFabcdWAVE');

test('Console e extensão são conhecidos, com preferência ligada por padrão', () => {
  assert.equal(defaultSettings.consoleSound, true);
  assert.equal(validSettingsPatch({ consoleSound: false }), true);
  assert.equal(validSettingsPatch({ consoleSound: 'false' }), false);
  assert.equal(validRetro({ ...emptyRetro(), consoleSounds: { wiiu: 'wav' } }), true);
  for (const consoleSounds of [{ '../wiiu': 'wav' }, { wiiu: 'exe' }, []]) {
    assert.equal(validRetro({ ...emptyRetro(), consoleSounds }), false);
  }
});

test('Valida assinaturas e limita a 3 MiB', () => {
  assert.equal(consoleSoundKind(wav), 'wav');
  assert.equal(consoleSoundKind(Buffer.from('OggS')), 'ogg');
  assert.equal(consoleSoundKind(Buffer.from('ID3')), 'mp3');
  assert.equal(consoleSoundKind(Buffer.from([0xff, 0xfb])), 'mp3');
  assert.equal(consoleSoundKind(Buffer.from([0xff])), null);
  assert.equal(consoleSoundKind(Buffer.from('RIFFabcdAVI ')), null);
  const size = Buffer.alloc(CONSOLE_SOUND_LIMIT + 1);
  wav.copy(size);
  assert.equal(consoleSoundKind(size.subarray(0, -1)), 'wav');
  assert.equal(consoleSoundKind(size), null);
});

test('Importa, carrega, recusa arquivo grande e remove apenas a cópia gerenciada', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'launcher-console-sound-'));
  t.after(() => fs.rm(dir, { force: true, recursive: true }));
  const input = path.join(dir, 'original.wav');
  const local = path.join(dir, 'sounds', 'consoles');
  const url = new URL('gameimg://sound/console/wiiu');
  const catalog = new CatalogStore(dir);
  await catalog.load();
  const service = new ConsoleSounds(catalog, local);
  await fs.writeFile(input, wav);
  await service.add('wiiu', input);
  const restored = new CatalogStore(dir);
  await restored.load();
  assert.equal(restored.retro.consoleSounds.wiiu, 'wav');
  const response = await service.serve(url);
  assert.equal(response.headers.get('content-type'), 'audio/wav');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), wav);
  const larger = path.join(dir, 'grande.wav');
  await fs.writeFile(larger, Buffer.concat([wav, Buffer.alloc(CONSOLE_SOUND_LIMIT)]));
  await assert.rejects(() => service.add('wiiu', larger), /até 3 MB/);
  const wrong = path.join(dir, 'falso.ogg');
  await fs.writeFile(wrong, wav);
  await assert.rejects(() => service.add('wiiu', wrong), /válido/);
  const ogg = path.join(dir, 'novo.ogg');
  await fs.writeFile(ogg, Buffer.from('OggS'));
  await service.add('wiiu', ogg);
  assert.deepEqual(await fs.readdir(local), ['wiiu.ogg']);
  await service.remove('wiiu');
  assert.equal(catalog.retro.consoleSounds.wiiu, undefined);
  assert.equal((await service.serve(url)).status, 404);
  assert.deepEqual(await fs.readdir(local), []);
  assert.deepEqual(await fs.readFile(input), wav);
});

test('Wii U → 3DS → Wii U toca três vezes, cancela a anterior e para no limite', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events = [];
  const settings = { sound: true, consoleSound: true, volume: 70 };
  class Media extends EventTarget {
    play() { events.push(['play', this.src]); return Promise.resolve(); }
    pause() { events.push(['pause', this.src]); }
    removeAttribute() {}
    load() {}
  }
  global.Audio = Media;
  global.window = { api: { safeMode: false } };
  t.after(() => { delete global.window; delete global.Audio; });
  const { ConsoleSound } = load('src/renderer/lib/consoleSound.ts', {
    './settings': { getSettings: () => settings },
    './sound': {
      connectConsoleMedia: () => () => {},
      consolePlim: () => { events.push(['plim']); return () => events.push(['parou plim']); },
    },
  });
  const player = new ConsoleSound();
  const wii = 'gameimg://sound/console/wiiu';
  const ds = 'gameimg://sound/console/n3ds';
  player.enter('wiiu', true);
  player.enter('wiiu', true);
  player.enter('n3ds', true);
  player.enter('wiiu', true);
  assert.deepEqual(events, [['play', wii], ['pause', wii], ['play', ds], ['pause', ds], ['play', wii]]);
  t.mock.timers.tick(14999);
  assert.equal(events.length, 5);
  t.mock.timers.tick(1);
  assert.deepEqual(events.at(-1), ['pause', wii]);
  player.enter(null);
  player.enter('wiiu');
  assert.deepEqual(events.at(-1), ['plim']);
  settings.sound = false;
  player.syncVolume();
  assert.deepEqual(events.at(-1), ['parou plim']);
  settings.sound = true;
  window.api.safeMode = true;
  const count = events.length;
  player.enter('n3ds', true);
  assert.equal(events.length, count);
});
