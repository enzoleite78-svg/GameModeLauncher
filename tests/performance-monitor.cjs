// Monitor de desempenho com leituras inventadas: AMD e Intel sem NVML, PC sem placa, duas placas, valores suspeitos e falha no meio.
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');
function load(entry) {
  const module = { exports: {} };
  const { text } = buildSync({ entryPoints: ['src/' + entry + '.ts'], bundle: true, platform: 'node', write: false, external: ['koffi'] }).outputFiles[0];
  new Function('module', 'exports', 'require', text)(module, module.exports, require);
  return module.exports;
}
const { PerformanceMonitor, chooseAdapter, gpuUse, readout } = load('main/performance');
const { counterItems, instance } = load('main/native/gpu');

const GB = 2 ** 30;
const card = (luid, more = {}) => ({ luid, handle: 1, vendor: 0x1002, discrete: true, integrated: false, dedicated: 12 * GB, shared: 16 * GB, maxFan: 0, bus: 1, ...more });
const chip = (luid, more = {}) => card(luid, { vendor: 0x8086, discrete: false, integrated: true, dedicated: 128 * 2 ** 20, ...more });
const use = (luid, pid, amount, engine = '0') => ({ luid, pid, engine, use: amount });
const count = (engines, more = {}) => ({ engines, dedicated: new Map([['a', 3 * GB], ['b', 0.1 * GB]]), shared: new Map([['a', GB], ['b', 2 * GB]]), cpu: 200, ...more });
const good = { temperature: 56.7, fanRpm: 1500, clock: 2692 };

/** Placa de mentira. `fail` faz a leitura quebrar; `log` conta aberturas e fechamentos. */
function fake(o = {}) {
  const log = { open: 0, close: 0, reads: 0, nv: 0, busy: 0, bad: 0 };
  const step = async value => { log.busy++; await new Promise(r => setImmediate(r)); log.busy--; return value; };
  const open = async () => {
    if (o.none) return;
    log.open++;
    return { adapters: o.adapters ?? [card('a')],
      async counters() { log.reads++; if (o.fail?.()) throw new Error('driver'); return step(o.counters ? o.counters() : count([use('a', 7, 40)])); },
      async board(a) { return step(o.board ? o.board(a) : good); },
      async nvidia(a) { log.nv++; return step(o.nv?.(a)); },
      async close() { if (log.busy) log.bad++; log.close++; } };
  };
  return { log, make: more => new PerformanceMonitor({ open, warm: 0, cpuBase: () => 2100, pids: async () => o.pids ?? [], ...more }) };
}
async function look(monitor, game, now = 0) { monitor.read(game, now); await monitor.idle; return monitor.read(game, now); }

test('AMD sem NVML: uso, memória, temperatura, velocidade e ventoinha saem do Windows, sem inventar o consumo', async () => {
  const f = fake(), m = f.make();
  assert.equal(m.read(undefined, 0), undefined);
  await m.idle;
  assert.deepEqual(m.read(undefined, 0), { cpuMhz: 4200, gpu: 40, vram: { used: 3 * GB, total: 12 * GB }, gpuTemp: 57, gpuMhz: 2692, fan: { rpm: 1500 } });
  m.stop(); await m.idle;
  assert.deepEqual([f.log.open, f.log.close, f.log.reads], [1, 1, 2]);
});
test('Intel integrada soma a RAM que usa e esconde o que o driver não conta', async () => {
  const f = fake({ adapters: [chip('b')], counters: () => count([use('b', 7, 12)]), board: () => ({ temperature: 0, fanRpm: 0, clock: 0 }) });
  assert.deepEqual(await look(f.make()), { cpuMhz: 4200, gpu: 12, vram: { used: 2 * GB + 0.1 * GB, total: 16 * GB + 128 * 2 ** 20 } });
});
test('NVIDIA traz watts, e ventoinha parada é um valor de verdade', () => {
  const r = readout(card('a', { vendor: 0x10de }), count([]), { temperature: 50, fanRpm: 0, clock: 210 }, { temperature: 57, watts: 47.4, fanPercent: 0 }, 2100);
  assert.deepEqual([r.gpu, r.gpuTemp, r.gpuWatts, r.fan], [0, 57, 47, { percent: 0 }]);
});
test('valor suspeito nunca aparece', () => {
  const r = (counters, board = {}, nv, base = 2100, seen) => readout(card('a'), counters, board, nv, base, seen);
  // Um driver que responda 57 em vez de 570 viraria 5,7 °C.
  for (const temperature of [0, 5.7, 121, 6553.5, NaN]) assert.equal(r(count([]), { temperature }).gpuTemp, undefined);
  assert.equal(r(count([]), { temperature: 60 }, { temperature: 0 }).gpuTemp, 60);
  assert.equal(r(count([]), {}, { watts: 0 }).gpuWatts, undefined);
  assert.equal(r(count([]), { clock: 99999 }).gpuMhz, undefined);
  assert.equal(r(count([]), {}, undefined, 0).cpuMhz, undefined);
  assert.equal(r(count([], { dedicated: new Map([['a', 13 * GB]]) })).vram, undefined);
  assert.equal(r(count(undefined)).gpu, undefined, 'contador que falhou não vira 0%');
  assert.equal(r(count([]), { fanRpm: 0 }).fan, undefined);
  assert.deepEqual(r(count([]), { fanRpm: 0 }, undefined, 2100, true).fan, { rpm: 0 });
});
test('uso é o motor mais ocupado, somando os programas', () => {
  const c = count([use('a', 1, 30), use('a', 2, 25), use('a', 1, 40, '3'), use('b', 9, 90)]);
  assert.equal(gpuUse(c, 'a'), 55);
  assert.equal(gpuUse(c, 'a', new Set([2])), 25);
  assert.equal(gpuUse(count([use('a', 1, 80), use('a', 2, 80)]), 'a'), 100);
});
test('duas placas: vale a do jogo, depois a última, e sem jogo a principal', async () => {
  const two = [chip('b'), card('a')], busyB = count([use('a', 1, 80), use('b', 7, 20)]);
  assert.equal(chooseAdapter(two, busyB).luid, 'a');
  assert.equal(chooseAdapter(two, busyB, { pids: new Set([7]) }).luid, 'b');
  assert.equal(chooseAdapter(two, busyB, { pids: new Set() }).luid, 'a');
  assert.equal(chooseAdapter(two, count([]), { pids: new Set([7]), last: 'b' }).luid, 'b');
  assert.equal(chooseAdapter([], busyB, { pids: new Set() }), undefined);
  // O consumo e a temperatura são pedidos à mesma placa.
  let engines = [use('b', 7, 20)], asked;
  const f = fake({ adapters: two, pids: [7], counters: () => count(engines), board: a => { asked = a.luid; return good; } }), m = f.make();
  await look(m, { start: 1 }); assert.equal(asked, 'b');
  engines = []; await look(m, { start: 1 }, 1000); assert.equal(asked, 'b');
  await look(m, undefined, 2000); assert.equal(asked, 'a');
});
test('sem placa: só a CPU; sem nada: tudo indisponível, sem insistir', async () => {
  assert.deepEqual(await look(fake({ adapters: [], counters: () => count([]) }).make()), { cpuMhz: 4200 });
  const f = fake({ none: true }), m = f.make();
  assert.deepEqual(await look(m), {});
  m.stop(); await m.idle;
});
test('falha no meio solta tudo, avisa e só tenta de novo depois de 30 segundos', async () => {
  let broken = false;
  const f = fake({ fail: () => broken }), m = f.make();
  assert.equal((await look(m)).gpu, 40);
  broken = true;
  assert.deepEqual(await look(m, undefined, 1000), {});
  assert.deepEqual([f.log.open, f.log.close], [1, 1]);
  broken = false;
  await look(m, undefined, 20000); assert.equal(f.log.open, 1);
  assert.equal((await look(m, undefined, 32000)).gpu, 40);
  assert.equal(f.log.open, 2);
  m.stop(); await m.idle;
  assert.equal(f.log.close, 2);
});
test('centenas de aberturas e fechamentos: tudo o que abre fecha, e nunca durante uma leitura', async () => {
  const f = fake(), m = f.make();
  for (let i = 0; i < 400; i++) {
    m.read(undefined, i * 1000);
    if (i % 3) await new Promise(r => setImmediate(r));
    m.stop();
    // Reabrir enquanto o anterior ainda termina.
    if (i % 5 === 0) { m.read(undefined, i * 1000); m.stop(); }
    if (i % 2) await m.idle;
  }
  await m.idle;
  assert.ok(f.log.open > 100);
  assert.deepEqual([f.log.open - f.log.close, f.log.bad], [0, 0]);
  assert.equal(m.read(undefined, 1e9), undefined, 'nada antigo aparece ao reabrir');
  m.stop(); await m.idle;
});
test('leituras não se acumulam: uma por vez e no máximo uma a cada 0,8 s', async () => {
  const f = fake(), m = f.make();
  for (let i = 0; i < 50; i++) m.read(undefined, 0);
  await m.idle; m.read(undefined, 500); await m.idle;
  assert.equal(f.log.reads, 2);
  m.stop(); await m.idle;
});
test('nomes e tabela do contador do Windows', () => {
  assert.deepEqual(instance('pid_12_luid_0x00000000_0x00018A51_phys_0_eng_3_engtype_3D'), { pid: 12, luid: '0000000000018a51', engine: '3' });
  assert.deepEqual(instance('luid_0x00000001_0x00018A51_phys_0'), { pid: 0, luid: '0000000100018a51', engine: '' });
  assert.equal(instance('_Total')?.luid, undefined);
  const base = 0x10000n, data = Buffer.alloc(24 * 4 + 8);
  const row = (i, value, status = 0, at = 96) => { data.writeBigUInt64LE(base + BigInt(at), i * 24); data.writeUInt32LE(status, i * 24 + 8); data.writeDoubleLE(value, i * 24 + 16); };
  data.write('ab\0', 96, 'utf16le');
  row(0, 5); row(1, 0); row(2, 9, 0xc0000bc6); row(3, 9, 0, 99999);
  assert.deepEqual(counterItems(data, base, 4), [{ name: 'ab', value: 5 }]);
  assert.deepEqual(counterItems(data, base, 9999).length, 1);
});
