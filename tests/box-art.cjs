// Motor de artes do Retrô: base comprimida, casamento de títulos, travas e escolha por token. Sem rede.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const zlib = require('node:zlib');
const { buildSync } = require('esbuild');

function load(entry) {
  const mod = {};
  new Function('module', 'require', buildSync({ entryPoints: [entry], bundle: true, platform: 'node',
    write: false, external: ['electron'] }).outputFiles[0].text)(mod, id => id === 'electron' ? {} : require(id));
  return mod.exports;
}
const { BoxArt, cleanName, likeness, norm } = load('src/main/boxArt.ts');
const { RetroArtStore } = load('src/main/retroArt.ts');
const { CatalogStore } = load('src/main/catalog.ts');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jMhkAAAAASUVORK5CYII=', 'base64');

function zip(files) {
  const body = [], list = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = zlib.deflateRawSync(text), raw = Buffer.from(name);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(8, 8); local.writeUInt16LE(raw.length, 26);
    const entry = Buffer.alloc(46); entry.writeUInt32LE(0x02014b50); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(data.length, 20);
    entry.writeUInt16LE(raw.length, 28); entry.writeUInt32LE(at, 42);
    body.push(local, raw, data); list.push(entry, raw); at += 30 + raw.length + data.length;
  }
  const directory = Buffer.concat(list), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...body, directory, end]);
}
const image = (id, file, type, region = 'North America') => `<GameImage><DatabaseID>${id}</DatabaseID><FileName>${file}</FileName><Type>${type}</Type><Region>${region}</Region></GameImage>`;
const game = (id, name, platform) => `<Game><Name>${name}</Name><DatabaseID>${id}</DatabaseID><Platform>${platform}</Platform></Game>`;
const base = zip({
  'Metadata.xml': '<?xml version="1.0"?><LaunchBox>' + game(1, 'Vale &amp; Torre', 'Super Nintendo Entertainment System') + game(2, 'Outro', '3DO') + game(3, 'Nave Azul', 'Arcade') + game(4, 'Vale &amp; Torre', 'Windows').replace('</Game>', '<SteamAppId>77</SteamAppId></Game>') + game(5, 'Sem Imagem', 'Windows') + image(4, 'fundo-vale.jpg', 'Fanart - Background') + image(4, 'caixa-vale.jpg', 'Box - Front') + image(4, 'caixa-2.jpg', 'Box - Front') +
    '<GameAlternateName><AlternateName>Torre do Vale</AlternateName><DatabaseID>1</DatabaseID></GameAlternateName>' +
    image(1, 'vale-cart.png', 'Cart - Front') + image(1, 'vale-jp.png', 'Cart - Front', 'Japan') + image(1, '../fora.png', 'Clear Logo') + image(2, 'x.png', 'Disc') + image(3, 'nave.png', 'Box - Front') + '</LaunchBox>',
  'Mame.xml': '<LaunchBox><MameFile><FileName>navaz</FileName><Name>Nave Azul</Name></MameFile></LaunchBox>',
});

// Só o cabeçalho importa: uma imagem de 4 × 1.
const wide = Buffer.from(png); wide.writeUInt32BE(4, 16);
async function setup(t, names, roms) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'boxart-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const db = new CatalogStore(dir);
  const games = roms.map(([system, file, extra], i) => ({ id: 'r' + String(i + 1).padStart(12, '0'), system, title: path.parse(file).name.replace(/ \(.*/, ''), tags: [], path: path.join(dir, file),
    files: [path.join(dir, file)], size: 0, mtime: 1, added: 1, missing: false, kind: 'rom', emulator: null, hidden: false, cover: null, ...extra }));
  await db.saveRetroGames(games);
  const art = new RetroArtStore(db, path.join(dir, 'retroart')), calls = [];
  const state = { offline: false, auto: true };
  const engine = new BoxArt(path.join(dir, 'boxart'), { catalog: db, art, playing: () => false, changed() {}, auto: () => state.auto, crop: (bytes, from, to) => { state.crops = [...state.crops ?? [], [from, to]]; return png; }, fetch: async url => {
    calls.push(url);
    if (state.offline) throw new Error('offline');
    if (state.down && url.includes('launchbox-app.com')) return new Response('manutenção', { status: 503 });
    if (url.startsWith('https://art.gametdb.com/')) return url.includes('/US/') ? new Response(url.includes('coverfull') ? wide : png) : new Response(null, { status: 404 });
    if (url.startsWith('https://api.github.com/')) return Response.json({ tree: names.map(n => ({ path: n + '.png' })) });
    if (url === 'https://gamesdb.launchbox-app.com/Metadata.zip') return new Response(base);
    if (decodeURIComponent(url).endsWith('Atalho (USA).png')) return new Response('Vale & Torre (USA).png');
    if (/^https:\/\/(raw\.githubusercontent\.com\/libretro-thumbnails|images\.launchbox-app\.com)\//.test(url)) return new Response(png);
    throw new Error('host inesperado: ' + url);
  } });
  return { db, art, engine, calls, games, state, dir };
}

test('títulos comparáveis: acento, artigo, "&" e algarismo romano', () => {
  assert.equal(norm('The Légend & Co. III'), norm('legend and co 3'));
  assert.equal(norm('Mega Man X'), 'mega man x');
  assert.equal(norm("Torre Jr.'s"), norm('Torre Jrs'));
  for (const [name, system, clean] of [['Vale 2 (USA) (En,Fr) - Copia', 'n3ds', 'Vale 2'], ['Vale - Cópia (2)', 'ps2', 'Vale'], ['Cópia de Vale', 'ps2', 'Vale'], ['Copy of Vale - Copy', 'ps2', 'Vale'],
    ['Vale (x)3ds', 'n3ds', 'Vale'], ['Vale (Europe) Decrypted', 'n3ds', 'Vale'], ['Vale 3ds', 'ps2', 'Vale 3ds'], ['Vale 3D', 'n3ds', 'Vale 3D'], ['Copia', 'ps2', 'Copia'], ['3DS', 'n3ds', '3DS'], ['Photocopy', 'ps2', 'Photocopy']])
    assert.equal(cleanName(name, system), clean, name);
});

test('capas automáticas: região do arquivo, subtítulo único, atalhos e lugares ocupados', async t => {
  const { db, engine, calls, games, state } = await setup(t, ['Vale _ Torre (Japan)', 'Vale _ Torre (USA)', 'Nave 2 - A Volta (USA)', 'Rio - Um (USA)', 'Rio - Dois (USA)', 'Atalho (USA)'], [
    ['snes', 'Vale & Torre (Japan).sfc'], ['snes', 'Nave II.sfc'], ['snes', 'Rio.sfc'], ['snes', 'Atalho.sfc'], ['snes', 'Vale & Torre.sfc', { cover: 'C:\\capas\\vale.png' }], ['switch', 'Vale & Torre.nsp'],
  ]);
  state.auto = false; engine.auto(games); await engine.idle();
  assert.equal(calls.length, 0, 'opção desligada não usa a rede');
  state.auto = true;
  await db.patchRetroArt(games[3].id, 'front', undefined, true);
  engine.auto(games); await engine.idle();
  const got = calls.filter(u => u.includes('/Named_Boxarts/')).map(u => decodeURIComponent(u).split('/').pop());
  assert.deepEqual(got.sort(), ['Nave 2 - A Volta (USA).png', 'Vale _ Torre (Japan).png']);
  assert.equal(db.retro.art[games[0].id].front.source, 'auto');
  assert.equal(db.retro.art[games[0].id].front.locked, false);
  assert.equal(db.retro.art[games[2].id]?.front, undefined, 'dois candidatos: não adivinha');
  assert.equal(db.retro.art[games[3].id].front, undefined, 'removida pela pessoa continua vazia');
  assert.equal(db.retro.art[games[4].id]?.front, undefined, 'capa ao lado da ROM vence');
  const before = calls.length;
  engine.auto(games); await engine.idle();
  assert.equal(calls.length, before, 'nada novo: nenhuma consulta');
  await db.patchRetroArt(games[3].id, 'front', undefined, false);
  engine.auto([games[3]]); await engine.idle();
  assert.equal(db.retro.art[games[3].id].front.source, 'auto', 'atalho do repositório é seguido');
});

test('nome com "- Copia", console grudado ou só o subtítulo encontra a capa certa', async t => {
  const { db, engine, calls, games } = await setup(t, ['Vale _ Torre (USA)', 'Vale _ Torre 2 (USA)', 'Saga do Vale - Canto do Rio 3D (USA)', 'Lua - Noite Fria (USA)', 'Sol - Noite Fria (USA)', 'Mar - Origem (USA)', 'Praia - Copy (USA)'], [
    ['n3ds', 'Vale & Torre 2 (USA) (En,Fr) - Copia.3ds'], ['n3ds', 'Canto do Rio (teste)3ds.3ds'], ['n3ds', 'Noite Fria.3ds'], ['n3ds', 'Origem.3ds'], ['n3ds', 'Praia - Copy.3ds'],
  ]);
  engine.auto(games); await engine.idle();
  const got = calls.filter(u => u.includes('/Named_Boxarts/')).map(u => decodeURIComponent(u).split('/').pop());
  assert.deepEqual(got.sort(), ['Praia - Copy (USA).png', 'Saga do Vale - Canto do Rio 3D (USA).png', 'Vale _ Torre 2 (USA).png']);
  assert.equal(db.retro.art[games[2].id]?.front, undefined, 'dois jogos com o mesmo subtítulo: não adivinha');
  assert.equal(db.retro.art[games[3].id]?.front, undefined, 'uma palavra só não identifica o jogo');
});

test('busca de quem escolhe: parecidos quando o nome exato não existe, e iniciais com número', async t => {
  assert.ok(likeness('bower inside story', norm("Mario & Luigi: Bowser's Inside Story")) > .7, 'pedaço do nome com erro de digitação');
  assert.equal(likeness('kirby', 'mario kart 7'), 0);
  const { db, engine, games } = await setup(t, ['Vale da Torre Azul - Volume Sete (USA)', 'Rio Fundo (USA)', 'Saga Lunar 3D Noite (USA)'], [['n3ds', 'Vale Torre Azul Antiga.3ds'], ['n3ds', 'SL3DN-EUR.cxi'], ['n3ds', 'Nada Igual.3ds']]);
  const near = await engine.options(games[0].id, 'front');
  assert.equal(near.similar, true); assert.equal(near.title, 'Vale Torre Azul Antiga'); assert.match(near.items[0].label, /^Vale da Torre Azul/);
  engine.auto([games[0]]); await engine.idle();
  assert.equal(db.retro.art[games[0].id]?.front, undefined, 'parecido é só para a pessoa: o robô não adivinha');
  await engine.pick(games[0].id, 'front', near.items[0].token);
  assert.equal(db.retro.art[games[0].id].front.source, 'manual');
  const initials = await engine.options(games[1].id, 'front');
  assert.equal(initials.similar, undefined); assert.match(initials.items[0].label, /^Saga Lunar/);
  const typo = await engine.options(games[2].id, 'front', 'rio fumdo');
  assert.equal(typo.similar, true); assert.match(typo.items[0].label, /^Rio Fundo/);
  assert.equal((await engine.options(games[2].id, 'front', 'xyzw')).items.length, 0);
});

test('fundos do PC: a mesma base, baixada uma vez e só a pedido', async t => {
  const { engine, calls, state } = await setup(t, [], []);
  assert.equal(await engine.pcBase(false), null); assert.equal(calls.length, 0);
  state.auto = false;
  assert.deepEqual(await engine.pcBase(true), [{ s: 77, t: 'Vale & Torre', n: ['vale and torre'], i: ['fundo-vale.jpg'], c: 'caixa-vale.jpg' }]);
  await engine.pcBase(true);
  assert.equal(calls.filter(u => u.endsWith('Metadata.zip')).length, 1);
});

test('base: cartuchos, nomes do arcade, tokens e escolha travada', async t => {
  const { db, engine, calls, games, state, dir } = await setup(t, ['Vale _ Torre (USA)'], [['snes', 'Torre do Vale.sfc'], ['arcade', 'navaz.zip']]);
  engine.start('all'); await engine.idle();
  const status = await engine.status();
  assert.ok(status.baseAt > 0); assert.equal(status.phase, 'idle'); assert.equal(status.message, undefined);
  assert.equal(db.retro.art[games[0].id].media.source, 'auto', 'nome alternativo encontra o cartucho');
  assert.equal(db.retro.art[games[0].id].logo, undefined, 'nome de arquivo com caminho é recusado');
  assert.equal(db.retro.art[games[1].id].front.source, 'auto', 'navaz.zip vira Nave Azul');
  assert.ok(!(await fs.readdir(path.join(dir, 'boxart'))).includes('base.zip'), 'o pacote é apagado depois do resumo');
  const { items } = await engine.options(games[0].id, 'media');
  assert.equal(items.length, 2);
  assert.match(items[1].label, /Japão/);
  assert.ok(!JSON.stringify(items).includes('http'));
  await assert.rejects(engine.pick(games[1].id, 'media', items[1].token), /lista mudou/);
  await assert.rejects(engine.options('r-x', 'media')); await assert.rejects(engine.options(games[0].id, 'full'));
  const preview = await engine.serve(new URL('gameimg://boxart/' + items[1].token));
  assert.equal(preview.headers.get('content-type'), 'image/png');
  assert.equal((await engine.serve(new URL('gameimg://boxart/inexistente'))).status, 404);
  await engine.pick(games[0].id, 'media', items[1].token);
  assert.equal(calls.filter(u => u.endsWith('vale-jp.png')).length, 1, 'prévia reaproveitada');
  assert.equal(db.retro.art[games[0].id].media.locked, true);
  engine.start('all'); await engine.idle();
  assert.equal(db.retro.art[games[0].id].media.source, 'manual');
  assert.equal((await engine.options(games[0].id, 'media', 'vale to')).items.length, 2, 'busca por parte do título');
  assert.throws(() => engine.start('x'));
  state.offline = true;
  assert.equal((await engine.serve(new URL('gameimg://boxart/' + items[0].token))).status, 404);
});

test('a base vem sozinha uma vez; LaunchBox fora do ar é explicado e as capas continuam', async t => {
  const { db, engine, calls, games, state } = await setup(t, ['Vale _ Torre (USA)'], [['snes', 'Vale & Torre.sfc']]);
  const bases = () => calls.filter(u => u.endsWith('Metadata.zip')).length;
  state.down = true;
  assert.match((await engine.options(games[0].id, 'back')).message, /ainda não foi baixada/);
  engine.auto(games); await engine.idle();
  assert.equal(db.retro.art[games[0].id].front.source, 'auto'); assert.equal(bases(), 1);
  engine.auto(games); await engine.idle(); assert.equal(bases(), 1, 'não insiste a cada leitura');
  engine.start('base'); await engine.idle(); assert.match((await engine.status()).message, /fora do ar/);
  engine.start('all'); await engine.idle(); assert.match((await engine.status()).message, /fora do ar/);
  state.down = false; engine.baseAfter = 0;
  engine.auto(games); await engine.idle();
  assert.ok((await engine.status()).baseAt); assert.equal(db.retro.art[games[0].id].media.source, 'auto');
});

test('GameTDB: código do disco, verso e lombada recortados', async t => {
  const { db, engine, calls, games, state, dir } = await setup(t, [], [['gc', 'Ilha.iso'], ['wii', 'Praia.rvz'], ['gc', 'Sem codigo.iso'], ['ps2', 'Outro.iso']]);
  await fs.writeFile(path.join(dir, 'Ilha.iso'), 'GALE01 resto'); await fs.writeFile(path.join(dir, 'Praia.rvz'), Buffer.concat([Buffer.alloc(0x58), Buffer.from('RSPP01xx')])); await fs.writeFile(path.join(dir, 'Sem codigo.iso'), Buffer.alloc(64));
  state.down = true;
  engine.auto(games); await engine.idle();
  assert.deepEqual(Object.keys(db.retro.art[games[0].id]).sort(), ['back', 'front', 'media', 'spine']);
  assert.deepEqual(state.crops.sort(), [[0, .474], [.474, .526]]);
  assert.ok(calls.includes('https://art.gametdb.com/wii/coverHQ/EN/RSPP01.png')); assert.equal(db.retro.art[games[1].id], undefined, 'inexistente não vira imagem');
  assert.equal(db.retro.art[games[2].id], undefined); assert.ok(!calls.some(u => u.includes('gametdb') && !/GALE01|RSPP01/.test(u)));
  const { items } = await engine.options(games[0].id, 'back');
  assert.deepEqual(items.map(i => i.source), ['GameTDB']); assert.deepEqual((await engine.options(games[1].id, 'back')).items, []);
  await engine.pick(games[0].id, 'back', items[0].token); assert.equal(db.retro.art[games[0].id].back.locked, true);
});

test('sem rede a busca termina com aviso e não estraga nada', async t => {
  const { db, engine, state } = await setup(t, [], [['snes', 'A.sfc']]);
  state.offline = true;
  engine.start('all'); await engine.idle();
  assert.match((await engine.status()).message, /base/);
  engine.start('base'); await engine.idle();
  assert.match((await engine.status()).message, /conexão/);
  assert.deepEqual(db.retro.art ?? {}, {});
});
