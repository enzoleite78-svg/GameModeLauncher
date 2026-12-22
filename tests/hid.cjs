// DualSense e Switch Pro por HID (v1.2, C2): relatórios gravados (bytes fictícios) e um HID falso.
const assert = require('node:assert/strict');
const test = require('node:test');
const { buildSync } = require('esbuild');
function load(entry) {
  const module = {};
  new Function('module', 'require', buildSync({ entryPoints: ['src/' + entry + '.ts'], bundle: true, platform: 'node', write: false, external: ['koffi'] })
    .outputFiles[0].text)(module, require);
  return module.exports;
}
const R = load('main/hidReports');
const { HidPads, mergePads } = load('main/hidPads');
const { NativeInput } = load('main/native/input');
const { XB } = R;

function dualsenseUsb({ buttons = [0x08, 0, 0], sticks = [128, 128, 128, 128], triggers = [0, 0], gyro = [0, 0, 0], accel = [0, 0, 8192] } = {}) {
  const r = Buffer.alloc(64);
  r[0] = 0x01;
  sticks.forEach((v, i) => { r[1 + i] = v; });
  r[5] = triggers[0]; r[6] = triggers[1];
  buttons.forEach((v, i) => { r[8 + i] = v; });
  gyro.forEach((v, i) => r.writeInt16LE(v, 16 + i * 2));
  accel.forEach((v, i) => r.writeInt16LE(v, 22 + i * 2));
  return r;
}
function dualsenseBt(options) {
  const usb = dualsenseUsb(options);
  const r = Buffer.alloc(78);
  r[0] = 0x31; r[1] = 0x10;
  usb.copy(r, 2, 1, 64);
  return r;
}
function switchFull({ right = 0, shared = 0, left = 0, l = [2048, 2048], rr = [2048, 2048], gyro = [0, 0, 0], accel = [0, 0, 4096] } = {}) {
  const r = Buffer.alloc(49);
  r[0] = 0x30; r[3] = right; r[4] = shared; r[5] = left;
  const stick = (o, [x, y]) => { r[o] = x & 0xff; r[o + 1] = (x >> 8) | ((y & 0xf) << 4); r[o + 2] = y >> 4; };
  stick(6, l); stick(9, rr);
  // Três quadros; só o último deve valer.
  for (let f = 0; f < 3; f++) {
    const mine = f === 2;
    [...accel, ...gyro].forEach((v, i) => r.writeInt16LE(mine ? v : 999, 13 + f * 12 + i * 2));
  }
  return r;
}

test('DualSense por USB, Bluetooth completo e Bluetooth simples', () => {
  const usb = R.parseDualSense(dualsenseUsb({ buttons: [0x20 | 0x02, 0x01 | 0x20, 0x01], sticks: [255, 0, 128, 128], triggers: [255, 0],
    gyro: [164, -164, 0], accel: [0, 0, 8192] }));
  assert.equal(usb.buttons, XB.a | XB.right | XB.lb | XB.start);
  assert.equal(usb.guide, true);
  assert.deepEqual([usb.x, usb.y, usb.lt, usb.rt], [1, -1, 1, 0]);
  assert.deepEqual(usb.motion.gyro, [10, -10, 0]);
  assert.deepEqual(usb.motion.accel, [0, 0, 1]);
  const bt = R.parseDualSense(dualsenseBt({ buttons: [0x80 | 0x08, 0x10, 0] }));
  assert.equal(bt.buttons, XB.y | XB.back);
  assert.ok(bt.motion);
  const simple = Buffer.alloc(78); simple[0] = 0x01; simple[1] = 128; simple[2] = 128; simple[3] = 128; simple[4] = 128;
  simple[5] = 0x40 | 0x04; simple[7] = 0x01; simple[8] = 200;
  const s = R.parseDualSense(simple);
  assert.equal(s.buttons, XB.b | XB.down);
  assert.equal(s.guide, true);
  assert.equal(s.motion, undefined, 'modo simples não traz sensores');
  assert.equal(R.parseDualSense(Buffer.from([0x05, 1, 2])), null);
});

test('Switch Pro: posição física, analógicos de 12 bits, último quadro do IMU e modo simples', () => {
  const full = R.parseSwitchPro(switchFull({ right: 0x04 | 0x80, shared: 0x10 | 0x02, left: 0x02 | 0x40, l: [3748, 348], gyro: [164, 0, -164], accel: [0, 4096, 0] }));
  assert.equal(full.buttons, XB.a | XB.start | XB.up | XB.lb);
  assert.deepEqual([full.guide, full.rt, full.lt], [true, 1, 0]);
  assert.deepEqual([full.x, full.y], [1, 1], 'para baixo é positivo, como no XInput normalizado');
  assert.deepEqual(full.motion.gyro, [10.009, 0, -10.009]);
  assert.deepEqual(full.motion.accel, [0, 0.999, 0]);
  const simple = Buffer.alloc(12); simple[0] = 0x3f; simple[1] = 0x02; simple[2] = 0x10; simple[3] = 2;
  [32768, 32768, 65535, 32768].forEach((v, i) => simple.writeUInt16LE(v, 4 + i * 2));
  const s = R.parseSwitchPro(simple);
  assert.equal(s.buttons, XB.b | XB.right);
  assert.deepEqual([s.guide, s.rx], [true, 1]);
  assert.equal(R.parseSwitchPro(Buffer.from([0x21, 0])), null);
  const cmd = R.switchSubcommand(17, 0x40, 0x01, 49);
  assert.deepEqual([cmd.length, cmd[0], cmd[1], cmd[10], cmd[11]], [49, 0x01, 1, 0x40, 0x01]);
});

test('calibração: média parada, recusa movimento e poucas amostras', () => {
  const still = Array.from({ length: 60 }, (_, i) => [1 + (i % 2) * .2, -2, .5]);
  assert.deepEqual(R.calibrate(still), [1.1, -2, .5]);
  assert.equal(R.calibrate(still.slice(0, 10)), null);
  assert.equal(R.calibrate(still.map((s, i) => [s[0] + (i % 2 ? 40 : -40), s[1], s[2]])), null);
  assert.deepEqual(R.applyBias({ gyro: [2, 2, 2], accel: [0, 0, 1] }, [1, -1, .5]).gyro, [1, 3, 1.5]);
});

function fakeHid() {
  const devices = new Map();
  const make = (path, vendor, product, { bluetooth = false, serial = '' } = {}) => {
    const dev = { path, vendor, product, bluetooth, serial, writable: true, outputLength: 64, queue: [], writes: [], features: [], closed: false, gone: false,
      read() { if (dev.gone) throw new Error('sumiu'); const out = dev.queue; dev.queue = []; return out; },
      write(r) { dev.writes.push([...r.subarray(0, 12)]); return true; },
      feature(id) { dev.features.push(id); return Buffer.alloc(41); },
      close() { dev.closed = true; } };
    devices.set(path, dev);
    return dev;
  };
  const opened = [];
  return { devices, make, opened, backend: {
    list: () => [...devices.values()].map(({ path, vendor, product }) => ({ path, vendor, product })),
    open: path => { const d = devices.get(path); if (d) opened.push(path); return d ?? null; },
  } };
}

test('HidPads: só com a opção ligada, jogadores 5+, remoção e desligar fecham os handles', () => {
  const hid = fakeHid();
  const ds = hid.make('\\\\?\\hid#ds', 0x054c, 0x0ce6, { bluetooth: true, serial: 'aa:bb' });
  const sw = hid.make('\\\\?\\hid#sw', 0x057e, 0x2009);
  hid.make('\\\\?\\hid#mouse', 0x046d, 0xc54d);
  let enabled = false, now = 0;
  const pads = new HidPads(hid.backend, () => enabled, key => key === 'dualsense:aa:bb' ? [1, 0, 0] : undefined, () => now);
  assert.deepEqual(pads.read(), []);
  assert.deepEqual(hid.opened, [], 'desligado: nenhum handle');
  enabled = true;
  ds.queue.push(dualsenseBt({ buttons: [0x28, 0, 0], gyro: [164, 0, 0] }));
  let list = pads.read();
  assert.deepEqual(hid.opened.sort(), ['\\\\?\\hid#ds', '\\\\?\\hid#sw']);
  assert.deepEqual(ds.features, [0x05], 'Bluetooth: relatório 0x05 liga o modo completo');
  assert.deepEqual(list.map(p => [p.player, p.buttons, p.direct]), [[5, XB.a, true]]);
  assert.equal(pads.family(5), 'playstation');
  assert.equal(pads.family(6), 'nintendo');
  assert.equal(pads.family(1), undefined);
  const info = pads.info();
  assert.equal(info[0].key, 'dualsense:aa:bb');
  assert.equal(info[0].calibrated, true);
  assert.deepEqual(info[0].motion.gyro, [9, 0, 0], 'desvio calibrado descontado');

  // Switch Pro por USB: handshake e subcomandos em ordem, um por vez, com intervalo.
  for (let i = 0; i < 8; i++) { now += 70; pads.read(); }
  assert.deepEqual(sw.writes.map(w => w.slice(0, 2)), [[0x80, 0x02], [0x80, 0x03], [0x80, 0x02], [0x80, 0x04], [0x01, 0], [0x01, 1]]);
  assert.deepEqual(sw.writes.slice(4).map(w => [w[10], w[11]]), [[0x03, 0x30], [0x40, 0x01]]);
  sw.queue.push(switchFull({ right: 0x08 }));
  assert.deepEqual(pads.read().map(p => [p.player, p.buttons]), [[5, XB.a], [6, XB.b]]);

  // Controle removido no meio da leitura: sai sem derrubar os outros.
  sw.gone = true;
  list = pads.read();
  assert.deepEqual(list.map(p => p.player), [5]);
  assert.equal(sw.closed, true);
  // Some da lista do Windows: também fecha.
  hid.devices.delete(ds.path);
  now += 5000;
  assert.deepEqual(pads.read(), []);
  assert.equal(ds.closed, true);
  // Volta e é reaberto; desligar a opção fecha tudo.
  const again = hid.make('\\\\?\\hid#ds2', 0x054c, 0x0df2);
  now += 5000;
  pads.read();
  assert.equal(pads.count, 1);
  enabled = false;
  assert.deepEqual(pads.read(), []);
  assert.equal(again.closed, true);
  assert.equal(pads.count, 0);
});

test('HidPads: calibração coleta 2 s e o Bluetooth do Switch pula o handshake', async () => {
  const hid = fakeHid();
  const sw = hid.make('p', 0x057e, 0x2009, { bluetooth: true, serial: '98:b6' });
  const pads = new HidPads(hid.backend, () => true, () => undefined);
  pads.read();
  const feed = setInterval(() => { for (let i = 0; i < 4; i++) sw.queue.push(switchFull({ gyro: [33, -16, 0] })); }, 5);
  const bias = await pads.calibrate('switch-pro:98:b6', 400);
  clearInterval(feed);
  assert.ok(bias && Math.abs(bias[0] - 2.014) < .01 && Math.abs(bias[1] + .976) < .01, String(bias));
  assert.equal(await pads.calibrate('switch-pro:outro', 10), null);
  assert.deepEqual(sw.writes.map(w => w[0]), [0x01, 0x01], 'Bluetooth: só os subcomandos');
  pads.close();
});

test('XInput primeiro, sem Guide dobrado; o pause focado não recebe ação do HID', () => {
  const x = [{ player: 1, buttons: 0, guide: true, lt: 0, rt: 0, x: 0, y: 0, rx: 0, ry: 0 }];
  const h = [{ player: 5, buttons: 0, guide: true, lt: 0, rt: 0, x: 0, y: 0, rx: 0, ry: 0, direct: true }];
  assert.deepEqual(mergePads(x, h).map(p => [p.player, p.guide]), [[1, true], [5, false]]);
  assert.equal(mergePads(x, []), x);

  const pad = { player: 5, x: 0, y: 0, rx: 0, ry: 0, lt: 0, rt: 0, guide: false, buttons: 0, direct: true }, sent = [];
  const input = new NativeInput(() => [pad], () => true, () => false, () => sent.push('pause'), a => sent.push(a));
  let focused = true;
  input.routeDirect = () => !focused;
  input.tick(0); pad.buttons = 4096; input.tick(20); pad.buttons = 0; input.tick(40);
  assert.deepEqual(sent, [], 'pause focado: a Gamepad API dele já lê o controle');
  focused = false;
  input.tick(60); pad.buttons = 4096; input.tick(80);
  assert.deepEqual(sent, ['accept']);
  // O Guide do HID abre o pause mesmo com a janela focada.
  pad.buttons = 0; input.tick(100); pad.guide = true; input.tick(120); pad.guide = false; input.tick(140);
  assert.deepEqual(sent, ['accept', 'pause']);
});

test('calibração no catálogo: formato validado e no máximo 32 controles', () => {
  const module = {};
  new Function('module', 'require', buildSync({ entryPoints: ['src/main/catalog.ts'], bundle: true, platform: 'node', write: false, external: ['electron', 'koffi'] })
    .outputFiles[0].text)(module, name => name === 'electron' ? { app: { getPath: () => '' }, safeStorage: {} } : require(name));
  const { validCalibration } = module.exports;
  assert.ok(validCalibration({ 'dualsense:aa:bb': [1, -2, .5], 'switch-pro:9f3c2a11b0e4': [0, 0, 0] }));
  for (const bad of [[], { 'xbox:1': [0, 0, 0] }, { 'dualsense:x': [0, 0] }, { 'dualsense:x': [0, 0, 41] }, { 'dualsense:x': [0, NaN, 0] },
    { 'dualsense:../x': [0, 0, 0] }, Object.fromEntries(Array.from({ length: 33 }, (_, i) => ['dualsense:' + i, [0, 0, 0]]))])
    assert.equal(validCalibration(bad), false, JSON.stringify(bad).slice(0, 60));
});
