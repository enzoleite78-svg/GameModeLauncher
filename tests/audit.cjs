const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { buildSync } = require('esbuild');

const temp = () => fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'launcher-test-'));

// Os módulos são compilados em memória. Os testes não chamam a Steam nem o Registro.
function load(file, globals = {}, mocks = {}) {
  const code = buildSync({
    entryPoints: ['src/' + file + '.ts'], bundle: true, platform: 'node',
    // O módulo nativo é carregado em tempo de execução, como no build.
    external: ['electron', 'koffi'], write: false,
  }).outputFiles[0].text;
  const mod = {};
  const imports = name => mocks[name] ?? require(name);
  new Function('module', 'require', ...Object.keys(globals), code)(mod, imports, ...Object.values(globals));
  return mod.exports;
}

test('#1 e #3 espaços, tokens ausentes e blocos incompletos', async () => {
  const { parseVdf } = load('main/vdf');
  const input = 'a "b"\u00a0c\v{ d "" } // fim';
  assert.deepEqual(vm.runInNewContext('parseVdf(input)', { parseVdf, input }, { timeout: 500 }), { a: 'b', c: { d: '' } });
  for (const bad of ['a { b c', 'a "b', 'a', 'a { b }', '}', '{', 'a { b { c d }'])
    assert.throws(() => parseVdf(bad), SyntaxError);
  const dir = temp();
  fs.mkdirSync(path.join(dir, 'steamapps'));
  const file = path.join(dir, 'steamapps/libraryfolders.vdf');
  const vdf = 'libraryfolders { "0" { path "' + dir.replaceAll('\\', '/') + '" }';
  const { scanSteam } = load('main/steam');
  fs.writeFileSync(file, vdf);
  assert.equal((await scanSteam(dir)).partial, true);
  fs.writeFileSync(file, vdf + '}');
  assert.equal((await scanSteam(dir)).partial, false);
});

test('#5 não ativa um botão por trás da camada modal', () => {
  let clicks = 0;
  const document = {
    activeElement: { hasAttribute: () => true, click: () => clicks++ },
    addEventListener() {}, querySelectorAll: () => [{ contains: () => false }],
  };
  assert.equal(load('renderer/lib/nav', { document }).activate(), false);
  assert.equal(clicks, 0);
});

test('#7 reconexão rápida, segundo plano e botão segurado na volta', () => {
  const frames = new Map(), events = {}, actions = [];
  let id = 0, focused = true;
  const pad = { index: 0, connected: true, id: 'Xbox', axes: [], buttons: [{ pressed: true }] };
  const input = load('renderer/lib/input', {
    location: { hash: '' }, window: { addEventListener: (k, h) => events[k] = h },
    document: { documentElement: { dataset: {} }, hasFocus: () => focused },
    navigator: { getGamepads: () => pad.connected ? [pad] : [] },
    requestAnimationFrame: fn => { frames.set(++id, fn); return id; },
    cancelAnimationFrame: n => frames.delete(n),
  });
  const tick = () => {
    assert.equal(frames.size, 1);
    const fn = frames.get(id);
    frames.clear();
    fn(100);
  };
  input.onAction(a => actions.push(a));
  tick();
  pad.connected = false;
  events.gamepaddisconnected({ gamepad: pad });
  pad.connected = true;
  events.gamepadconnected({ gamepad: pad });
  tick();
  focused = false;
  events.blur();
  events.keydown({ key: 'Enter' });
  events.mousedown({ button: 3 });
  assert.equal(frames.size, 0);
  focused = true;
  events.focus();
  tick();
  assert.deepEqual(actions, ['accept', 'accept']);
  pad.buttons[0].pressed = false;
  tick();
  pad.buttons[0].pressed = true;
  tick();
  assert.equal(actions.length, 3);
});

async function main(lock = true, capture = false, env = {}) {
  let now = 1700000000000;
  const dir = temp(), handlers = {}, timers = [], states = [], readings = [];
  fs.mkdirSync(path.join(dir, 'steamapps'));
  fs.mkdirSync(path.join(dir, 'config'));
  fs.writeFileSync(path.join(dir, 'config', 'loginusers.vdf'), '"users" { "76561197960265729" { "MostRecent" "1" } }');
  const paths = {};
  const app = Object.assign(new EventEmitter(), {
    requestSingleInstanceLock: () => lock, quit: () => app.quitCalled = true,
    whenReady: async () => {}, getPath: () => dir, paths,
    setPath: (name, value) => paths[name] = value,
  });
  const shell = { openExternal: async () => {} };
  const web = Object.assign(new EventEmitter(), {
    send: (name, data) => states.push(data.phase ?? name), setWindowOpenHandler() {},
    mainFrame: { url: 'http://localhost:5173/' },
  });
  class BrowserWindow extends EventEmitter {
    webContents = web;
    constructor(opts) { super(); app.options = opts; }
    loadURL() {}
    isDestroyed() { return false; }
    setAlwaysOnTop() {}
    moveTop() {}
    minimize() {}
    isMinimized() { return true; }
    restore() { states.push('restore'); }
    show() {}
    focus() { states.push('focus'); }
  }
  const electron = {
    app, shell, BrowserWindow, protocol: { registerSchemesAsPrivileged() {}, handle() {} },
    ipcMain: { handle: (k, h) => handlers[k] = h },
  };
  const execFile = (_, args, opts, cb) => {
    if (args.at(-1) === 'SteamPath') return cb(null, 'SteamPath REG_SZ ' + dir);
    if (args.at(-1) !== 'RunningAppID') return cb(new Error());
    const value = readings.shift();
    if (value == null) return cb(new Error());
    cb(null, 'RunningAppID REG_DWORD 0x' + value.toString(16));
  };
  load('main/index', {
    process: { argv: capture ? ['app', '--capture=.captures'] : [], env: { VITE_DEV_URL: web.mainFrame.url, ...env } }, __dirname,
    Date: class extends Date { static now() { return now; } },
    setTimeout: fn => timers.push(fn),
  }, { electron, 'node:child_process': { execFile } });
  for (let i = 0; lock && !app.options && i < 100; i++) await new Promise(r => setTimeout(r, 5));
  const event = { sender: web, senderFrame: web.mainFrame };
  if (lock && !capture) await handlers['library:refresh'](event);
  return { app, dir, event, handlers, states, shell, tick: async (value, queued = 1) => {
    now += 2500;
    readings.push(value);
    assert.equal(timers.length, queued);
    await timers.shift()();
  } };
}

test('#2 processo secundário não cria uma janela nem IPC', async () => {
  const { app, handlers } = await main(false);
  assert.ok(app.quitCalled);
  assert.equal(app.options, undefined);
  assert.deepEqual(handlers, {});
});

test('#5 e #6 falha ao abrir, duplicata, Registro indisponível e duas ausências', async () => {
  const { handlers, event, states, shell, tick } = await main();
  const launch = () => handlers['game:launch'](event, 42);
  shell.openExternal = async () => { throw Error(); };
  await assert.rejects(launch);
  assert.deepEqual((await handlers['backlog:get'](event, 42)).sessions, []);
  let calls = 0;
  shell.openExternal = async () => { calls++; };
  const pending = launch();
  await assert.rejects(launch);
  await pending;
  assert.equal(calls, 1);
  for (const reading of [42, 0, null, 0, 42, 0]) await tick(reading);
  assert.deepEqual(states, ['launching', 'running']);
  assert.deepEqual((await handlers['backlog:get'](event, 42)).sessions, []);
  await tick(0);
  const history = (await handlers['backlog:get'](event, 42)).sessions;
  assert.equal(history.length, 1);
  assert.equal(history[0].durationMs, history[0].end - history[0].start);
  assert.equal(history[0].partial, false);
  assert.equal(history[0].durationMs, 12500);
  assert.deepEqual(states, ['launching', 'running', 'library:updated', 'stopped', 'restore', 'focus']);
});

test('troca de jogo preserva a sessão anterior e não duplica partidas', async () => {
  const { handlers, event, tick } = await main();
  const sessions = async id => (await handlers['backlog:get'](event, id)).sessions;
  await handlers['game:launch'](event, 42);
  await tick(42);
  await tick(42);
  await handlers['game:launch'](event, 43);
  await tick(42, 2); // descarta o poll antigo
  await tick(42);
  await tick(43);
  assert.equal((await sessions(42)).length, 1);
  assert.equal((await sessions(42))[0].durationMs, 10000);
  await tick(0);
  await tick(0);
  assert.equal((await sessions(43))[0].durationMs, 2500);
});

test('histórico registra só a parte observada ao sair durante o jogo', async () => {
  const { handlers, event, app, tick } = await main();
  await handlers['game:launch'](event, 42);
  await tick(42);
  app.emit('before-quit', { preventDefault() {} });
  for (let i = 0; i < 100 && !app.quitCalled; i++) await new Promise(r => setTimeout(r, 5));
  assert.ok(app.quitCalled);
  assert.equal((await handlers['backlog:get'](event, 42)).sessions[0].partial, true);
});

test('IPC só abre o endereço HTTP(S) de um guia salvo para o jogo', async () => {
  const { handlers, event, shell } = await main();
  const opened = [];
  shell.openExternal = async url => opened.push(url);
  const save = url => handlers['backlog:save'](event, 42, {
    rating: null, checkpoint: '', objectives: '', guides: [{ title: 'Guia', url }],
  });
  await assert.rejects(save('steam://run/1'));
  await save('https://example.org');
  const open = handlers['backlog:open'];
  await assert.rejects(open(event, 42, 'https://example.net'));
  await assert.rejects(open(event, 41, 0));
  await open(event, 42, 0);
  assert.deepEqual(opened, ['https://example.org/']);
});

test('#8 imagem volta após reescaneamento, limpeza ou dez minutos', async () => {
  let calls = 0, now = 1000;
  const net = { fetch: async () => { calls++; throw Error(); } };
  const { ImageService } = load('main/images', { Date: { now: () => now } }, { electron: { net } });
  const dir = temp();
  const images = new ImageService(null, path.join(dir, 'imgcache'), () => null);
  const request = () => images.handle(new Request('gameimg://steam/42/hero'));
  await request();
  await request();
  assert.equal(calls, 1);
  now += 600001;
  await request();
  assert.equal(calls, 2);
  await images.clearCache();
  await request();
  assert.equal(calls, 3);
  const local = path.join(dir, 'appcache/librarycache/42');
  fs.mkdirSync(local, { recursive: true });
  fs.writeFileSync(path.join(local, 'library_hero.jpg'), 'fixture');
  images.setSteamPath(dir);
  assert.equal((await request()).status, 200);
});

test('#11 IPC exige janela, frame principal e URL exatos', async () => {
  const { handlers, event } = await main();
  assert.ok((await handlers['catalog:get'](event)).userData);
  for (const handler of Object.values(handlers)) {
    assert.throws(() => handler({ ...event, senderFrame: null }), /Origem/);
    assert.throws(() => handler({ ...event, senderFrame: { ...event.senderFrame } }), /Origem/);
    assert.throws(() => handler({ ...event, sender: {} }), /Origem/);
  }
  event.senderFrame.url += 'other';
  assert.throws(() => handlers['catalog:get'](event), /Origem/);
});

test('#12 minutos e última sessão indicam atividade independentemente', () => {
  const { hasPlayed, playtime, lastPlayed } = load('renderer/lib/format');
  for (const [min, ts, played] of [[0, 0, false], [1, 0, true], [0, 10, true], [2, 10, true]]) {
    const game = { playtimeMin: min, lastPlayed: ts };
    assert.equal(hasPlayed(game), played);
    assert.equal(playtime(game) === 'Nunca jogado', !played);
    assert.equal(lastPlayed(game) === 'Nunca', !played);
  }
});

test('#14 aceita passos simples e rejeita nomes inválidos no Windows', () => {
  const { validCaptureStep } = load('main/captureLibrary');
  for (const step of ['move-right-up', 'game', 'library-end']) assert.ok(validCaptureStep(step));
  for (const step of ['', 'CON', 'lpt1', 'a.b', 'a/b', 'a\\b', 'a:', 'a ']) assert.ok(!validCaptureStep(step));
});

test('#14 captura comum isolada, perfil real optativo e simulação sempre isolada', async () => {
  const { app } = await main(false, true);
  assert.ok(app.paths.userData);
  assert.equal(app.paths.userData, app.paths.sessionData);
  const real = await main(false, true, { CAPTURE_REAL: '1' });
  assert.deepEqual(real.app.paths, {});
  const large = await main(false, true, { CAPTURE_REAL: '1', CAPTURE_LARGE: '1' });
  assert.ok(large.app.paths.userData);
  assert.notEqual(large.app.paths.userData, app.paths.userData);
});

test('#15 janela iniciada em tela cheia mantém a moldura nativa', async () => {
  const { app } = await main();
  assert.equal(app.options.fullscreen, true);
  assert.equal(app.options.frame, true);
});


test('#4 troca de conta, histórico parcial, sessão local e identidade ausente', async () => {
  const { dir, handlers, event, tick } = await main();
  const refresh = () => handlers['library:refresh'](event);
  const sessions = async () => (await handlers['backlog:get'](event, 42)).sessions;
  const login = path.join(dir, 'config/loginusers.vdf');
  const config = path.join(dir, 'userdata/1/config/localconfig.vdf');
  const manifest = path.join(dir, 'steamapps/appmanifest_42.acf');
  fs.mkdirSync(path.dirname(config), { recursive: true });
  fs.writeFileSync(manifest, '"AppState" { "appid" "42" "name" "Exemplo" }');
  fs.writeFileSync(config, '"UserLocalConfigStore" { "Software" { "Valve" { "Steam" { "apps" { "42" { "Playtime" "90" "LastPlayed" "1200" } } } } } }');
  assert.equal((await refresh()).games[0].playtimeMin, 90);
  await handlers['game:launch'](event, 42);
  await tick(42);
  await tick(0);
  await tick(0);
  assert.equal((await sessions()).length, 1);
  fs.unlinkSync(config);
  assert.equal((await refresh()).games[0].lastPlayed, 1200);
  fs.unlinkSync(manifest);
  fs.writeFileSync(login, '"users" { "76561197960265730" { "MostRecent" "1" "PersonaName" "B" } }');
  const second = await refresh();
  assert.equal(second.profile.name, 'B');
  assert.equal(second.games[0].playtimeMin, 0);
  assert.equal(second.games[0].lastPlayed, 0);
  assert.equal((await sessions()).length, 0);
  fs.unlinkSync(login);
  assert.equal((await refresh()).profile, null);
  assert.equal((await sessions()).length, 0);
  fs.writeFileSync(login, '"users" { "76561197960265729" { "MostRecent" "1" } }');
  assert.equal((await sessions()).length, 1);
});

test('#4 cache de conquistas isolado por SteamID, sem chamadas externas', async () => {
  const dir = temp();
  const { GameDetails } = load('main/details', {}, { electron: {} });
  const details = new GameDetails(dir, { encryptedSteamKey: true });
  fs.mkdirSync(path.join(dir, 'game-details'));
  for (const id of ['76561197960265729','76561197960265730']) {
    const data = { status: 'ok', items: [{ name: id, description: '', unlocked: true, icon: null }] };
    fs.writeFileSync(path.join(dir, 'game-details', 'achievements-' + id + '-42.json'),
      JSON.stringify({ time: Date.now(), data }));
  }
  for (const id of ['76561197960265729','76561197960265730']) {
    assert.equal((await details.achievements(42, id, false)).items[0].name, id);
  }
  assert.equal((await details.achievements(42, null, false)).status, 'no-player');
});

test('#13 grupo encontra o novo elemento pela chave e ignora alvos desabilitados', () => {
  const handlers = [];
  const document = {
    querySelectorAll: selector => selector === '[data-nav-layer]' ? [] : list,
    addEventListener: (_, cb) => handlers.push(cb),
  };
  function button(group, key, x, y, disabled = false) {
    return {
      dataset: { navGroup: group, navKey: key }, closest() {}, getAttribute() {},
      hasAttribute: name => name === 'data-nav' || (disabled && name === 'disabled'),
      getClientRects: () => [1],
      getBoundingClientRect: () => ({ left: x, top: y, width: 10, height: 10, bottom: y+10, right: x+10 }),
      focus() { document.activeElement = this; handlers.forEach(cb => cb({ target: this })); },
      scrollIntoView() {},
    };
  }
  const { move } = load('renderer/lib/nav', { document });
  const first = button('a', 'start', 0, 0);
  const near = button('b', 'near', 0, 30);
  const replacement = button('b', 'saved', 50, 30);
  const list = [first, near, replacement];
  button('b', 'saved', 60, 30).focus();
  first.focus();
  move('down');
  assert.equal(document.activeElement, replacement);
  list[2] = button('b', 'saved', 50, 30, true);
  first.focus();
  move('down');
  assert.equal(document.activeElement, near);
});

test('#4 troca enquanto o jogo fecha não atribui uma sessão à nova conta', async () => {
  const { dir, event, handlers, tick } = await main();
  const account = async id => {
    fs.writeFileSync(path.join(dir, 'config/loginusers.vdf'), '"users" { "' + id + '" { "MostRecent" "1" } }');
    return (await handlers['backlog:get'](event, 42)).sessions;
  };
  await handlers['game:launch'](event, 42);
  await tick(42);
  await tick(42);
  assert.deepEqual(await account('76561197960265730'), []);
  await tick(0);
  await tick(0);
  assert.deepEqual(await account('76561197960265730'), []);
  const old = await account('76561197960265729');
  assert.equal(old.length, 1);
  assert.equal(old[0].partial, true);
  assert.equal(old[0].durationMs, 2500);
});
