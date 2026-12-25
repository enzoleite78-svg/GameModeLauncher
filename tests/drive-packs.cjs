// Jogos em pasta e compactados do Drive: reconhecer, baixar, descompactar, mudar de lugar, desinstalar e recusar o que é
// perigoso. O Drive é de mentira, o disco é uma pasta temporária e o tar.exe é o do Windows.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), fsp = require('node:fs/promises'), path = require('node:path'), zlib = require('node:zlib');
const { spawnSync } = require('node:child_process');
const { setup, S, big, until, scanSystem } = require('./drive-launcher.cjs'), { load, world } = require('./cloud-kit.cjs'), { zip, rar5, rar4, sevenZip } = require('./archive-kit.cjs');
const A = load(['archive', 'inflate64', 'folderGames', 'wiiu']);

const sfo = values => {
  const keys = Object.keys(values).sort(), names = Buffer.from(keys.map(k => k + '\0').join('')), body = keys.map(k => Buffer.from(values[k] + '\0')), head = Buffer.alloc(20 + keys.length * 16);
  head.writeUInt32LE(0x46535000, 0); head.writeUInt32LE(0x101, 4); head.writeUInt32LE(head.length, 8); head.writeUInt32LE(head.length + names.length, 12); head.writeUInt32LE(keys.length, 16);
  let k = 0, d = 0;
  keys.forEach((key, i) => { const at = 20 + i * 16; head.writeUInt16LE(k, at); head.writeUInt16LE(0x204, at + 2); head.writeUInt32LE(body[i].length, at + 4); head.writeUInt32LE(body[i].length, at + 8); head.writeUInt32LE(d, at + 12); k += key.length + 1; d += body[i].length; });
  return Buffer.concat([head, names, ...body]);
};
const ps3 = (top = '', more = []) => [{ name: top + 'PS3_DISC.SFB', data: 'sfb' }, { name: top + 'PS3_GAME/PARAM.SFO', data: sfo({ TITLE: "Demon's Souls™", TITLE_ID: 'BLUS30443', CATEGORY: 'DG' }) }, { name: top + 'PS3_GAME/USRDIR/EBOOT.BIN', data: big(5000) }, { name: top + 'PS3_GAME/USRDIR/dados/a.bin', data: big(300_000, 3) }, ...more];
const x360 = (top = '') => [{ name: top + 'default.xex', data: big(4000, 9) }, { name: top + 'outro.xex', data: 'nao e jogo' }, { name: top + 'media/a.xex', data: 'x' }, { name: top + 'system/b.dat', data: 'y' }];
const wiiu = (top = '') => [{ name: top + 'code/app.xml', data: '<app><title_id type="hexBinary">00050000101ABC00</title_id><title_version>0</title_version></app>' }, { name: top + 'code/cos.xml', data: '<app><argstr>jogo.rpx</argstr></app>' }, { name: top + 'code/jogo.rpx', data: 'rpx' }, { name: top + 'content/a.dat', data: 'a' }, { name: top + 'meta/meta.xml', data: '<menu><longname_en>Zeruda</longname_en><product_code>WUP-P-ABCE</product_code></menu>' }];
const cue = (name, top = '') => [{ name: top + name + '.cue', data: `FILE "${name}.bin" BINARY\n  TRACK 01 MODE2/2352\n` }, { name: top + name + '.bin', data: big(200_000, 5) }];
/** Um jogo no Drive, já na lista. */
async function one(t, folder, file, body, opts) { const c = await setup(t, opts), top = c.g.folder(folder); c.id = c.g.file(top, file, body); await c.choose(folder); c.title = S.parseTitle?.(file).title ?? file.replace(/\s*[([].*|\.\w+$/g, ''); return c; }
const tree = dir => fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.relative(dir, path.join(e.parentPath, e.name)).replaceAll('\\', '/')).sort() : [];
const work = c => c.w.at('disco', 'GameModeLauncher', 'baixando'), games = c => c.catalog.retro.games.filter(g => !g.missing);

test('biblioteca: PS3 e Xbox 360 em pasta viram um jogo só, com nome, e os ids antigos continuam', async t => {
  const w = world(); t.after(w.end);
  const put = (top, list) => list.forEach(f => w.put(path.join('r', top, f.name), f.data)), scan = async (system, previous = [], dir = w.at('r', system)) => (await scanSystem(system, { dirs: [dir], recursive: true }, previous, new Map(), { stableMs: 0 })).games;
  put('ps3/Demons Souls (USA) [BLUS30443]', ps3());
  put('ps3/NPUB30001', [{ name: 'PARAM.SFO', data: sfo({ TITLE: 'Jogo da Loja', TITLE_ID: 'NPUB30001', CATEGORY: 'HG' }) }, { name: 'USRDIR/EBOOT.BIN', data: 'e' }, { name: 'USRDIR/x.iso', data: 'e' }]);
  put('ps3/BLUS30443', [{ name: 'PARAM.SFO', data: sfo({ TITLE: 'Atualizacao', CATEGORY: 'GD' }) }, { name: 'USRDIR/EBOOT.BIN', data: 'e' }]);
  put('ps3/Sem Sfo', [{ name: 'PS3_GAME/USRDIR/EBOOT.BIN', data: 'z' }]); put('ps3', [{ name: 'Solto.iso', data: 'iso' }]);
  const a = await scan('ps3');
  assert.deepEqual(a.map(g => [g.title, g.tags]).sort(), [["Demon's Souls", ['USA']], ['Jogo da Loja', []], ['Sem Sfo', []], ['Solto', []]]);
  const souls = a.find(g => g.title === "Demon's Souls"); assert.match(souls.path, /PS3_GAME\\USRDIR\\EBOOT\.BIN$/); assert.equal(A.romStem(souls.path), 'Demons Souls (USA) [BLUS30443]');
  assert.equal(souls.id, load(['retroScan']).gameIdFor('ps3', w.at('r/ps3'), souls.path), 'o mesmo id de quando era um EBOOT solto');
  const kept = await scan('ps3', [{ ...souls, title: 'EBOOT', added: 5, hidden: true }]); assert.deepEqual(kept.filter(g => g.id === souls.id).map(g => [g.title, g.added, g.hidden]), [["Demon's Souls", 5, true]]);
  fs.renameSync(w.at('r/ps3/Sem Sfo'), w.at('r/ps3/Outro'));
  assert.deepEqual((await scan('ps3', [], w.at('r/ps3/Sem Sfo', '..', 'Outro'))).map(g => g.title), ['Outro'], 'a pasta cadastrada pode ser a do próprio jogo');

  put('x360/Halo 3 (Europe)', x360()); put('x360', [{ name: 'Solto.xex', data: 'x' }]);
  const god = Buffer.alloc(0x2000); god.write('LIVE'); god.writeUInt32BE(0x7000, 0x344); Buffer.from('Forza 4', 'utf16le').swap16().copy(god, 0x1691);
  put('x360/4D530910', [{ name: '00007000/ABCDEF0123456789', data: god }, { name: '00007000/ABCDEF0123456789.data/Data0000', data: 'd' }, { name: '000B0000/tu00000001', data: god }]);
  put('x360/4D530911', [{ name: '00007000/ABCDEF0123456789', data: god }]); put('x360/4D530912', [{ name: '00007000/ABCDEF0123456789', data: Buffer.alloc(0x2000) }, { name: '00007000/ABCDEF0123456789.data/x', data: 'd' }]);
  const x = await scan('x360'); assert.deepEqual(x.map(g => [g.title, g.tags, path.basename(g.path)]).sort(), [['Forza 4', [], 'ABCDEF0123456789'], ['Halo 3', ['Europe'], 'default.xex'], ['Solto', [], 'Solto.xex']], 'GOD sem os dados ou sem assinatura fica de fora');
  assert.ok(load(['../shared/retro']).validRetroGame(x[0]));
});

test('biblioteca: renomear a pasta de um jogo de PS3 ou Xbox 360 guarda o id, e jogos iguais nunca se trocam', async t => {
  for (const [system, inner] of [['ps3', 'PS3_GAME/USRDIR/EBOOT.BIN'], ['x360', 'default.xex']]) {
    const w = world(); t.after(w.end); const put = (name, data = 'igual') => w.put(path.join('r', name, inner), data), move = (a, b) => fs.renameSync(w.at('r', a), w.at('r', b));
    const scan = async (previous, dirs = [w.at('r')]) => { const list = (await scanSystem(system, { dirs, recursive: true }, previous, new Map(), { stableMs: 0 })).games; return { list, of: Object.fromEntries(list.filter(g => !g.missing).map(g => [g.title, g.id])), gone: list.filter(g => g.missing).map(g => g.title) }; };
    put('Um'); put('Dois'); put('Tres', 'outro tamanho'); const a = await scan([]); assert.deepEqual(Object.keys(a.of).sort(), ['Dois', 'Tres', 'Um']);
    move('Um', 'Um (USA)'); move('Um (USA)', 'Primeiro'); const b = await scan(a.list); assert.deepEqual([b.of.Primeiro, b.of.Dois, b.gone], [a.of.Um, a.of.Dois, []], 'um sumido e um novo');
    move('Primeiro', 'A'); move('Dois', 'B'); const c = await scan(b.list); assert.deepEqual(c.gone.sort(), ['Dois', 'Primeiro'], 'dois iguais: na dúvida, nenhum'); assert.ok(![a.of.Um, a.of.Dois].includes(c.of.A)); assert.ok(![a.of.Um, a.of.Dois].includes(c.of.B));
    // De volta aos nomes: cada um acha o seu. Um vai para outra pasta com o mesmo nome e o outro muda de nome.
    fs.mkdirSync(w.at('r', 'pasta')); move('A', 'pasta/Dois'); move('B', 'Novo'); const d = await scan(b.list); assert.deepEqual([d.of.Dois, d.of.Novo, d.gone], [a.of.Dois, a.of.Um, []], 'primeiro o mesmo nome');
    // Um jogo novo não toma o lugar do que está em um disco desligado.
    w.put(path.join('fora', 'Longe', inner), 'longe!'); const both = [w.at('r'), w.at('fora')], f = await scan(d.list, both); fs.renameSync(w.at('fora'), w.at('desligado')); put('Perto', 'longe!'); const g = await scan(f.list, both);
    assert.deepEqual(g.gone, ['Longe']); assert.notEqual(g.of.Perto, f.of.Longe);
  }
});

test('biblioteca: jogo solto na raiz ou numa pasta do meio não esconde os outros', async t => {
  const w = world(); t.after(w.end); const put = (top, list) => list.forEach(f => w.put(path.join('r', top, f.name), f.data)), scan = async (system, dir, previous = [], recursive = true) => (await scanSystem(system, { dirs: [w.at('r', dir)], recursive }, previous, new Map(), { stableMs: 0 })).games, names = list => list.map(g => g.title + (g.missing ? ' (sumiu)' : '')).sort();
  for (const top of ['', 'Colecao']) {
    const p = path.join('ps3' + top, top), x = path.join('x360' + top, top);
    put(p, ps3()); put(path.join(p, 'Outro Jogo'), [{ name: 'PS3_GAME/USRDIR/EBOOT.BIN', data: 'o' }, { name: 'PS3_GAME/USRDIR/b.bin', data: 'b' }]); put(p, [{ name: 'Terceiro.iso', data: 'i' }, { name: 'sub/Quarto.iso', data: 'q' }, { name: 'PS3_GAME/USRDIR/video.iso', data: 'v' }]);
    assert.deepEqual(names(await scan('ps3', 'ps3' + top)), ["Demon's Souls", 'Outro Jogo', 'Quarto', 'Terceiro'], 'PS3 ' + top);
    put(x, x360()); put(path.join(x, 'Gears'), x360()); put(x, [{ name: 'Fable.iso', data: 'i' }]);
    assert.deepEqual(names(await scan('x360', 'x360' + top)), (top ? [top, 'Fable', 'Gears'] : ['Fable', 'Gears', 'a', 'outro', 'x360']).sort(), 'Xbox 360 ' + top);
  }
  assert.deepEqual(names(await scan('x360', 'x360', [], false)), ['Fable', 'Gears', 'outro', 'x360'], 'sem ler subpastas');
  // A pasta cadastrada é a coleção: um default.xex solto nela não esconde nenhum vizinho, e nada do que já aparecia sai.
  const { gameIdFor } = load(['retroScan']), files = ['default.xex', 'Gears.xex', 'Forza.iso', 'Outro/jogo.xex', 'Halo 3/default.xex'], root = w.at('r/misto');
  put('misto', [...files, 'Halo 3/media/a.xex'].map(name => ({ name, data: name }))); const ids = list => list.map(g => g.id).sort(), want = files.map(f => gameIdFor('x360', root, path.join(root, f))).sort(), a = await scan('x360', 'misto');
  assert.deepEqual(ids(a), want); assert.deepEqual(names(a), ['Forza', 'Gears', 'Halo 3', 'jogo', 'misto']); assert.deepEqual(ids(await scan('x360', 'misto', a)), want);
  // Sem ler subpastas, o que está nelas não é achado, mas também não é tirado da lista.
  assert.deepEqual(names(await scan('x360', 'misto', a, false)), ['Forza', 'Gears', 'Halo 3', 'jogo (sumiu)', 'misto']);
  put('p3', [...ps3(), { name: 'Outro/solto.bin', data: 's' }, { name: 'raiz.bin', data: 'r' }]); fs.renameSync(path.join(root, 'default.xex'), path.join(root, 'Default.xex')); assert.deepEqual(names(await scan('x360', 'misto')), ['Forza', 'Gears', 'Halo 3', 'jogo', 'misto'], 'maiúsculas não importam'); assert.deepEqual(names(await scan('ps3', 'p3')), ["Demon's Souls", 'raiz', 'solto'], 'no PS3, só o PS3_GAME fica escondido');
});

test('biblioteca: o que era arquivo interno sai da lista; o multijogador fica, com o mesmo id', async t => {
  const w = world(); t.after(w.end); const { gameIdFor } = load(['retroScan']), put = (top, list) => list.forEach(f => w.put(path.join(top, f.name), f.data));
  const old = (system, root, rel, title) => ({ id: gameIdFor(system, w.at(root), w.at(root, rel)), system, title, tags: [], path: w.at(root, rel), files: [w.at(root, rel)], size: 1, mtime: 1, added: 9, missing: false, kind: 'rom', emulator: null, hidden: true, cover: null });
  const scan = async (system, root, previous) => (await scanSystem(system, { dirs: [w.at(root)], recursive: true }, previous, new Map(), { stableMs: 0 })).games;
  put('p/Souls', ps3()); put('p/dev_hdd0/game/BLUS30443', [{ name: 'PARAM.SFO', data: sfo({ TITLE: 'Atualizacao', CATEGORY: 'GD' }) }, { name: 'USRDIR/EBOOT.BIN', data: 'e' }]);
  const main = old('ps3', 'p', 'Souls/PS3_GAME/USRDIR/EBOOT.BIN', 'EBOOT'), before = [main, old('ps3', 'p', 'Souls/PS3_GAME/USRDIR/dados/a.bin', 'a'), old('ps3', 'p', 'dev_hdd0/game/BLUS30443/USRDIR/EBOOT.BIN', 'EBOOT'), old('ps3', 'p', 'Souls/PS3_GAME/USRDIR/apagado.bin', 'apagado'), old('ps3', 'p', 'Levado.iso', 'Levado')];
  const a = await scan('ps3', 'p', before); assert.deepEqual(a.map(g => [g.title, g.missing]).sort(), [["Demon's Souls", false], ['Levado', true], ['apagado', true]], 'o que sumiu de verdade continua'); assert.deepEqual([a[0].id, a[0].added, a[0].hidden], [main.id, 9, true]);
  put('x/Halo 3 (USA)', [...x360(), { name: 'default_mp.xex', data: 'multi' }]); const mp = old('x360', 'x', 'Halo 3 (USA)/default_mp.xex', 'default mp');
  const b = await scan('x360', 'x', [mp, old('x360', 'x', 'Halo 3 (USA)/outro.xex', 'outro')]); assert.deepEqual(b.map(g => [g.title, g.missing]).sort(), [['Halo 3 (multijogador)', false], ['Halo 3', false]]);
  const kept = b.find(g => /multi/.test(g.title)); assert.deepEqual([kept.id, kept.added, kept.path], [mp.id, 9, mp.path]);
  fs.renameSync(w.at('x/Halo 3 (USA)'), w.at('x/Halo Tres')); const c = await scan('x360', 'x', b); assert.deepEqual(c.map(g => [g.title, g.id]).sort(), [['Halo Tres (multijogador)', mp.id], ['Halo Tres', b.find(g => g !== kept).id]]);
});

test('Deflate64: janela de 64 KB, cópia longa e distância longa', async () => {
  const all = async (...parts) => { const out = []; for await (const p of A.inflate64((async function* () { yield* parts; })())) out.push(p); return Buffer.concat(out); };
  // Sem cópias de 258 bytes (o código 285) nem distâncias novas, é igual ao Deflate comum.
  let seed = 7; const words = ['casa ', 'gato ', 'bola ', 'videogame ', 'controle '], text = Buffer.concat([Buffer.from(Array.from({ length: 60_000 }, () => words[(seed = seed * 48271 % 2147483647) % 5]).join('')), big(900_000)]);
  for (const level of [0, 1, 9]) { const raw = zlib.deflateRawSync(text, { level }), cut = []; for (let i = 0; i < raw.length; i += 777) cut.push(raw.subarray(i, i + 777)); assert.ok((await all(...cut)).equals(text), 'nível ' + level); }
  let bits = ''; const put = (v, n) => { for (let i = 0; i < n; i++) bits += v >> i & 1; }, code = (v, n) => { bits += v.toString(2).padStart(n, '0'); };
  const lit = v => v < 144 ? code(48 + v, 8) : code(400 + v - 144, 9);
  put(1, 1); put(1, 2); const start = big(50_000); for (const v of start) lit(v);
  code(0xc0 + 5, 8); put(60_000 - 3, 16); code(0, 5); // 285: 60.000 bytes, distância 1
  code(0xc0 + 5, 8); put(100 - 3, 16); code(31, 5); put(60_050 - 49_153, 14); // distância 60.050
  code(0, 7);
  const want = Buffer.concat([start, Buffer.alloc(60_000, start.at(-1))]), out = await all(Buffer.from(bits.padEnd(Math.ceil(bits.length / 8) * 8, '0').match(/.{8}/g).map(b => parseInt([...b].reverse().join(''), 2))));
  assert.ok(out.equals(Buffer.concat([want, want.subarray(want.length - 60_050, want.length - 59_950)])));
  await assert.rejects(all(Buffer.from([7]))); await assert.rejects(all(big(5000)));
});

test('zip: nomes com acento e em japonês, zip64, pasta vazia e página de código antiga', async t => {
  const w = world(); t.after(w.end); let n = 0;
  const go = async body => { const name = `p${++n}.bin`; w.put(name, body); const list = await A.openPacked(w.dir, name, AbortSignal.timeout(120_000)); fs.mkdirSync(w.at('x' + n)); const got = await A.unpack(w.dir, name, 'x' + n, list, AbortSignal.timeout(120_000), () => {}); return { list, got, files: tree(w.at('x' + n)) }; };
  const items = [{ name: 'Ação/' }, { name: 'Ação/coração.txt', data: 'a' }, { name: 'Ação/ゲーム.txt', data: big(70_000), deflate: true }, { name: 'Ação/vazio.bin' }], want = ['Ação/coração.txt', 'Ação/vazio.bin', 'Ação/ゲーム.txt'];
  for (const zip64 of [false, true]) { const r = await go(zip(items, { zip64, comment: 'oi' })); assert.deepEqual(r.files, want.sort()); assert.equal(r.list.kind, 'zip'); assert.equal(r.list.total, 70_001); assert.ok(fs.readFileSync(w.at('x' + n, 'Ação', 'ゲーム.txt')).equals(big(70_000))); assert.ok(r.got.every(f => /^[0-9a-f]{32}$/.test(f.md5))); }
  assert.deepEqual((await go(zip([{ name: 'x', raw: Buffer.from([0x41, 0x87, 0xc6, 0x6f]), utf8: false, data: 'z' }]))).files, ['Ação']);
  // rar e 7z passam pelo tar.exe: acento sim, japonês não, e isso é dito.
  for (const make of [rar5, sevenZip]) { assert.deepEqual((await go(make(items.filter(i => !/ゲ|\/$/.test(i.name))))).files, ['Ação/coração.txt', 'Ação/vazio.bin']); await assert.rejects(go(make(items)), e => e.code === 'letters'); }
  assert.deepEqual((await go(rar4([{ name: 'Jogo/a.txt', data: 'oi' }]))).files, ['Jogo/a.txt']);
  // Um .7z e um .zip feitos pelo próprio tar.exe, com compressão de verdade.
  w.put('de/Jogo/a.bin', Buffer.alloc(400_000, 7));
  for (const f of ['v.7z', 'v.zip']) { assert.equal(spawnSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-a', '-cf', f, '-C', 'de', 'Jogo'], { cwd: w.dir }).status, 0); assert.ok(fs.statSync(w.at(f)).size < 50_000); assert.deepEqual((await go(fs.readFileSync(w.at(f)))).files, ['Jogo/a.bin']); }
  await assert.rejects(go(rar5([{ name: 'a.txt', data: 'a' }, { name: 'a.txt', data: 'b' }])), e => e.code === 'unsafe');
});

test('ataques, senha, partes, bomba e defeito: cada um com o seu motivo, e nada sai da pasta', async t => {
  const w = world(); t.after(w.end); let n = 0;
  const why = async (body, tool) => { const name = `p${++n}.bin`; w.put(name, body); fs.mkdirSync(w.at('x' + n)); try { const list = await A.openPacked(w.dir, name, AbortSignal.timeout(120_000), tool); await A.unpack(w.dir, name, 'x' + n, list, AbortSignal.timeout(120_000), () => {}, tool); return 'passou'; } catch (e) { return e.code; } };
  for (const make of [zip, rar5, rar4, sevenZip]) for (const name of ['../fora.txt', 'a/../../fora.txt', '/abs.txt', 'C:/Windows/x.txt', 'C:x.txt', 'a.txt:oculto', '//servidor/x.txt', 'a/..\\..\\fora.txt']) assert.equal(await why(make([{ name: 'ok.txt', data: 'a' }, { name, data: 'x' }])), 'unsafe', make.name + ' ' + name);
  for (const name of ['con.txt', 'a/NUL', 'lpt1.iso', 'fim. ', 'a\x01b', 'dir./a.txt']) assert.ok(['name', 'unsafe'].includes(await why(zip([{ name, data: 'x' }]))), name);
  assert.equal(await why(zip([{ name: 'l', link: '../../alvo' }])), 'unsafe'); assert.equal(await why(rar5([{ name: 'l', link: '../../alvo' }])), 'unsafe'); assert.equal(await why(rar5([{ name: 'a', data: 'a' }, { name: 'l', link: 'a', hard: true }])), 'unsafe'); assert.equal(await why(sevenZip([{ name: 'l', link: true, data: '../../alvo' }])), 'unsafe');
  assert.equal(await why(zip([{ name: 'a.txt', data: 'a' }, { name: 'A.TXT', data: 'b' }])), 'unsafe');
  assert.equal(await why(zip([{ name: 'a', data: 'segredo-segredo', password: true }])), 'locked'); assert.equal(await why(rar5([{ name: 'a', data: 'segredo' }], { locked: true })), 'locked'); assert.equal(await why(rar5([{ name: 'a', data: 'segredo', password: true }])), 'locked'); assert.equal(await why(rar4([{ name: 'b', data: 'x' }, { name: 'a', data: 'segredo', password: true }])), 'locked');
  assert.equal(await why(rar5([{ name: 'a', data: 'x' }], { volume: 0 })), 'volumes'); assert.equal(await why(rar4([{ name: 'a', data: 'x' }], { volume: true })), 'volumes');
  assert.equal(await why(zip([{ name: 'a', data: 'x', fake: 2 * 1024 ** 3 }])), 'bomb'); assert.equal(await why(zip(Array.from({ length: 30_001 }, (_, i) => ({ name: 'f' + i })))), 'bomb');
  assert.equal(await why(zip([{ name: 'a', data: Buffer.alloc(5_000_000), deflate: true, fake: 10 }])), 'archive', 'maior do que prometeu: para na hora');
  const hurt = zip([{ name: 'a', data: big(5000) }]); hurt[2000] ^= 1; assert.equal(await why(hurt), 'archive');
  const whole = zip([{ name: 'a', data: big(50_000), deflate: true }]); assert.equal(await why(whole.subarray(0, whole.length - 40)), 'archive'); assert.equal(await why(rar5([{ name: 'a', data: big(50_000) }]).subarray(0, 9000)), 'archive'); assert.equal(await why('nada disso'), 'archive');
  assert.equal(await why(zip([{ name: 'a', data: 'x', method: 97 }])), 'method'); assert.equal(await why(rar5([{ name: 'a', data: 'x' }]), 'C:\\nao\\existe\\tar.exe'), 'tool');
  assert.deepEqual(fs.readdirSync(w.dir).filter(f => !/^[px]\d+/.test(f)), [], 'nada fora das pastas de extração');
});

test('PS3, Xbox 360, Wii U e PS1 em .zip, .rar e .7z: baixa, descompacta, apaga o compactado e entra na biblioteca', async t => {
  for (const [folder, file, body, system, want, title] of [
    ['PS3', 'Demons Souls (USA).zip', zip([...ps3('Backup/Demons Souls/'), { name: '__MACOSX/._x', data: 'm' }, { name: 'Backup/leia.txt', data: 'oi' }].map(e => ({ ...e, deflate: true }))), 'ps3', ['PS3_DISC.SFB', 'PS3_GAME/PARAM.SFO', 'PS3_GAME/USRDIR/EBOOT.BIN', 'PS3_GAME/USRDIR/dados/a.bin'], "Demon's Souls"],
    ['PS3', 'Demons Souls (USA).rar', rar5(ps3()), 'ps3', ['PS3_DISC.SFB', 'PS3_GAME/PARAM.SFO', 'PS3_GAME/USRDIR/EBOOT.BIN', 'PS3_GAME/USRDIR/dados/a.bin'], "Demon's Souls"],
    ['Xbox 360', 'Halo 3.rar', rar4(x360('Halo/')), 'x360', ['default.xex', 'media/a.xex', 'outro.xex', 'system/b.dat'], 'Halo 3'],
    ['Wii U', 'Zeruda.7z', sevenZip(wiiu('Z/')), 'wiiu', ['code/app.xml', 'code/cos.xml', 'code/jogo.rpx', 'content/a.dat', 'meta/meta.xml'], 'Zeruda'],
    ['PS1', 'Kart (Europe).zip', zip([...cue('Kart (Europe)', 'k/'), { name: 'k/instalar.exe', data: 'mz' }]), 'ps1', ['Kart (Europe).bin', 'Kart (Europe).cue'], 'Kart'],
  ]) {
    const c = await one(t, folder, file, body), rom = (await c.view()).roms[0], phases = new Set();
    assert.deepEqual([rom.status, rom.system, rom.packed], ['new', system, true], file);
    const need = await c.roms.need(rom.id); assert.equal(need.download, body.length); assert.equal(need.sure, file.endsWith('.zip')); assert.ok(need.need > body.length);
    const early = [], list = fsp.open; c.onTrash = () => {}; const watch = setInterval(() => c.roms.install.list().forEach(j => phases.add(j.phase)), 1);
    // Enquanto o compactado é conferido, antes de extrair, a barra está em 0%.
    fsp.open = async (f, ...a) => { if (/pacote1\.\w+$/.test(String(f))) for (const j of c.roms.install.list()) if (j.phase === 'extracting' && !early.length) early.push(j.received, j.total > 0); return list(f, ...a); };
    try { await c.start(rom.title); await c.phase(rom.title, 'done'); } finally { clearInterval(watch); fsp.open = list; } assert.deepEqual(early, [0, true], file);
    const at = c.dest(...{ ps3: ['PlayStation', 'PlayStation 3'], x360: ['Xbox', 'Xbox 360'], wiiu: ['Nintendo', 'Wii U'], ps1: ['PlayStation', 'PlayStation'] }[system], path.parse(file).name);
    assert.deepEqual(tree(at), want, file); assert.ok(!fs.existsSync(work(c)), 'o compactado e a extração saíram');
    assert.deepEqual(games(c).map(g => g.title), [title]); assert.equal((await c.view()).roms[0].status, 'installed'); c.noWrites();
    await c.roms.uninstall((await c.roms.review(rom.id)).token); assert.equal(c.trash.length, 1, 'a pasta inteira, num item só'); assert.equal((await c.view()).roms[0].status, 'new');
  }
});

test('um arquivo só fica solto; EBOOT.PBP ganha o nome do compactado; dois jogos vêm juntos, com aviso', async t => {
  const a = await one(t, 'PSP', 'Patapon (USA).zip', zip([{ name: 'ULUS1/EBOOT.PBP', data: 'pbp' }])); await a.start('Patapon'); await a.phase('Patapon', 'done'); assert.deepEqual(tree(a.dest('PlayStation', 'PSP')), ['Patapon (USA).pbp'].map(f => f.replace('.pbp', '.PBP')));
  const b = await one(t, 'GameCube', 'Dois.zip', zip([{ name: 'a/Um.iso', data: '1' }, { name: 'b/Dois.iso', data: '2' }])); await b.start('Dois'); const j = await b.phase('Dois', 'done'); assert.match(j.message, /2 jogos/); assert.equal(games(b).length, 2); assert.deepEqual(tree(b.dest('Nintendo', 'GameCube')), ['Dois/a/Um.iso', 'Dois/b/Dois.iso']);
  const c = await one(t, 'PS3', 'Nada.zip', zip([{ name: 'fotos/a.jpg', data: '1' }, { name: 'x.bin', data: '2' }])); await c.start('Nada'); assert.equal((await c.phase('Nada', 'error')).code, 'empty'); assert.deepEqual(tree(c.dest()), []);
});

test('discos em compactados separados viram um jogo só, se os nomes não se repetem', async t => {
  const go = async (folder, ext, make, one, two) => { const c = await setup(t), top = c.g.folder(folder); c.g.file(top, 'Final (USA) (Disc 1).' + ext, make(one)); c.g.file(top, 'Final (USA) (Disc 2).' + ext, make(two)); await c.choose(folder); assert.equal((await c.view()).roms.length, 1); await c.start('Final'); const job = await c.phase('Final', 'done', 'error'); assert.equal(job.phase, 'done', job.code); return { c, job }; };
  for (const [ext, make] of [['zip', zip], ['rar', rar5]]) {
    const { c, job } = await go('PS1', ext, make, cue('Final (USA) (Disc 1)', 'um/'), [...cue('Final (USA) (Disc 2)'), { name: 'leia.txt', data: 'oi' }]), at = c.dest('PlayStation', 'PlayStation', 'Final (USA)');
    assert.deepEqual(tree(at), ['Final (USA) (Disc 1).bin', 'Final (USA) (Disc 1).cue', 'Final (USA) (Disc 2).bin', 'Final (USA) (Disc 2).cue', 'Final (USA).m3u', 'leia.txt']);
    assert.deepEqual(games(c).map(g => [g.title, g.files.length]), [['Final', 5]]); assert.equal(job.message, undefined); assert.ok(!fs.existsSync(work(c))); const rom = (await c.view()).roms[0]; assert.equal(rom.status, 'installed');
    await c.roms.uninstall((await c.roms.review(rom.id)).token); assert.deepEqual(tree(c.dest()), []);
  }
  const iso = await go('GameCube', 'zip', zip, [{ name: 'Final (USA) (Disc 1).iso', data: '1' }], [{ name: 'Final (USA) (Disc 2).iso', data: '2' }]); assert.deepEqual(games(iso.c).map(g => [g.title, g.files.length]), [['Final', 2]]); assert.deepEqual(tree(iso.c.dest('Nintendo', 'GameCube')), ['Final (USA)/Final (USA) (Disc 1).iso', 'Final (USA)/Final (USA) (Disc 2).iso']);
  // Nomes repetidos: nada é trocado, e cada disco fica na sua pasta.
  const same = await go('PS1', 'zip', zip, cue('jogo'), cue('jogo')); assert.deepEqual(tree(same.c.dest('PlayStation', 'PlayStation')), [1, 2].flatMap(n => ['bin', 'cue'].map(x => `Final (USA)/Final (USA) (Disc ${n})/jogo.${x}`))); assert.match(same.job.message, /2 jogos/);
  const x = await go('Xbox 360', 'zip', zip, x360(), x360()); assert.deepEqual(games(x.c).map(g => g.title), ['Final', 'Final']); assert.equal(tree(x.c.dest()).length, 8);
});

test('compactado estragado: um arquivo no lugar de uma pasta, nome curto do MS-DOS e zip64 impossível', async t => {
  const w = world(); t.after(w.end); const why = async body => { w.put('p.bin', body); try { await A.openPacked(w.dir, 'p.bin', AbortSignal.timeout(120_000)); return 'passou'; } catch (e) { return e.code; } };
  for (const make of [zip, rar5, sevenZip]) for (const names of [['a', 'a/b'], ['A/b', 'a'], ['Jogo/ARQUIV~1'], ['ARQUIV~1.BIN', 'x'], ['PASTA~2/x']]) assert.equal(await why(make(names.map(name => ({ name, data: 'x' })))), 'archive', make.name + ' ' + names);
  assert.equal(await why(zip([{ name: 'a/' }, { name: 'a/b', data: 'x' }, { name: 'ab', data: 'x' }, { name: 'nota~final longa.txt', data: 'x' }])), 'passou');
  const whole = zip([{ name: 'a', data: 'abc' }], { zip64: true }), huge = Buffer.alloc(8, 0xff), at = whole.lastIndexOf(Buffer.from('PK\x06\x06', 'latin1')), pos = whole.lastIndexOf(Buffer.from('PK\x06\x07', 'latin1'));
  assert.equal(await why(whole), 'passou'); assert.ok(at > 0 && pos > 0);
  for (const spot of [pos + 8, at + 32, at + 40, at + 48]) { const bad = Buffer.from(whole); huge.copy(bad, spot); assert.equal(await why(bad), 'archive', 'zip64 em ' + (spot - at)); await assert.rejects(A.zipSize(async (p, n) => { if (!Number.isSafeInteger(p) || p > bad.length) throw new RangeError('fora'); return bad.subarray(p, p + n); }, bad.length), e => e.code === 'archive'); }
});

test('.rar e .7z: para no meio se passar do anunciado ou se o disco encher', async t => {
  const csc = path.join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'); if (!fs.existsSync(csc)) return t.skip('sem o compilador do .NET');
  // Um tar.exe de mentira: anuncia o tamanho escrito no arquivo e grava 60 MB devagar.
  const w = world(); t.after(w.end); w.put('tar.cs', `class T { static int Main(string[] a) { string size = System.IO.File.ReadAllText(a[1], System.Text.Encoding.GetEncoding(28591)).Split('|')[1];
    if (a[0] == "-tvf") { System.Console.WriteLine("-rw-r--r--  0 0      0 " + size + " Jan 01  2024 a.bin"); return 0; }
    System.Console.Error.WriteLine("x a.bin"); System.Console.Error.Flush(); using (var f = System.IO.File.Create(a[3] + "\\\\a.bin")) for (int i = 0; i < 60; i++) { f.Write(new byte[1048576], 0, 1048576); f.Flush(); System.Threading.Thread.Sleep(40); } return 0; } }`);
  const made = spawnSync(csc, ['/nologo', '/out:' + w.at('tar-falso.exe'), w.at('tar.cs')], { windowsHide: true }); assert.equal(made.status, 0, String(made.stdout));
  const real = fsp.statfs; let free = 1e12, n = 0; fsp.statfs = async p => ({ ...await real(p), bsize: 1, bavail: free }); t.after(() => { fsp.statfs = real; });
  const go = async (size, tell = () => {}) => { const dir = 'x' + ++n; w.put('p.7z', Buffer.from('7z\xbc\xaf\x27\x1c|' + size + '|', 'latin1')); fs.mkdirSync(w.at(dir)); const signal = AbortSignal.timeout(120_000), list = await A.openPacked(w.dir, 'p.7z', signal, w.at('tar-falso.exe')); let code = 'passou'; try { await A.unpack(w.dir, 'p.7z', dir, list, signal, tell, w.at('tar-falso.exe'), 1000); } catch (e) { code = e.code; } return { code, size: fs.statSync(w.at(dir, 'a.bin')).size }; };
  const lie = await go(1000); assert.equal(lie.code, 'archive'); assert.ok(lie.size < 50 * 1024 ** 2, 'parou no meio: ' + lie.size);
  const full = await go(60 * 1024 ** 2, () => { free = 500; }); assert.equal(full.code, 'disk-full'); assert.ok(full.size < 50 * 1024 ** 2, 'parou no meio: ' + full.size);
  free = 1e12; assert.equal((await go(60 * 1024 ** 2)).code, 'passou', 'o tamanho certo passa');
});

test('Arcade nunca é extraído, quem lê .zip continua igual, e partes ganham um aviso só', async t => {
  const c = await setup(t), g = c.g, body = zip([{ name: 'rom.bin', data: 'x' }]);
  g.file(g.folder('Arcade'), 'mslug.zip', body); const snes = g.folder('SNES'); g.file(snes, 'Mario.zip', Buffer.concat([body, Buffer.from('1')])); g.file(snes, 'Metroid.rar', rar5([{ name: 'Metroid.sfc', data: 'sfc' }]));
  const p = g.folder('PS3'); for (const f of ['God.part1.rar', 'God.part2.rar', 'Velho.rar', 'Velho.r00', 'Velho.r01', 'Meio.zip.001', 'Meio.zip.002', 'Solto.zip']) g.file(p, f, f);
  g.file(g.folder('Fliperama'), 'kof.rar', 'rar'); await c.choose('Arcade', 'SNES', 'PS3', 'Fliperama');
  const by = Object.fromEntries((await c.view()).roms.map(r => [r.title, r]));
  for (const [title, packed] of [['mslug', undefined], ['Mario', undefined], ['Metroid', true]]) { assert.equal(by[title].packed, packed); await c.start(title); await c.phase(title, 'done'); }
  assert.ok(fs.readFileSync(c.dest('Outros', 'Arcade', 'mslug.zip')).equals(body)); assert.deepEqual(tree(c.dest('Nintendo', 'Super Nintendo')), ['Mario.zip', 'Metroid.sfc']);
  for (const title of ['God', 'Velho', 'Meio']) assert.deepEqual([by[title].status, /dividido em partes/.test(by[title].note)], ['blocked', true], title);
  assert.equal(by.Solto.status, 'new'); assert.equal(by.kof.status, 'blocked'); assert.equal(Object.keys(by).length, 8);
});

test('pasta solta de PS3 e de Xbox 360 no Drive instala como a de Wii U', async t => {
  const c = await setup(t), fill = (list, top) => { const at = new Map([['', top]]); for (const f of list) { const parts = f.name.split('/'); let here = '', id = top; for (const d of parts.slice(0, -1)) { here += '/' + d; id = at.get(here) ?? at.set(here, c.g.folder(d, id)).get(here); } c.g.file(id, parts.at(-1), f.data); } };
  const a = c.g.folder('PS3'), b = c.g.folder('Xbox 360'); fill(ps3('', [{ name: 'PS3_UPDATE/saves/x.dat', data: 'x' }]), c.g.folder('Demons Souls', a)); fill(x360(), c.g.folder('Halo 3', b)); await c.choose('PS3', 'Xbox 360');
  for (const title of ['Demons Souls', 'Halo 3']) { assert.equal((await c.rom(title)).status, 'new', title); await c.start(title); await c.phase(title, 'done'); }
  assert.deepEqual(games(c).map(g => g.title).sort(), ["Demon's Souls", 'Halo 3']); assert.equal(tree(c.dest('PlayStation', 'PlayStation 3', 'Demons Souls')).length, 5, 'nenhuma pasta de dentro é pulada pelo nome');
  assert.ok((await c.view()).roms.every(r => r.status === 'installed'));
});

test('queda em cada ponto: baixado, extraindo, movendo e antes de apagar o compactado', async t => {
  const target = p => /[\\/]roms[\\/]PlayStation[\\/]/.test(String(p)), points = {
    'já baixado': ['mkdir', p => /[\\/]x[0-9a-f]{6}$/.test(p)], 'extraindo': ['open', p => /[\\/]x[0-9a-f]{6}[\\/].*a\.bin$/.test(p)],
    'movendo': ['link', (_, to) => target(to) && /PARAM\.SFO$/.test(to)], 'antes de apagar o compactado': ['unlink', p => /pacote1\.(zip|rar)$/.test(p)] };
  for (const [name, [fn, hit]] of Object.entries(points)) for (const [ext, make] of [['zip', zip], ['rar', rar5]]) {
    if (ext === 'rar' && name === 'extraindo') continue; // no .rar quem grava é o tar.exe: visto no teste de pausa
    const c = await one(t, 'PS3', 'Souls.' + ext, make(ps3('S/'))), real = fsp[fn], photo = path.join(c.w.dir + '-foto'); let taken = false;
    fsp[fn] = async (...a) => { if (!taken && hit(...a)) { taken = true; fs.cpSync(c.w.at('disco'), path.join(photo, 'disco'), { recursive: true }); fs.cpSync(c.w.at('roms-drive'), path.join(photo, 'roms-drive'), { recursive: true }); } return real(...a); };
    try { await c.start('Souls'); await c.phase('Souls', 'done'); } finally { fsp[fn] = real; }
    assert.ok(taken, name); await c.roms.stop();
    // Volta tudo ao instante da queda, com a sobra de uma extração antiga.
    for (const d of ['disco', 'roms-drive']) { fs.rmSync(c.w.at(d), { recursive: true }); fs.cpSync(path.join(photo, d), c.w.at(d), { recursive: true }); } fs.rmSync(photo, { recursive: true });
    const media = c.g.state.media; await c.open().start(); await c.phase('Souls', 'done');
    assert.equal(c.g.state.media, media, `${name} (${ext}): sem baixar outra vez`); assert.equal(tree(c.dest()).length, 4, name); assert.ok(!fs.existsSync(work(c)), name); assert.equal((await c.view()).roms[0].status, 'installed');
    await c.roms.uninstall((await c.roms.review((await c.view()).roms[0].id)).token); assert.deepEqual(tree(c.dest()), [], name);
  }
});

test('pausar, abrir um jogo e cancelar no meio da extração', async t => {
  for (const [ext, make] of [['zip', zip], ['rar', rar5]]) {
    const c = await one(t, 'PS3', 'Souls.' + ext, make(ps3('S/', Array.from({ length: 400 }, (_, i) => ({ name: `S/PS3_GAME/USRDIR/f${i}`, data: big(20_000, i) }))))), media = () => c.g.state.media;
    await c.start('Souls'); let j = await c.phase('Souls', 'extracting'); await c.roms.install.act(j.id, 'pause'); assert.equal((await c.job('Souls')).phase, 'paused'); const n = media();
    assert.ok(fs.existsSync(path.join(work(c), j.id, 'pacote1.' + ext))); assert.deepEqual(tree(c.dest()), []);
    c.playing = true; await c.roms.install.act(j.id, 'resume'); await c.phase('Souls', 'playing'); c.playing = false; await c.phase('Souls', 'extracting'); await c.roms.install.act(j.id, 'cancel');
    assert.equal(await c.job('Souls'), undefined); assert.ok(!fs.existsSync(work(c)), 'cancelar limpa'); assert.equal(media(), n);
    // Um jogo abre durante a extração: ela para e recomeça depois, sem baixar.
    await c.start('Souls'); await c.phase('Souls', 'extracting'); c.playing = true; const p = await c.phase('Souls', 'playing', 'done'); c.playing = false; await c.phase('Souls', 'done'); assert.equal(media(), n + 1); assert.equal(tree(c.dest()).length, 404, p.phase);
  }
});

test('falhou a extração: o compactado fica; trocado no Drive, vale o novo', async t => {
  const c = await one(t, 'PS3', 'Souls.rar', rar5(ps3(), {}).fill(0, 60, 90)); await c.start('Souls'); const j = await c.phase('Souls', 'error'); assert.equal(j.code, 'archive'); assert.ok(fs.existsSync(path.join(work(c), j.id, 'pacote1.rar'))); const n = c.g.state.media;
  await c.roms.install.act(j.id, 'resume'); await c.phase('Souls', 'error'); assert.equal(c.g.state.media, n, 'tentar de novo não baixa');
  c.g.change(c.id, rar5(ps3())); await c.roms.install.act(j.id, 'resume'); await c.phase('Souls', 'done'); assert.equal(c.g.state.media, n + 1); assert.equal(tree(c.dest()).length, 4);
  // Senha num .zip é vista antes de baixar.
  const p = await one(t, 'PS3', 'Fechado.zip', zip([{ name: 'a', data: 'x', password: true }])); await assert.rejects(p.start('Fechado'), /tem senha/);
});

test('disco cheio, disco que some e conflito', async t => {
  const c = await one(t, 'PS3', 'Souls.rar', rar5(ps3())), real = fsp.statfs, rom = (await c.view()).roms[0]; let free = 1e12; t.after(() => { fsp.statfs = real; });
  fsp.statfs = async p => ({ ...await real(p), bsize: 1, blocks: 1e13, bavail: free }); const size = rom.size;
  const [d] = await c.roms.disks(rom.id); await c.roms.begin(rom.id, d.token); await c.phase('Souls', 'done'); await c.roms.uninstall((await c.roms.review(rom.id)).token);
  // Cabe o compactado, mas não ele e o jogo juntos.
  free = size + 10; assert.match((await c.roms.disks(rom.id))[0].problem, /Não cabe/);
  free = size * 2 + 10; const [e] = await c.roms.disks(rom.id); const off = c.g.state; off.onMedia = () => { free = 1000; }; await c.roms.begin(rom.id, e.token); let j = await c.phase('Souls', 'error'); assert.equal(j.code, 'disk-full'); assert.deepEqual(tree(c.dest()), []);
  off.onMedia = null; free = 1e12; fs.mkdirSync(c.dest('PlayStation', 'PlayStation 3', 'Souls'), { recursive: true }); fs.writeFileSync(c.dest('PlayStation', 'PlayStation 3', 'Souls', 'PS3_DISC.SFB'), 'da pessoa');
  await c.roms.install.act(j.id, 'resume'); await c.phase('Souls', 'question'); await c.roms.install.act(j.id, 'both'); await c.phase('Souls', 'done');
  assert.deepEqual(tree(c.dest('PlayStation', 'PlayStation 3')).filter(f => f.endsWith('SFB')), ['Souls (2)/PS3_DISC.SFB', 'Souls/PS3_DISC.SFB']); assert.equal(fs.readFileSync(c.dest('PlayStation', 'PlayStation 3', 'Souls', 'PS3_DISC.SFB'), 'utf8'), 'da pessoa');
  // O disco sai no começo da extração.
  const x = await one(t, 'PS3', 'Outro.zip', zip(ps3())), mkdir = fsp.mkdir; fsp.mkdir = async (p, o) => { if (/[\\/]x[0-9a-f]{6}$/.test(String(p))) { fsp.mkdir = mkdir; fs.renameSync(x.w.at('disco'), x.w.at('fora')); } return mkdir(p, o); }; t.after(() => { fsp.mkdir = mkdir; });
  await x.start('Outro'); j = await x.phase('Outro', 'error'); assert.equal(j.code, 'disk-gone'); fs.renameSync(x.w.at('fora'), x.w.at('disco')); const n = x.g.state.media; await x.roms.install.act(j.id, 'resume'); await x.phase('Outro', 'done'); assert.equal(x.g.state.media, n);
});

test('desinstalar deixa o save que o emulador gravou na pasta; "Já tenho" vale para o jogo extraído', async t => {
  const c = await one(t, 'Xbox 360', 'Halo 3 (USA).zip', zip(x360('H/'))), rom = (await c.view()).roms[0]; await c.start('Halo 3'); await c.phase('Halo 3', 'done'); const at = c.dest('Xbox', 'Xbox 360', 'Halo 3 (USA)');
  fs.mkdirSync(path.join(at, 'media', 'save')); fs.writeFileSync(path.join(at, 'media', 'save', 'meu.sav'), 'progresso');
  const r = await c.roms.review(rom.id); assert.equal(r.files, 4); await c.roms.uninstall(r.token); assert.deepEqual(tree(at), ['media/save/meu.sav']); assert.equal(c.trash.length, 4);
  // Copiado à mão: a mesma região é "já tenho"; outra é só um possível repetido.
  fs.writeFileSync(path.join(at, 'default.xex'), 'a mao'); await c.scan('x360'); assert.deepEqual([(await c.view()).roms[0].status], ['have']);
  const eu = await one(t, 'Xbox 360', 'Halo 3 (Europe).zip', zip(x360())); fs.mkdirSync(eu.dest('Xbox', 'Xbox 360', 'Halo 3 (USA)'), { recursive: true }); fs.writeFileSync(eu.dest('Xbox', 'Xbox 360', 'Halo 3 (USA)', 'default.xex'), 'x');
  await eu.catalog.saveRetroSystem('x360', { ...eu.catalog.retroSystem('x360'), dirs: [eu.dest('Xbox', 'Xbox 360')] }); await eu.scan('x360'); const near = (await eu.view()).roms[0]; assert.equal(near.status, 'new'); assert.match(near.note, /Possível repetido/);
  // Sem região no Drive, não dá para saber: avisa e deixa instalar.
  const no = await one(t, 'Xbox 360', 'Halo 3.zip', zip(x360('H/'))), put = name => { fs.mkdirSync(no.dest('Xbox', 'Xbox 360', name), { recursive: true }); fs.writeFileSync(no.dest('Xbox', 'Xbox 360', name, 'default.xex'), 'x'); };
  put('Halo 3 (USA)'); await no.catalog.saveRetroSystem('x360', { ...no.catalog.retroSystem('x360'), dirs: [no.dest('Xbox', 'Xbox 360')] }); await no.scan('x360'); const vague = (await no.view()).roms[0]; assert.equal(vague.status, 'new'); assert.match(vague.note, /Possível repetido/);
  await no.start('Halo 3'); await no.phase('Halo 3', 'done'); assert.equal(games(no).length, 2);
});
