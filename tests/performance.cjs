const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const test = require('node:test');
const { buildSync } = require('esbuild');
const { EventEmitter } = require('node:events');

test('As bibliotecas sintéticas têm os tamanhos e identificadores previstos', () => {
  const { text } = buildSync({ entryPoints: ['src/main/captureLibrary.ts'], bundle: true, platform: 'node', write: false }).outputFiles[0];
  const mod = { exports: {} };
  new Function('module', 'require', text)(mod, require);
  const { capturePcCount, captureLibrary, captureRetroLibrary } = mod.exports;
  for (const count of [50, 2000, 10000]) {
    const { games } = captureLibrary(capturePcCount(String(count))).library;
    assert.equal(games.length, count);
    assert.equal(new Set(games.map(game => game.id)).size, count);
  }
  assert.equal(capturePcCount('20000'), undefined);
  const retro = captureRetroLibrary(path.resolve('perfil-de-ensaio'));
  assert.equal(retro.length, 5000);
  assert.equal(new Set(retro.map(game => game.id)).size, 5000);
  assert.ok(retro.every(game => game.kind === 'rom' && path.isAbsolute(game.path)));
});

test('O scanner fecha observadores substituídos e conserva um único temporizador de reconexão', async () => {
  const { text } = buildSync({ entryPoints: ['src/main/retroScan.ts'], bundle: true, platform: 'node', write: false }).outputFiles[0];
  const mod = { exports: {} };
  const active = new Set(), intervals = new Set(), stale = [];
  const watch = (_, options) => {
    const handle = Object.assign(new EventEmitter(), { recursive: options.recursive, close: () => active.delete(handle) });
    active.add(handle);
    stale.push(handle);
    return handle;
  };
  const interval = () => { const id = { unref() {} }; intervals.add(id); return id; };
  new Function('module', 'require', 'setInterval', 'clearInterval', text)(mod,
    id => id === 'node:fs' ? { ...require(id), watch } : require(id), interval, id => intervals.delete(id));
  const config = { dirs: [], recursive: false, emulator: null, alt: null };
  const catalog = { retro: { games: [], systems: { snes: config } }, retroSystem: () => config };
  const scanner = new mod.exports.RetroScanner(catalog, () => {});
  await Promise.all([scanner.start(), scanner.start()]);
  assert.equal(intervals.size, 1);
  const root = path.resolve('observador-ficticio');
  for (let i = 0; i < 50; i++) {
    config.dirs = [root];
    config.recursive = false;
    await scanner.scan('snes');
    assert.equal(active.size, 1);
    config.recursive = true;
    await scanner.scan('snes');
    stale.at(-2).emit('error', new Error('observador anterior'));
    assert.equal(active.size, 1);
    assert.equal([...active][0].recursive, true);
    config.dirs = [];
    await scanner.scan('snes');
    assert.equal(active.size, 0);
  }
  scanner.dispose();
  await scanner.start();
  assert.equal(intervals.size, 0);
  assert.equal(active.size, 0);
});

test('Mede abertura, grade e retenção de telas no Electron de produção',
  { skip: process.env.PERF_VALIDATION !== '1', timeout: 600000 }, async t => {
    const parent = await fs.realpath(os.tmpdir());
    const temp = await fs.mkdtemp(path.join(parent, 'launcher-performance-'));
    t.after(async () => {
      const resolved = await fs.realpath(temp);
      assert.equal(path.dirname(resolved), parent);
      assert.ok(path.basename(resolved).startsWith('launcher-performance-'));
      await fs.rm(resolved, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    });
    const entry = process.env.PERF_CASE;
    if (entry) assert.match(entry, /^(50|2000|10000)$/);
    for (const count of [2000, 50, 10000].filter(count => !entry || String(count) === entry)) {
      const cycles = count === 50 && process.env.PERF_NO_CYCLES !== '1';
      const env = { ...process.env, TMP: temp, TEMP: temp, TMPDIR: temp, VITE_DEV_URL: '', CAPTURE_BENCHMARK: '1',
        CAPTURE_STARTED: String(Date.now()), CAPTURE_PC_COUNT: String(count), CAPTURE_CYCLES: cycles ? '1' : '',
        CAPTURE_RETRO_COUNT: count === 10000 ? '5000' : '', CAPTURE_REAL: '0', CAPTURE_PORTRAIT: '' };
      let stdout;
      try {
        ({ stdout } = await promisify(execFile)(require('electron'), ['.', `--capture=${path.join(temp, String(count))}`],
          { env, windowsHide: true, timeout: 500000, maxBuffer: 2 * 1024 * 1024 }));
      } catch (error) {
        throw new Error([error.message, error.stdout, error.stderr].filter(Boolean).join('\n'));
      }
      const read = prefix => JSON.parse(stdout.split(/\r?\n/).find(line => line.startsWith(prefix))?.slice(prefix.length) ?? 'null');
      const result = read('[performance] ');
      t.diagnostic(JSON.stringify(result));
      assert.equal(result?.pc, count);
      assert.ok(result.reachedEnd && result.focusEnd?.startsWith('lib-'));
      assert.ok(result.focusAfterKeys?.startsWith('lib-') && result.focusAfterKeys !== 'lib-capture:0');
      assert.ok(result.cards > 0 && result.cards <= 160, `Grade montou ${result.cards} cartões`);
      if (count === 2000) assert.ok(result.homeMs < 3000, `Abertura: ${result.homeMs} ms`);
      if (count === 10000) assert.ok(result.shelfMs > 0, 'Estante 3D com 5000 entradas');
      if (!cycles) continue;
      const retention = read('[lifecycle] ');
      t.diagnostic(JSON.stringify(retention));
      assert.equal(retention?.cycles, 50);
      const { initial, middle, final, afterWindows } = retention;
      for (const sample of [middle, final, afterWindows]) {
        assert.equal(sample.windows, 1);
        assert.equal(sample.watchers, initial.watchers);
        assert.ok(sample.timers <= initial.timers + 2);
        assert.ok(sample.jsEventListeners <= initial.jsEventListeners + 15);
        assert.ok(sample.nodes <= initial.nodes + 500);
        assert.ok(sample.heap <= initial.heap + 12 * 1024 ** 2);
      }
    }
  });
