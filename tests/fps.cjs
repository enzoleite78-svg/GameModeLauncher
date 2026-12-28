// FPS com eventos inventados e Windows de mentira. Nenhum teste abre sessão do Windows, pede administrador ou muda grupo.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { spawn } = require('node:child_process');
const { build, buildSync } = require('esbuild');
function load(entry) {
  const module = { exports: {} };
  const { text } = buildSync({ entryPoints: ['src/main/' + entry + '.ts'], bundle: true, platform: 'node', write: false, external: ['koffi'] }).outputFiles[0];
  new Function('module', 'exports', 'require', text)(module, module.exports, require);
  return module.exports;
}
const etw = load('native/etw'), { FrameCounter, serve } = load('fpsWorker'), { FpsMonitor } = load('fps');
const { FpsAccess, accessCommand, LOG_USERS, ADMINS } = load('fpsAccess'), { sidText } = load('native/account');
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(check, ms = 8000) { for (const end = Date.now() + ms; Date.now() < end; await wait(20)) if (check()) return true; return false; }
const folder = t => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fps-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; };

const NOW = 1790000000000;
function record(provider, id, { pid = 7, at = NOW, flags = 0 } = {}) {
  const h = Buffer.alloc(etw.HEADER);
  h.writeUInt16LE(flags, 4); h.writeUInt32LE(pid, 12); h.writeBigInt64LE(BigInt(at) * 10000n + 116444736000000000n, 16);
  etw.guidBytes(etw.providers[provider].id).copy(h, 24); h.writeUInt16LE(id, 40);
  return h;
}
const dxgi = (chain, flags = 0) => { const b = Buffer.alloc(12); b.writeBigUInt64LE(BigInt(chain)); b.writeUInt32LE(flags, 8); return b; };
/** `fps` quadros por segundo, até `end`. */
const frames = (counter, fps, { end = NOW, source = 'runtime', key = 'a', pid = 7, seconds = 1.5 } = {}) => {
  for (let i = Math.floor(fps * seconds); i >= 0; i--) counter.add({ pid, source, key, at: end - i * 1000 / fps });
};

test('evento gravado vira quadro: DX10 a DX12, DX9 e núcleo de vídeo', () => {
  assert.deepEqual(etw.decodeFrame(record('dxgi', 42), dxgi(5)), { pid: 7, source: 'runtime', key: 'ca110500000000000000', at: NOW });
  assert.equal(etw.decodeFrame(record('dxgi', 55), dxgi(5)).source, 'runtime');
  assert.equal(etw.decodeFrame(record('d3d9', 1), dxgi(5, 1)).source, 'runtime');
  assert.deepEqual([etw.decodeFrame(record('kernel', 184), Buffer.from('0100000022000000000000ff', 'hex'))].map(f => [f.source, f.key]), [['kernel', '802e22000000000000ff']]);
  // Jogo de 32 bits: o endereço tem 4 bytes.
  assert.equal(etw.decodeFrame(record('dxgi', 42, { flags: 0x20 }), Buffer.from('0500000000000000', 'hex')).key, 'ca1105000000');
});
test('teste de janela, outro evento, outro programa do Windows e dados cortados não contam', () => {
  assert.equal(etw.decodeFrame(record('dxgi', 42), dxgi(5, 1)), undefined);
  assert.equal(etw.decodeFrame(record('dxgi', 43), dxgi(5)), undefined);
  assert.equal(etw.decodeFrame(Buffer.alloc(etw.HEADER), dxgi(5)), undefined);
  assert.equal(etw.decodeFrame(record('dxgi', 42), Buffer.alloc(8)), undefined);
  assert.equal(etw.decodeFrame(record('kernel', 184), Buffer.alloc(4)), undefined);
});
test('estruturas do Windows têm os tamanhos e lugares certos', () => {
  const p = etw.sessionProperties();
  assert.deepEqual([p.readUInt32LE(0), p.readUInt32LE(64), p.readUInt32LE(68), p.readUInt32LE(116)], [p.length, 0x100, 1, 120]);
  assert.equal(etw.eventFilter([42, 55]).toString('hex'), '010002002a003700');
  const e = etw.enableParameters(9n);
  assert.deepEqual([e.length, e.readUInt32LE(0), e.readBigUInt64LE(32), e.readUInt32LE(40)], [48, 2, 9n, 1]);
});
test('conta 30, 60, 144 e 360 quadros por segundo', () => {
  for (const fps of [30, 60, 144, 360]) { const c = new FrameCounter(); frames(c, fps); assert.equal(Math.round(c.read(NOW).fps), fps); }
});
test('uma fonte só: DXGI e núcleo juntos não dobram, e duas janelas não somam', () => {
  const c = new FrameCounter();
  frames(c, 60); frames(c, 60, { source: 'kernel' }); frames(c, 20, { key: 'b' });
  assert.deepEqual([Math.round(c.read(NOW).fps), c.read(NOW).runtime], [60, true]);
});
test('Vulkan e OpenGL vêm do núcleo, mesmo com uma janelinha comum por perto', () => {
  const c = new FrameCounter();
  frames(c, 2, { seconds: 2 }); frames(c, 120, { source: 'kernel' });
  assert.deepEqual([Math.round(c.read(NOW).fps), c.read(NOW).runtime], [120, false]);
});
test('jogo parado ou carregando deixa de mostrar número antigo, e a memória tem limite', () => {
  const c = new FrameCounter();
  frames(c, 60);
  assert.equal(c.read(NOW + 3000).fps, 0);
  for (let i = 0; i < 500; i++) c.add({ pid: 7, source: 'runtime', key: 'k' + i, at: NOW });
  for (let i = 0; i < 50000; i++) c.add({ pid: 7, source: 'runtime', key: 'k0', at: NOW + i });
  assert.ok(c.streams.size <= 64 && c.streams.get('runtime:7:k0').times.length <= 4096);
});

/** Um Windows de mentira: sessões com nome e identificador, reaproveitado como no de verdade. */
function fakeWindows() {
  const live = new Map(), memory = [null], text = b => b.toString('utf16le').replace(/\0.*$/s, '');
  const end = s => { live.delete(s.name); s.done?.(); };
  const api = {
    StartTraceW(handle, name) { if (live.has(name)) return 183; let id = 1; while ([...live.values()].some(s => s.id === id)) id++; live.set(name, { id, name }); handle.writeBigUInt64LE(BigInt(id)); return 0; },
    ControlTraceW(id, name) { const s = name ? live.get(name) : [...live.values()].find(s => BigInt(s.id) === BigInt(id)); if (!s) return 4201; end(s); return 0; },
    EnableTraceEx2: () => 0, CloseTrace: () => 0,
    OpenTraceW: log => live.get(text(memory[Number(log.readBigUInt64LE(8))]))?.id ?? 0xffffffffffffffffn,
    ProcessTrace: { async(traces, n, a, b, done) { [...live.values()].find(s => BigInt(s.id) === traces.readBigUInt64LE()).done = () => done(null, 0); } },
  };
  const koffi = { address: b => memory.push(b) - 1, register: f => f, unregister() {}, pointer: x => x, proto: () => 0 };
  const code = buildSync({ entryPoints: ['src/main/native/etw.ts'], bundle: true, platform: 'node', write: false, external: ['./dll'] }).outputFiles[0].text, module = { exports: {} };
  new Function('module', 'exports', 'require', code)(module, module.exports, id => id === './dll' ? { dll: () => name => api[name], native: () => koffi } : require(id));
  return { live, api, open: name => module.exports.openFrames(() => true, () => {}, name), end: name => end(live.get(name)) };
}
test('dois launchers medem ao mesmo tempo, e um não encerra a sessão do outro', async () => {
  const { sessionName } = load('fps'), A = sessionName?.('C:\\dados\\um'), B = sessionName?.('C:\\dados\\dois'), w = fakeWindows();
  const a = await w.open(A), b = await w.open(B); assert.equal(w.live.size, 2, 'as duas vivas'); assert.notEqual(A, B); assert.equal(sessionName('c:\\DADOS\\um'), A);
  await a.close(); await a.close(); assert.deepEqual([...w.live.keys()], [B]);
  // Sobra de uma queda do próprio launcher: a nova entra no lugar, e fechar a antiga não derruba a nova.
  const again = await w.open(B); await b.ended; await b.close(); assert.deepEqual([...w.live.keys()], [B]);
  // Encerrada por fora, com o identificador já dado a outra: fechar não mexe em ninguém.
  w.end(B); await again.ended; const other = await w.open(A); await again.close(); assert.deepEqual([...w.live.keys()], [A]); await other.close(); assert.equal(w.live.size, 0);
});

/** Processo e sessão de mentira. */
function worker(o = {}) {
  const port = new EventEmitter(), log = { said: [], exit: [], closed: 0, kernel: [] };
  let end, onFrame, wants;
  const ended = new Promise(r => { end = r; });
  port.send = m => log.said.push(m);
  const w = serve(port, code => log.exit.push(code), async (w, f) => {
    await o.before; if (o.error) throw o.error;
    wants = w; onFrame = f;
    return { ended, async kernel(on) { log.kernel.push(on); }, async close() { log.closed++; end(); } };
  }, 15);
  return { port, log, w, end: () => end(), feed: (pid, fps, source = 'runtime') => { if (wants(pid)) frames({ add: onFrame }, fps, { pid, source, end: Date.now() }); } };
}
test('só os processos do jogo contam, e trocar de jogo começa do zero', async () => {
  const x = worker(); await x.w.ready;
  x.port.emit('message', { pids: [7] });
  x.feed(8, 200); await wait(40);
  assert.ok(x.log.said.every(m => m.idle));
  x.feed(7, 60); await wait(40);
  const { graph, ...said } = x.log.said.at(-1);
  assert.deepEqual(said, { fps: 60, ms: 16.7 });
  assert.ok(graph.length === 30 && graph.every(t => t === 16.7));
  x.port.emit('message', { pids: [9] }); await wait(40);
  assert.deepEqual(x.log.said.at(-1), { idle: true });
  await x.w.stop(0);
  assert.deepEqual([x.log.closed, x.log.exit], [1, [0]]);
});
test('o núcleo só liga quando faz falta e desliga quando o caminho comum aparece', async () => {
  const x = worker(); await x.w.ready;
  await wait(80); assert.deepEqual(x.log.kernel, [], 'sem jogo, nada liga');
  x.port.emit('message', { pids: [7] });
  assert.ok(await until(() => x.log.kernel.length === 1));
  x.feed(7, 60, 'kernel'); await wait(40); assert.equal(x.log.said.at(-1).fps, 60);
  x.feed(7, 60); assert.ok(await until(() => x.log.kernel.length === 2));
  assert.deepEqual(x.log.kernel, [true, false]);
  await x.w.stop(0);
});
test('fim do jogo, queda do launcher e sessão encerrada por fora sempre fecham uma vez', async () => {
  const a = worker(); await a.w.ready; a.port.emit('message', { stop: true }); a.port.emit('disconnect'); await wait(20);
  assert.deepEqual([a.log.closed, a.log.exit], [1, [0]]);
  let go; const b = worker({ before: new Promise(r => { go = r; }) });
  b.port.emit('disconnect'); go(); await b.w.ready;
  assert.deepEqual([b.log.closed, b.log.exit], [1, [0]], 'saiu enquanto a sessão ainda abria');
  const c = worker(); await c.w.ready; c.end(); await wait(20);
  assert.deepEqual([c.log.said.at(-1), c.log.exit], [{ failed: 'error' }, [1]]);
});
test('sem permissão avisa e sai', async () => {
  const x = worker({ error: new etw.FrameError(5) }); await x.w.ready; await wait(10);
  assert.equal(x.log.exit.length, 1); assert.ok(x.log.said[0].failed);
});

/** O processo de verdade, com a sessão trocada por uma que anota num arquivo. */
async function realWorker(dir) {
  const out = path.join(dir, 'worker.cjs');
  const fake = `import fs from 'node:fs'; export class FrameError extends Error {}
    export async function openFrames(wants, onFrame) { const note = t => fs.appendFileSync(process.env.FPS_NOTE, t + ' '); note('abriu'); let end; const ended = new Promise(r => { end = r; });
      const timer = setInterval(() => { if (wants(7)) for (let i = 0; i < 2; i++) onFrame({ pid: 7, source: 'runtime', key: 'a', at: Date.now() - i * 10 }); }, 20);
      return { ended, async kernel() {}, async close() { clearInterval(timer); note('fechou'); end(); } }; }`;
  await build({ entryPoints: ['src/main/fpsWorker.ts'], bundle: true, platform: 'node', format: 'cjs', outfile: out, plugins: [{ name: 'fake', setup(b) {
    b.onResolve({ filter: /native\/etw$/ }, () => ({ path: 'etw', namespace: 'fake' }));
    b.onLoad({ filter: /.*/, namespace: 'fake' }, () => ({ contents: fake, resolveDir: process.cwd() }));
  } }] });
  return { out, note: path.join(dir, 'note') };
}
const said = file => fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : '';
test('processo de verdade: mede, para com o jogo e fecha a sessão', async t => {
  const { out, note } = await realWorker(folder(t));
  const m = new FpsMonitor({ worker: out, home: 'x', pids: () => [7] });
  process.env.FPS_NOTE = note; t.after(() => { delete process.env.FPS_NOTE; });
  m.start(); m.start();
  assert.equal(m.read().state, 'measuring');
  assert.ok(await until(() => m.read().state === 'ready'));
  assert.ok(m.read().fps > 0 && m.read().ms > 0);
  m.stop();
  assert.deepEqual(m.read(), { state: 'off' });
  assert.ok(await until(() => said(note) === 'abriu fechou'), said(note));
});
test('o launcher cai: o processo percebe e fecha a sessão sozinho', async t => {
  const dir = folder(t), { out, note } = await realWorker(dir), parent = path.join(dir, 'pai.cjs');
  buildSync({ entryPoints: ['src/main/fps.ts'], bundle: true, platform: 'node', format: 'cjs', outfile: path.join(dir, 'fps.cjs') });
  fs.writeFileSync(parent, `new (require('./fps.cjs').FpsMonitor)({ worker: ${JSON.stringify(out)}, home: 'x', pids: () => [7] }).start(); setInterval(() => {}, 1000);`);
  const p = spawn(process.execPath, [parent], { stdio: 'ignore', env: { ...process.env, FPS_NOTE: note } });
  assert.ok(await until(() => said(note) === 'abriu'));
  p.kill('SIGKILL');
  assert.ok(await until(() => said(note) === 'abriu fechou'), said(note));
});
test('processo que falha, some ou nem abre: indisponível, sem insistir', async () => {
  const child = () => Object.assign(new EventEmitter(), { sent: [], send(m) { this.sent.push(m); }, kill() {} });
  let c, opened = 0;
  const m = new FpsMonitor({ worker: 'x', pids: () => { throw new Error('x'); }, fork: () => { opened++; return c = child(); } });
  m.start(); await wait(5); assert.deepEqual(c.sent, [{ pids: [] }]);
  c.emit('message', { failed: 'denied' }); c.emit('exit', 1);
  assert.deepEqual([m.read(), opened], [{ state: 'unavailable' }, 1]);
  m.stop(); m.start(); c.emit('error', new Error('x'));
  assert.equal(m.read().state, 'unavailable');
  const broken = new FpsMonitor({ worker: 'x', pids: () => [], fork: () => { throw new Error('x'); } });
  broken.start(); assert.equal(broken.read().state, 'unavailable');
  // Mensagem atrasada do processo antigo não muda nada.
  m.stop(); c.emit('message', { fps: 60, ms: 16.7 }); assert.equal(m.read().state, 'off');
});

const ME = 'S-1-5-21-1-2-3-1001', OTHER = 'S-1-5-21-1-2-3-500';
function access(t, o = {}) {
  const dir = folder(t), log = [], group = new Set(o.group), note = path.join(dir, 'fps-permissao.json');
  const system = { account: () => o.account === undefined ? { sid: ME, trusted: true } : o.account, inToken: g => (o.token ?? []).includes(g), members: () => o.hidden ? undefined : [...group],
    async run(p) { log.push({ p, noted: fs.existsSync(note) }); const r = await (o.result ?? 'ok'); if (r === 'ok') p.includes('Add-Local') ? group.add(ME) : group.delete(ME); return r; } };
  return { a: new FpsAccess(dir, system), log, group, note, o };
}
test('ativar: comando fixo com a conta de quem usa, anotado antes, e pede para sair da conta', async t => {
  const x = access(t);
  assert.deepEqual(x.a.state(), { state: 'off', ours: false });
  assert.deepEqual(await x.a.enable(), { state: 'relogin', ours: true });
  assert.equal(x.log.length, 1); assert.ok(x.log[0].noted);
  assert.ok(x.log[0].p.includes(`-SID '${LOG_USERS}' -Member '${ME}'`));
  x.o.token = [LOG_USERS]; assert.deepEqual(x.a.state(), { state: 'ready', ours: true });
  await x.a.enable(); assert.equal(x.log.length, 1, 'não pede de novo');
  assert.deepEqual(await x.a.disable(), { state: 'leaving', ours: false });
  assert.ok(!fs.existsSync(x.note)); assert.equal(x.group.size, 0);
});
test('recusar o aviso não é erro e não deixa anotação', async t => {
  const x = access(t, { result: 'refused' });
  assert.deepEqual(await x.a.enable(), { state: 'off', ours: false, refused: true });
  assert.ok(!fs.existsSync(x.note));
});
test('recusar a retirada mantém a permissão e a anotação', async t => {
  const x = access(t); await x.a.enable(); x.o.result = 'refused';
  assert.deepEqual(await x.a.disable(), { state: 'relogin', ours: true, refused: true });
  assert.ok(fs.existsSync(x.note));
});
test('permissão que já existia não é nossa: nem pede, nem retira', async t => {
  const x = access(t, { group: [ME], token: [LOG_USERS] });
  assert.deepEqual(await x.a.enable(), { state: 'ready', ours: false });
  assert.ok((await x.a.disable()).error); assert.equal(x.log.length, 0); assert.ok(x.group.has(ME));
});
test('anotação de outra conta não vale para esta', async t => {
  const x = access(t, { group: [ME, OTHER] });
  fs.writeFileSync(x.note, JSON.stringify({ sid: OTHER }));
  assert.equal(x.a.state().ours, false); assert.ok((await x.a.disable()).error); assert.equal(x.log.length, 0);
});
test('conta que abriu o launcher diferente da que entrou no Windows, ou que não dá para conferir: não pede nada', async t => {
  for (const o of [{ account: { sid: OTHER, trusted: false } }, { account: null }, { hidden: true }]) {
    const x = access(t, o); assert.ok((await x.a.enable()).error); assert.equal(x.log.length, 0); assert.ok(!fs.existsSync(x.note));
  }
});
test('comando que não respondeu a tempo guarda a anotação; o que falhou, não', async t => {
  const slow = access(t, { result: 'slow' }); assert.ok((await slow.a.enable()).error); assert.ok(fs.existsSync(slow.note));
  const failed = access(t, { result: 'failed' }); assert.ok((await failed.a.enable()).error); assert.ok(!fs.existsSync(failed.note));
});
test('dois apertos seguidos abrem um aviso só, e administrador já pode medir', async t => {
  const x = access(t);
  const [first, second] = await Promise.all([x.a.enable(), x.a.enable()]);
  assert.equal(first.state, 'relogin'); assert.ok(second.error); assert.equal(x.log.length, 1);
  assert.equal(access(t, { token: [ADMINS] }).a.state().state, 'ready');
});
test('só SID de pessoa entra no comando, e as aspas ficam fechadas', () => {
  for (const bad of ['', 'fulano', LOG_USERS, 'S-1-5-18', ME + "'; calc", ME + '\n', ME + '"']) assert.throws(() => accessCommand('Add', bad));
  assert.equal(accessCommand('Add', ME).split('"').length, 3);
  assert.ok(accessCommand('Remove', 'S-1-12-1-1-2-3-4').includes('Remove-LocalGroupMember'));
  assert.equal(sidText(Buffer.from('010200000000000520000000' + '2f020000', 'hex')), LOG_USERS);
  assert.equal(sidText(Buffer.alloc(8)), '');
});
test('nas capturas e nos testes a permissão é de mentira e não chama o Windows', async t => {
  const { pretendSystem } = load('fpsAccess'), access = new FpsAccess(folder(t), pretendSystem());
  assert.deepEqual(access.state(), { state: 'off', ours: false });
  assert.deepEqual(await access.enable(), { state: 'relogin', ours: true });
  assert.deepEqual(await access.disable(), { state: 'off', ours: false });
});
test('conta tirada do grupo por fora: a anotação some, menos enquanto o Windows ainda pode responder', async t => {
  const x = access(t); await x.a.enable(); x.group.clear(); assert.deepEqual(x.a.state(), { state: 'off', ours: false }); assert.ok(!fs.existsSync(x.note));
  // Outra pessoa deu a permissão depois: não é nossa para tirar.
  x.group.add(ME); assert.equal(x.a.state().ours, false); assert.ok((await x.a.disable()).error); assert.ok(x.group.has(ME));
  // O Windows não respondeu, a tela confere várias vezes e a resposta chega depois.
  const slow = access(t, { result: 'slow' }); await slow.a.enable(); slow.a.state(); slow.a.state(); assert.ok(fs.existsSync(slow.note)); slow.group.add(ME); assert.deepEqual(slow.a.state(), { state: 'relogin', ours: true });
  // Nunca respondeu: passado o tempo, a anotação some. A de uma versão sem a hora também.
  for (const note of [{ sid: ME, asked: Date.now() - 11 * 60_000 }, { sid: ME }]) { const old = access(t); fs.writeFileSync(old.note, JSON.stringify(note)); assert.equal(old.a.state().state, 'off'); assert.ok(!fs.existsSync(old.note)); }
  // Durante o pedido, a tela pode perguntar. E sem conseguir conferir o grupo, nada é apagado.
  let go; const busy = access(t, { result: new Promise(r => { go = r; }) }), asking = busy.a.enable(); await wait(5); busy.a.state(); assert.ok(fs.existsSync(busy.note)); go('refused'); await asking;
  const blind = access(t, { hidden: true }); fs.writeFileSync(blind.note, JSON.stringify({ sid: ME })); blind.a.state(); assert.ok(fs.existsSync(blind.note));
});

test('revisão: recusa ou falha ao ativar nunca dá ao launcher a permissão que chegou por fora', async t => {
  for (const result of ['refused', 'failed']) {
    let done;
    const x = access(t, { result: new Promise(r => { done = r; }) });
    const pending = x.a.enable();
    x.group.add(ME); done(result);
    assert.equal((await pending).ours, false);
    assert.equal(fs.existsSync(x.note), false);
    assert.ok((await x.a.disable()).error);
    assert.equal(x.log.length, 1);
  }
});

test('revisão: recusar o aviso não deixa pedido pendente se a consulta do grupo falhar', async t => {
  let done;
  const x = access(t, { result: new Promise(r => { done = r; }) });
  const pending = x.a.enable();
  x.o.hidden = true; done('refused');
  assert.ok((await pending).refused);
  assert.equal(fs.existsSync(x.note), false);
});

test('revisão: conta diferente da sessão também não pode pedir retirada', async t => {
  const x = access(t);
  await x.a.enable();
  x.o.account = { sid: ME, trusted: false };
  assert.ok((await x.a.disable()).error);
  assert.equal(x.log.length, 1);
  assert.ok(x.group.has(ME));
});

test('revisão: falha do leitor de eventos não deixa uma sessão ativa', async () => {
  const w = fakeWindows();
  w.api.ProcessTrace.async = (_, n, a, b, done) => done(null, 87);
  const session = await w.open('perfil');
  await session.ended; await session.close();
  assert.equal(w.live.size, 0);
});
