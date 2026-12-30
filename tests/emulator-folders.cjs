// Pastas de saves dos emuladores em um lugar só (v1.9). Só pastas de teste e nuvem de mentira.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { load, world } = require('./cloud-kit.cjs');
const { EmulatorFolderService, shortName, RetroService, emulatorPlaces, emptySystem, validSystemConfig, DEMO_EMULATOR_FOLDERS, CloudService, SteamCloud, EMULATOR_PRESETS, expectedPlaces } = load(['emulatorFolders', 'cloudService', 'steamCloud', 'retro', 'cloudPlaces', '../shared/retro', '../shared/emulatorFolders']);

function setup(t, presets, extra = {}) {
  const w = world(); t.after(w.end);
  const pc = { home: w.at('home'), documents: w.at('docs'), roaming: w.at('roaming'), local: w.at('local'), registry: async () => null };
  const emulators = presets.map(([preset, name, systems], i) => { w.put(`emus/${name}/${name}.exe`, 'x'); return { id: 'emu-abcd000' + i, name, preset, exe: w.at('emus', name, name + '.exe'), args: ['{rom}'], systems }; });
  const systems = Object.fromEntries(emulators.flatMap(e => e.systems.map(s => [s, { ...emptySystem(), emulator: e.id }])));
  const catalog = { retro: { emulators, systems, games: [] }, retroSystem: id => systems[id] ?? emptySystem(), saveRetroSystem: async (id, cfg) => { assert.ok(validSystemConfig(cfg)); systems[id] = cfg; } };
  const places = e => emulatorPlaces(e, pc), retro = new RetroService(catalog, () => {}, () => {}, { list: async () => ({}) }, () => ({}), places);
  const placed = [], planned = [], cloud = extra.cloud ? { state: async () => ({ state: 'connected', ownKey: false }), plan: async ids => { planned.push(ids); if (extra.offline) throw new Error('fora'); return { places: [], emulators: [], games: [] }; }, place: async (...a) => { placed.push(a); }, emulatorLinks: async id => extra.links?.(id) ?? [] } : undefined;
  const service = new EmulatorFolderService({ emulators: () => emulators, systems: () => systems, places, retro, cloud: () => cloud, forbidden: () => [pc.documents] });
  return { w, pc, emulators, systems, service, placed, planned, retro };
}
const PS2 = ['pcsx2', 'pcsx2', ['ps2']];
const ini = (w, cards = 'memcards') => w.put('docs/PCSX2/inis/PCSX2.ini', `[Folders]\nMemoryCards = ${cards}\nSavestates = sstates\n`);
const row = (v, slug, i = 0) => v.emulators[i].folders.find(f => f.slug === slug);

test('situação de cada pasta, sem mandar caminho para a tela', async t => {
  const { w, service, systems } = setup(t, [PS2]);
  let v = await service.state();
  assert.equal(v.account, null); assert.ok(['missing', 'new'].includes(row(v, 'saves').state));
  ini(w); w.put('docs/PCSX2/memcards/Mcd001.ps2', 'a'); w.put('docs/PCSX2/memcards/Mcd002.ps2', 'b');
  v = await service.state();
  assert.deepEqual([row(v, 'saves').state, row(v, 'saves').name, row(v, 'saves').saves, row(v, 'saves').choose], ['ok', 'PCSX2 › memcards', 2, false]);
  assert.ok(row(v, 'saves').newest > 0); assert.equal(row(v, 'states').state, 'new', 'só nasce no primeiro save state');
  assert.equal(v.emulators[0].state, 'todo', 'o console ainda não tem a pasta'); assert.equal(systems.ps2.saves ?? null, null, 'olhar não muda nada');
  assert.ok(!JSON.stringify(v).includes(JSON.stringify(w.dir).slice(1, -1)));
});

test('"Arrumar tudo" preenche, conserta a que mudou de lugar e respeita a escolhida e a esquecida', async t => {
  const { w, service, systems, planned } = setup(t, [PS2], { cloud: true });
  ini(w); w.put('docs/PCSX2/memcards/Mcd001.ps2', 'a');
  let r = await service.fix();
  assert.deepEqual([r.filled.length, r.moved.length, systems.ps2.saves, systems.ps2.folderBy.saves], [1, 0, w.at('docs/PCSX2/memcards'), 'auto']);
  assert.deepEqual(planned, [['emu-abcd0000']]); assert.ok(r.plan);
  // Referência antiga, sem dono anotado, para uma pasta que sumiu.
  systems.ps2 = { ...systems.ps2, saves: w.at('sumiu'), folderBy: undefined };
  assert.equal(row(await service.state(), 'saves').state, 'moved');
  r = await service.fix(); assert.equal(r.moved.length, 1); assert.equal(systems.ps2.saves, w.at('docs/PCSX2/memcards'));
  // Antiga que ainda existe: fica.
  fs.mkdirSync(w.at('minha')); systems.ps2 = { ...systems.ps2, saves: w.at('minha'), folderBy: undefined };
  await service.fix(); assert.equal(systems.ps2.saves, w.at('minha'));
  // Escolhida pela pessoa: nem quando some.
  systems.ps2 = { ...systems.ps2, saves: w.at('sumiu'), folderBy: { saves: 'person' } };
  const s = row(await service.state(), 'saves'); assert.deepEqual([s.state, s.choose], ['moved', true]);
  await service.fix(); assert.equal(systems.ps2.saves, w.at('sumiu'));
  systems.ps2 = { ...emptySystem(), emulator: 'emu-abcd0000', ownFolders: true }; planned.length = 0;
  r = await service.fix(); assert.equal(r.view.emulators[0].state, 'forgotten'); assert.equal(systems.ps2.saves ?? null, null); assert.deepEqual(planned, []);
});

test('a que o robô pôs só muda no "Arrumar tudo"; sem internet as pastas são arrumadas do mesmo jeito', async t => {
  const { w, service, systems, retro } = setup(t, [PS2], { cloud: true, offline: true });
  ini(w); w.put('docs/PCSX2/memcards/Mcd001.ps2', 'a'); w.put('docs/PCSX2/outra/Mcd001.ps2', 'a');
  const r = await service.fix(); assert.equal(r.filled.length, 1); assert.equal(r.plan, null); assert.match(r.cloudError, /internet/);
  ini(w, 'outra'); await retro.fillFolders(); assert.equal(systems.ps2.saves, w.at('docs/PCSX2/memcards'), 'sozinho não troca');
  assert.equal(row(await service.state(), 'saves').state, 'moved'); assert.equal((await service.fix()).moved.length, 1); assert.equal(systems.ps2.saves, w.at('docs/PCSX2/outra'));
});

test('nuvem: ligada, na pasta antiga, do GameModeSync ou fora', async t => {
  let links = [];
  const { w, service } = setup(t, [PS2], { cloud: true, links: () => links });
  ini(w); w.put('docs/PCSX2/memcards/Mcd001.ps2', 'a'); const at = w.at('docs/PCSX2/memcards');
  const is = async l => { links = l ? [{ slug: 'saves', folder: at, ...l }] : []; return row(await service.state(), 'saves').cloud; };
  assert.deepEqual([await is(), await is({ by: 'launcher', at }), await is({ by: 'launcher', at: w.at('velha'), stopped: 'mudou' }), await is({ by: 'sync-app' }), await is({ by: 'sync-app', abandoned: true })], ['off', 'on', 'old', 'sync-app', 'sync-gone']);
});

test('pasta mostrada: acerta de perto, explica o erro e só insiste a pedido', async t => {
  const { w, service, systems, placed, emulators: [ps2, other] } = setup(t, [PS2, [null, 'raro', ['snes']]], { cloud: true });
  ini(w); w.put('docs/PCSX2/memcards/Mcd001.ps2', 'a');
  // O emulador já informa a pasta: apontar para cima ou para o programa serve; outro lugar sugere a certa.
  for (const p of ['docs/PCSX2', 'emus/pcsx2']) { const r = await service.choose(ps2.id, 'saves', w.at(p)); assert.deepEqual([r.status, r.adjusted], ['done', true]); }
  assert.equal(systems.ps2.saves, w.at('docs/PCSX2/memcards')); assert.equal(placed.length, 0);
  fs.mkdirSync(w.at('longe'));
  let r = await service.choose(ps2.id, 'saves', w.at('longe')); assert.equal(r.status, 'wrong'); assert.equal(r.suggestion.name, 'PCSX2 › memcards');
  assert.equal((await service.use(r.suggestion.token)).status, 'done'); await assert.rejects(service.use(r.suggestion.token), /expirou/);
  // Emulador desconhecido: vale o que há na pasta.
  w.put('emus/raro/saves/Jogo.srm', 'a');
  r = await service.choose(other.id, 'saves', w.at('emus/raro')); assert.deepEqual([r.status, r.adjusted, systems.snes.saves, systems.snes.folderBy.saves], ['done', true, w.at('emus/raro/saves'), 'person']); assert.deepEqual(placed.at(-1).slice(0, 3), [other.id, 'saves', w.at('emus/raro/saves')]);
  const wrong = async p => { const x = await service.choose(other.id, 'saves', w.at(p)); assert.equal(x.status, 'wrong', p); return x; };
  fs.mkdirSync(w.at('vazia')); assert.match((await wrong('vazia')).why, /vazia/);
  w.put('jogos/A.sfc', 'x'); assert.match((await wrong('jogos')).why, /jogos/);
  w.put('jogos/A.srm', 'x'); assert.match((await wrong('jogos')).why, /jogos/);
  w.put('gc/USA/a.gci', 'x'); assert.match((await wrong('gc')).why, /Dolphin/);
  assert.match((await service.choose(other.id, 'saves', path.parse(w.dir).root)).why, /disco inteiro/);
  w.put('estranha/x.txt', 'x'); r = await wrong('estranha'); assert.equal(systems.snes.saves, w.at('emus/raro/saves'), 'recusar não troca nada');
  assert.equal((await service.use(r.anyway.token)).status, 'done'); assert.equal(systems.snes.saves, w.at('estranha'));
  w.put('duas/a/1.srm', 'x'); w.put('duas/b/2.srm', 'x');
  r = await service.choose(other.id, 'saves', w.at('duas')); assert.deepEqual([r.status, r.options.length], ['pick', 2]);
  w.put('emus/raro/solto.srm', 'x'); fs.renameSync(w.at('emus/raro/saves'), w.at('raro-saves')); assert.match((await wrong('emus/raro')).why, /programa/);
  await assert.rejects(service.choose('emu-nada', 'saves', w.at('duas')), /inválido/); await assert.rejects(service.choose(ps2.id, '../x', w.at('duas')), /inválida/);
  assert.equal(fs.readFileSync(w.at('raro-saves/Jogo.srm'), 'utf8'), 'a');
});

test('nome curto sem códigos; dados de mentira sem caminho', () => {
  assert.equal(shortName('C:\\x\\Azahar\\sdmc\\Nintendo 3DS\\00000000000000000000000000000000\\title\\00040000'), 'Nintendo 3DS › title');
  assert.doesNotMatch(JSON.stringify(DEMO_EMULATOR_FOLDERS), /[A-Z]:\\/);
});

test('com a nuvem de verdade: propõe, liga e segue a pasta que mudou sem perder a cópia', async t => {
  const { w, pc, service, emulators } = setup(t, [PS2]);
  ini(w); w.put('docs/PCSX2/memcards/Mcd001.ps2', 'progresso');
  const cloud = new CloudService({ dir: w.at('dados'), syncApp: w.at('sync'), syncAppHere: async () => false, machine: pc, places: pc, forbidden: () => [], deviceName: 'PC', embeddedKey: '', protect: async s => s, unprotect: async s => s,
    steam: new SteamCloud(() => null), steamAccount: () => null, target: () => null, targets: () => [], emulators: () => emulators, running: async () => null, auto: () => false, idle: () => true, openUrl: async () => {}, notify() {}, changed() {}, conflict() {},
    launcher: { profile: () => 'Principal', catalog: () => ({}), update: async () => {}, achievements: async () => [], applied() {} }, fixture: w.at('Nuvem') });
  t.after(() => cloud.stop()); service.o.cloud = () => cloud;
  let r = await service.fix(); assert.equal(r.plan, null, 'sem conta: só arruma as pastas');
  await cloud.enter(); r = await service.fix();
  assert.equal(row(r.view, 'saves').cloud, 'off'); assert.deepEqual(r.plan.places.map(p => p.key), ['emu:emu-abcd0000:saves']);
  assert.equal((await cloud.connect(r.plan.places[0].token, null)).status, 'synced');
  assert.equal(row(await service.state(), 'saves').cloud, 'on');
  fs.cpSync(w.at('docs/PCSX2/memcards'), w.at('docs/PCSX2/nova'), { recursive: true }); ini(w, 'nova');
  const s = row(await service.state(), 'saves'); assert.equal(s.cloud, 'old');
  await cloud.disconnect(s.key); r = await service.fix();
  const [p] = r.plan.places; assert.ok(p.match, 'volta com a cópia da nuvem já indicada');
  assert.equal((await cloud.connect(p.token, p.match)).status, 'synced');
  assert.equal(row(await service.state(), 'saves').cloud, 'on');
  for (const d of ['memcards', 'nova']) assert.equal(fs.readFileSync(w.at('docs/PCSX2', d, 'Mcd001.ps2'), 'utf8'), 'progresso');
});

const CARDS = '[Folders]\nMemoryCards = memcards\n';
function realCloud(t, { w, pc, service, emulators }) {
  const cloud = new CloudService({ settle: 5, dir: w.at('dados'), syncApp: w.at('sync'), syncAppHere: async () => false, machine: pc, places: pc, forbidden: () => [], deviceName: 'PC', embeddedKey: '', protect: async s => s, unprotect: async s => s,
    steam: new SteamCloud(() => null), steamAccount: () => null, target: () => null, targets: () => [], emulators: () => emulators, running: async () => null, auto: () => true, idle: () => true, openUrl: async () => {}, notify() {}, changed() {}, conflict() {},
    launcher: { profile: () => 'Principal', catalog: () => ({}), update: async () => {}, achievements: async () => [], applied() {} }, fixture: w.at('Nuvem') });
  t.after(() => cloud.stop()); service.o.cloud = () => cloud; return cloud;
}
const KEY = 'emu:emu-abcd0000:saves', watched = async c => { c.placed.clear(); await c.cycle(); return [(await c.sync.links())[KEY].folder, (await c.sync.versions(KEY)).length]; };

test('disco do emulador desligado: a pasta de outra instalação não entra no lugar, nem vai para a nuvem', async t => {
  const x = setup(t, [PS2]), { w, service, systems, emulators, retro } = x, good = w.at('emus/pcsx2/memcards');
  w.put('emus/pcsx2/portable.txt', ''); w.put('emus/pcsx2/inis/PCSX2.ini', CARDS); w.put('emus/pcsx2/memcards/Mcd001.ps2', 'atual');
  w.put('docs/PCSX2/inis/PCSX2.ini', CARDS); w.put('docs/PCSX2/memcards/Mcd001.ps2', 'velho');
  const c = realCloud(t, x); await c.enter(); const r = await service.fix(); assert.equal((await c.connect(r.plan.places[0].token, null)).status, 'synced');
  emulators[0].exe = w.at('desligado/pcsx2.exe'); await retro.fillFolders(); await service.fix();
  assert.equal(systems.ps2.saves, good); assert.deepEqual(await watched(c), [good, 1]);
});

test('Cemu com -mlc: a pasta de costume não toma o lugar da que a pessoa ligou', async t => {
  const x = setup(t, [['cemu', 'cemu', ['wiiu']]]), { w, service, systems, emulators } = x, good = w.at('mlc/usr/save/00050000');
  emulators[0].args = ['-mlc', w.at('mlc'), '{rom}']; w.put('mlc/usr/save/00050000/10101010/x', 'atual'); w.put('roaming/Cemu/mlc01/usr/save/00050000/10101010/x', 'velho');
  const c = realCloud(t, x); await c.enter(); await c.place('emu-abcd0000', 'saves', good); await c.sync.connect(KEY, 'Cemu', good, null);
  await service.fix(); assert.equal(systems.wiiu.saves ?? null, null); assert.deepEqual(await watched(c), [good, 1]);
});

test('RPCS3: o primeiro usuário vazio não esconde o que tem os saves', async t => {
  const x = setup(t, [['rpcs3', 'rpcs3', ['ps3']]]), { w, service, systems } = x, home = 'emus/rpcs3/dev_hdd0/home/', good = w.at(home + '00000002/savedata');
  w.put('emus/rpcs3/config/vfs.yml', '\n'); w.put(home + '00000002/savedata/BLUS30001-A/x', '1'); fs.mkdirSync(w.at(home + '00000001/savedata'), { recursive: true });
  await service.fix(); assert.equal(systems.ps3.saves, good);
  w.put(home + '00000001/savedata/BLUS30001-A/x', '1'); assert.equal((await service.o.places(service.o.emulators()[0])).places[0].folder, w.at(home + '00000001/savedata'), 'com dois, vale o primeiro');
});

test('pasta mostrada: console esquecido continua esquecido, e a que tem jogos não é oferecida', async t => {
  const { w, service, systems } = setup(t, [[null, 'raro', ['snes', 'nes']]], { cloud: true });
  systems.nes = { ...systems.nes, ownFolders: true, saves: null }; w.put('d/a/J.srm', 'x'); w.put('d/a/J.sfc', 'x'); w.put('d/b/K.srm', 'x'); w.put('d/c/L.srm', 'x');
  const r = await service.choose('emu-abcd0000', 'saves', w.at('d')); assert.deepEqual(r.options.map(o => o.name), ['d › b', 'd › c']);
  await service.use(r.options[0].token); assert.equal(systems.snes.saves, w.at('d/b')); assert.deepEqual([systems.nes.ownFolders, systems.nes.saves], [true, null]);
});

// ---------- uma pasta ligada nunca é trocada sozinha ----------
test('todos os emuladores: a pasta ligada nunca é trocada sozinha; a nuvem para, avisa e só a pessoa religa', async t => {
  let tried = 0;
  for (const p of EMULATOR_PRESETS) for (const { slug, label } of expectedPlaces({ preset: p.id, name: p.name, systems: p.systems })) for (const kind of ['places', 'pending', 'beside']) {
    const x = setup(t, [[p.id, p.id, p.systems.slice(0, 1)]]), { w, service, emulators } = x, name = [p.id, slug, kind].join(' '), key = 'emu:emu-abcd0000:' + slug;
    w.put('certa/a.sav', 'atual'); w.put('outra/a.sav', 'velho'); w.put('outra/b.sav', 'velho');
    const c = realCloud(t, x), said = []; let now = { places: [{ slug, label, folder: w.at('certa') }] };
    c.o.notify = n => said.push(n.text); c.emulator = async () => now; service.o.places = x.retro.places = async () => now;
    c.o.target = () => ({ id: 'jogo', name: 'Jogo', emulator: emulators[0] });
    await c.enter(); assert.equal((await c.sync.connect(key, name, w.at('certa'), null)).status, 'synced', name);
    now = kind === 'beside' ? { places: [], beside: [slug] } : { places: [], [kind]: [{ slug, label, folder: w.at('outra') }] };
    w.put('certa/a.sav', 'mudou depois');
    await c.cycle(); await c.cycle(); await c.before('jogo'); await c.after('jogo'); await service.fix(); await x.retro.fillFolders();
    assert.equal((await c.sync.links())[key].folder, w.at('certa'), name); assert.equal((await c.sync.versions(key)).length, 1, name + ': nada subiu');
    assert.equal(said.filter(s => /parou aqui/.test(s)).length, 1, name + ': avisa uma vez');
    assert.equal((await c.run(key, null)).status, 'error', name); assert.equal((await c.sync.versions(key)).length, 1, name);
    assert.equal((await c.overview()).entries[0].status, 'error', name);
    assert.deepEqual([w.read('certa/a.sav'), w.read('outra/a.sav')], ['mudou depois', 'velho'], name);
    const seen = (await service.state()).emulators[0]; assert.equal(seen.state, 'alert', name); assert.equal(seen.folders.find(f => f.slug === slug).cloud, 'old', name);
    if (kind === 'places') {
      await c.disconnect(key); const plan = (await service.fix()).plan.places.find(q => q.key === key);
      assert.equal((await c.connect(plan.token, null)).status, 'synced', name); assert.equal((await c.sync.links())[key].folder, w.at('outra'), name);
      await c.cycle(); assert.equal((await service.state()).emulators[0].folders.find(f => f.slug === slug).cloud, 'on', name);
    } else { now = { places: [{ slug, label, folder: w.at('certa') }] }; await c.cycle(); assert.equal((await c.sync.versions(key)).length, 2, name + ': voltou para a mesma pasta, segue sozinha'); }
    c.stop(); tried++;
  }
  assert.ok(tried > 60, String(tried));
});

test('a pasta ligada sumiu: nada sobe nem é trocado, e aparece como parada', async t => {
  const x = setup(t, [PS2]), { w, service } = x; ini(w); w.put('docs/PCSX2/memcards/Mcd001.ps2', 'atual');
  const c = realCloud(t, x); await c.enter(); await c.connect((await service.fix()).plan.places[0].token, null);
  fs.renameSync(w.at('docs/PCSX2/memcards'), w.at('guardada'));
  await c.cycle(); await service.fix(); const v = await service.state();
  assert.deepEqual([(await c.sync.links())[KEY].folder, (await c.sync.versions(KEY)).length, v.emulators[0].state, row(v, 'saves').cloud], [w.at('docs/PCSX2/memcards'), 1, 'alert', 'old']);
  assert.ok(!fs.existsSync(w.at('docs/PCSX2/memcards')) || !fs.readdirSync(w.at('docs/PCSX2/memcards')).length, 'nem é trazido sozinho'); assert.equal(w.read('guardada/Mcd001.ps2'), 'atual');
});

test('Dolphin "personalizado" já ligado como "Saves": continua na lista e sincronizando, sem ser proposto de novo', async t => {
  const x = setup(t, [[null, 'Dolphin', ['gc', 'wii']]]), { w, service } = x; w.put('emus/Dolphin/portable.txt', ''); w.put('emus/Dolphin/User/Config/Dolphin.ini', '[Core]\n');
  w.put('emus/Dolphin/User/GC/USA/Card A/a.gci', 'x'); w.put('emus/Dolphin/User/Wii/title/00010000/52534245/data/a.bin', 'x');
  const c = realCloud(t, x); await c.enter(); await c.sync.connect(KEY, 'Dolphin - Saves', w.at('emus/Dolphin/User'), null);
  const v = await service.state(), old = row(v, 'saves'); assert.deepEqual([old.label, old.cloud, old.state, old.choose], ['Saves', 'on', 'ok', false]);
  for (const s of ['gamecube', 'wii']) { assert.equal(row(v, s).cloud, 'on', JSON.stringify(row(v, s))); assert.match(row(v, s).need, /junto com “Saves”/); }
  assert.deepEqual((await service.fix()).plan.places.filter(p => /gamecube|wii/.test(p.key)), []);
  w.put('emus/Dolphin/User/GC/USA/Card A/a.gci', 'novo'); await c.cycle(); assert.equal((await c.sync.versions(KEY)).length, 2);
});

test('emulador de vários consoles: a escolha não passa por cima da pasta que a pessoa pôs em um deles', async t => {
  const { w, service, systems } = setup(t, [[null, 'raro', ['snes', 'nes', 'gb', 'gba', 'n64']]], { cloud: true }), old = d => { fs.mkdirSync(w.at(d)); return w.at(d); };
  Object.assign(systems.snes, { saves: old('minha'), folderBy: { saves: 'person' } }); Object.assign(systems.nes, { saves: old('antiga') });
  Object.assign(systems.gb, { saves: old('robo'), folderBy: { saves: 'auto' } }); Object.assign(systems.gba, { saves: w.at('sumiu'), folderBy: { saves: 'person' } });
  w.put('novos/saves/J.srm', 'x'); const r = await service.choose('emu-abcd0000', 'saves', w.at('novos/saves')), at = w.at('novos/saves');
  assert.deepEqual(['snes', 'nes', 'gb', 'gba', 'n64'].map(s => systems[s].saves), [w.at('minha'), w.at('antiga'), at, at, at]);
  assert.equal(r.kept.length, 2); assert.match(r.note, /continuam com a pasta que já tinham/);
});

// ---------- quem já tinha a nuvem funcionando não pode ficar parado sem motivo ----------
const linkAt = async (c, folder) => { await c.enter(); assert.equal((await c.sync.connect(KEY, 'Saves', folder, null)).status, 'synced'); };
const goesOn = async (c, w, file, why) => { const n = (await c.sync.versions(KEY)).length; w.put(file, 'jogado agora ' + n); c.placed.clear(); await c.cycle(); assert.equal((await c.sync.versions(KEY)).length, n + 1, why + ': ' + c.sync.result(KEY).detail); };
const old181 = (w, folder) => w.put('dados/pastas-escolhidas.json', JSON.stringify({ [KEY]: folder }));

test('parada falsa: a mesma pasta escrita de outro jeito, por atalho ou um nível acima continua sincronizando', async t => {
  for (const [name, link, cards, linkName] of [['maiúsculas', w => w.at('docs/PCSX2/MEMCARDS').toUpperCase(), 'memcards'], ['barras', w => w.at('docs/PCSX2/memcards').replaceAll('\\', '/') + '/', 'memcards'],
    ['atalho', w => w.at('docs/PCSX2/memcards'), 'pelo-atalho', 'pelo-atalho'], ['um nível acima', w => w.at('docs/PCSX2'), 'memcards']]) {
    const x = setup(t, [PS2]), { w, service } = x; ini(w, cards); w.put('docs/PCSX2/memcards/Mcd001.ps2', 'a'); if (linkName) fs.symlinkSync(w.at('docs/PCSX2/memcards'), w.at('docs/PCSX2', linkName), 'junction');
    const c = realCloud(t, x); await linkAt(c, link(w)); await goesOn(c, w, 'docs/PCSX2/memcards/Mcd001.ps2', name); assert.equal(row(await service.state(), 'saves').cloud, 'on', name); c.stop();
  }
});

test('parada falsa: pasta escolhida à mão na versão anterior continua, mesmo que agora o launcher ache outra', async t => {
  const list = [
    ['personalizado que passou a ser reconhecido', [null, 'pcsx2', ['ps2']], w => { ini(w); w.put('docs/PCSX2/memcards/Mcd001.ps2', 'outro'); }],
    ['Cemu sem a pasta na configuração', ['cemu', 'cemu', ['wiiu']], w => { w.put('emus/cemu/settings.xml', '<content></content>'); w.put('emus/cemu/mlc01/usr/save/00050000/10101010/x', 'outro'); }],
    ['pasta que ainda não nasceu', PS2, w => ini(w, 'futura')],
    ['RetroArch ao lado dos jogos, com pasta própria por núcleo', ['retroarch', 'retroarch', ['snes']], w => w.put('emus/retroarch/retroarch.cfg', 'savefiles_in_content_dir = "true"\n')]];
  for (const [name, emu, prepare] of list) {
    const x = setup(t, [emu]), { w, service } = x; prepare(w); w.put('minha/J.srm', 'x'); old181(w, w.at('minha'));
    const c = realCloud(t, x); await linkAt(c, w.at('minha')); await goesOn(c, w, 'minha/J.srm', name); const seen = row(await service.state(), 'saves'); assert.equal(seen.cloud, 'on', name); c.stop();
  }
});

test('parada falsa: com o disco dos saves desligado, uma escolha antiga não toma o lugar nem para a nuvem', async t => {
  const x = setup(t, [PS2]), { w } = x; ini(w); w.put('docs/PCSX2/memcards/Mcd001.ps2', 'a'); w.put('minha/Mcd001.ps2', 'velho'); old181(w, w.at('minha'));
  const c = realCloud(t, x), at = w.at('docs/PCSX2/memcards'); await linkAt(c, at); fs.renameSync(at, at + '-fora'); c.placed.clear(); assert.equal((await c.care(KEY)).block, undefined);
  fs.renameSync(at + '-fora', at); await goesOn(c, w, 'docs/PCSX2/memcards/Mcd001.ps2', 'voltou');
});

test('a pessoa insiste numa pasta que o launcher não reconhece: liga e sincroniza, até o emulador mudar de novo', async t => {
  const x = setup(t, [PS2]), { w, service, emulators: [emu] } = x; ini(w); w.put('docs/PCSX2/memcards/Mcd001.ps2', 'a'); w.put('minha/Mcd001.ps2', 'b'); w.put('jogos/J.iso', 'x'); w.put('jogos/J.ps2', 'x');
  const c = realCloud(t, x); await c.enter();
  assert.equal((await service.choose(emu.id, 'saves', w.at('jogos'))).anyway, undefined, 'com jogos dentro não');
  const r = await service.choose(emu.id, 'saves', w.at('minha')); assert.ok(r.suggestion && r.anyway); assert.equal((await service.use(r.anyway.token)).status, 'done');
  const plan = (await service.fix()).plan.places.find(p => p.key === KEY); assert.equal(plan.path, w.at('minha')); assert.equal((await c.connect(plan.token, null)).status, 'synced');
  await goesOn(c, w, 'minha/Mcd001.ps2', 'insistiu'); assert.equal(row(await service.state(), 'saves').name, path.basename(w.dir) + ' › minha');
  ini(w, 'nova'); w.put('docs/PCSX2/nova/Mcd001.ps2', 'c'); w.put('minha/Mcd001.ps2', 'd'); c.placed.clear(); const n = (await c.sync.versions(KEY)).length; await c.cycle();
  assert.deepEqual([(await c.sync.versions(KEY)).length, row(await service.state(), 'saves').cloud], [n, 'old']);
  const again = await service.choose(emu.id, 'saves', w.at('minha')); await service.use(again.anyway.token); c.placed.clear(); await c.cycle(); assert.equal((await c.sync.versions(KEY)).length, n + 1, 'confirmou a que já estava ligada: segue sem ligar de novo');
  // Voltar para a do emulador desfaz a insistência.
  assert.equal((await service.choose(emu.id, 'saves', w.at('docs/PCSX2/nova'))).status, 'done'); assert.deepEqual(await c.manual(), {});
});

test('configuração lida pela metade enquanto o emulador grava: não avisa, não para e não troca', async t => {
  const x = setup(t, [PS2]), { w } = x; ini(w, 'outra'); w.put('docs/PCSX2/outra/Mcd001.ps2', 'a'); w.put('docs/PCSX2/memcards/Mcd001.ps2', 'velho');
  const c = realCloud(t, x), said = []; c.o.notify = n => said.push(n.text); c.o.settle = 150; await linkAt(c, w.at('docs/PCSX2/outra'));
  w.put('docs/PCSX2/inis/PCSX2.ini', '[Folders]\n'); c.placed.clear(); w.put('docs/PCSX2/outra/Mcd001.ps2', 'novo'); setTimeout(() => ini(w, 'outra'), 40);
  await c.cycle(); assert.deepEqual([said, (await c.sync.versions(KEY)).length], [[], 2]);
  ini(w, 'memcards'); c.placed.clear(); await c.cycle(); await c.cycle(); assert.equal(said.length, 1, 'mudou de verdade: avisa'); assert.equal((await c.sync.versions(KEY)).length, 2);
});

test('jogos e emulador nunca vão junto: nem "um nível acima", nem insistindo, nem numa subpasta', async t => {
  const x = setup(t, [PS2]), { w, service, emulators: [emu] } = x; w.put('emus/pcsx2/portable.txt', ''); w.put('emus/pcsx2/inis/PCSX2.ini', CARDS); w.put('emus/pcsx2/memcards/Mcd001.ps2', 'a');
  const c = realCloud(t, x); await c.enter();
  assert.match((await c.picked('emu:' + emu.id, KEY, w.at('emus'))).problem, /outra pasta/);
  await c.sync.connect(KEY, 'Saves', w.at('emus/pcsx2'), null).catch(() => {}); assert.ok((await c.sync.links())[KEY]); await c.cycle(); assert.equal((await c.sync.versions(KEY).catch(() => [])).length, 0, 'nada subiu'); assert.match((await c.care(KEY)).block, /emulador ou os jogos/); await c.disconnect(KEY);
  w.put('minha/Mcd001.ps2', 'b'); w.put('minha/iso/J.iso', 'x'); const r = await service.choose(emu.id, 'saves', w.at('minha')); assert.deepEqual([r.status, r.anyway], ['wrong', undefined]);
  await c.place(emu.id, 'saves', w.at('minha'), true); assert.match((await c.picked('emu:' + emu.id, KEY, w.at('minha'))).problem, /jogos/);
});

test('insistir numa pasta velha não passa por cima da nuvem: a diferença pergunta', async t => {
  const x = setup(t, [PS2]), { w, service, emulators: [emu] } = x; ini(w); w.put('docs/PCSX2/memcards/Mcd001.ps2', 'atual'); w.put('velha/Mcd001.ps2', 'velho');
  const c = realCloud(t, x); await c.enter(); await c.connect((await service.fix()).plan.places[0].token, null); const cloudId = (await c.sync.links())[KEY].id;
  const r = await service.choose(emu.id, 'saves', w.at('velha')); await service.use(r.anyway.token); await c.cycle();
  assert.deepEqual([(await c.sync.links())[KEY].folder, (await c.sync.versions(KEY)).length], [w.at('docs/PCSX2/memcards'), 1]);
  await c.disconnect(KEY); const plan = (await service.fix()).plan.places.find(p => p.key === KEY); assert.equal(plan.path, w.at('velha'));
  assert.equal((await c.connect(plan.token, cloudId)).status, 'conflict'); await c.cycle();
  assert.equal((await c.sync.versions(KEY)).length, 1); assert.deepEqual([w.read('velha/Mcd001.ps2'), w.read('docs/PCSX2/memcards/Mcd001.ps2')], ['velho', 'atual']);
});

test('escolha sem saber da pasta do emulador só vale até ela aparecer; aí a nuvem para e avisa', async t => {
  const x = setup(t, [PS2]), { w, service, emulators: [emu] } = x; ini(w, 'futura'); w.put('minha/Mcd001.ps2', 'a');
  const c = realCloud(t, x); await c.enter(); assert.equal((await service.choose(emu.id, 'saves', w.at('minha'))).status, 'done'); await linkAt(c, w.at('minha')); await goesOn(c, w, 'minha/Mcd001.ps2', 'antes');
  w.put('docs/PCSX2/futura/Mcd001.ps2', 'novo'); w.put('minha/Mcd001.ps2', 'z'); c.placed.clear(); const n = (await c.sync.versions(KEY)).length; await c.cycle();
  assert.deepEqual([(await c.sync.versions(KEY)).length, row(await service.state(), 'saves').cloud], [n, 'old']);
});

test('nome curto do Windows (8.3): é a mesma pasta', { skip: process.platform !== 'win32' }, async t => {
  const x = setup(t, [PS2]), { w } = x; ini(w, 'pasta de cartoes comprida'); w.put('docs/PCSX2/pasta de cartoes comprida/Mcd001.ps2', 'a'); const at = w.at('docs/PCSX2/pasta de cartoes comprida');
  const short = path.join(path.dirname(at), 'PASTAD~1'); if (!fs.existsSync(short)) return t.skip('este disco não cria nomes curtos');
  const c = realCloud(t, x); await linkAt(c, short); await goesOn(c, w, 'docs/PCSX2/pasta de cartoes comprida/Mcd001.ps2', '8.3');
});

test('a proposta da nuvem conta os .zip e .7z da pasta, só quando há', async t => {
  const x = setup(t, [PS2]), { w, service } = x; ini(w); w.put('docs/PCSX2/memcards/Mcd001.ps2', 'a'); const c = realCloud(t, x); await c.enter();
  const place = async () => (await service.fix()).plan.places.find(p => p.key === KEY);
  assert.ok(!('packs' in await place()));
  w.put('docs/PCSX2/memcards/A.ZIP', 'x'); w.put('docs/PCSX2/memcards/sub/b.7z', 'x'); const p = await place(); assert.deepEqual([p.packs, p.files], [2, 3]);
});
