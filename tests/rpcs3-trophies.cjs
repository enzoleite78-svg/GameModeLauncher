// Troféus do RPCS3 e estante de conquistas (v1.2, C3) com uma pasta fictícia gerada no teste.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');

const load = entry => {
  const mod = {};
  const source = buildSync({ entryPoints: [entry], bundle: true, platform: 'node', write: false, external: ['electron'] }).outputFiles[0].text;
  new Function('module', 'exports', 'require', '__dirname', source)(mod, {}, name => name === 'electron' ? {} : require(name), __dirname);
  return mod.exports;
};
const T = load('src/main/rpcs3Trophies.ts');
const S = load('src/main/achievementShelf.ts');
const W = load('src/main/achievements.ts');

const RTC_UNIX = 62_135_596_800_000_000n;
const tick = ms => BigInt(ms) * 1000n + RTC_UNIX;
/** TROPUSR.DAT com uma tabela tipo 4 (ignorada) e a tabela tipo 6 dos desbloqueios. */
function usr(states) {
  const head = Buffer.alloc(48);
  head.writeUInt32BE(0x818f54ad, 0); head.writeUInt32BE(1, 4); head.writeUInt32BE(2, 8);
  const tables = Buffer.alloc(64);
  const four = Buffer.alloc(states.length * 0x60);
  const six = Buffer.alloc(states.length * 0x70);
  const fourAt = 48 + 64, sixAt = fourAt + four.length;
  tables.writeUInt32BE(4, 0); tables.writeUInt32BE(0x50, 4); tables.writeUInt32BE(1, 8); tables.writeUInt32BE(states.length, 12); tables.writeBigUInt64BE(BigInt(fourAt), 16);
  tables.writeUInt32BE(6, 32); tables.writeUInt32BE(0x60, 36); tables.writeUInt32BE(1, 40); tables.writeUInt32BE(states.length, 44); tables.writeBigUInt64BE(BigInt(sixAt), 48);
  states.forEach((s, i) => {
    four.writeUInt32BE(4, i * 0x60); four.writeUInt32BE(0x50, i * 0x60 + 4); four.writeUInt32BE(i, i * 0x60 + 16);
    const at = i * 0x70;
    six.writeUInt32BE(6, at); six.writeUInt32BE(0x60, at + 4); six.writeUInt32BE(i, at + 8); six.writeUInt32BE(i, at + 16);
    six.writeUInt32BE(s ? 1 : 0, at + 20);
    if (s) { six.writeBigUInt64BE(tick(s), at + 32); six.writeBigUInt64BE(tick(s), at + 40); }
  });
  return Buffer.concat([head, tables, four, six]);
}
const conf = (id, title, trophies) => `<?xml version="1.0" encoding="UTF-8"?>\n<!--Sony Computer Entertainment Trophy Configuration-->\n<trophyconf version="1.1" policy="large">
<npcommid>${id}</npcommid><title-name>${title}</title-name>
${trophies.map(([n, type, name, hidden]) => `<trophy id="${String(n).padStart(3, '0')}" hidden="${hidden ? 'yes' : 'no'}" ttype="${type}" pid="-1"><name>${name}</name><detail>Detalhe de ${name}</detail></trophy>`).join('\n')}
</trophyconf>`;
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const D1 = Date.UTC(2024, 4, 10, 12), D2 = Date.UTC(2025, 0, 2, 20);

function fixture(custom) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcs3-'));
  const exe = path.join(root, 'rpcs3.exe');
  fs.writeFileSync(exe, '');
  let hdd = path.join(root, 'dev_hdd0');
  if (custom) {
    hdd = path.join(root, 'outra', 'hdd');
    fs.mkdirSync(path.join(root, 'config'));
    fs.writeFileSync(path.join(root, 'config', 'vfs.yml'), '$(EmulatorDir): ""\n/dev_hdd0/: $(EmulatorDir)outra/hdd/\n/dev_hdd1/: $(EmulatorDir)dev_hdd1/\n');
  }
  const set = (user, id, title, trophies, states) => {
    const dir = path.join(hdd, 'home', user, 'trophy', id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'TROPCONF.SFM'), conf(id, title, trophies));
    if (states) fs.writeFileSync(path.join(dir, 'TROPUSR.DAT'), usr(states));
    fs.writeFileSync(path.join(dir, 'TROP000.PNG'), png);
    fs.writeFileSync(path.join(dir, 'ICON0.PNG'), png);
    return dir;
  };
  set('00000001', 'NPWR00001_00', 'Jogo &amp; Aventura', [[0, 'P', 'Platina'], [1, 'B', 'Primeiro passo'], [2, 'G', 'Segredo', true], [3, 'S', 'Prata']], [0, D1, 0, D2]);
  set('00000001', 'NPWR00002_00', 'Sem progresso', [[0, 'B', 'Algo']], null);
  return { root, exe, hdd, set };
}

test('TROPUSR.DAT: estado e data em CellRtcTick; arquivo inválido recusado', () => {
  const map = T.parseUsr(usr([D1, 0, D2]));
  assert.deepEqual([...map], [[0, D1], [2, D2]]);
  assert.equal(T.parseUsr(usr([1])).get(0), undefined, 'data absurda some, o troféu continua');
  assert.ok(T.parseUsr(usr([1])).has(0));
  assert.throws(() => T.parseUsr(Buffer.alloc(48)));
  const cut = usr([D1, D2]);
  assert.throws(() => T.parseUsr(cut.subarray(0, cut.length - 40)));
});

test('TROPCONF.SFM: entidades, tipos e XML inválido', () => {
  const c = T.parseConf(Buffer.from(conf('NPWR00001_00', 'A &lt;B&gt; &#233;', [[0, 'B', 'x &amp; y'], [1, 'Z', 'tipo inválido']])));
  assert.equal(c.title, 'A <B> é');
  assert.equal(c.npcommid, 'NPWR00001_00');
  assert.deepEqual(c.trophies.map(t => [t.id, t.grade, t.name]), [[0, 'bronze', 'x & y']]);
  assert.throws(() => T.parseConf(Buffer.from('<html>nada</html>')));
  assert.throws(() => T.parseConf(Buffer.from('<trophyconf></trophyconf>')));
});

test('lê os conjuntos, respeita o vfs.yml e ignora arquivos ruins com aviso', async () => {
  for (const custom of [false, true]) {
    const f = fixture(custom);
    const warnings = [];
    const reader = new T.Rpcs3Trophies(() => f.exe, m => warnings.push(m));
    assert.equal(path.resolve(await T.hdd0(f.exe)), path.resolve(f.hdd));
    // Conjunto corrompido e conjunto grande demais: ignorados, com aviso.
    const bad = f.set('00000002', 'NPWR00003_00', 'x', [[0, 'B', 'x']], [D1]);
    fs.writeFileSync(path.join(bad, 'TROPCONF.SFM'), '<trophyconf><quebrado');
    const big = f.set('00000002', 'NPWR00004_00', 'y', [[0, 'B', 'y']], [D1]);
    fs.writeFileSync(path.join(big, 'TROPUSR.DAT'), Buffer.alloc(2 * 1024 * 1024));
    // Nomes que não são de usuário ou de conjunto ficam de fora.
    fs.mkdirSync(path.join(f.hdd, 'home', 'naoUsuario', 'trophy', 'NPWR00009_00'), { recursive: true });
    const sets = await reader.all();
    assert.deepEqual(sets.map(s => s.id).sort(), ['00000001-NPWR00001_00', '00000001-NPWR00002_00']);
    assert.equal(warnings.length, 2);
    assert.doesNotMatch(warnings.join(' '), /TROPUSR.DAT inválido.*NPWR00001/);
    const game = sets.find(s => s.npcommid === 'NPWR00001_00');
    assert.equal(game.title, 'Jogo & Aventura');
    assert.deepEqual(game.trophies.map(t => [t.id, t.grade, t.unlocked, t.date]),
      [[0, 'platinum', false, undefined], [1, 'bronze', true, D1], [2, 'gold', false, undefined], [3, 'silver', true, D2]]);
    assert.ok(sets.find(s => s.npcommid === 'NPWR00002_00').trophies.every(t => !t.unlocked), 'sem TROPUSR.DAT: tudo bloqueado');
  }
});

test('gameimg://trophy só serve PNG de conjuntos lidos', async () => {
  const f = fixture();
  const reader = new T.Rpcs3Trophies(() => f.exe);
  const url = u => reader.serve(new URL(u));
  assert.equal((await url('gameimg://trophy/00000001-NPWR00001_00/0')).status, 404, 'antes da leitura');
  await reader.all();
  const ok = await url('gameimg://trophy/00000001-NPWR00001_00/0');
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-type'), 'image/png');
  assert.equal((await url('gameimg://trophy/00000001-NPWR00001_00/icon')).status, 200);
  for (const bad of ['gameimg://trophy/00000001-NPWR00001_00/1', 'gameimg://trophy/00000001-NPWR00001_00/..%2F..%2Fx',
    'gameimg://trophy/../0', 'gameimg://trophy/00000001-NPWR00001_00/0/extra', 'gameimg://trophy/00000009-NPWR00001_00/0'])
    assert.equal((await url(bad)).status, 404, bad);
  assert.equal(await url('gameimg://outro/x'), null);
});

test('estante: formato único, ligação pelo TROPDIR, troféu oculto e totais', async () => {
  const f = fixture();
  const reader = new T.Rpcs3Trophies(() => f.exe);
  const gameDir = path.join(f.root, 'jogos', 'BLUS00001');
  fs.mkdirSync(path.join(gameDir, 'PS3_GAME', 'USRDIR'), { recursive: true });
  fs.mkdirSync(path.join(gameDir, 'PS3_GAME', 'TROPDIR', 'NPWR00001_00'), { recursive: true });
  const eboot = path.join(gameDir, 'PS3_GAME', 'USRDIR', 'EBOOT.BIN');
  fs.writeFileSync(eboot, '');
  const retro = [
    { id: 'r000000000001', system: 'ps3', title: 'Nome no launcher', path: eboot, missing: false, hidden: false, cover: '/c.png', mtime: 5 },
    { id: 'r000000000002', system: 'snes', title: 'Mario RA', path: '/x.sfc', missing: false, hidden: false, cover: null, mtime: 1 },
  ];
  const service = new S.AchievementShelfService({
    steamKey: () => true,
    steam: async () => [{ appId: 10, items: [{ name: 'A', description: 'a', unlocked: true, icon: null }, { name: 'B', description: 'b', unlocked: true, icon: null }] }],
    steamGame: appId => appId === 10 ? { id: 'steam:10', name: 'Counter' } : undefined,
    ra: async () => [{ system: 3, id: 77, game: 'r000000000002', items: [
      { name: 'R1', description: '', unlocked: true, icon: 'gameimg://ra-badge/1.png', date: D2 + 1, points: 10 },
      { name: 'R2', description: '', unlocked: false, icon: null, points: 25 }] }],
    retroGames: () => retro,
    trophies: reader,
  });
  const shelf = await service.shelf();
  assert.deepEqual(shelf.sources, { steam: 'ok', ra: 'ok', rpcs3: 'ok' });
  assert.deepEqual(shelf.games.map(g => [g.source, g.key, g.title]), [
    ['ra', '3-77', 'Mario RA'], ['rpcs3', '00000001-NPWR00001_00', 'Nome no launcher'],
    ['steam', '10', 'Counter'], ['rpcs3', '00000001-NPWR00002_00', 'Sem progresso']]);
  const ps3 = shelf.games[1];
  assert.equal(ps3.gameId, 'r000000000001');
  assert.equal(ps3.cover, 'gameimg://retro/r000000000001/cover?v=5');
  assert.deepEqual([ps3.total, ps3.unlocked, ps3.complete, ps3.lastUnlock], [4, 2, false, D2]);
  assert.deepEqual(ps3.grades.gold, { earned: 0, total: 1 });
  assert.deepEqual(ps3.recent.map(r => r.name), ['Prata', 'Primeiro passo']);
  assert.equal(shelf.games[3].cover, 'gameimg://trophy/00000001-NPWR00002_00/icon', 'sem jogo ligado: ícone do conjunto');
  assert.equal(shelf.games[2].complete, true);
  assert.deepEqual(shelf.games[0].points, { earned: 10, total: 35 });
  assert.deepEqual(shelf.totals, { achievements: 9, unlocked: 5, complete: 1, platinums: 0, raPoints: 10 });

  const full = await service.game('rpcs3', '00000001-NPWR00001_00');
  const secret = full.find(e => e.grade === 'gold');
  assert.deepEqual([secret.name, secret.description, secret.icon, secret.hidden], ['Troféu oculto', '', null, true]);
  assert.equal(full.find(e => e.grade === 'bronze').icon, 'gameimg://trophy/00000001-NPWR00001_00/1');
  assert.equal((await service.game('steam', '10')).length, 2);
  for (const [source, key] of [['steam', '0'], ['ra', '77'], ['rpcs3', '../x'], ['outra', '1'], ['steam', 10]])
    assert.equal(await service.game(source, key), null, source + ' ' + key);

  // Platina conta como completo; sem chaves nem RPCS3, as fontes avisam.
  const platinum = S.trophyEntries({ id: 'x', trophies: [{ id: 0, grade: 'platinum', unlocked: true, hidden: false, name: 'P', description: '' },
    { id: 1, grade: 'bronze', unlocked: false, hidden: false, name: 'B', description: '' }] });
  assert.equal(load('src/shared/achievementShelf.ts').summarize({ source: 'rpcs3', key: 'x', title: 'x', cover: null }, platinum).complete, true);
  const empty = new S.AchievementShelfService({ steamKey: () => false, steam: async () => [], steamGame: () => undefined, ra: async () => null,
    retroGames: () => [], trophies: new T.Rpcs3Trophies(() => undefined) });
  assert.deepEqual((await empty.shelf()).sources, { steam: 'no-key', ra: 'no-key', rpcs3: 'not-configured' });
});

test('pop-up do PS3: a primeira leitura é a base e só troféus novos aparecem', async () => {
  let list = [{ key: 'a:1', unlock: { source: 'rpcs3', title: 'Velho', description: '', game: 'G', grade: 'bronze' } }];
  const shown = [];
  const watcher = new W.AchievementWatcher({ steam: async () => null, retro: async () => null, rpcs3: async () => list, show: u => shown.push(u) }, 60_000, 60_000);
  watcher.start({ kind: 'rpcs3', game: 'G' });
  await new Promise(r => setImmediate(r));
  assert.equal(shown.length, 0);
  list = [...list, { key: 'a:2', unlock: { source: 'rpcs3', title: 'Novo', description: '', game: 'G', grade: 'gold' } }];
  await watcher.poll();
  assert.deepEqual(shown.map(u => [u.title, u.grade]), [['Novo', 'gold']]);
  await watcher.poll();
  assert.equal(shown.length, 1);
  watcher.stop();
  const html = load('src/main/achievementPopup.ts').popupHTML({ source: 'rpcs3', title: 'T<b>', description: 'd', game: 'G', grade: 'platinum' }, undefined, 1, 'top-left');
  assert.match(html, /Troféu de platina/);
  assert.match(html, /triangle/);
  assert.doesNotMatch(html, /T<b>/);
});
