const assert = require('node:assert/strict');
const test = require('node:test');
const { buildSync } = require('esbuild');

// Carrega os módulos isolados, sem criar janela nem enviar comandos ao Windows.
function load(entry, mocks = {}, timer = setTimeout) {
  const mod = {};
  const code = buildSync({ entryPoints: ['src/main/' + entry + '.ts'], bundle: true, platform: 'node',
    external: ['electron', 'koffi', ...Object.keys(mocks)], write: false }).outputFiles[0].text;
  new Function('module', 'require', 'setTimeout', '__dirname', code)(mod, id => mocks[id] ?? require(id), timer, __dirname);
  return mod.exports;
}
const { NativeInput } = load('native/input');
const { normalize } = load('native/xinput');
function fixture() {
  const f = { open: false, focus: false, toggles: 0, actions: [], pads: [normalize(0, Buffer.alloc(16), true)] };
  f.service = new NativeInput(() => f.pads, () => f.open, () => f.focus,
    () => { f.toggles++; f.open = !f.open; }, a => f.actions.push(a));
  f.tick = (time, guide = false, buttons = 0) => {
    Object.assign(f.pads[0], { guide, buttons });
    f.service.tick(time);
  };
  return f;
}

test('Guide curto, duplo, longo, desconexão e frequência conforme o menu', () => {
  const f = fixture();
  assert.equal(f.service.interval, 100);
  f.tick(0, true); f.tick(599);
  assert.equal(f.toggles, 1);
  assert.equal(f.service.interval, 1000 / 60);
  f.tick(610, true); f.tick(680);
  assert.equal(f.toggles, 2);
  assert.equal(f.service.interval, 100);
  f.tick(800, true); f.tick(1400);
  f.tick(1500, true); f.pads.length = 0; f.service.tick(1600);
  assert.equal(f.toggles, 2);
});
test('repasse sem foco, sem botão herdado, só o direcional repete', () => {
  const f = fixture();
  f.tick(0); f.tick(100, false, 4096);
  f.open = true; f.focus = true;
  f.tick(200); f.tick(220, false, 4096);
  f.focus = false;
  f.tick(240, false, 4096); f.tick(260);
  assert.deepEqual(f.actions, []);
  f.tick(280, false, 4096); f.tick(900, false, 4096);
  f.tick(920, false, 2); f.tick(1280, false, 2); f.tick(1390, false, 2);
  f.open = false; f.tick(1500, false, 8192);
  assert.deepEqual(f.actions, ['accept', 'down', 'down']);
});
test('estado XInput, limites, P4 e ausência do ordinal', () => {
  const data = Buffer.alloc(16);
  data.writeUInt16LE(0x1400, 4); data[6] = 255;
  data.writeInt16LE(-32768, 8); data.writeInt16LE(32767, 10);
  const pad = normalize(3, data, true);
  assert.equal(pad.player, 4); assert.equal(pad.buttons, 4096);
  assert.equal(pad.lt, 1); assert.equal(pad.rt, 0);
  assert.equal(pad.x, -1); assert.equal(pad.y, -1);
  assert.ok(pad.guide); assert.ok(!normalize(0, data, false).guide);
  const { xinput } = load('native/xinput', { koffi: { load() { throw Error(); } } });
  assert.equal(xinput(), undefined);
});
test('DLL alternativa lê P1–P4 sem Guide e transmite bateria e vibração', () => {
  const indexes = [];
  const tried = [];
  const { xinput } = load('native/xinput', { './dll': { dll: name => {
    tried.push(name);
    if (name === 'xinput1_4') return;
    return symbol => ({
      XInputGetState(index, data) { indexes.push(index); data.writeUInt16LE(0x400, 4); return 0; },
      XInputGetBatteryInformation(index, type, data) { data.set([2, 3]); return 0; },
      XInputSetState(index, data) {
        assert.equal(index, 3); assert.equal(data.readUInt16LE(), 65535);
        assert.equal(data.readUInt16LE(2), 0); return 0;
      },
    })[symbol];
  } } });
  const pads = xinput();
  assert.deepEqual(tried, ['xinput1_4', 'xinput9_1_0']);
  assert.ok(!pads.guideAvailable);
  assert.ok(pads.read().every(pad => !pad.guide));
  assert.deepEqual(indexes, [0, 1, 2, 3]);
  assert.deepEqual(pads.battery(4), { type: 2, level: 3 });
  assert.ok(pads.vibrate(4, 1, 0));
});

test('volume só envia os pares das três teclas de mídia e suspensão não hiberna', () => {
  const keys = [];
  const windows = load('native/windows', { './dll': {
    dll: () => symbol => ({
      SendInput(count, data, size) {
        const offset = size === 28 ? 4 : 8;
        keys.push(data.readUInt16LE(offset));
        assert.equal(data.readUInt16LE(offset), data.readUInt16LE(size + offset));
        assert.equal(data.readUInt32LE(size + offset + 4), 2);
        return count;
      },
      SetSuspendState(...args) { assert.deepEqual(args, [0, 0, 0]); return 1; },
    })[symbol],
  } });
  for (const action of ['lower', 'raise', 'mute']) assert.ok(windows.volume(action));
  assert.deepEqual(keys, [0xae, 0xaf, 0xad]);
  assert.ok(windows.suspend());
});

test('Steam só aceita executáveis da pasta exata e exclui steam.exe', () => {
  const { insideGame } = load('native/windows');
  const dir = require('node:path').resolve('common', 'Aurora');
  assert.ok(insideGame(dir, dir + '/bin/Aurora.exe'));
  for (const file of [dir + '2/game.exe', dir + '/bin/Steam.EXE', dir + '/../other/game.exe', dir + '/data.bin'])
    assert.ok(!insideGame(dir, file));
});

test('Steam revalida criação, ignora novos processos e não usa /T nem /F', async () => {
  const path = require('node:path');
  const dir = path.resolve('common', 'Aurora');
  const calls = [];
  let generation = 1;
  // Simula EnumProcesses e as respostas do kernel sem inspecionar processos reais.
  const api = {
    EnumProcesses(ids, size, used) {
      [50101, 50102, 50103].forEach((id, i) => ids.writeUInt32LE(id, i * 4));
      used.writeUInt32LE(12); return 1;
    },
    OpenProcess: (_, __, pid) => pid,
    QueryFullProcessImageNameW(pid, _, buffer, size) {
      const file = path.join(dir, pid === 50103 ? 'steam.exe' : pid + '.exe');
      buffer.write(file, 'utf16le'); size.writeUInt32LE(file.length); return 1;
    },
    GetProcessTimes(pid, created) { created.writeUInt32LE(generation); return 1; },
    CloseHandle() {},
  };
  const windows = load('native/windows', {
    './dll': { dll: () => name => api[name], system32: 'sistema' },
    '../realPath': { noLinks: async () => true },
    'node:child_process': { spawn(exe, args, options) {
      calls.push([args, options.shell]);
      const p = new (require('node:events').EventEmitter)();
      setImmediate(() => p.emit('exit', 0));
      return p;
    } },
  });
  const targets = await windows.steamTargets(dir);
  assert.equal(targets.length, 2);
  await windows.closeSteam(dir, targets.slice(0, 1), () => true);
  generation++;
  await windows.closeSteam(dir, targets, () => true);
  assert.deepEqual(calls, [[['/PID', '50101'], false]]);
});

// Substitui todas as operações nativas para testar confirmação e troca de sessão.
// As esperas passam 20 vezes mais rápido: 100 ms viram 5 ms.
function menu(game) {
  const calls = [];
  const { Overlay } = load('overlay', { electron: {}, './native/windows': {
    closeRetro: async (...args) => { calls.push(args); return true; }, alive: t => game.open !== false && !game.gone?.includes(t.pid), hasWindow: () => game.window !== false, processFamily: pid => [{ file: 'C:\\Emu\\emulador.exe', pid }, ...(game.children ?? []).map(id => ({ file: 'C:\\Emu\\filho' + id + '.exe', pid: id }))], openedBy: () => (game.late ?? []).filter(id => !game.gone?.includes(id)).map(id => ({ file: 'C:\\Emu\\tarde' + id + '.exe', pid: id })), closeTargets: async (...args) => { calls.push(args); return true; },
    steamTargets: async () => [{ file: 'Aurora.exe', pid: 15 }],
    closeSteam: async (...args) => { calls.push(args); return true; },
    shutdown: async () => { calls.push('shutdown'); return true; },
    suspend: () => { calls.push('suspend'); return true; },
  } }, (fn, ms) => setTimeout(fn, ms / 20));
  const overlay = new Overlay({ isDestroyed: () => true }, '', () => game.over ? undefined : game);
  overlay.window = { destroy() {}, focus() {} };
  overlay.game = { ...game };
  return { calls, overlay, invoke: overlay.command.bind(overlay) };
}
test('energia exige token válido e descartável, inclusive depois de cancelar', async () => {
  for (const action of ['suspend', 'shutdown']) {
    const { calls, invoke } = menu({});
    const first = await invoke(action);
    await invoke('cancel'); await invoke('confirm', first.prompt.token);
    await invoke(action); await invoke('confirm', 'inválido');
    assert.deepEqual(calls, []);
    const last = await invoke(action);
    await invoke('confirm', last.prompt.token); await invoke('confirm', last.prompt.token);
    assert.deepEqual(calls, [action]);
  }
});
test('Steam mostra nomes, sem PID, e não encerra uma sessão substituta', async () => {
  const game = { start: 1, target: 1, dir: 'pasta' };
  const { calls, invoke } = menu(game);
  const { prompt } = await invoke('close');
  assert.equal(prompt.detail, 'O que você não salvou dentro do jogo será perdido. Vai fechar: Aurora.exe');
  game.start++;
  await invoke('confirm', prompt.token);
  assert.deepEqual(calls, []);
});
test('fechar o jogo de PC fecha o menu junto, mesmo quando um processo recusa o pedido', async () => {
  const game = { start: 1, target: 1, dir: 'pasta' }, { overlay, invoke } = menu(game);
  const { prompt } = await invoke('close');
  setTimeout(() => { game.open = false; }, 100);
  assert.deepEqual(await invoke('confirm', prompt.token), {}); assert.equal(overlay.window, undefined); assert.equal(overlay.game, undefined);
});
test('Epic, GOG e jogo adicionado à mão também fecham pelo menu', async () => {
  const game = { start: 1, target: 'epic:x' }, { calls, overlay, invoke } = menu(game);
  overlay.targets = async () => [{ file: 'Aurora.exe', pid: 15 }];
  const { prompt } = await invoke('close'); game.open = false;
  assert.deepEqual(await invoke('confirm', prompt.token), {}); assert.equal(calls.length, 1); assert.equal(overlay.window, undefined);
});
const until = async ok => { for (let i = 0; i < 400 && !ok(); i++) await new Promise(r => setTimeout(r, 5)); assert.ok(ok()); };
test('Retrô: uma pergunta só, que avisa da perda, e depois força sozinho a mesma árvore', async () => {
  const game = { start: 1, pid: 22, target: { retro: 'Teste' } }, { calls, overlay, invoke } = menu(game);
  const { prompt } = await invoke('close');
  assert.match(prompt.detail, /não salvou.*será perdido.*emulador\.exe/); assert.match(prompt.wait, /Fechando/);
  assert.deepEqual(calls, []);
  const reply = invoke('confirm', prompt.token);
  await until(() => calls.length === 2); game.open = false;
  assert.deepEqual(await reply, {}); assert.equal(overlay.window, undefined);
  assert.deepEqual(calls, [[22, false], [22, true]]);
});
test('PC: força sozinho só os processos confirmados que continuam abertos', async () => {
  const game = { start: 1, target: 'epic:x', gone: [] }, { calls, overlay, invoke } = menu(game);
  overlay.targets = async () => [{ file: 'Aurora.exe', pid: 15 }, { file: 'Apoio.exe', pid: 16 }];
  const { prompt } = await invoke('close');
  // Um programa que abriu depois da pergunta não entra na lista.
  overlay.targets = async () => [15, 16, 17].map(pid => ({ file: pid + '.exe', pid }));
  const reply = invoke('confirm', prompt.token);
  await until(() => calls.length === 1); game.gone = [16];
  await until(() => calls.length === 2); game.open = false;
  assert.deepEqual(await reply, {}); assert.equal(overlay.window, undefined);
  assert.deepEqual(calls.map(([, targets, , force]) => [targets.map(t => t.pid), force]), [[[15, 16], false], [[15], true]]);
});
test('o emulador que fechou a janela tem mais tempo para gravar o save', async () => {
  const game = { start: 1, pid: 22, target: { retro: 'Teste' } }, { calls, invoke } = menu(game);
  const { prompt } = await invoke('close');
  let checks = 0;
  Object.defineProperty(game, 'open', { get: () => ++checks < 90 });
  const reply = invoke('confirm', prompt.token); await until(() => calls.length === 1); game.window = false;
  assert.deepEqual(await reply, {}); assert.deepEqual(calls, [[22, false]]);
});
test('partida trocada ou menu fechado durante a espera: nada é forçado', async () => {
  for (const change of ['partida', 'menu']) {
    const game = { start: 1, pid: 22, target: { retro: 'Teste' } }, { calls, overlay, invoke } = menu(game);
    const { prompt } = await invoke('close'), reply = invoke('confirm', prompt.token);
    await until(() => calls.length === 1);
    if (change === 'menu') overlay.dismiss(); else game.start++;
    await reply; assert.deepEqual(calls, [[22, false]]);
  }
});

// O Windows de mentira encolhe a janela nova para a área livre e, ao mostrar, a empurra para dentro dela.
test('o pause e o acesso rápido cobrem o monitor inteiro do jogo, com a barra do Windows em qualquer lado', () => {
  const { EventEmitter } = require('node:events'), same = (a, b) => ['x', 'y', 'width', 'height'].every(k => a[k] === b[k]);
  const bounds = { x: 1707, y: 0, width: 1707, height: 960 };
  for (const workArea of [{ ...bounds, y: 34, height: 926 }, { ...bounds, height: 926 }, { ...bounds, x: 1747, width: 1667 }, { ...bounds, width: 1667 }, bounds])
    for (const kind of [undefined, 'quick']) {
      const display = { bounds, workArea }, screen = Object.assign(new EventEmitter(), { screenToDipPoint: p => p, getDisplayNearestPoint: p => (assert.deepEqual(p, { x: 3000, y: 500 }), display), getDisplayMatching: () => display });
      let made;
      class BrowserWindow extends EventEmitter {
        constructor(o) { super(); made = this; this.now = { x: o.x, y: o.y, width: Math.min(o.width, workArea.width), height: Math.min(o.height, workArea.height) }; this.crossing = true;
          this.webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler() {}, send() {} }); }
        // Na primeira vez em outra escala, o tamanho sai errado.
        setBounds(r) { this.now = this.crossing ? { ...r, width: r.width + 200 } : { ...r }; this.crossing = false; }
        getBounds() { return this.now; }
        showInactive() { if (!same(this.now, display.bounds)) this.now = { ...workArea }; }
        setAlwaysOnTop() {} focus() {} loadURL() { return Promise.resolve(); } destroy() { this.emit('closed'); }
      }
      const { Overlay } = load('overlay', { electron: { BrowserWindow, screen }, './native/windows': { previousWindow: () => ({ x: 3000, y: 500 }) } });
      const game = { start: 1, target: 1 }, overlay = new Overlay({ isDestroyed: () => true, isFocused: () => false }, '', () => game);
      overlay.toggle(kind); made.emit('ready-to-show');
      assert.deepEqual(made.now, bounds);
      // A resolução volta ao normal quando um jogo em tela cheia exclusiva sai da frente.
      display.bounds = { x: 1707, y: 0, width: 2560, height: 1440 }; screen.emit('display-metrics-changed');
      assert.deepEqual(made.now, display.bounds);
      overlay.dismiss(); assert.equal(screen.listenerCount('display-metrics-changed'), 0);
    }
});

// Revisão da etapa 1: XInputGetStateEx grava 20 bytes (XINPUT_STATE_EX).
test('o ordinal 100 recebe espaço para XINPUT_STATE_EX inteiro', () => {
  const sizes = [];
  const { xinput } = load('native/xinput', { './dll': { dll: () => symbol => {
    if (symbol === 100) return (index, data) => { sizes.push(data.length); data.writeUInt32LE(0, 16); return 0; };
    if (symbol === 'XInputGetState') return () => 1167;
  } } });
  const pads = xinput();
  assert.ok(pads.guideAvailable);
  assert.equal(pads.read().length, 4);
  assert.ok(sizes.every(size => size >= 20));
});

// Revisão da etapa 1: no pause, só o controle XInput fica com o processo principal.
test('o pause lê pela Gamepad API só os controles sem XInput', () => {
  const code = buildSync({ entryPoints: ['src/renderer/lib/input.ts'], bundle: true, platform: 'node',
    write: false }).outputFiles[0].text;
  const frames = new Map(), events = {}, actions = [];
  let id = 0;
  const pads = [
    { index: 0, connected: true, id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', axes: [], buttons: [] },
    { index: 1, connected: true, id: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c)', axes: [], buttons: [] },
  ];
  const mod = {};
  const globals = {
    location: { hash: '#overlay' }, window: { addEventListener: (k, h) => events[k] = h },
    document: { documentElement: { dataset: {} }, hasFocus: () => true },
    navigator: { getGamepads: () => pads },
    requestAnimationFrame: fn => { frames.set(++id, fn); return id; },
    cancelAnimationFrame: n => frames.delete(n),
  };
  new Function('module', 'require', ...Object.keys(globals), code)(mod, require, ...Object.values(globals));
  mod.exports.onAction(a => actions.push(a));
  const tick = () => { const fn = frames.get(id); frames.clear(); fn(100); };
  events.gamepadconnected({ gamepad: pads[1] });
  tick();
  pads[0].buttons = [{ pressed: true }];
  tick();
  assert.deepEqual(actions, []);
  pads[1].buttons = [{ pressed: false }, { pressed: true }];
  tick();
  assert.deepEqual(actions, ['back']);
});

test('revisão: emulador que saiu entre pergunta e confirmação não recebe nem o pedido normal pelo PID', async () => {
  const game = { start: 1, pid: 22, target: { retro: 'Teste' } }, { calls, invoke } = menu(game);
  const { prompt } = await invoke('close');
  game.gone = [22]; // A execução identificada na pergunta saiu. O número pode ter outro dono.
  await invoke('confirm', prompt.token);
  assert.deepEqual(calls, []);
});

test('iniciador que abre o jogo como filho: os dois aparecem na pergunta, e só os confirmados são fechados', async () => {
  const game = { start: 1, pid: 22, children: [23, 24], gone: [], target: { retro: 'Teste' } }, { calls, invoke } = menu(game);
  const { prompt } = await invoke('close');
  assert.match(prompt.detail, /emulador\.exe · filho23\.exe · filho24\.exe/);
  game.children = [23, 24, 25]; // Abriu depois da pergunta.
  const reply = invoke('confirm', prompt.token);
  await until(() => calls.length === 3); game.gone = [24];
  await until(() => calls.length === 5); game.open = false;
  assert.deepEqual(await reply, {});
  assert.deepEqual(calls, [[22, false], [23, false], [24, false], [22, true], [23, true]]);
});
test('o emulador sai primeiro e a partida acaba: o menu espera e força o filho que ficou', async () => {
  const game = { start: 1, pid: 22, children: [23], gone: [], target: { retro: 'Teste' } }, { calls, overlay, invoke } = menu(game);
  const { prompt } = await invoke('close'), reply = invoke('confirm', prompt.token);
  await until(() => calls.length === 2); game.gone = [22]; game.over = true; overlay.dismiss('quit');
  assert.ok(overlay.window, 'o menu saiu com o jogo aberto');
  await until(() => calls.length === 3); game.gone = [22, 23];
  assert.deepEqual(await reply, {}); assert.equal(overlay.window, undefined); assert.deepEqual(calls[2], [23, true]);
  // O que não fecha vira aviso, e o aviso fica na tela até a pessoa responder.
  const stuck = { start: 1, pid: 22, children: [23], gone: [], target: { retro: 'Teste' } }, m = menu(stuck), q = await m.invoke('close');
  const answer = m.invoke('confirm', q.prompt.token); await until(() => m.calls.length === 2); stuck.gone = [22]; stuck.over = true;
  assert.match((await answer).error, /Não foi possível/); m.overlay.dismiss('quit'); assert.ok(m.overlay.window);
  await m.invoke('resume'); assert.equal(m.overlay.window, undefined);
});
test('outra partida começa no meio: o menu não diz que fechou nem força o que ficou', async () => {
  const game = { start: 1, pid: 22, children: [23], gone: [], target: { retro: 'Teste' } }, { calls, overlay, invoke } = menu(game);
  const { prompt } = await invoke('close'), reply = invoke('confirm', prompt.token);
  await until(() => calls.length === 2); game.start = 2;
  assert.match((await reply).error, /Outro jogo abriu/); assert.equal(calls.length, 2);
  // O fim de outra partida não tira o aviso. Continuar vai para o jogo novo, não para o antigo nem para o launcher por cima dele.
  overlay.dismiss('quit'); assert.ok(overlay.window);
  const fronts = []; overlay.main.isDestroyed = () => false; overlay.previous = undefined; overlay.freezer = { thaw() {}, front: g => { fronts.push(g.start); return true; } };
  await invoke('resume'); assert.equal(overlay.window, undefined); assert.deepEqual(fronts, [2]);
});
test('programa que nasceu depois da confirmação: não fecha sozinho nem some da vista, vira outra pergunta', async () => {
  for (const yes of [true, false]) {
    const game = { start: 1, pid: 22, late: [30], gone: [], target: { retro: 'Teste' } }, { calls, overlay, invoke } = menu(game);
    const first = await invoke('close'), reply = invoke('confirm', first.prompt.token);
    await until(() => calls.length === 1); game.gone = [22]; game.over = true;
    const { prompt } = await reply; assert.match(prompt.detail, /ainda não fechou: tarde30\.exe/); assert.deepEqual(calls, [[22, false]]);
    overlay.dismiss('quit'); assert.ok(overlay.window);
    if (!yes) { await invoke('cancel'); await invoke('confirm', prompt.token); assert.equal(calls.length, 1); overlay.dismiss('quit'); assert.equal(overlay.window, undefined); continue; }
    const last = invoke('confirm', prompt.token); await until(() => calls.length === 2); game.gone = [22, 30];
    assert.deepEqual(await last, {}); assert.deepEqual(calls[1], [30, false]); assert.equal(overlay.window, undefined);
  }
});
test('lista enorme: nada é fechado sem aparecer na pergunta', async () => {
  const game = { start: 1, pid: 22, children: [1, 1, 1, 2, 3, 4, 5, 6, 7, 8, 9], target: { retro: 'Teste' } }, { invoke } = menu(game);
  assert.match((await invoke('close')).prompt.detail, /Vai fechar: emulador\.exe · filho1\.exe \(3\) · filho2\.exe .*filho7\.exe$/);
  // O que não coube na pergunta não é fechado escondido: vira a seguinte.
  Object.assign(game, { gone: [], late: [8, 9] }); const m = menu(game), first = await m.invoke('close'), reply = m.invoke('confirm', first.prompt.token);
  await until(() => m.calls.length === 10); game.gone = [22, 1, 2, 3, 4, 5, 6, 7]; game.over = true;
  assert.match((await reply).prompt.detail, /tarde8\.exe · tarde9\.exe/); assert.ok(!m.calls.some(c => c[0] === 8 || c[0] === 9));
});
/** Um Windows de mentira: [número, quem abriu, arquivo, criação, tem janela]. */
function fakeWindows(rows) {
  let at = 0; const row = id => rows.find(r => r[0] === Number(id));
  const next = (_, e) => { const r = rows[at++]; if (!r) return 0; e.writeUInt32LE(r[0], 8); e.writeUInt32LE(r[1], 32); return 1; }, wins = () => rows.filter(r => r[4]);
  const api = { CreateToolhelp32Snapshot: () => { at = 0; return 1; }, Process32FirstW: next, Process32NextW: next, CloseHandle: () => 1, OpenProcess: (_, __, id) => row(id)?.[2] ? id : 0,
    QueryFullProcessImageNameW: (h, _, file, size) => { size.writeUInt32LE(file.write(row(h)[2], 'utf16le') / 2); return 1; }, GetProcessTimes: (h, created) => { created.writeBigUInt64LE(BigInt(row(h)[3])); return 1; },
    FindWindowExW: (_, after) => { const w = wins(), i = after ? w.findIndex(r => r[0] === after) + 1 : 0; return w[i]?.[0] ?? 0; }, IsWindowVisible: () => 1, IsIconic: () => 0, GetWindowThreadProcessId: (h, pid) => { pid.writeUInt32LE(h); return 1; } };
  return load('native/windows', { './dll': { system32: 'C:\\Windows\\System32', dll: () => name => api[name] } });
}
test('família: quem entra e quem fica de fora', { skip: process.platform !== 'win32' }, () => {
  const sys = 'C:\\Windows\\System32\\', emu = 'D:\\Emu\\emu.exe', ids = list => list.map(t => t.pid);
  const rows = window => [[1, 0, '', 0], [10, 1, emu, 100, window], [11, 10, 'D:\\Emu\\bin\\motor.exe', 110], [12, 10, 'D:\\Emu\\velho.exe', 90], [13, 10, sys + 'conhost.exe', 110], [14, 10, 'C:\\Web\\chrome.exe', 110],
    [15, 10, sys + 'cmd.exe', 110], [16, 15, 'D:\\Emu\\jogo.exe', 120], [17, 10, 'C:\\Editor\\editor.exe', 110], [18, 17, 'C:\\Editor\\ajuda.exe', 120], [19, 1, 'D:\\Emu\\outro.exe', 110], [20, 11, '', 0]];
  assert.deepEqual(ids(fakeWindows(rows(true)).processFamily(10)), [10, 11, 16], 'o editor aberto pelo emulador é da pessoa');
  assert.deepEqual(ids(fakeWindows(rows(false)).processFamily(10)), [10, 11, 17, 16, 18], 'iniciador sem janela abre o jogo de outra pasta');
  // O pai saiu e o número foi para outro programa: só o que nasceu antes da troca é da família.
  const root = [{ pid: 10, file: emu, created: (b => { b.writeBigUInt64LE(100n); return b.toString('hex'); })(Buffer.alloc(8)) }];
  assert.deepEqual(ids(fakeWindows([[10, 1, 'C:\\Outro\\x.exe', 200], [11, 10, 'D:\\Emu\\motor.exe', 150], [12, 10, 'D:\\Emu\\depois.exe', 250]]).openedBy(root)), [11]);
  assert.deepEqual(ids(fakeWindows([[11, 10, 'D:\\Emu\\motor.exe', 150]]).openedBy(root)), [11]);
  // Quem abriu o jogo já saiu: só entra o da mesma pasta e mais novo que o emulador.
  assert.deepEqual(ids(fakeWindows([[10, 1, emu, 100, true], [21, 99, 'D:\\Emu\\jogo.exe', 120], [22, 99, 'D:\\Emu\\antigo.exe', 90], [23, 99, 'C:\\Outro\\x.exe', 120]]).processFamily(10)), [10, 21]);
  // Solto na raiz do disco, nem tudo o que está no disco é da família.
  assert.deepEqual(ids(fakeWindows([[10, 1, 'D:\\emu.exe', 100, true], [21, 99, 'D:\\Outro\\x.exe', 120], [22, 99, 'D:\\y.exe', 120]]).processFamily(10)), [10]);
});
/** Congelador de mentira: só volta a rodar na tentativa `at`. */
const stuckAt = (overlay, calls, at) => { let tries = 0; overlay.freezer = { thaw() { tries++; }, released: () => tries >= at, front: () => true }; return () => tries; };
test('jogo que não descongela: tenta de novo, pergunta outra vez e só força com o segundo sim', async () => {
  for (const pc of [false, true]) {
    const start = async at => {
      const game = pc ? { start: 1, target: 1, dir: 'pasta' } : { start: 1, pid: 22, target: { retro: 'Teste' } }, m = menu(game), tries = stuckAt(m.overlay, m.calls, at);
      return { ...m, game, tries, first: (await m.invoke('close')).prompt, forced: () => m.calls.map(c => pc ? c[3] : c[1]) };
    };
    // Voltou na segunda tentativa: segue o caminho normal, sem outra pergunta.
    let m = await start(2), work = m.invoke('confirm', m.first.token); await until(() => m.calls.length === 1); assert.equal(m.tries(), 2); assert.deepEqual(m.forced(), [false]); m.game.open = false; assert.deepEqual(await work, {});
    // Não voltou: nada é pedido nem forçado. O sim antigo não vale, e Cancelar deixa a pessoa no menu.
    m = await start(Infinity); let second = (await m.invoke('confirm', m.first.token)).prompt;
    assert.equal(second.title, 'Fechar mesmo assim?'); assert.match(second.detail, /não voltou a rodar.*será perdido/); assert.equal(m.tries(), 3);
    assert.ok((await m.invoke('confirm', m.first.token)).error); assert.deepEqual(m.calls, []);
    await m.invoke('cancel'); await m.invoke('confirm', second.token); assert.ok(m.overlay.window); assert.deepEqual(m.calls, []);
    // Com o segundo sim força direto. A pergunta da tela sobrevive a um sim repetido.
    m = await start(Infinity); second = (await m.invoke('confirm', m.first.token)).prompt; await m.invoke('confirm', m.first.token);
    work = m.invoke('confirm', second.token); await until(() => m.calls.length === 1); assert.deepEqual(m.forced(), [true]); m.game.open = false; assert.deepEqual(await work, {}); assert.equal(m.overlay.window, undefined);
    // Voltou entre as duas perguntas: ainda tem a chance de gravar o save.
    m = await start(4); second = (await m.invoke('confirm', m.first.token)).prompt; work = m.invoke('confirm', second.token); await until(() => m.calls.length === 1); assert.deepEqual(m.forced(), [false]); m.game.open = false; await work;
    // Continuar sai do menu mesmo com o jogo parado.
    m = await start(Infinity); await m.invoke('confirm', m.first.token); await m.invoke('resume'); assert.equal(m.overlay.window, undefined); assert.deepEqual(m.calls, []);
  }
});
test('energia: com o jogo parado, pede outro sim; sem isso, descongela antes', async () => {
  for (const action of ['suspend', 'shutdown']) {
    const m = menu({ start: 1, target: 1 }), tries = stuckAt(m.overlay, m.calls, 1);
    await m.invoke('confirm', (await m.invoke(action)).prompt.token); assert.equal(m.calls[0], action); assert.ok(tries() >= 1);
    for (const yes of [false, true]) {
      const m = menu({ start: 1, target: 1 }); stuckAt(m.overlay, m.calls, Infinity);
      const { prompt } = await m.invoke('confirm', (await m.invoke(action)).prompt.token); assert.match(prompt.title, /mesmo assim\?$/); assert.deepEqual(m.calls, []);
      await m.invoke(yes ? 'confirm' : 'cancel', prompt.token); assert.deepEqual(m.calls, yes ? [action] : []); assert.equal(!!m.overlay.window, !yes);
    }
  }
});
test('menu que não abre, trava ou cai devolve o jogo', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { EventEmitter } = require('node:events'), bounds = { x: 0, y: 0, width: 800, height: 600 }, screen = Object.assign(new EventEmitter(), { getDisplayMatching: () => ({ bounds }) });
  class BrowserWindow extends EventEmitter { webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler() {} }); setBounds() {} getBounds() { return bounds; } showInactive() {} focus() {} setAlwaysOnTop() {} async loadURL() {} destroy() { this.emit('closed'); } }
  const { Overlay } = load('overlay', { electron: { BrowserWindow, screen }, './native/windows': { previousWindow: () => undefined } }, (...a) => setTimeout(...a));
  for (const why of ['não abre', 'trava', 'cai']) {
    const game = { start: 1, target: 1 }, calls = [], overlay = new Overlay({ isDestroyed: () => false, isFocused: () => true, getBounds: () => bounds }, '', () => game);
    overlay.freezer = { freeze: () => calls.push('congela'), thaw: () => calls.push('volta'), front: () => { calls.push('frente'); return true; } };
    overlay.toggle(); const win = overlay.window;
    if (why !== 'não abre') { t.mock.timers.tick(9900); win.emit('ready-to-show'); win.emit('unresponsive'); t.mock.timers.tick(500); win.emit('responsive'); t.mock.timers.tick(20_000); assert.equal(overlay.window, win); calls.shift(); }
    if (why === 'não abre') t.mock.timers.tick(10_001); else if (why === 'trava') { win.emit('unresponsive'); t.mock.timers.tick(10_001); } else win.webContents.emit('render-process-gone');
    assert.equal(overlay.window, undefined, why); assert.deepEqual(calls, ['volta', 'frente'], why);
  }
});
test('o Menu HOME mostra se o jogo está parado agora, não como estava ao abrir', async () => {
  const game = { home: { kind: 'universal' } }, { invoke } = menu(game);
  for (const paused of [true, undefined]) { game.home = { ...game.home, paused }; assert.equal((await invoke('state')).game.home.paused, paused); }
});
test('congelar no Retrô: só a árvore do emulador que o launcher abriu, e na dúvida ninguém', { skip: process.platform !== 'win32' }, () => {
  const emu = 'D:\\Emu\\emu.exe', base = [[1, 0, '', 0], [10, 1, emu, 100, true], [11, 10, 'D:\\Emu\\motor.exe', 110], [12, 1, emu, 120, true], [13, 99, emu, 130], [14, 10, 'C:\\Web\\chrome.exe', 110]];
  const of = (rows, id = 10) => { const w = fakeWindows(rows); return w.provenFamily({ pid: 10, created: w.processCreated(id) ?? 'x' }).map(t => t.pid); };
  assert.deepEqual(of(base), [10, 11], 'o mesmo emulador aberto por fora não entra');
  assert.deepEqual(of(base, 12), [], 'número reaproveitado'); assert.deepEqual(of(base.filter(r => r[0] !== 10)), [], 'o emulador se relançou');
  assert.deepEqual(of([...base, [15, 10, '', 140]]), [], 'filho sem identidade'); assert.deepEqual(of([...base, [15, 10, 'C:\\Jogo\\jogo.exe', 140]]), [], 'pode ser o jogo, em outra pasta');
});
test('processos de verdade: acha o filho e o neto, com a identidade, e deixa de fora o que não é da família', { skip: process.platform !== 'win32' }, async t => {
  const { spawn } = require('node:child_process'), { processFamily, closeRetro, alive } = load('native/windows'), idle = 'setInterval(()=>{},1e3)', o = { stdio: 'ignore', windowsHide: true, detached: true };
  const open = depth => depth ? `require('child_process').spawn(process.execPath,['-e',${JSON.stringify(open(depth - 1))}],${JSON.stringify(o)});${idle}` : idle;
  const parent = spawn(process.execPath, ['-e', open(2)], o), other = spawn(process.execPath, ['-e', idle], o);
  let family = []; t.after(() => { for (const id of new Set([...family.map(x => x.pid), parent.pid, other.pid])) try { process.kill(id); } catch { /* já saiu */ } });
  await until(() => (family = processFamily(parent.pid)).length === 3);
  assert.equal(family[0].pid, parent.pid); assert.ok(!family.some(x => x.pid === other.pid)); assert.ok(family.every(alive));
  await Promise.all(family.map(x => closeRetro(x.pid, true))); await until(() => !family.some(alive));
  assert.equal(processFamily(other.pid).length, 1); assert.deepEqual(processFamily(parent.pid), []);
});

test('revisão: cada pedido fecha só o processo indicado, sem levar filhos fora da confirmação', async () => {
  const calls = [];
  const windows = load('native/windows', {
    './dll': { dll: () => undefined, system32: 'sistema' },
    'node:child_process': { spawn(_, args) {
      calls.push(args);
      const p = new (require('node:events').EventEmitter)();
      setImmediate(() => p.emit('exit', 0));
      return p;
    } },
  });
  await windows.closeRetro(22, false); await windows.closeRetro(22, true);
  assert.deepEqual(calls, [['/PID', '22'], ['/PID', '22', '/F']]);
});
