// Baixar emuladores (v1.9): perguntar, baixar, conferir, extrair e cadastrar. A internet é de mentira e o disco é uma pasta
// temporária. Nenhum emulador de verdade é baixado e nada é executado.
process.env.SAVE_HOME_SANDBOX = '1';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { buildSync } = require('esbuild'), { world } = require('./cloud-kit.cjs'), { zip, sevenZip, rar5 } = require('./archive-kit.cjs');
const load = list => {
  const mod = {};
  const code = buildSync({ stdin: { contents: list.map(e => `export * from './src/${e}';`).join('\n'), resolveDir: path.join(__dirname, '..'), loader: 'ts' }, bundle: true, platform: 'node', write: false, external: ['electron', 'koffi'] }).outputFiles[0].text;
  new Function('module', 'require', code)(mod, id => id === 'electron' ? {} : require(id));
  return mod.exports;
};
const M = load(['main/emulatorStore', 'main/emulatorSources', 'main/emulatorFirstRun', 'main/catalog', 'main/retro', 'main/retroLaunch', 'main/emulatorPads', 'shared/emulatorStore']);
const { SYSTEMS, EMULATOR_PRESETS, RETROARCH_CORES, presetById } = load(['shared/retro']);

const sha = b => crypto.createHash('sha256').update(b).digest('hex');
/** Começo de um programa de Windows. machine 0x8664 = 64 bits. */
const exe = (size = 300_000, machine = 0x8664) => { const b = Buffer.alloc(size, 7); b.write('MZ'); b.writeUInt32LE(128, 0x3c); b.writeUInt32LE(0x4550, 128); b.writeUInt16LE(machine, 132); return b; };
const until = async (fn, what) => { const end = Date.now() + 10_000; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('Tempo esgotado: ' + what); await new Promise(r => setTimeout(r, 10)); } };
/** O launcher pede cada projeto pelo número. */
const api = repo => `https://api.github.com/repositories/${repo === 'libretro/RetroArch' ? 689344 : Object.values(M.SOURCES).find(s => s.repo === repo).id}/releases/latest`;
const PCSX2 = 'PCSX2/pcsx2', FILE = 'pcsx2-v2.8.2-windows-x64-Qt.7z', CDN = 'https://release-assets.githubusercontent.com/';
const packed = (more = []) => sevenZip([{ name: 'pcsx2-qt.exe', data: exe() }, { name: 'resources/', data: '' }, { name: 'resources/a.txt', data: 'a' }, ...more]);

async function setup(t, { free } = {}) {
  const w = world(); for (const d of ['disco', 'dados']) fs.mkdirSync(w.at(d));
  const c = { w, asked: [], playing: false, map: new Map(), down: false, events: 0, drop: 0 }, live = [];
  t.after(async () => { for (const s of live) await s.stop(); w.end(); });
  c.catalog = new M.CatalogStore(w.at('dados')); await c.catalog.load();
  c.retro = new M.RetroService(c.catalog, () => {}, () => {}, { list: async () => ({}) });
  // Cada endereço responde com um corpo, um redirecionamento ou uma função.
  c.request = async (url, init) => {
    c.asked.push(url); init.signal?.throwIfAborted();
    assert.equal(init.redirect, 'manual');
    if (c.down) throw new TypeError('fetch failed');
    let r = c.map.get(url);
    if (typeof r === 'function') r = await r(init);
    if (r === undefined) return new Response('', { status: 404 });
    if (r instanceof Response) return r;
    if (typeof r === 'string') return new Response(null, { status: 302, headers: { location: r } });
    if (!Buffer.isBuffer(r)) return Response.json(r);
    const from = Number(/bytes=(\d+)-/.exec(init.headers.range ?? '')?.[1] ?? 0), headers = { 'content-length': String(r.length - from), etag: '"x"', ...(from && { 'content-range': `bytes ${from}-${r.length - 1}/${r.length}` }) };
    if (init.method === 'HEAD') return new Response(null, { headers });
    let at = from; const cut = c.drop-- > 0 ? from + 100_000 : Infinity;
    return new Response(new ReadableStream({ async pull(s) {
      if (init.signal?.aborted) return s.error(init.signal.reason);
      if (at >= cut) return s.error(new TypeError('terminated'));
      if (at >= r.length) return s.close();
      await c.slow?.(at);
      s.enqueue(new Uint8Array(r.subarray(at, at += 50_000))); at = Math.min(at, r.length);
    } }), { status: from ? 206 : 200, headers });
  };
  c.open = (tuning = {}) => {
    const s = c.store = new M.EmulatorStore({ dir: w.at('dados', 'emuladores'), catalog: c.catalog, volumes: () => [{ root: w.at('disco'), label: 'T:', system: 'NTFS', removable: false }], playing: () => c.playing,
      adopt: async (...a) => { if (c.noAdopt) throw new Error('x'); return c.retro.adopt(...a); }, changed: () => { c.events++; }, request: c.request, system32: w.at('system32'), tuning: { spare: free ?? 0, wait: 5, poll: 10, stall: 3000, ...tuning } });
    live.push(s); return s;
  };
  for (const f of M.RUNTIME_FILES) w.put('system32/' + f, '');
  c.open();
  /** Publica uma versão no GitHub de mentira. */
  c.release = (repo, tag, name, body, more = {}) => {
    const digest = 'digest' in more ? more.digest : 'sha256:' + sha(body);
    c.map.set(api(repo), { tag_name: tag, html_url: `https://github.com/${more.owner ?? repo}/releases/tag/${tag}`, draft: false, prerelease: false, published_at: '2026-12-20T10:00:00Z', assets: [{ name, state: 'uploaded', size: more.size ?? body.length, digest, updated_at: '2026-12-26T01:00:00Z', browser_download_url: 'https://mau.example/x.exe' }, ...more.assets ?? []] });
    c.map.set(`https://github.com/${repo}/releases/download/${tag}/${name}`, CDN + name); c.map.set(CDN + name, body);
  };
  c.libretro = (system, body) => { const dll = RETROARCH_CORES[system] + '_libretro.dll', dir = 'https://buildbot.libretro.com/nightly/windows/x86_64/latest/'; c.map.set(dir + '.index-extended', Buffer.from(`2026-12-28 8e66b473 ${dll}.zip\n`)); c.map.set(dir + dll + '.zip', body ?? zip([{ name: dll, data: exe() }])); };
  c.game = async (system, id = 'ra1b2c3d4e5f6') => { w.put('jogos/j.iso', 'x'); await c.catalog.saveRetroGames([{ id, system, kind: 'rom', path: w.at('jogos/j.iso'), files: [w.at('jogos/j.iso')], title: 'Jogo', tags: [], size: 1, mtime: 1, added: 1, missing: false, hidden: false, emulator: null, cover: null }]); const [g] = c.catalog.retro.games; assert.ok(g, 'jogo de teste recusado pelo catálogo'); return g; };
  c.job = () => c.store.list()[0];
  c.end = () => until(() => { const j = c.job(); return j && ['done', 'error'].includes(j.phase) && j; }, 'fim');
  c.yes = async target => { const o = await c.store.offer(target); assert.ok(o.token, o.problem); await c.store.get(o.token, null); return o; };
  c.home = (...p) => w.at('disco', 'GameModeLauncher', 'Emuladores', ...p);
  c.clean = () => assert.deepEqual(fs.existsSync(c.home()) ? fs.readdirSync(c.home()).filter(n => n.startsWith('.')) : [], [], 'sobrou pasta temporária');
  c.fails = async code => { const j = await c.end(); assert.equal(j.phase, 'error'); assert.equal(j.code, code); assert.equal(j.message, M.STORE_TEXT[code]); c.clean(); assert.equal(fs.existsSync(c.home('PCSX2')), false); assert.equal(c.catalog.retro.emulators.length, 0); return j; };
  return c;
}

test('catálogo: todo console tem sugestão e todo emulador do launcher tem origem oficial ou explicação', () => {
  for (const s of SYSTEMS.filter(s => s.id !== 'ports')) { assert.ok(M.SUGGESTED[s.id]?.length, s.id); for (const p of M.SUGGESTED[s.id]) { assert.ok(presetById(p).systems.includes(s.id), s.id + ' ' + p); if (p === 'retroarch') assert.ok(RETROARCH_CORES[s.id]); } }
  for (const p of EMULATOR_PRESETS) assert.ok(M.STORE[p.id].manual ? !M.SOURCES[p.id] : M.SOURCES[p.id], p.id);
  for (const id of Object.keys(M.STORE)) for (const l of M.storeLinks(id)) assert.match(M.storeUrl(id, l.id), /^https:\/\//);
  assert.equal(M.storeUrl('pcsx2', 'constructor'), null); assert.equal(M.storeUrl('__proto__', 'site'), null); assert.equal(M.storeUrl('pcsx2', 'https://mau.example'), null);
  // Nomes reais dos arquivos e os vizinhos que não servem.
  const ok = { cemu: 'cemu-2.6-windows-x64.zip', azahar: 'azahar-windows-msvc-2127.1.1.zip', melonds: 'melonDS-1.1-windows-x86_64.zip', mgba: 'mGBA-0.11.0-win64.7z', mesen: 'Mesen_2.2.1_Windows.zip', snes9x: 'snes9x-1.63-win32-x64.zip', duckstation: 'duckstation-windows-x64-release.zip', pcsx2: FILE,
    rpcs3: 'rpcs3-v0.0.44-20798-468c065c_win64_msvc.7z', ppsspp: 'PPSSPP-v2.0.2-Windows-x64.zip', vita3k: 'windows-latest.zip', xemu: 'xemu-0.8.141-windows-x86_64.zip', xenia: 'xenia_canary_windows.7z', flycast: 'flycast-win64-2.7.zip' };
  for (const [id, name] of Object.entries(ok)) { assert.match(name, M.SOURCES[id].file); for (const bad of [name + '.exe', name.replace(/\.\w+$/, '.exe'), name.replace(/\.\w+$/, '.msi'), '../' + name, name.replace(/x64|x86_64|win64|Windows/, 'arm64')]) if (bad !== name) assert.doesNotMatch(bad, M.SOURCES[id].file, bad); }
});

test('do jogo sem emulador até o jogo pronto: pergunta, baixa, confere, extrai e cadastra', async t => {
  const c = await setup(t), g = await c.game('ps2'); c.release(PCSX2, 'v2.8.2', FILE, packed());
  const o = await c.store.offer({ game: g.id });
  assert.deepEqual([o.kind, o.preset, o.version, o.date, o.check, o.game, o.from], ['download', 'pcsx2', '2.8.2', '2026-12-20', 'sha256', g.id, 'github.com/PCSX2/pcsx2']);
  assert.equal(o.size, packed().length); assert.equal(o.disks[0].folder, c.home('PCSX2')); assert.equal(o.disks[0].suggested, true); assert.equal('root' in o.disks[0], false);
  assert.match(o.notes[0], /BIOS/);
  // Só perguntou: nada baixado, nada criado.
  assert.deepEqual(c.asked, ['https://api.github.com/repositories/15379620/releases/latest']); assert.equal(fs.existsSync(c.home()), false);
  await assert.rejects(c.store.get('inventado', null)); await assert.rejects(c.store.get(o.token, 'inventado'));
  await c.store.get(o.token, o.disks[0].token); const j = await c.end();
  assert.equal(j.phase, 'done', j.message); assert.equal(j.game, g.id); c.clean();
  const emu = c.catalog.retro.emulators[0];
  assert.equal(emu.id, j.emulator); assert.equal(emu.exe, c.home('PCSX2', 'pcsx2-qt.exe')); assert.deepEqual(emu.args, presetById('pcsx2').args); assert.equal(c.catalog.retroSystem('ps2').emulator, emu.id);
  const cmd = await new M.RetroLauncher(c.catalog, {}).command(g.id); assert.equal(cmd.exe, emu.exe);
  assert.equal(await c.store.offer({ game: g.id }), null);
  assert.ok(!c.asked.some(u => u.includes('mau.example')), 'o endereço vem do launcher, não da resposta');
  await assert.rejects(c.store.get(o.token, null), /venceu/);
  assert.equal(c.store.view().items.find(i => i.preset === 'pcsx2').installed.version, '2.8.2');
  assert.equal(c.open().view().items.find(i => i.preset === 'pcsx2').installed.version, '2.8.2', 'a versão fica guardada');
});

test('sem internet, origem ocupada e versão sem portátil', async t => {
  const c = await setup(t), url = api(PCSX2); c.down = true;
  let o = await c.store.offer({ system: 'ps2' }); assert.deepEqual([o.kind, o.problem, o.token], ['offline', M.STORE_TEXT.offline, undefined]);
  c.down = false; c.map.set(url, () => new Response('', { status: 403 })); assert.equal((await c.store.offer({ system: 'ps2' })).problem, M.STORE_TEXT.busy);
  c.release(PCSX2, 'v2.8.2', 'pcsx2-v2.8.2-windows-x64-installer.exe', packed()); assert.deepEqual((o = await c.store.offer({ system: 'ps2' }), [o.kind, o.problem]), ['manual', M.STORE_TEXT.gone]);
  c.release(PCSX2, 'v2.8.2/../x', FILE, packed()); assert.equal((await c.store.offer({ system: 'ps2' })).kind, 'manual');
  c.release(PCSX2, 'v2.8.2', FILE, packed()); await c.yes({ system: 'ps2' }); c.down = true; const j = await c.fails('offline');
  c.down = false; await c.store.act(j.id, 'retry'); assert.equal((await c.end()).phase, 'done');
});

test('queda no meio continua de onde parou', async t => {
  const c = await setup(t), from = []; c.release(PCSX2, 'v2.8.2', FILE, packed()); c.drop = 2;
  const body = c.map.get(CDN + FILE); c.map.set(CDN + FILE, i => { from.push(i.headers.range ?? null); return body; });
  await c.yes({ system: 'ps2' }); assert.equal((await c.end()).phase, 'done'); assert.deepEqual(from, [null, 'bytes=100000-', 'bytes=200000-']);
});

test('arquivo diferente do publicado é descartado', async t => {
  const c = await setup(t); c.release(PCSX2, 'v2.8.2', FILE, packed(), { digest: 'sha256:' + '0'.repeat(64) }); await c.yes({ system: 'ps2' }); await c.fails('corrupt');
  const d = await setup(t); d.release(PCSX2, 'v2.8.2', FILE, packed(), { size: packed().length + 5 }); await d.yes({ system: 'ps2' }); await d.fails('changed');
});

test('redirecionamento para fora, sem https ou sem fim não baixa nada', async t => {
  for (const to of ['https://mau.example/a.7z', 'http://github.com/a.7z', 'https://github.com.mau.example/a', 'https://a@github.com/a', 'https://github.com:8443/a', 'file:///c:/a.7z', `https://github.com/${PCSX2}/releases/download/v2.8.2/${FILE}`]) {
    const c = await setup(t); c.release(PCSX2, 'v2.8.2', FILE, packed()); c.map.set(`https://github.com/${PCSX2}/releases/download/v2.8.2/${FILE}`, to);
    await c.yes({ system: 'ps2' }); await c.fails('redirect'); assert.ok(!c.asked.some(u => /mau|8443|^http:|^file:/.test(u)), to);
  }
});

test('pacote malicioso, rar, sem o programa ou de 32 bits não instala', async t => {
  const pad = { name: 'a.bin', data: Buffer.alloc(300_000, 1) }, main = { name: 'pcsx2-qt.exe', data: exe() };
  for (const [body, code] of [[zip([main, { name: '../fora.txt', data: 'x' }]), 'unsafe'], [zip([main, { name: 'C:/fora.txt', data: 'x' }]), 'unsafe'], [zip([main, { name: 'a', link: '../..' }]), 'unsafe'], [zip([main, { name: 'CON', data: 'x' }]), 'unsafe'], [zip([main, { name: 'a\u202E ', data: 'x' }]), 'unsafe'], [rar5([main]), 'archive'],
    [exe(), 'archive'], [zip([pad]), 'program'], [zip([{ ...main, data: exe(300_000, 0x14c) }]), 'program'], [zip([{ ...main, data: Buffer.alloc(300_000) }]), 'program'], [zip([main, { name: 'b/pcsx2-qt.exe', data: exe() }]), 'program'], [zip([pad, { name: 'a/b/c/pcsx2-qt.exe', data: exe() }]), 'program']]) {
    const c = await setup(t); c.release(PCSX2, 'v2.8.2', FILE, body); await c.yes({ system: 'ps2' }); await c.fails(code); assert.equal(fs.existsSync(c.w.at('fora.txt')), false);
  }
});

test('nomes que só os pacotes oficiais usam passam; na ROM continuam recusados', async t => {
  const c = await setup(t), A = load(['main/archive']);
  const body = zip([{ name: 'Cemu_2.6/Cemu.exe', data: exe() }, { name: 'Cemu_2.6/resources/ar/\u200f\u200fcemu.mo', data: 'x' }, { name: 'Cemu_2.6/ NES PC Game Pad   .cfg', data: 'y' }]);
  c.release('cemu-project/Cemu', 'v2.6', 'cemu-2.6-windows-x64.zip', body, { digest: null });
  c.w.put('r/a.zip', body); await assert.rejects(A.openPacked(c.w.at('r'), 'a.zip', new AbortController().signal), e => e.code === 'name');
  const o = await c.store.offer({ system: 'wiiu' });
  // Sem soma na origem vale a do código: um arquivo diferente com o mesmo nome é recusado.
  await c.store.get(o.token, null); assert.equal((await c.end()).code, 'corrupt');
  c.release('cemu-project/Cemu', 'v2.7', 'cemu-2.7-windows-x64.zip', body, { digest: null });
  assert.equal((await c.yes({ system: 'wiiu' })).check, 'site'); const j = await c.end(); assert.equal(j.phase, 'done', j.message);
  assert.deepEqual(fs.readdirSync(c.home('Cemu')).sort(), [' NES PC Game Pad   .cfg', 'Cemu.exe', 'portable', 'resources']);
});

test('cancelar no meio apaga só o que o launcher criou', async t => {
  const c = await setup(t); c.release(PCSX2, 'v2.8.2', FILE, packed()); c.w.put('disco/GameModeLauncher/Emuladores/Meu/a.txt', 'meu');
  c.slow = async at => { if (at >= 100_000) await new Promise(r => setTimeout(r, 200)); };
  await c.yes({ system: 'ps2' }); await until(() => c.job().received > 0, 'começar');
  const again = await c.store.offer({ system: 'ps2' }); await assert.rejects(c.store.get(again.token, null), /já está sendo baixado/);
  await c.store.act(c.job().id, 'cancel'); assert.deepEqual(c.store.list(), []); c.clean();
  assert.deepEqual(fs.readdirSync(c.home()), ['Meu']); assert.equal(c.catalog.retro.emulators.length, 0);
});

test('disco cheio: antes de começar e no meio', async t => {
  const c = await setup(t, { free: Number.MAX_SAFE_INTEGER / 4 }); c.release(PCSX2, 'v2.8.2', FILE, packed());
  const o = await c.store.offer({ system: 'ps2' }); assert.equal(o.disks[0].problem, M.STORE_TEXT['disk-full']); await assert.rejects(c.store.get(o.token, null), /espaço/); await assert.rejects(c.store.get(o.token, o.disks[0].token));
  const d = await setup(t); d.release(PCSX2, 'v2.8.2', FILE, packed()); const real = fs.promises.statfs; let full = false;
  t.after(() => { fs.promises.statfs = real; }); fs.promises.statfs = async (...a) => { const s = await real(...a); if (full) s.bavail = 0; return s; };
  d.slow = async () => { full = true; }; await d.yes({ system: 'ps2' }); await d.fails('disk-full');
});

test('emulador que já existe nunca é trocado', async t => {
  const c = await setup(t); c.release(PCSX2, 'v2.8.2', FILE, packed());
  // Pasta com o mesmo nome e outra coisa dentro: a nova ganha outro nome.
  c.w.put('disco/GameModeLauncher/Emuladores/PCSX2/meu.txt', 'meu'); await c.yes({ system: 'ps2' }); assert.equal((await c.end()).phase, 'done');
  assert.deepEqual(fs.readdirSync(c.home('PCSX2')), ['meu.txt']); assert.equal(c.catalog.retro.emulators[0].exe, c.home('PCSX2 2', 'pcsx2-qt.exe'));
  // Já está na pasta e fora do launcher: só cadastra, sem internet.
  const d = await setup(t); d.down = true; d.w.put('disco/GameModeLauncher/Emuladores/PCSX2/pcsx2-qt.exe', exe());
  assert.equal((await d.yes({ system: 'ps2' })).kind, 'ready'); const j = await d.end(); assert.equal(j.phase, 'done', j.code); assert.deepEqual(d.asked, []); assert.equal(d.catalog.retro.emulators[0].exe, d.home('PCSX2', 'pcsx2-qt.exe'));
  // Cadastrado, mas sem ser o do console: só liga. Quem já tem outro escolhido fica com ele.
  await d.catalog.saveRetroSystem('ps2', { ...d.catalog.retroSystem('ps2'), emulator: null }); assert.equal((await d.yes({ system: 'ps2' })).kind, 'ready'); await d.end(); assert.equal(d.catalog.retro.emulators.length, 1); assert.ok(d.catalog.retroSystem('ps2').emulator);
});

test('falhou só o cadastro: tentar de novo não baixa outra vez', async t => {
  const c = await setup(t); c.release(PCSX2, 'v2.8.2', FILE, packed()); c.noAdopt = true; await c.yes({ system: 'ps2' });
  const j = await c.end(); assert.equal(j.code, 'library'); const n = c.asked.length; c.noAdopt = false; await c.store.act(j.id, 'retry'); assert.equal((await c.end()).phase, 'done'); assert.equal(c.asked.length, n); assert.deepEqual(fs.readdirSync(c.home()), ['PCSX2']);
});

test('projeto que mudou de dono ou de nome não é baixado', async t => {
  for (const owner of ['outro/pcsx2', 'PCSX2/pcsx2-novo', 'PCSX2/pcsx2x']) {
    const c = await setup(t); c.release(PCSX2, 'v2.8.2', FILE, packed(), { owner }); const o = await c.store.offer({ system: 'ps2' });
    assert.deepEqual([o.kind, o.token], ['manual', undefined], owner); assert.equal(c.asked.length, 1);
  }
  const c = await setup(t); c.release(PCSX2, 'v2.8.2', FILE, packed(), { owner: 'pcsx2/PCSX2' }); assert.equal((await c.store.offer({ system: 'ps2' })).kind, 'download');
});

test('SHA-256 da oferta sumiu ou mudou antes de baixar: não segue, nem tentando de novo; oferta nova segue', async t => {
  for (const change of [{ digest: null }, { digest: 'sha256:' + '1'.repeat(64) }]) {
    const c = await setup(t); c.release(PCSX2, 'v2.8.2', FILE, packed()); const o = await c.store.offer({ system: 'ps2' }); c.release(PCSX2, 'v2.8.2', FILE, packed(), change);
    await c.store.get(o.token, null); let j = await c.fails('recheck'); await c.store.act(j.id, 'retry'); await until(() => c.job().phase === 'error', 'erro de novo'); j = await c.fails('recheck');
    assert.ok(!c.asked.some(u => /download/.test(u) || u.startsWith(CDN)));
    c.release(PCSX2, 'v2.8.3', FILE, packed()); await c.yes({ system: 'ps2' }); assert.equal((await c.end()).phase, 'done');
  }
});

test('o que falta para abrir sai só do que está no PC, sem internet', async t => {
  const c = await setup(t), g = await c.game('snes'), needs = target => M.storeNeeds(c.catalog, target); c.down = true;
  assert.equal(await needs({ game: g.id }), 'emulator'); assert.equal(await needs({ system: 'snes' }), 'emulator');
  c.w.put('ra/retroarch.exe', exe()); const id = await c.retro.adopt('retroarch', c.w.at('ra/retroarch.exe'), ['snes']);
  assert.equal(await needs({ game: g.id }), 'core'); c.w.put('ra/cores/snes9x_libretro.dll', 'x'); assert.equal(await needs({ game: g.id }), 'nothing');
  // Vale o emulador do próprio jogo antes do padrão do console.
  c.w.put('s/snes9x-x64.exe', exe()); const own = await c.retro.adopt('snes9x', c.w.at('s/snes9x-x64.exe'), []); fs.rmSync(c.w.at('ra/cores/snes9x_libretro.dll'));
  await c.retro.gameEmulator(g.id, own); assert.equal(await needs({ game: g.id }), 'nothing'); assert.equal(await needs({ system: 'snes' }), 'core');
  // Argumentos com o núcleo já escolhido à mão, ou RetroArch fora do lugar: não é núcleo que falta.
  const emu = c.catalog.retro.emulators.find(e => e.id === id); await c.catalog.saveEmulator({ ...emu, args: ['-L', 'C:\\meu.dll', '{rom}'] }); assert.equal(await needs({ system: 'snes' }), 'nothing');
  await c.catalog.saveEmulator(emu); fs.rmSync(c.w.at('ra/retroarch.exe')); assert.equal(await needs({ system: 'snes' }), 'nothing');
  assert.equal(await needs({ system: 'ports' }), 'nothing'); for (const bad of [null, {}, { game: 'x' }, { system: 'x' }]) await assert.rejects(needs(bad)); assert.deepEqual(c.asked, []);
});

test('Mesen vem do projeto que o autor indica, e não do repositório parado', () => {
  assert.equal(M.SOURCES.mesen.repo, 'nesdev-org/MesenCE'); assert.doesNotMatch('Mesen_2.2.1_Windows_7_And_8.zip', M.SOURCES.mesen.file);
  for (const [id, s] of Object.entries(M.SOURCES)) if (s.kind === 'github') assert.equal(M.STORE[id].from, 'github.com/' + s.repo);
});

test('pasta pronta e anotação que falhou: tentar de novo não faz uma segunda cópia', async t => {
  const c = await setup(t); c.release(PCSX2, 'v2.8.2', FILE, packed()); const real = fs.renameSync; t.after(() => { fs.renameSync = real; });
  fs.renameSync = (a, b) => { if (String(b).endsWith('estado.json') && fs.existsSync(c.home('PCSX2'))) throw Object.assign(new Error('x'), { code: 'ENOSPC' }); return real(a, b); };
  await c.yes({ system: 'ps2' }); const j = await c.end(); assert.equal(j.code, 'disk-full'); fs.renameSync = real; const n = c.asked.length;
  await c.store.act(j.id, 'retry'); assert.equal((await c.end()).phase, 'done'); assert.equal(c.asked.length, n); assert.deepEqual(fs.readdirSync(c.home()).filter(x => !x.startsWith('.')), ['PCSX2']);
});

test('fechar no meio: a próxima abertura limpa só a pasta anotada', async t => {
  const c = await setup(t); c.release(PCSX2, 'v2.8.2', FILE, packed()); c.slow = at => at >= 100_000 ? new Promise(r => setTimeout(r, 50)) : undefined;
  await c.yes({ system: 'ps2' }); await until(() => c.job()?.received > 0, 'começar'); await c.store.stop(); c.clean();
  // Desligou de repente: a pasta ficou, e uma parecida não é nossa.
  const mine = c.home('.baixando-0123456789ab'), other = c.home('.baixando-ffffffffffff'), out = c.w.at('fora', '.baixando-0123456789ab');
  for (const d of [mine, other, out]) { fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'a'), 'a'); }
  c.w.put('dados/emuladores/estado.json', JSON.stringify({ temp: [mine, out], installed: [{ preset: 'x' }] })); await c.open().start();
  assert.deepEqual([mine, other, out].map(d => fs.existsSync(d)), [false, true, true]);
});

test('para enquanto um jogo está aberto', async t => {
  const c = await setup(t); c.release(PCSX2, 'v2.8.2', FILE, packed()); c.slow = at => { if (at === 100_000 && !c.once) c.playing = c.once = true; };
  await c.yes({ system: 'ps2' }); await until(() => c.job().phase === 'playing', 'pausa'); const n = c.asked.length; await new Promise(r => setTimeout(r, 60)); assert.equal(c.asked.length, n);
  c.playing = false; assert.equal((await c.end()).phase, 'done');
});

test('RetroArch vem com o núcleo do console; depois, só o núcleo que falta', async t => {
  const c = await setup(t), url = 'https://buildbot.libretro.com/stable/9.9.9/windows/x86_64/RetroArch.7z';
  c.map.set(api('libretro/RetroArch'), { tag_name: 'v9.9.9', html_url: 'https://github.com/libretro/RetroArch/releases/tag/v9.9.9', published_at: '2026-01-01T00:00:00Z', assets: [] }); c.map.set(url, sevenZip([{ name: 'RetroArch-Win64/retroarch.exe', data: exe() }, { name: 'RetroArch-Win64/system/', data: '' }])); c.libretro('md');
  const o = await c.yes({ system: 'md' }); assert.deepEqual([o.kind, o.core, o.version, o.check], ['download', 'genesis_plus_gx', '9.9.9', 'site']); let j = await c.end(); assert.equal(j.phase, 'done', j.message);
  const core = n => c.home('RetroArch', 'cores', n + '_libretro.dll'); assert.ok(fs.existsSync(core('genesis_plus_gx'))); assert.equal(await c.store.offer({ system: 'md' }), null);
  c.libretro('n64'); const n = await c.yes({ system: 'n64' }); assert.deepEqual([n.kind, n.core, n.disks.length], ['core', 'mupen64plus_next', 0]); assert.equal((await c.end()).phase, 'done'); assert.ok(fs.existsSync(core('mupen64plus_next'))); assert.ok(c.catalog.retroSystem('n64').emulator);
  // Já é o do console e o núcleo sumiu.
  fs.rmSync(core('genesis_plus_gx')); c.libretro('md'); assert.equal((await c.store.offer({ system: 'md' })).kind, 'core');
  c.libretro('md', zip([{ name: 'genesis_plus_gx_libretro.dll', data: Buffer.alloc(300_000, 3) }])); await c.yes({ system: 'md' }); assert.equal((await c.end()).code, 'program'); assert.equal(fs.existsSync(core('genesis_plus_gx')), false); c.clean();
});

test('Dolphin: o endereço só vale se o site oficial apontar para ele', async t => {
  const c = await setup(t), api = 'https://dolphin-emu.org/update/latest/beta', url = 'https://dl.dolphin-emu.org/releases/2701/dolphin-2701-x64.7z', body = sevenZip([{ name: 'Dolphin-x64/Dolphin.exe', data: exe() }]); c.map.set(url, body);
  c.map.set(api, { shortrev: '2701', artifacts: [{ url: 'https://mau.example/dolphin.7z' }] }); assert.equal((await c.store.offer({ system: 'gc' })).kind, 'manual');
  c.map.set(api, { shortrev: '2701', artifacts: [{ system: 'Windows x64', url }] }); await c.yes({ system: 'gc' }); assert.equal((await c.end()).phase, 'done');
  // Serve aos dois consoles, então fica pronto nos dois.
  assert.ok(c.catalog.retroSystem('wii').emulator); assert.match(fs.readFileSync(c.home('Dolphin', 'User/Config/Dolphin.ini'), 'utf8'), /\[Core\]/);
});

test('Switch, aviso do Visual C++ e pedidos inválidos', async t => {
  const c = await setup(t), o = await c.store.offer({ system: 'switch' }); assert.deepEqual([o.kind, o.token, o.links], ['manual', undefined, []]); assert.match(o.problem, /encerrados/); assert.deepEqual(c.asked, []);
  c.release(PCSX2, 'v2.8.2', FILE, packed()); fs.rmSync(c.w.at('system32', 'msvcp140.dll')); const p = await c.store.offer({ preset: 'pcsx2' }); assert.match(p.notes[0], /Visual C\+\+/); assert.equal(p.links[0].id, 'runtime');
  for (const bad of [null, {}, { system: 'x' }, { preset: '__proto__' }, { preset: 'pcsx2', system: 'nes' }, { game: 'x' }, { preset: 'https://a' }]) await assert.rejects(c.store.offer(bad), JSON.stringify(bad));
  assert.equal(await c.store.offer({ system: 'ports' }), null);
});

test('o controle é configurado já na primeira abertura do emulador baixado', async t => {
  for (const [preset, system] of [['pcsx2', 'ps2'], ['duckstation', 'ps1'], ['azahar', 'n3ds'], ['cemu', 'wiiu'], ['dolphin', 'gc'], ['rpcs3', 'ps3']]) {
    const w = world(); t.after(w.end); const p = presetById(preset), exeFile = w.at('Emu', p.exes[0]); w.put('Emu/' + p.exes[0], 'MZ to use this input config file');
    for (const [rel, text] of M.firstRun(preset)) if (text === null) fs.mkdirSync(w.at('Emu', rel), { recursive: true }); else w.put(path.join('Emu', rel), text);
    const pads = new M.EmulatorPads({ dir: w.at('preparo'), config: () => ({ on: true, maps: {}, ...load(['shared/emulatorPads']).emptyEmulatorPads }), waiting: () => null, running: () => false, machine: { documents: w.at('Doc'), roaming: w.at('Roa'), local: w.at('Loc'), registry: async () => null, env: () => undefined } });
    const r = await pads.prepare({ id: 'emu-abcd1234', preset, name: p.name, exe: exeFile, args: [...p.args], workdir: null, systems: p.systems }, [{ model: 'xinput', slot: 0, family: 'xbox', name: 'Controle' }]);
    assert.deepEqual([preset, r.ask, r.note], [preset, false, '']);
    assert.equal(fs.existsSync(w.at('Doc')) || fs.existsSync(w.at('Roa')) || fs.existsSync(w.at('Loc')), false, preset + ' gravou fora da própria pasta');
  }
});
