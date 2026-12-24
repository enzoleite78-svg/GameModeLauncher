// Wii U em pasta (v1.8): reconhecer jogos, atualizações e DLCs, e instalar no Cemu. Tudo em pastas de mentira.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { load, world } = require('./cloud-kit.cjs');
const { readTitle, uniqueBases, romStem, WiiU, scanSystem, hdrState, setHdrState } = load(['wiiu', 'retroScan', 'native/hdr']);
const place = t => { const w = world(); t.after(w.end); return w; };
const folder = (w, dir, id, version, { name = 'Jogo', code = 'WUP-P-AXYE', rpx = 'main.rpx', body = 'dados' } = {}) => {
  w.put(dir + '/code/app.xml', `<?xml version="1.0"?><app><title_id type="hexBinary" length="8">${id}</title_id><title_version type="hexBinary" length="2">${version}</title_version></app>`);
  w.put(dir + '/code/cos.xml', `<app><argstr type="string">${rpx} -x</argstr></app>`); w.put(dir + '/code/' + rpx, 'programa'); w.put(dir + '/code/aux.rpx', 'outro');
  w.put(dir + '/meta/meta.xml', `<menu><product_code type="string">${code}</product_code><longname_en type="string">${name}\nPlus &amp; Mais</longname_en></menu>`); w.put(dir + '/content/a/b.bin', body);
};
const nus = (w, dir, id, version, ticket = true) => { const b = Buffer.alloc(0x200); b.write(id, 0x18c, 'hex'); b.writeUInt16BE(version, 0x1dc); w.put(dir + '/title.tmd', b); w.put(dir + '/00000000.app', 'x'); if (ticket) w.put(dir + '/title.tik', 'x'); };

test('Wii U: reconhece a pasta aberta, a do console e ignora pastas comuns', async t => {
  const w = place(t);
  folder(w, 'Kirby [AXYE01]', '00050000101ABC00', '0010', { rpx: 'seven.rpx' }); nus(w, 'K [00050000101ABC00]', '00050000101abc00', 16); nus(w, 'S', '0005000010176a00', 16, false); w.put('Comum/a.txt', '');
  const k = await readTitle(w.at('Kirby [AXYE01]')), n = await readTitle(w.at('K [00050000101ABC00]')), s = await readTitle(w.at('S'));
  assert.deepEqual([k.id, k.version, k.kind, path.basename(k.main), k.region, k.name], ['00050000101abc00', 16, 'folder', 'seven.rpx', 'USA', 'Jogo Plus & Mais']);
  assert.deepEqual([n.id, n.version, n.kind, n.locked, s.locked], ['00050000101abc00', 16, 'nus', false, true]); assert.equal(await readTitle(w.at('Comum')), null);
  assert.deepEqual(uniqueBases([n, k, s]).map(x => x.kind), ['folder', 'nus']);
  assert.deepEqual([romStem(k.main), romStem(n.main), romStem('C:\\r\\Zelda.wua'), romStem('C:\\r\\solto.rpx')], ['Kirby [AXYE01]', 'K [00050000101ABC00]', 'Zelda', 'solto']);
});
test('Wii U: cada jogo aparece uma vez, sem atualizações nem DLCs na lista', async t => {
  const w = place(t); let titles;
  folder(w, 'roms/Base/Kirby [AXYE01]', '00050000101ABC00', '0010'); nus(w, 'roms/DATA/Kirby [00050000101ABC00]', '00050000101abc00', 16); nus(w, 'roms/DATA/Yoshi (Europe) [0005000010184D00]', '0005000010184d00', 17);
  folder(w, 'roms/Upd/Kirby (UPDATE DATA) (v32)', '0005000E101ABC00', '0020'); folder(w, 'roms/DLC/Kirby (DLC)', '0005000C101ABC00', '0001'); w.put('roms/Outro.wua', 'x');
  const r = await scanSystem('wiiu', { dirs: [w.at('roms')], recursive: true, emulator: null, alt: null }, [], new Map(), { stableMs: 0, wiiu: x => { titles = x; } });
  const games = r.games ?? r.found ?? r;
  assert.deepEqual(games.map(g => g.title).sort(), ['Kirby', 'Outro', 'Yoshi']); assert.equal(titles.length, 5);
  assert.deepEqual(games.find(g => g.title === 'Kirby').tags, ['USA']); assert.deepEqual(games.find(g => g.title === 'Yoshi').tags, ['Europe']);
});
function cemu(w, opts = {}) {
  w.put('cemu/Cemu.exe', ''); w.put('cemu/settings.xml', `<content><mlc_path>${opts.mlc ?? ''}</mlc_path><GamePaths>${(opts.paths ?? []).map(p => `<Entry>${p}</Entry>`).join('')}</GamePaths></content>`);
  const s = { open: false, trash: [], changes: 0 };
  s.wiiu = new WiiU({ emulator: () => ({ exe: w.at('cemu/Cemu.exe'), args: ['-f', '-g', '{rom}'] }), roaming: () => w.at('Roaming'), games: () => s.games, running: () => s.open,
    trash: async d => { s.trash.push(await readTitle(d)); fs.rmSync(d, { recursive: true }); }, changed: () => { s.changes++; } });
  return s;
}
test('Wii U: instala a atualização mais nova, guarda a antiga na Lixeira e não toca no original', async t => {
  const w = place(t); folder(w, 'r/K', '00050000101ABC00', '0010'); folder(w, 'r/U1', '0005000E101ABC00', '0010'); folder(w, 'r/U2', '0005000E101ABC00', '0020', { body: 'nova' }); folder(w, 'r/D', '0005000C101ABC00', '0001');
  folder(w, 'cemu/mlc01/usr/title/0005000e/101abc00', '0005000E101ABC00', '0010', { body: 'antiga' });
  const s = cemu(w), all = await Promise.all(['K', 'U1', 'U2', 'D'].map(x => readTitle(w.at('r', x)))); s.games = [{ id: 'k', path: all[0].main }]; s.wiiu.found(all);
  assert.deepEqual(await s.wiiu.states(), { k: { state: 'needed', percent: 0, items: [{ label: 'Atualização', version: 32, manual: false }, { label: 'DLC', version: 1, manual: false }] } });
  s.open = true; await assert.rejects(s.wiiu.install('k'), /Feche o Cemu/); s.open = false;
  await assert.rejects(s.wiiu.install('x'), /nada para instalar/);
  const going = s.wiiu.install('k'); await assert.rejects(s.wiiu.install('k'), /em andamento/); await going;
  assert.equal(w.read('cemu/mlc01/usr/title/0005000e/101abc00/content/a/b.bin'), 'nova'); assert.ok(w.has('cemu/mlc01/usr/title/0005000c/101abc00/code/app.xml'));
  assert.deepEqual(s.trash.map(x => x.version), [16]); assert.equal(w.read('r/U2/content/a/b.bin'), 'nova'); assert.deepEqual(await s.wiiu.states(), {});
  assert.deepEqual(fs.readdirSync(w.at('cemu/mlc01/usr')), ['title'], 'nenhuma sobra da cópia');
});
test('Wii U: cancelar não deixa nada pela metade', async t => {
  const w = place(t); folder(w, 'r/K', '00050000101ABC00', '0010'); folder(w, 'r/U', '0005000E101ABC00', '0020');
  const s = cemu(w), all = [await readTitle(w.at('r/K')), await readTitle(w.at('r/U'))]; s.games = [{ id: 'k', path: all[0].main }]; s.wiiu.found(all);
  const going = s.wiiu.install('k'); s.wiiu.cancel(); await assert.rejects(going, /cancelada/);
  assert.equal(w.has('cemu/mlc01/usr/title/0005000e/101abc00'), false); assert.equal((await s.wiiu.states()).k.state, 'needed');
});
test('Wii U: pasta cadastrada no Cemu já basta; formato do console fica para o Cemu; sem ticket avisa', async t => {
  const w = place(t); folder(w, 'r/K', '00050000101ABC00', '0010'); folder(w, 'r/U', '0005000E101ABC00', '0020'); nus(w, 'n/U', '0005000e10184d00', 32); nus(w, 'n/Y', '0005000010184d00', 17); nus(w, 'n/S', '0005000010176a00', 16, false);
  const s = cemu(w, { paths: [w.at('r')] }), all = await Promise.all(['r/K', 'r/U', 'n/U', 'n/Y', 'n/S'].map(x => readTitle(w.at(x))));
  s.games = [{ id: 'k', path: all[0].main }, { id: 'y', path: all[3].main }, { id: 's', path: all[4].main }]; s.wiiu.found(all);
  const st = await s.wiiu.states(); assert.deepEqual(Object.fromEntries(Object.entries(st).map(([k, v]) => [k, v.state])), { y: 'manual', s: 'broken' });
  assert.equal(await s.wiiu.folder('y'), w.at('n/U')); await assert.rejects(s.wiiu.install('y'), /nada para instalar/);
});

// HDR no Windows 11 24H2: cor automática ligada não é HDR.
const card = reply => { const sets = []; return { sets, get: b => { const r = reply[b.readUInt32LE(0)]; if (r === undefined) return 87; b.writeUInt32LE(r, 20); return 0; }, set: b => { sets.push([b.readUInt32LE(0), b.length, b.readUInt32LE(20)]); return 0; } }; };
test('HDR: a consulta nova manda, e a antiga só vale em Windows antigo', () => {
  const id = Buffer.alloc(12);
  assert.equal(hdrState(card({ 9: 0b11, 15: 0b11010111 }).get, id), false, 'cor automática ligada, HDR desligado');
  assert.equal(hdrState(card({ 9: 0b11, 15: 0b110011 }).get, id), true); assert.equal(hdrState(card({ 9: 0b11, 15: 0b11 }).get, id), null, 'tela sem HDR');
  assert.equal(hdrState(card({ 9: 0b11 }).get, id), true); assert.equal(hdrState(card({ 9: 0b01 }).get, id), false); assert.equal(hdrState(card({ 9: 0b111 }).get, id), false); assert.equal(hdrState(card({}).get, id), null);
  const now = card({ 15: 0x10 }), old = card({ 9: 1 }); setHdrState(now.get, now.set, id, true); setHdrState(old.get, old.set, id, true);
  assert.deepEqual([now.sets, old.sets], [[[16, 24, 1]], [[10, 24, 1]]]);
});
