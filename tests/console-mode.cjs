// Modo Console: tudo com registro, reinício, processos e área de trabalho de mentira. O roteiro do guardião roda de verdade,
// numa pasta temporária, com os programas do Windows trocados por falsos.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { EventEmitter } = require('node:events');
const { spawn, execFileSync } = require('node:child_process');
const { load, world } = require('./cloud-kit.cjs');
const { ConsoleMode, startupEcho, guardScript, shellValue, safeShell, isOurs, windowsTools, marks, SESSION_ARG, parseCommand, startupApps, readText, writeText, deleteValue, listValues, HKLM, watchInterface, sessionStart, ConsoleShortcut, ConsoleAsk, wantsAsk, withoutAsk, ASK_ARG } =
  load(['consoleMode', 'consoleGuard', 'startupApps', 'native/registry', 'interfaceWatch', 'native/windows', 'consoleShortcut', 'consoleAsk']);
const wait = ms => new Promise(r => setTimeout(r, ms)), root = process.env.SystemRoot ?? 'C:\\Windows', real = windowsTools(root);
const windows = { skip: process.platform !== 'win32' };

function pc(w, over = {}) {
  const pcs = { user: null, machine: 'explorer.exe', ruled: false, bar: true, log: [], open: new Set(), ok: true, power: true, guarded: true, now: 1e6, entered: 0, ...over };
  const io = {
    shell: () => { if (pcs.broken) throw new Error('x'); return { user: pcs.user, machine: pcs.machine, ruled: pcs.ruled }; },
    setShell: v => { pcs.log.push(v === null ? 'limpa' : isOurs(v) ? 'arma' : v); if (pcs.refuse) return false; pcs.user = v; return true; },
    taskbar: () => pcs.bar, explorer: async () => { pcs.log.push('explorer:' + (isOurs(pcs.user) ? 'armado' : 'normal')); if (!pcs.noBar) pcs.bar = true; return true; },
    rehearse: async g => { pcs.log.push('ensaio'); pcs.during?.(); assert.ok(fs.existsSync(g)); return pcs.ok; },
    power: async k => { pcs.log.push(k + (w.has(LEAVING) ? ':avisado' : '')); return pcs.power; }, guarded: () => pcs.guarded,
    apps: async () => [{ id: 'a'.repeat(16), name: 'GameModeSync', file: 'C:\\A\\GameModeSync.exe', args: [] }, { id: 'b'.repeat(16), name: 'Som', file: 'C:\\B\\som.exe', args: ['-x'] }],
    isOpen: f => pcs.open.has(f), open: async a => { pcs.log.push('abre:' + a.name); if (pcs.noOpen) return false; pcs.open.add(a.file); return true; },
    sample: () => ({ memoryMb: 1, totalMb: 2, processes: 3 }), entered: () => pcs.entered, wait: async ms => { await pcs.pause?.(ms); },
  };
  const all = [];
  const make = (o = {}) => { const m = new ConsoleMode({ dir: w.at('preparo'), launcher: 'C:\\L\\GameModeLauncher.exe', tools: real, io, safe: false, packaged: true, session: false, quit: () => pcs.log.push('sai'), now: () => pcs.now, ...o }); all.push(m); return m; };
  // O Windows não deixa apagar a pasta com o sinal de vida aberto.
  return { pcs, make, end: () => { for (const m of all) if (m.pulse !== undefined) fs.closeSync(m.pulse); w.end(); } };
}
const yes = async () => true, LEAVING = 'preparo/console/desligando', ENTRIES = 'preparo/console/entradas', BAR = 'preparo/console/barra';
/** O que o guardião faz no começo de cada entrada pelo Modo Console. */
const enter = (w, pcs) => { pcs.user = null; pcs.bar = false; pcs.log.length = 0; fs.mkdirSync(w.at('preparo/console'), { recursive: true }); for (const m of [BAR, LEAVING]) fs.rmSync(w.at(m), { force: true }); fs.appendFileSync(w.at(ENTRIES), 'x\r\n'); };
/** Disco cheio só para o arquivo das escolhas. */
async function fullDisk(work) { const open = fs.openSync; fs.openSync = (file, ...r) => { if (String(file).endsWith('modo-console.json.tmp')) throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }); return open(file, ...r); }; try { return await work(); } finally { fs.openSync = open; } }

test('arma, confere, cancela e devolve o valor que havia antes', async () => {
  const w = world(), { pcs, make, end } = pc(w);
  try {
    const m = make();
    let s = await m.state();
    assert.deepEqual([s.supported, s.armed, s.always, s.desktopless], [true, false, false, false]);
    assert.equal(s.apps[0].suggested, true); assert.ok(s.apps.every(a => !a.chosen)); assert.ok(!JSON.stringify(s).includes('C:\\'), 'a tela nunca recebe caminhos');
    s = await m.change({ kind: 'restart' });
    assert.ok(s.armed); assert.deepEqual(pcs.log, ['ensaio', 'arma', 'restart']);
    assert.equal(JSON.parse(w.read('preparo/modo-console.json')).before, null);
    s = await m.change({ kind: 'cancel' }); assert.equal(pcs.user, null); assert.ok(!s.armed);
    pcs.user = 'explorer.exe';
    await m.change({ kind: 'signout' }); await make().change({ kind: 'signout' });
    await make().change({ kind: 'cancel' }); assert.equal(pcs.user, 'explorer.exe', 'armar duas vezes não perde o original');
    pcs.power = false; await assert.rejects(m.change({ kind: 'restart' }), /não aceitou reiniciar/); assert.equal(pcs.user, 'explorer.exe');
    for (const bad of [null, {}, { kind: 'x' }, { kind: 'always' }, { kind: 'keep', id: 'C:\\x.exe', on: true }]) await assert.rejects(m.change(bad));
    pcs.power = true; await m.change({ kind: 'signout' }); enter(w, pcs);
    await make({ session: true }).ready(yes); assert.equal(pcs.user, 'explorer.exe', 'o guardião apaga o nosso; o launcher devolve o de antes');
  } finally { end(); }
});

test('recusa sem mexer: outro Shell, regra, leitura falha, ensaio recusado, modo seguro e sem empacotar', async () => {
  const w = world();
  try {
    const cases = [[{ user: 'C:\\kiosk.exe' }], [{ machine: 'outro.exe' }], [{ machine: null }], [{ ruled: true }], [{ broken: true }], [{}, { safe: true }], [{}, { packaged: false }], [{ user: 'explorer.exe,x.exe' }], [{}, { dir: 'C:\\a^b\\preparo' }]];
    for (const [over, opts] of cases) {
      const { pcs, make } = pc(w, over), m = make(opts), before = pcs.user, s = await m.state();
      assert.equal(s.supported, false); assert.ok(s.reason);
      await assert.rejects(m.change({ kind: 'restart' })); await assert.rejects(m.change({ kind: 'always', on: true }));
      assert.equal(pcs.user, before); assert.deepEqual(pcs.log, []); assert.equal((await m.state()).always, false);
    }
    const a = pc(w, { ok: false }); await assert.rejects(a.make().change({ kind: 'restart' }), /ensaio/); assert.equal(a.pcs.user, null);
    const b = pc(w); b.pcs.during = () => { b.pcs.user = 'C:\\kiosk.exe'; };
    await assert.rejects(b.make().change({ kind: 'restart' }), /Outro programa/); assert.equal(b.pcs.user, 'C:\\kiosk.exe');
    const c = pc(w, { refuse: true }); await assert.rejects(c.make().change({ kind: 'restart' }), /não guardou/);
    const d = pc(w), m = d.make(); await m.change({ kind: 'always', on: true }); d.pcs.user = 'C:\\kiosk.exe';
    await m.change({ kind: 'always', on: false }); assert.equal(d.pcs.user, 'C:\\kiosk.exe', 'não apaga o que é de outro');
  } finally { w.end(); }
});

test('"sempre" sobrevive a uma sessão saudável e só rearma com a interface de pé', async () => {
  const w = world(), { pcs, make, end } = pc(w);
  try {
    await make().change({ kind: 'always', on: true }); assert.ok(isOurs(pcs.user));
    enter(w, pcs); await make({ session: true }).ready(async () => false); assert.equal(pcs.user, null, 'interface caiu');
    fs.rmSync(w.at(ENTRIES)); enter(w, pcs);
    const m = make({ session: true });
    await m.change({ kind: 'keep', id: 'b'.repeat(16), on: true });
    await m.ready(yes); assert.ok(isOurs(pcs.user)); assert.ok(pcs.log.includes('abre:Som')); assert.ok(!pcs.log.includes('abre:GameModeSync'));
    m.measure(); assert.ok((await m.state()).samples.console); assert.equal((await m.state()).samples.desktop, null);
    // Fechar: valor normal, Explorer, barra confirmada, recado ao guardião e só então rearmado.
    pcs.log.length = 0; assert.ok(!w.has(BAR));
    await m.leave(); assert.deepEqual(pcs.log, ['limpa', 'explorer:normal', 'ensaio', 'arma']);
    assert.ok(w.has(BAR)); assert.ok(!w.has(ENTRIES), 'terminou bem'); assert.ok(isOurs(pcs.user));
    m.measure(); assert.equal((await m.state()).samples.desktop, null, 'sessão misturada não conta');
    enter(w, pcs); await make({ session: true }).ready(yes); assert.ok(isOurs(pcs.user), 'e vale de novo na entrada seguinte');
  } finally { end(); }
});

test('uma entrada ruim pausa o "sempre": aberturas normais não rearmam nem apagam a contagem', async () => {
  const w = world(), { pcs, make, end } = pc(w);
  try {
    // Abre e fecha o launcher na área de trabalho, inclusive com o Windows encerrando a sessão.
    const normal = async () => { pcs.bar = true; const m = make(); await m.ready(yes); await m.leave(); const n = make(); await n.ready(yes); assert.ok(await n.power(async () => true)); make().sessionEnd(); return n.state(); };
    const bad = async () => { enter(w, pcs); await make({ session: true }).ready(yes); pcs.user = null; };
    await make().change({ kind: 'always', on: true }); await bad();
    let s = await normal(); assert.equal(pcs.user, null, 'não rearma em silêncio'); assert.ok(s.always && s.paused); assert.equal(s.notes.length, 1); assert.match(s.notes[0], /em pausa[\s\S]*escolha “Modo Console” de novo/); assert.ok(w.has(ENTRIES));
    // Retomar de propósito.
    s = await make().change({ kind: 'always', on: true }); assert.ok(isOurs(pcs.user)); assert.deepEqual([s.paused, s.notes.length], [false, 0]); assert.ok(!w.has(ENTRIES));
    // Ou entrar uma vez e sair bem.
    await bad(); await normal(); await make().change({ kind: 'restart' }); enter(w, pcs);
    const m = make({ session: true }); await m.ready(yes); s = await m.state(); assert.equal(pcs.user, null); assert.match(s.notes[0], /se esta sessão terminar bem/);
    await m.leave(); assert.ok(isOurs(pcs.user)); assert.equal((await make().state()).paused, false);
    // Duas ruins, com aberturas normais no meio: desliga e não volta sozinho.
    await bad(); s = await normal(); assert.ok(s.paused); await bad(); s = await normal(); assert.deepEqual([s.always, s.paused], [false, false]); assert.equal(pcs.user, null);
    const last = pc(w); fs.rmSync(w.at(ENTRIES)); await last.make().change({ kind: 'always', on: true }); enter(w, last.pcs); enter(w, last.pcs); last.pcs.bar = true;
    const l = last.make(); await l.ready(yes); assert.match((await l.state()).notes[0], /duas entradas seguidas/);
    // Quatro falhas seguidas não mantêm nada ligado.
    for (let i = 0; i < 4; i++) { await bad(); s = await normal(); assert.deepEqual([s.always, s.armed], [false, false]); }
  } finally { end(); }
});

test('cancelar desfaz também o desligamento pedido; barra aberta por fora é avisada ao guardião', async () => {
  const w = world(), { pcs, make, end } = pc(w);
  try {
    enter(w, pcs); let m = make({ session: true });
    await m.change({ kind: 'restart' }); assert.ok(w.has(LEAVING));
    await m.change({ kind: 'cancel' }); assert.ok(!w.has(LEAVING)); assert.equal(pcs.user, null);
    await m.leave(); assert.ok(pcs.bar && w.has(BAR), 'fechar volta a abrir a área de trabalho');
    for (const how of ['leave', 'again', 'power']) {
      enter(w, pcs); m = make({ session: true }); pcs.bar = true; // O Explorer foi aberto pelo Gerenciador de Tarefas.
      await (how === 'power' ? m.power(async () => true) : m[how]()); assert.ok(w.has(BAR), how); assert.ok(!pcs.log.includes('explorer:normal'));
    }
    fs.rmSync(w.at(BAR)); await make().leave(); assert.ok(!w.has(BAR), 'sessão normal não deixa recado');
  } finally { end(); }
});

test('desligar, reiniciar e sair da conta avisam o guardião antes', async () => {
  const w = world(), { pcs, make, end } = pc(w);
  try {
    enter(w, pcs); let m = make({ session: true });
    await m.change({ kind: 'restart' }); assert.deepEqual(pcs.log, ['ensaio', 'arma', 'restart:avisado']); assert.ok(isOurs(pcs.user));
    assert.ok(!w.has(ENTRIES)); await m.leave(); assert.ok(!pcs.log.includes('explorer:normal'), 'não abre a área de trabalho no caminho');
    enter(w, pcs); m = make({ session: true });
    assert.equal(await m.power(async () => { assert.ok(w.has(LEAVING)); return false; }), false); assert.ok(!w.has(LEAVING)); assert.ok(w.has(ENTRIES));
    await m.leave(); assert.ok(pcs.bar, 'recusado: fechar volta a ser fechar');
    pcs.bar = false; pcs.power = false; await assert.rejects(make({ session: true }).change({ kind: 'signout' }), /sair da conta/); assert.equal(pcs.user, null); assert.ok(!w.has(LEAVING));
    // Pelo próprio Windows: só o que é imediato.
    pcs.power = true; await make().change({ kind: 'always', on: true }); enter(w, pcs);
    m = make({ session: true }); await m.ready(yes); pcs.user = null; pcs.log.length = 0;
    m.sessionEnd(); assert.ok(w.has(LEAVING) && isOurs(pcs.user) && !w.has(ENTRIES)); assert.deepEqual(pcs.log, ['arma']);
    fs.rmSync(w.at(LEAVING)); make().sessionEnd(); assert.ok(!w.has(LEAVING), 'na área de trabalho não há guardião');
  } finally { end(); }
});

test('reiniciar pelo Windows só conta como boa e rearma se a interface respondeu; sessão curta não vira entrada ruim', async () => {
  const w = world(), { pcs, make, end } = pc(w), count = () => w.has(ENTRIES) ? w.read(ENTRIES).split('x').length - 1 : 0;
  try {
    // Sem imagem, com o launcher vivo: a pessoa sempre reinicia pelo Ctrl+Alt+Del.
    for (const how of ['não respondeu', 'nunca apareceu']) {
      await make().change({ kind: 'always', on: true });
      for (let i = 1; i <= 2; i++) {
        enter(w, pcs); const m = make({ session: true }); if (how === 'não respondeu') await m.ready(async () => false);
        m.sessionEnd(); assert.equal(pcs.user, null, how); assert.equal(count(), i); assert.ok(w.has(LEAVING));
        if (i === 1) { pcs.bar = true; const s = await make().state(); assert.ok(s.paused); }
      }
      pcs.bar = true; const n = make(); await n.ready(yes); assert.equal((await n.state()).always, false, 'não se repete'); assert.equal(pcs.user, null);
    }
    // Reiniciou antes da conferência dos cinco segundos: nem boa nem ruim, e a próxima entrada é a normal.
    await make().change({ kind: 'always', on: true });
    const quick = async () => { enter(w, pcs); const m = make({ session: true }); pcs.pause = ms => ms === 5000 ? new Promise(() => {}) : undefined; void m.ready(yes); m.sessionEnd(); pcs.pause = undefined; };
    for (let i = 0; i < 3; i++) { await quick(); assert.equal(count(), 0); assert.equal(pcs.user, null); }
    pcs.bar = true; const d = make(); await d.ready(yes); let s = await d.state(); assert.deepEqual([s.always, s.paused, s.armed], [true, false, true], 'volta a valer sozinho');
    // Uma falha anterior continua anotada.
    enter(w, pcs); make({ session: true }).sessionEnd(); await quick(); assert.equal(count(), 1); s = await make().state(); assert.ok(s.paused);
  } finally { end(); }
});

test('fechar: a interface que caiu antes da conferência não conta como entrada boa; quem escolhe sair não vira entrada ruim', async () => {
  const w = world(), { pcs, make, end } = pc(w), count = () => w.has(ENTRIES) ? w.read(ENTRIES).split('x').length - 1 : 0;
  try {
    // Caiu e o launcher fechou sozinho, com a área de trabalho fechada ou já aberta por fora.
    for (const bar of [false, true]) {
      await make().change({ kind: 'always', on: true });
      for (let i = 1; i <= 2; i++) {
        enter(w, pcs); const m = make({ session: true }); if (i === 2) await m.ready(async () => false); pcs.bar = bar;
        await m.leave(); assert.ok(pcs.bar && w.has(BAR), 'a área de trabalho volta'); assert.equal(count(), i); assert.equal(pcs.user, null);
        if (i === 1) assert.ok((await make().state()).paused);
      }
      const n = make(); await n.ready(yes); assert.equal((await n.state()).always, false); assert.equal(pcs.user, null);
    }
    enter(w, pcs); await make({ session: true, safe: true }).leave(); assert.ok(count() > 0, 'no modo seguro também');
    // Por vontade própria, ainda antes da conferência.
    const early = () => { enter(w, pcs); const m = make({ session: true }); pcs.pause = ms => ms === 5000 ? new Promise(() => {}) : undefined; void m.ready(yes); pcs.pause = undefined; return m; };
    await make().change({ kind: 'always', on: true });
    await early().leave(); assert.equal(count(), 0); assert.equal((await make().state()).paused, false);
    await early().change({ kind: 'desktop' }); assert.equal(count(), 0); assert.ok(isOurs(pcs.user), 'usou a interface: vale como boa');
    await early().power(async () => true); assert.equal(count(), 0); assert.ok(isOurs(pcs.user));
    // Uma falha anterior continua anotada, mesmo se o Windows avisar o fim logo depois.
    enter(w, pcs); const m = early(); await m.leave(); m.sessionEnd(); assert.equal(count(), 1); assert.equal(pcs.user, null);
  } finally { end(); }
});

test('interface que cai de vez conta como entrada ruim, mesmo depois de ter respondido', async () => {
  const w = world(), { pcs, make, end } = pc(w), count = () => w.has(ENTRIES) ? w.read(ENTRIES).split('x').length - 1 : 0;
  try {
    for (const bar of [false, true]) {
      await make().change({ kind: 'always', on: true });
      for (let i = 1; i <= 2; i++) {
        enter(w, pcs); const m = make({ session: true }); await m.ready(yes); assert.equal(isOurs(pcs.user), i === 1, 'com falha anotada, não rearma');
        m.failed(); assert.equal(pcs.user, null, 'desfaz o rearme'); pcs.bar = bar; await m.leave(); assert.ok(pcs.bar); assert.equal(count(), i); assert.equal(pcs.user, null);
      }
      const n = make(); await n.ready(yes); assert.equal((await n.state()).always, false);
    }
    // Nos primeiros cinco segundos, com a conferência ainda em curso.
    await make().change({ kind: 'always', on: true }); enter(w, pcs); let go; const e = make({ session: true });
    pcs.pause = ms => ms === 5000 ? new Promise(r => { go = r; }) : undefined; const late = e.ready(yes); pcs.pause = undefined;
    e.failed(); go(); await late; await e.leave(); assert.equal(count(), 1); assert.equal(pcs.user, null);
    // Ligou o "sempre" nesta mesma sessão, o que limpa a contagem, e depois caiu.
    enter(w, pcs); const f = make({ session: true }); await f.change({ kind: 'always', on: true }); f.failed(); await f.leave(); assert.equal(count(), 1); assert.equal(pcs.user, null);
    // O Windows derruba a interface ao desligar: continua boa. Na área de trabalho, nada muda.
    await make().change({ kind: 'always', on: true }); enter(w, pcs); const g = make({ session: true }); await g.ready(yes); await g.power(async () => true); g.failed(); assert.equal(count(), 0); assert.ok(isOurs(pcs.user));
    make().failed(); assert.equal(count(), 0); assert.ok(isOurs(pcs.user));
  } finally { end(); }
});
test('sem teclado: com o "sempre", desligar no botão duas vezes devolve a entrada normal', async () => {
  const w = world(), { pcs, make, end } = pc(w);
  try {
    // Tela vazia com a interface respondendo por dentro, e o PC desligado no botão: nada mais roda.
    await make().change({ kind: 'always', on: true });
    enter(w, pcs); await make({ session: true }).ready(yes); assert.ok(isOurs(pcs.user), 'a primeira ainda volta ao modo');
    enter(w, pcs); await make({ session: true }).ready(yes); assert.equal(pcs.user, null, 'depois da segunda, entrada normal');
  } finally { end(); }
});

// ---------- O ícone da área de trabalho, sempre numa pasta temporária ----------
const EXE = 'C:\\L\\GameModeLauncher.exe', ICON = 'mesa/Modo Console.lnk';
function shortcut(w, over = {}) {
  fs.mkdirSync(w.at('mesa'), { recursive: true });
  return new ConsoleShortcut({ desktop: () => w.at('mesa'), exe: EXE, icon: 'C:\\L\\resources\\console.ico', dir: w.at('preparo'),
    read: f => JSON.parse(fs.readFileSync(f, 'utf8')), write: (f, link) => { fs.writeFileSync(f, JSON.stringify(link)); return true; }, ...over });
}
test('ícone: cria, reconhece, percebe o apagado à mão e tira só o nosso', () => {
  const w = world();
  try {
    const s = shortcut(w); assert.deepEqual(s.state(), { on: false, reason: null }); assert.ok(!w.has(ICON), 'nada sem pedir');
    s.set(true); assert.deepEqual(s.state(), { on: true, reason: null }); const link = JSON.parse(w.read(ICON)); assert.deepEqual([link.target, link.args], [EXE, ASK_ARG]); assert.deepEqual(fs.readdirSync(w.at('preparo')), []);
    s.set(true); assert.deepEqual(fs.readdirSync(w.at('mesa')), ['Modo Console.lnk']);
    fs.rmSync(w.at(ICON)); assert.equal(s.state().on, false); assert.ok(!w.has(ICON), 'não recria'); s.set(false);
    s.set(true); s.set(false); assert.ok(!w.has(ICON));
    // O que não é nosso: outro programa, outra pasta, outro argumento, arquivo que não é atalho e uma pasta.
    for (const other of ['{"target":"C:\\\\Outro\\\\x.exe","args":"--modo-console"}', '{"target":"D:\\\\L\\\\GameModeLauncher.exe","args":"--modo-console"}', JSON.stringify({ target: EXE, args: '' }), JSON.stringify({ target: EXE, args: ASK_ARG + ' --safe' }), 'lixo']) {
      w.put(ICON, other); assert.equal(s.state().on, false); assert.match(s.state().reason, /não é deste launcher/);
      assert.throws(() => s.set(true), /não é deste launcher/); s.set(false); assert.equal(w.read(ICON), other);
    }
    fs.rmSync(w.at(ICON)); fs.mkdirSync(w.at(ICON)); assert.throws(() => s.set(true)); s.set(false); assert.ok(w.has(ICON)); fs.rmdirSync(w.at(ICON));
    // Um arquivo que surge no meio do caminho não é trocado.
    const race = shortcut(w, { write: (f, link) => { fs.writeFileSync(f, JSON.stringify(link)); w.put(ICON, 'de outro'); return true; } });
    assert.throws(() => race.set(true), /não é deste launcher/); assert.equal(w.read(ICON), 'de outro'); fs.rmSync(w.at(ICON));
    assert.throws(() => shortcut(w, { write: () => false }).set(true), /Não consegui criar/); assert.ok(!w.has(ICON));
    assert.throws(() => shortcut(w, { desktop: () => w.at('sumiu') }).set(true), /Não consegui criar/);
  } finally { w.end(); }
});
test('ícone na página: só com suporte para criar, e sempre dá para tirar', async () => {
  const w = world(), { pcs, make, end } = pc(w);
  try {
    const icon = shortcut(w), m = make({ icon }); let s = await m.state(); assert.deepEqual(s.icon, { on: false, reason: null });
    s = await m.change({ kind: 'icon', on: true }); assert.ok(s.icon.on); assert.deepEqual(pcs.log, [], 'não mexe no Windows'); assert.ok(!s.armed && !s.always);
    await assert.rejects(m.change({ kind: 'icon' }), /Opção inválida/); await assert.rejects(m.change({ kind: 'icon', on: 'sim' }));
    for (const off of [{ packaged: false }, { safe: true }]) {
      w.put(ICON, JSON.stringify({ target: EXE, args: ASK_ARG })); const n = make({ icon, ...off });
      assert.deepEqual((await n.state()).icon, { on: true, reason: null }); s = await n.change({ kind: 'icon', on: false }); assert.equal(s.icon.on, false); assert.equal(s.icon.reason, s.reason); assert.ok(s.reason);
      await assert.rejects(n.change({ kind: 'icon', on: true })); assert.ok(!w.has(ICON));
    }
  } finally { end(); }
});
test('pergunta do ícone: o argumento não reinicia, jogo aberto avisa antes, e o reinício é o mesmo da página', async () => {
  assert.ok(wantsAsk([ASK_ARG])); assert.ok(wantsAsk([ASK_ARG, ASK_ARG, 'C:\\x.exe', '--restart'])); assert.ok(!wantsAsk([])); assert.ok(!wantsAsk(['--modo-console=1'])); assert.ok(!wantsAsk(['--Modo-Console'])); assert.ok(!wantsAsk([ASK_ARG, SESSION_ARG]));
  const w = world(), { pcs, make, end } = pc(w);
  try {
    let game = null, blocked = null; const m = make();
    const ask = new ConsoleAsk({ mode: () => m, game: async () => game, blocked: () => blocked, look: () => ({ textScale: 100, theme: 'dark' }), url: '', parent: () => null });
    let s = await ask.command({ kind: 'state' }); assert.deepEqual([s.supported, s.game, s.leaving], [true, null, false]); assert.deepEqual(pcs.log, []);
    for (const bad of [null, {}, { kind: 'reiniciar' }, 'restart', { kind: 'always', on: true }]) await assert.rejects(ask.command(bad), /Opção inválida/);
    // O jogo abriu depois da pergunta: volta com o aviso, sem reiniciar.
    game = 'Aventura'; s = await ask.command({ kind: 'restart', game: null }); assert.deepEqual([s.game, s.leaving], ['Aventura', false]); assert.deepEqual(pcs.log, []);
    blocked = 'Aguarde a cópia dos saves terminar.'; await assert.rejects(ask.command({ kind: 'restart', game: 'Aventura' }), /saves/); assert.deepEqual(pcs.log, []); blocked = null;
    s = await ask.command({ kind: 'restart', game: 'Aventura' }); assert.ok(s.leaving); assert.deepEqual(pcs.log, ['ensaio', 'arma', 'restart']); assert.ok(isOurs(pcs.user));
    await ask.command({ kind: 'restart', game: 'Aventura' }); assert.equal(pcs.log.length, 3, 'pedido repetido não reinicia outra vez');
    s = await ask.command({ kind: 'cancel' }); assert.equal(s.leaving, false); assert.equal(pcs.user, null);
    // Fechar sem confirmar não muda nada; nem o "sempre" ligado se perde.
    await m.change({ kind: 'always', on: true }); pcs.log.length = 0; await ask.command({ kind: 'close' }); await ask.command({ kind: 'cancel' }); assert.deepEqual(pcs.log, []); assert.ok(isOurs(pcs.user));
    await m.change({ kind: 'cancel' }); pcs.power = false; await assert.rejects(ask.command({ kind: 'restart', game: 'Aventura' }), /não aceitou reiniciar/); assert.equal(pcs.user, null);
    const no = new ConsoleAsk({ mode: () => make({ packaged: false }), game: async () => { throw new Error(); }, blocked: () => null, look: () => ({ textScale: 100, theme: 'dark' }), url: '', parent: () => null });
    s = await no.command({ kind: 'state' }); assert.equal(s.supported, false); assert.match(s.reason, /GameModeHub/); await assert.rejects(no.command({ kind: 'restart', game: null }));
  } finally { end(); }
});

test('cancelar o reinício do ícone devolve o que havia: "sempre", uso único e pausa', async () => {
  assert.deepEqual(withoutAsk(['.', ASK_ARG, '--windowed', ASK_ARG]), ['.', '--windowed']);
  const w = world(), { pcs, make, end } = pc(w), saved = () => JSON.parse(w.read('preparo/modo-console.json')).always;
  const asking = m => new ConsoleAsk({ mode: () => m, game: async () => null, blocked: () => null, look: () => ({ textScale: 100, theme: 'dark' }), url: '', parent: () => null });
  const again = async m => { const ask = asking(m); let closed = 0; ask.close = () => { closed++; }; assert.ok((await ask.command({ kind: 'restart', game: null })).leaving); assert.ok((await ask.command({ kind: 'close' })).leaving, 'fechar não desiste'); await new Promise(setImmediate); assert.equal(closed, 0, 'a janela continua com o Cancelar'); assert.ok(isOurs(pcs.user)); assert.equal((await ask.command({ kind: 'cancel' })).leaving, false); return m.state(); };
  try {
    let s = await again(make()); assert.deepEqual([s.always, s.armed], [false, false], 'uso único');
    const m = make(); await m.change({ kind: 'always', on: true }); s = await again(m); assert.deepEqual([s.always, s.armed, s.paused, saved()], [true, true, false, true], '"sempre"');
    // Em pausa, fora do Modo Console e numa sessão dele em que a barra voltou por fora.
    pcs.user = null; w.put(ENTRIES, 'x\r\n'); s = await again(make()); assert.deepEqual([s.always, s.armed, s.paused, saved()], [true, false, true, true], 'pausa');
    enter(w, pcs); pcs.bar = true; s = await again(make({ session: true })); assert.deepEqual([s.always, s.armed, s.paused], [true, false, true], 'pausa na sessão'); assert.ok(!w.has(LEAVING));
    await m.change({ kind: 'cancel' }); assert.equal(saved(), false, 'o Cancelar da página continua desligando');
  } finally { end(); }
});

test('reiniciar, desistir e reiniciar de novo: o prazo do primeiro pedido não apaga o recado do segundo', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const w = world(), { pcs, make, end } = pc(w);
  try {
    enter(w, pcs); pcs.bar = true; const m = make({ session: true });
    for (const [how, between] of [['ícone', () => m.undo()], ['página', () => m.change({ kind: 'cancel' })], ['sem desistir', () => {}]]) {
      await m.change({ kind: 'restart' }); t.mock.timers.tick(30_000); await between(); assert.equal(w.has(LEAVING), how === 'sem desistir');
      await m.change({ kind: 'restart' }); t.mock.timers.tick(59_000); assert.ok(w.has(LEAVING), how);
      t.mock.timers.tick(1000); assert.ok(!w.has(LEAVING), 'um minuto depois do último, volta ao normal');
    }
    // Desistiu, e logo depois o Windows desliga por outro caminho.
    await m.change({ kind: 'restart' }); m.undo(); m.sessionEnd(); t.mock.timers.tick(60_000); assert.ok(w.has(LEAVING));
  } finally { end(); }
});

/** Numa sessão do modo, com o "sempre" em pausa por causa da entrada anterior. */
async function pausedSession(w, { pcs, make }) {
  await make().change({ kind: 'always', on: true }); enter(w, pcs); enter(w, pcs);
  const m = make({ session: true }); await m.ready(yes); const s = await m.state(); assert.deepEqual([s.always, s.paused, s.armed], [true, true, false]); return m;
}
const how = async m => { const s = await m.state(); return [s.always, s.paused, s.armed]; };
test('dois pedidos seguidos, com o segundo recusado ou desfeito: a pausa volta', async () => {
  for (const first of ['restart', 'desligar']) for (const second of ['restart', 'desligar', 'desfeito']) {
    const w = world(), kit = pc(w), { pcs, end } = kit, name = first + ' e ' + second;
    try {
      const m = await pausedSession(w, kit), ask = (kind, ok) => { pcs.power = ok; return kind === 'restart' ? m.change({ kind }) : m.power(async () => ok); };
      await ask(first, true); assert.ok(!w.has(ENTRIES));
      if (second === 'restart') await assert.rejects(ask(second, false), /não aceitou/); else if (second === 'desligar') assert.equal(await ask(second, false), false); else { await ask('restart', true); m.undo(); }
      // O que a pessoa armou com "Reiniciar no Modo Console" continua; o que o pedido armou sozinho, não.
      assert.deepEqual(await how(m), [true, true, first === 'restart' && second !== 'desfeito'], name); assert.equal(w.read(ENTRIES), 'x\r\nx\r\n', name); assert.ok(!w.has(LEAVING));
    } finally { end(); }
  }
});
test('as entradas guardadas por um pedido não voltam por cima de uma escolha mais nova', async () => {
  for (const newer of [{ kind: 'cancel' }, { kind: 'always', on: false }, { kind: 'always', on: true }, { kind: 'desktop' }]) {
    const w = world(), kit = pc(w), { pcs, end } = kit, name = JSON.stringify(newer);
    try {
      const m = await pausedSession(w, kit); await m.change({ kind: 'restart' }); await m.change(newer); const before = await how(m);
      m.undo(); assert.ok(!w.has(ENTRIES), name); assert.deepEqual(await how(m), before, name);
      assert.equal(await m.power(async () => false), false); assert.ok(!w.has(ENTRIES), name); assert.deepEqual(await how(m), before, name);
    } finally { end(); }
  }
});
test('desligar recusado em pausa: não fica armado; o que já estava armado continua', async () => {
  const w = world(), kit = pc(w), { pcs, make, end } = kit;
  try {
    let m = await pausedSession(w, kit); assert.equal(await m.power(async () => { assert.ok(isOurs(pcs.user)); return false; }), false);
    assert.deepEqual(await how(m), [true, true, false]); assert.equal(pcs.user, null); assert.equal(w.read(ENTRIES), 'x\r\nx\r\n');
    // Armado pela pessoa, mesmo depois de um desligar que tinha armado sozinho.
    assert.ok(await m.power(yes)); await m.change({ kind: 'restart' }); assert.equal(await m.power(async () => false), false); assert.deepEqual(await how(m), [true, true, true]);
    // A escolha feita enquanto o Windows respondia vale mais que a recusa.
    m = await pausedSession(w, kit); assert.equal(await m.power(async () => { await m.change({ kind: 'always', on: true }); return false; }), false); assert.deepEqual(await how(m), [true, false, true]);
    // Fora de pausa e já armado.
    m = make(); assert.equal(await m.power(async () => false), false); assert.deepEqual(await how(m), [true, false, true]);
  } finally { end(); }
});
test('o Windows fecha a sessão perto do prazo de um pedido: o recado fica, mas não para sempre', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const w = world(), kit = pc(w), { pcs, end } = kit;
  try {
    const m = await pausedSession(w, kit); await m.change({ kind: 'restart' }); t.mock.timers.tick(55_000); m.sessionEnd();
    t.mock.timers.tick(5000); assert.ok(w.has(LEAVING), 'o prazo antigo não vale mais'); t.mock.timers.tick(114_000); assert.ok(w.has(LEAVING));
    await m.leave(); assert.ok(!pcs.log.includes('explorer:normal'), 'fechando: não abre a área de trabalho no caminho');
    // O PC continuou ligado: o recado sai, desistir ainda devolve a pausa e fechar abre a área de trabalho.
    t.mock.timers.tick(1000); assert.ok(!w.has(LEAVING)); m.undo(); assert.deepEqual(await how(m), [true, true, false]);
    await m.leave(); assert.ok(pcs.log.includes('explorer:normal') && pcs.bar);
  } finally { end(); }
});

test('o Windows fecha a sessão enquanto responde ao pedido: vale o prazo maior, e nenhum prazo sobra', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const w = world(), kit = pc(w), { end } = kit;
  try {
    const m = await pausedSession(w, kit); assert.ok(await m.power(async () => { m.sessionEnd(); return true; }));
    t.mock.timers.tick(119_000); assert.ok(w.has(LEAVING), 'o de 60 s não entra no lugar'); t.mock.timers.tick(1000); assert.ok(!w.has(LEAVING));
    // Um pedido novo logo depois não perde o recado para um prazo esquecido.
    assert.ok(await m.power(async () => { m.sessionEnd(); return true; })); t.mock.timers.tick(70_000);
    assert.ok(await m.power(yes)); t.mock.timers.tick(59_000); assert.ok(w.has(LEAVING)); t.mock.timers.tick(1000); assert.ok(!w.has(LEAVING), 'e o novo volta a ter um minuto');
  } finally { end(); }
});
test('em pausa e armado de propósito: sem o aviso de que a próxima entrada é a normal', async () => {
  const w = world(), kit = pc(w), { pcs, make, end } = kit;
  try {
    const m = await pausedSession(w, kit); assert.equal((await m.state()).notes.length, 1);
    await m.change({ kind: 'restart' }); pcs.power = false; await assert.rejects(m.change({ kind: 'restart' }), /não aceitou/);
    let s = await m.state(); assert.deepEqual([s.always, s.paused, s.armed, s.notes], [true, true, true, []]);
    // Na área de trabalho também. Desarmado, o aviso volta.
    pcs.bar = true; const d = make(); s = await d.state(); assert.deepEqual([s.paused, s.armed, s.notes], [true, true, []]);
    d.undo(); s = await d.state(); assert.deepEqual([s.paused, s.armed], [true, false]); assert.match(s.notes[0], /A próxima entrada no Windows será a normal/);
  } finally { end(); }
});

test('sair, reabrir o launcher e a área de trabalho que não abre', async () => {
  const w = world(), { pcs, make, end } = pc(w, { bar: false });
  try {
    await make().leave(); assert.deepEqual(pcs.log, [], 'fora do Modo Console não abre nada');
    const a = make({ session: true }); assert.ok(a.again()); assert.ok(w.has('preparo/console/reiniciar')); await a.leave(); assert.deepEqual(pcs.log, []);
    pcs.guarded = false; assert.equal(make({ session: true }).again(), false, 'sem guardião, o launcher se reabre sozinho');
    pcs.noBar = true; await assert.rejects(make({ session: true }).change({ kind: 'desktop' }), /Ctrl\+Shift\+Esc/);
    assert.equal(pcs.log.length, 3); assert.ok(!w.has(BAR), 'sem barra, o guardião ainda abre');
  } finally { end(); }
});

test('modo seguro: cancela e desliga o "sempre", nunca arma, e a volta fica com o guardião', async () => {
  const w = world(), { pcs, make, end } = pc(w);
  try {
    await make().change({ kind: 'always', on: true }); let s = await make({ safe: true }).state(); assert.deepEqual([s.supported, s.always, s.armed], [false, true, true]);
    s = await make({ safe: true }).change({ kind: 'always', on: false }); assert.deepEqual([s.always, s.armed], [false, false]); assert.equal(pcs.user, null);
    await make().change({ kind: 'always', on: true }); s = await make({ safe: true }).change({ kind: 'cancel' }); assert.deepEqual([s.always, s.armed], [false, false]);
    await make().change({ kind: 'always', on: true }); enter(w, pcs);
    const m = make({ safe: true, session: true }); await m.ready(yes); assert.equal(pcs.user, null); assert.ok(w.has('preparo/console/vivo'), 'o guardião sabe que abriu');
    await m.change({ kind: 'desktop' }); assert.deepEqual(pcs.log, ['sai']); await m.leave(); assert.ok(!w.has(ENTRIES)); assert.equal(pcs.user, null);
  } finally { end(); }
});

test('disco cheio não impede cancelar nem deixa o "sempre" pela metade', async () => {
  const w = world(), { pcs, make, end } = pc(w);
  try {
    await make().change({ kind: 'always', on: true });
    const m = make(); await fullDisk(() => assert.rejects(m.change({ kind: 'cancel' }), /disco pode estar cheio/));
    assert.equal(pcs.user, null, 'desarmado mesmo assim'); assert.equal((await m.state()).always, false);
    pcs.user = null; const n = pc(world()); await n.make().change({ kind: 'cancel' });
    const o = n.make(); let saves = 0; const open = fs.openSync;
    fs.openSync = (file, ...r) => { if (String(file).endsWith('modo-console.json.tmp') && ++saves > 1) throw new Error('ENOSPC'); return open(file, ...r); };
    try { await assert.rejects(o.change({ kind: 'always', on: true }), /disco pode estar cheio/); } finally { fs.openSync = open; }
    assert.equal(n.pcs.user, null); assert.equal((await o.state()).always, false); n.end();
    // As duas falhas juntas são ditas juntas.
    const p = pc(world()); await p.make().change({ kind: 'always', on: true }); p.pcs.refuse = true; const q = p.make();
    await fullDisk(() => assert.rejects(q.change({ kind: 'cancel' }), e => /não deixou desfazer/.test(e.message) && /disco/.test(e.message))); p.end();
  } finally { end(); }
});

test('avisos ficam até a mesma ação dar certo; mexer em algo não impede o rearme', async () => {
  const w = world(), { pcs, make, end } = pc(w);
  try {
    await make().change({ kind: 'always', on: true }); await make().change({ kind: 'keep', id: 'b'.repeat(16), on: true }); enter(w, pcs); pcs.noOpen = true; pcs.ok = false;
    const m = make({ session: true });
    // No quinto segundo a pessoa marca um programa, e a gravação ainda está em curso.
    let slow; pcs.pause = async ms => { if (ms === 5000) slow = m.change({ kind: 'keep', id: 'a'.repeat(16), on: true }); else await wait(1); };
    await m.ready(yes); await slow;
    let s = await m.state(); assert.equal(s.notes.length, 3); assert.match(s.notes.join(), /ensaio[\s\S]*Som/);
    await assert.rejects(m.change({ kind: 'always', on: true })); assert.equal((await m.state()).notes.length, 3, 'falhar não apaga');
    s = await m.change({ kind: 'keep', id: 'b'.repeat(16), on: false }); assert.equal(s.notes.length, 2); assert.ok(!s.notes.join().includes('Som'));
    pcs.ok = true; s = await m.change({ kind: 'always', on: true }); assert.ok(!s.notes.join().includes('ensaio'));
    enter(w, pcs); fs.writeFileSync(w.at(ENTRIES), 'x'); const n = make({ session: true });
    let busy = true; pcs.pause = async ms => { if (ms === 5000) n.busy = true; else if (busy) { busy = false; n.busy = false; } };
    await n.ready(yes); assert.ok(isOurs(pcs.user), 'esperou e rearmou');
  } finally { end(); }
});

test('Windows que ignora o ajuste é percebido também ao sair da conta; arquivo estragado vale como vazio', async () => {
  const w = world(), { pcs, make, end } = pc(w);
  try {
    await make().change({ kind: 'always', on: true });
    await make().ready(yes); assert.ok(isOurs(pcs.user), 'mesma sessão do Windows');
    pcs.entered = null; await make().ready(yes); assert.ok(isOurs(pcs.user), 'sem saber quando entrou, não conclui nada');
    pcs.entered = 2e6; const m = make(); await m.ready(yes);
    assert.equal(pcs.user, null); const s = await m.state(); assert.equal(s.always, false); assert.match(s.notes[0], /não usou/);
    w.put('preparo/modo-console.json', '{"always":"sim","keep":["C:\\\\x"],"before":"C:\\\\mau.exe","console":{"at":"x"}}');
    const t = await make().state(); assert.equal(t.always, false); assert.equal(t.samples.console, null);
    await make().change({ kind: 'signout' }); await make().change({ kind: 'cancel' }); assert.equal(pcs.user, null);
  } finally { end(); }
});
test('começo desta sessão do Windows, só leitura', windows, () => {
  const at = sessionStart(); assert.ok(at > Date.now() - require('node:os').uptime() * 1000 - 120000 && at < Date.now());
});

test('o Windows abrindo o launcher junto com os programas de início não atrapalha a volta', () => {
  const w = world();
  try {
    const dir = w.at('preparo');
    assert.equal(startupEcho(dir, ['--console'], SESSION_ARG, 0), false);
    w.put(BAR, '');
    assert.equal(startupEcho(dir, ['--console'], SESSION_ARG, 0), true); assert.equal(startupEcho(dir, ['--console'], SESSION_ARG, null), true);
    assert.equal(startupEcho(dir, ['--console', SESSION_ARG], SESSION_ARG, 0), false); assert.equal(startupEcho(dir, [], SESSION_ARG, 0), false);
    assert.equal(startupEcho(dir, ['--console'], SESSION_ARG, Date.now() + 5000), false, 'de antes de entrar no Windows');
    assert.equal(startupEcho(dir, ['--console'], SESSION_ARG, 0, Date.now() + 200000), false);
  } finally { w.end(); }
});

test('interface morta ou parada: recarrega uma vez e depois fecha, só no Modo Console', async () => {
  const all = [], make = (active, over = {}) => { const win = new EventEmitter(), log = [], o = { answer: async () => 1, play: false }; win.webContents = Object.assign(new EventEmitter(), { reload: () => log.push('recarrega'), forcefullyCrashRenderer: () => { log.push('derruba'); win.webContents.emit('render-process-gone', {}, { reason: 'crashed' }); } });
    all.push(watchInterface(win, { active: () => active, playing: () => o.play, ask: () => o.answer(), quit: () => log.push('fecha'), log: () => {}, patience: 60, every: 1e6, ...over })); return { win, log, o, gone: reason => win.webContents.emit('render-process-gone', {}, { reason }) }; };
  try {
    const a = make(true); a.gone('crashed'); await wait(30); assert.deepEqual(a.log, ['recarrega']); a.gone('oom'); await wait(30); assert.deepEqual(a.log, ['recarrega', 'fecha']);
    const b = make(true); b.win.emit('unresponsive'); await wait(20); b.win.emit('responsive'); await wait(80); assert.deepEqual(b.log, [], 'lentidão curta');
    b.win.emit('unresponsive'); await wait(120); assert.deepEqual(b.log, ['derruba', 'recarrega']); b.win.emit('unresponsive'); await wait(120); assert.deepEqual(b.log.slice(2), ['derruba', 'fecha']);
    const c = make(false); c.gone('crashed'); c.win.emit('unresponsive'); await wait(120); assert.deepEqual(c.log, []);
    const d = make(true); d.gone('clean-exit'); await wait(30); assert.deepEqual(d.log, []);
    const e = make(true, { stable: 60 }); e.gone('crashed'); await wait(120); e.gone('crashed'); await wait(30); assert.deepEqual(e.log, ['recarrega', 'recarrega'], 'estável por um tempo: a contagem recomeça');
  } finally { for (const stop of all) stop(); }
});
test('interface congelada só com o controle: sessenta segundos sem responder contam como queda', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const never = () => new Promise(() => {}), settle = () => new Promise(r => setImmediate(r));
  const make = (active = true) => { const win = new EventEmitter(), log = [], o = { answer: async () => 1, play: false }; win.webContents = Object.assign(new EventEmitter(), { reload() {}, forcefullyCrashRenderer: () => log.push('derruba') });
    watchInterface(win, { active: () => active, playing: () => o.play, ask: () => o.answer(), quit() {}, log() {} }); return { log, o }; };
  const pass = async n => { for (let i = 0; i < n; i++) { t.mock.timers.tick(10_000); await settle(); } };
  const a = make(); await pass(20); assert.deepEqual(a.log, []); a.o.answer = never; await pass(6); assert.deepEqual(a.log, [], 'ainda dentro do prazo'); await pass(1); assert.deepEqual(a.log, ['derruba']);
  // Responde atrasada, dentro do prazo.
  const b = make(); await pass(1); let free; b.o.answer = () => new Promise(r => { free = r; }); await pass(5); b.o.answer = async () => 1; free(); await pass(10); assert.deepEqual(b.log, []);
  const c = make(); await pass(1); c.o.answer = never; await pass(4); c.o.play = true; await pass(20); assert.deepEqual(c.log, [], 'com jogo não conta'); c.o.play = false; await pass(6); assert.deepEqual(c.log, [], 'e recomeça do zero');
  const d = make(false); d.o.answer = never; await pass(20); assert.deepEqual(d.log, []);
  const e = make(); e.o.answer = never; await pass(20); assert.deepEqual(e.log, [], 'abrindo: o prazo é do guardião');
});

test('programas de início: só o que dá para entender, sem Windows nem interpretadores', async () => {
  const env = { SystemRoot: 'C:\\Windows', LocalAppData: 'C:\\U\\Zé\\Local' }, p = c => parseCommand(c, env);
  assert.deepEqual(p('"%LOCALAPPDATA%\\App Um\\a.exe" --min "um dois"'), { file: 'C:\\U\\Zé\\Local\\App Um\\a.exe', args: ['--min', 'um dois'] });
  assert.deepEqual(p('C:\\App Um\\a.exe -silent'), { file: 'C:\\App Um\\a.exe', args: ['-silent'] });
  assert.deepEqual(p('C:\\a\\b.exe'), { file: 'C:\\a\\b.exe', args: [] });
  for (const bad of ['a.exe', '', '\\\\pc\\x\\a.exe', 'C:\\a.exe --p="C:\\x y"', '"C:\\a.exe', '%NADA%\\a.exe', 'C:\\a b.exe c\\d.exe', 'C:\\a.bat', '"C:\\a.exe" "C:\\fim\\"', 'C:\\a.exe\nx']) assert.equal(p(bad), null, bad);
  const e = (name, command, place = 'usuario') => ({ place, name, command });
  const list = await startupApps([e('GameModeSync', '"C:\\S\\GameModeSync.exe" --minimizado'), e('Repetido', 'C:\\S\\GameModeSync.exe --minimizado', 'pc'), e('Seg', 'C:\\Windows\\System32\\Sec.exe'), e('Py', 'C:\\P\\pythonw.exe x.py'), e('Eu', 'C:\\L\\L.exe --console'), e('Falta', 'C:\\F\\f.exe')],
    ['C:\\L\\L.exe'], env, async f => !f.includes('\\F\\'));
  assert.deepEqual(list.map(a => a.name), ['GameModeSync']); assert.match(list[0].id, /^[a-f0-9]{16}$/);
});

test('valor Shell: curto, sem vírgula e apaga a si mesmo antes de qualquer arquivo nosso', () => {
  const v = shellValue(windowsTools('C:\\Windows'), 'C:\\Users\\NomeComVinteLetrasXY\\AppData\\Roaming\\GameModeLauncher\\preparo\\gml.cmd');
  assert.ok(safeShell(v), String(v.length)); assert.ok(isOurs(v)); assert.ok(v.indexOf(' delete ') < v.indexOf('gml.cmd'));
  assert.ok(!safeShell(v.replace('Nome', 'No,e'))); assert.ok(!safeShell(v.replace('Nome', '%a%'))); assert.ok(!safeShell(v.replace('Nome', 'N^me'))); assert.ok(!isOurs('explorer.exe')); assert.ok(!isOurs(null));
});

// ---------- O roteiro de verdade ----------
// O cmd não divide um arquivo com quem mais escreve nele: os falsos tentam de novo, em vez de cair ou perder a linha.
const FAKE = `const fs=require('fs'),path=require('path');const d=process.env.GML_TESTE,at=n=>path.join(d,n);
const busy=f=>{for(const end=Date.now()+10000;;)try{return f();}catch(e){if(e.code!=='EBUSY'||Date.now()>end)throw e;}},log=t=>busy(()=>fs.appendFileSync(at('log.txt'),t+'\\n'));
const plan=JSON.parse(fs.readFileSync(at('plano.json'))),step=plan.shift();fs.writeFileSync(at('plano.json'),JSON.stringify(plan));
const mark=(n,v='')=>busy(()=>fs.writeFileSync(at(path.join('Usuário Zé','preparo','console',n)),v)),arm=()=>busy(()=>fs.writeFileSync(at('shell.txt'),fs.readFileSync(at('valor.txt'))));
log('launcher:'+step+':'+(fs.existsSync(at('shell.txt'))?'armado':'limpo'));
// Se a área de trabalho nunca abrir, o falso não fica aberto: sai em dois minutos com uma linha que reprova o teste.
const after=()=>{const end=Date.now()+120000,t=setInterval(()=>{if(fs.existsSync(at('chamado'))){clearInterval(t);setTimeout(()=>log('launcher:fim'),1500);}else if(Date.now()>end){clearInterval(t);log('launcher:desistiu');}},50);};
let n=0;const beat=()=>mark('vivo',String(++n).padStart(6,'0')+'\\r\\n');
if(step==='cai')process.exit(3);
if(step==='trava')after();
if(step==='congela'){arm();const t=setInterval(beat,300);setTimeout(()=>{clearInterval(t);after();},2000);}
if(step==='vive'){const t=setInterval(beat,900);setTimeout(()=>{clearInterval(t);log('launcher:fim');},9500);}
if(step==='ok')beat();
if(step==='cai armado'){beat();arm();process.exitCode=3;}
if(step==='de novo'){beat();mark('reiniciar');}
if(step==='sai bem'){beat();arm();mark('barra');}
if(step==='desliga'){beat();arm();mark('desligando');}`;
async function entry(plan, o = {}) {
  const w = world();
  try {
    const cmd = (name, lines) => { w.put('tools/' + name, ['@echo off', ...lines, ''].join('\r\n')); return w.at('tools', name); };
    const D = '%GML_TESTE%', say = text => [':anota', `2>nul (>>"${D}\\log.txt" echo ${text}) || if exist "${D}\\plano.json" goto anota`];
    const tools = { ...real,
      reg: cmd('reg.cmd', [...say('reg:%1'), `if "%1"=="query" if not exist "${D}\\shell.txt" exit /b 1`, `if "%1"=="query" type "${D}\\shell.txt"`, `if "%1"=="delete" del "${D}\\shell.txt"`, 'exit /b 0']),
      tasklist: cmd('tasklist.cmd', [`if exist "${D}\\aberto" echo explorer.exe 123`, 'exit /b 0']),
      explorer: cmd('explorer.cmd', ['set "GML_E=normal"', `if exist "${D}\\shell.txt" set "GML_E=armado"`, ...say('explorer:%GML_E%'), `>"${D}\\chamado" echo.`, ...(o.stubborn ? [`if exist "${D}\\uma" >"${D}\\aberto" echo.`, `>"${D}\\uma" echo.`] : [`>"${D}\\aberto" echo.`]), 'exit']),
      // Dez vezes mais rápido: a volta de 10 s do vigia dura 1 s e as outras esperas passam direto.
      ping: cmd('ping.cmd', [...say('ping:%2'), 'set /a W=1', 'if %2 gtr 10 set /a W=2', `"${real.ping}" -n %W% 127.0.0.1 >nul`, 'exit /b 0']) };
    w.put('fake.js', FAKE); w.put('plano.json', JSON.stringify(plan));
    const app = w.at('Jogos & Ação 100%', 'Game Mode Launcher.exe'), guard = w.at('Usuário Zé', 'preparo', 'gml.cmd'), inbox = 'Usuário Zé/preparo/console/';
    fs.mkdirSync(path.dirname(app), { recursive: true }); fs.mkdirSync(w.at(inbox), { recursive: true });
    if (!o.missing) try { fs.linkSync(process.execPath, app); } catch { fs.copyFileSync(process.execPath, app); }
    const whole = guardScript(tools, app, `"${w.at('fake.js')}"`), text = o.unchecked ? whole.replace(/^call :inteiro .*\r\n/m, '') : whole;
    if (o.lines !== null) fs.writeFileSync(guard, o.lines === undefined ? text : typeof o.lines === 'number' ? text.split('\r\n').slice(0, o.lines).join('\r\n') : text.slice(0, text.indexOf(o.lines[0], text.indexOf('\r\n:fim')) + o.lines[1]));
    if (o.folderWindow) w.put('aberto', '');
    if (o.dirty) for (const m of Object.values(marks)) w.put(inbox + m, 'x\r\n');
    const value = shellValue(tools, guard); w.put('valor.txt', value); w.put('shell.txt', value);
    // Só a nossa pasta no PATH: nem um erro do roteiro alcança o Explorer de verdade.
    const env = { SystemRoot: root, ComSpec: real.cmd, PATH: w.at('tools'), PATHEXT: '.COM;.EXE;.BAT;.CMD', USERNAME: 'Zé', USERDOMAIN: 'PC', TEMP: w.dir, GML_TESTE: w.dir };
    const run = tail => new Promise((done, fail) => {
      const child = spawn(real.cmd, [tail], { cwd: w.at('tools'), env, windowsVerbatimArguments: true, windowsHide: true, stdio: 'ignore' });
      // Só para um roteiro preso: com o PC muito ocupado, um que termina bem já levou quase cinco minutos.
      const timer = setTimeout(() => { child.kill(); fail(new Error('O roteiro não terminou.')); }, 600000);
      child.once('exit', code => { clearTimeout(timer); done(code); });
    });
    if (o.rehearse) return { code: await run(`/d /c call "${guard}" --teste`), log: w.has('log.txt') ? w.read('log.txt') : '', shell: w.has('shell.txt') };
    // Como o Windows faz: a linha inteira do valor.
    await run(value.slice(real.cmd.length + 1));
    await wait(2500);
    return { log: w.read('log.txt').trim().split(/\r?\n/), shell: w.has('shell.txt'), entries: w.has(inbox + 'entradas') ? w.read(inbox + 'entradas').split('x').length - 1 : 0, left: w.has(inbox + 'desligando') };
  } finally { for (let i = 0; ; i++) try { w.end(); break; } catch (e) { if (i > 40) throw e; await wait(250); } }
}
const steps = r => r.log.filter(l => !/^(?:reg|ping):/.test(l));

test('guardião: limpa antes de abrir, apaga recados velhos, espera o launcher e abre a área de trabalho uma vez', windows, async () => {
  const r = await entry(['ok'], { dirty: true });
  assert.equal(r.log[0], 'reg:delete', 'a primeira coisa'); assert.deepEqual(steps(r), ['launcher:ok:limpo', 'explorer:normal']); assert.equal(r.shell, false); assert.equal(r.entries, 2, 'conta as entradas');
});
test('guardião: launcher ausente, caindo e reaberto', windows, async () => {
  assert.deepEqual(steps(await entry([], { missing: true })), ['explorer:normal']);
  assert.deepEqual(steps(await entry(['cai'])), ['launcher:cai:limpo', 'explorer:normal']);
  const r = await entry(['de novo', 'de novo', 'ok']); assert.deepEqual(steps(r), ['launcher:de novo:limpo', 'launcher:de novo:limpo', 'launcher:ok:limpo', 'explorer:normal']); assert.equal(r.entries, 1);
});
test('guardião: saída saudável com "sempre" fica armada; queda armada volta ao normal', windows, async () => {
  let r = await entry(['sai bem']); assert.deepEqual(steps(r), ['launcher:sai bem:limpo']); assert.equal(r.shell, true, 'o rearme continua');
  r = await entry(['cai armado']); assert.deepEqual(steps(r), ['launcher:cai armado:limpo', 'explorer:normal']); assert.equal(r.shell, false);
});
test('guardião: com o PC desligando espera um minuto sem limpar nem abrir; se nada acontece, devolve a área de trabalho', windows, async () => {
  const r = await entry(['desliga']), from = r.log.indexOf('launcher:desliga:limpo'), clean = r.log.indexOf('reg:query', from);
  assert.ok(r.log.slice(from, clean).filter(l => l === 'ping:3').length === 30, '30 esperas de 2 s antes de mexer'); assert.deepEqual(steps(r), ['launcher:desliga:limpo', 'explorer:normal']); assert.deepEqual([r.shell, r.left], [false, false]);
});
test('guardião: uma janela de pastas aberta não passa por área de trabalho', windows, async () => {
  assert.deepEqual(steps(await entry(['ok'], { folderWindow: true })), ['launcher:ok:limpo', 'explorer:normal']);
});
test('guardião: launcher que não mostra a interface, ou que para depois, devolve a área de trabalho uma vez só', windows, async () => {
  let r = await entry(['trava']); assert.deepEqual(steps(r), ['launcher:trava:limpo', 'explorer:normal', 'launcher:fim']);
  assert.ok(r.log.slice(0, r.log.indexOf('explorer:normal')).filter(l => l === 'ping:11').length >= 9);
  r = await entry(['congela']); assert.deepEqual(steps(r), ['launcher:congela:limpo', 'explorer:normal', 'launcher:fim']); assert.equal(r.shell, false, 'Shell limpo antes do Explorer');
});
test('guardião: launcher vivo por mais tempo que o prazo não é interrompido', windows, async () => {
  assert.deepEqual(steps(await entry(['vive'])), ['launcher:vive:limpo', 'launcher:fim', 'explorer:normal']);
});
test('guardião: tenta de novo se o Explorer não abriu; vazio, cortado ou ausente ainda abre a área de trabalho', windows, async () => {
  assert.deepEqual(steps(await entry(['ok'], { stubborn: true })), ['launcher:ok:limpo', 'explorer:normal', 'explorer:normal']);
  for (const lines of [null, 0, 1, 4]) { const r = await entry([], { lines }); assert.deepEqual(steps(r), ['explorer:normal'], 'linhas: ' + lines); assert.equal(r.shell, false); }
});
test('guardião cortado em qualquer ponto: a área de trabalho abre', windows, async () => {
  const lines = guardScript(real, 'C:\\a.exe').split('\r\n'), from = 1, cuts = [];
  for (let i = from; i < lines.length - 1; i++) if (lines[i]) cuts.push(i);
  cuts.push(['&&exit /b 9999', 4], ['&&exit /b 9999', 13], ['call :area', 8], ['call :explorer', 9]); // No meio de uma linha.
  const bad = [];
  await Promise.all(Array.from({ length: 8 }, async () => { for (let cut; (cut = cuts.shift()) !== undefined;) { const r = await entry(['ok'], { lines: cut }); if (!steps(r).includes('explorer:normal')) bad.push(typeof cut === 'number' ? lines[cut] : cut); } }));
  assert.deepEqual(bad, []);
  // Sem a conferência do começo, faltar `:area` também não passa por saída saudável.
  assert.deepEqual(steps(await entry(['ok'], { unchecked: true, lines: ['\r\n:area', 0] })), ['launcher:ok:limpo', 'explorer:normal']);
});
test('ensaio do guardião não muda nada', windows, async () => {
  const r = await entry([], { rehearse: true }); assert.equal(r.code, 77); assert.ok(r.shell); assert.equal(r.log.trim(), 'reg:query');
  assert.equal((await entry([], { rehearse: true, missing: true })).code, 2);
});

test('registro: lê, grava e apaga em Unicode num arquivo temporário, nunca no registro do PC', windows, () => {
  const w = world(), koffi = require('koffi'), api = koffi.load('advapi32.dll');
  const loadKey = api.func('__stdcall', 'RegLoadAppKeyW', 'int32', ['str16', 'void *', 'uint32', 'uint32', 'uint32']), close = api.func('__stdcall', 'RegCloseKey', 'int32', ['uintptr_t']);
  const out = Buffer.alloc(8); assert.equal(loadKey(w.at('teste.dat'), out, 0xf003f, 0, 0), 0);
  const key = out.readBigUInt64LE();
  try {
    const value = shellValue(real, 'C:\\Usuário Zé\\preparo\\gml.cmd');
    assert.equal(readText(key, 'A\\B', 'Shell'), null); assert.ok(writeText(key, 'A\\B', 'Shell', value)); assert.equal(readText(key, 'A\\B', 'Shell'), value);
    writeText(key, 'A\\B', 'Ação', 'é'); assert.deepEqual(listValues(key, 'A\\B').map(v => [v.name, v.text]), [['Shell', value], ['Ação', 'é']]);
    assert.ok(deleteValue(key, 'A\\B', 'Shell')); assert.ok(deleteValue(key, 'A\\B', 'Shell')); assert.equal(readText(key, 'A\\B', 'Shell'), null);
  } finally { close(key); w.end(); }
  assert.match(readText(HKLM, 'Software\\Microsoft\\Windows NT\\CurrentVersion', 'CurrentBuild'), /^\d+$/);
});

const nsis = path.join(process.env.LOCALAPPDATA ?? '', 'electron-builder', 'Cache');
const makensis = fs.existsSync(nsis) ? fs.readdirSync(nsis, { recursive: true }).filter(f => /makensis\.exe$/i.test(f)).map(f => path.join(nsis, f))[0] : undefined;
test('desinstalação: apaga só o valor e o ícone nossos e não mexe numa atualização', { skip: !makensis && 'sem o NSIS do electron-builder' }, () => {
  const w = world();
  try {
    // As duas linhas do registro viram arquivos: o programa de teste não toca no registro.
    const source = fs.readFileSync('build/updates.nsh', 'utf8'), macro = source.slice(source.indexOf('!macro customUnInstall'))
      .replace(/ReadRegStr \$0 HKCU ".*" "Shell"/, 'FileOpen $R1 "$EXEDIR\\valor.txt" r\nFileRead $R1 $0\nFileClose $R1').replace(/DeleteRegValue .*/, 'FileOpen $R1 "$EXEDIR\\apagou.txt" w\nFileClose $R1').replaceAll('$DESKTOP', '$EXEDIR\\mesa');
    assert.ok(!/RegStr|DeleteReg|\$DESKTOP/.test(macro));
    w.put('t.nsi', `Unicode true\nName t\nOutFile "t.exe"\nRequestExecutionLevel user\nSilentInstall silent\n!include LogicLib.nsh\n!include FileFunc.nsh\n!macro _isUpdated _a _b _t _f\n\${GetParameters} $R9\nStrCmp $R9 "--updated" \`\${_t}\` \`\${_f}\`\n!macroend\n!define APP_EXECUTABLE_FILENAME L.exe\n!define isUpdated \`"" isUpdated ""\`\n${macro}\nSection\nStrCpy $INSTDIR "$EXEDIR\\Inst Ação"\n\${GetParameters} $R8\nStrCmp $R8 nosso 0 +3\nCreateShortcut "$EXEDIR\\mesa\\Modo Console.lnk" "$INSTDIR\\L.exe" "--modo-console"\nReturn\nStrCmp $R8 outro 0 +3\nCreateShortcut "$EXEDIR\\mesa\\Modo Console.lnk" "$EXEDIR\\L.exe" "--modo-console"\nReturn\nStrCmp $R8 simples 0 +3\nCreateShortcut "$EXEDIR\\mesa\\Modo Console.lnk" "$INSTDIR\\L.exe"\nReturn\n!insertmacro customUnInstall\nSectionEnd\n`);
    execFileSync(makensis, ['/V2', w.at('t.nsi')], { windowsHide: true, env: { ...process.env, NSISDIR: undefined } });
    const run = (value, ...args) => { w.put('valor.txt', value); fs.rmSync(w.at('apagou.txt'), { force: true }); execFileSync(w.at('t.exe'), args, { windowsHide: true }); return w.has('apagou.txt'); };
    const ours = shellValue(windowsTools('C:\\Windows'), 'C:\\Users\\Alguem\\AppData\\Roaming\\GameModeLauncher\\preparo\\gml.cmd');
    assert.equal(run(ours), true); assert.equal(run(ours, '--updated'), false); assert.equal(run('C:\\kiosk.exe'), false); assert.equal(run(''), false);
    w.put('mesa/leia.txt', ''); w.put('Inst Ação/L.exe', ''); w.put('L.exe', '');
    const icon = (made, ...args) => { fs.rmSync(w.at(ICON), { force: true }); execFileSync(w.at('t.exe'), [made], { windowsHide: true }); assert.ok(w.has(ICON), made); run('', ...args); return w.has(ICON); };
    assert.equal(icon('nosso'), false); assert.equal(icon('nosso', '--updated'), true); assert.equal(icon('outro'), true); assert.equal(icon('simples'), true); w.put(ICON, 'lixo'); run(''); assert.equal(w.read(ICON), 'lixo'); assert.ok(w.has('mesa/leia.txt'));
  } finally { w.end(); }
});
