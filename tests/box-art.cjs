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
  const engine = new BoxArt(path.join(dir, 'boxart'), { catalog: db, art, waits: [30], playing: () => false, changed() {}, auto: () => state.auto, crop: (bytes, from, to) => { state.crops = [...state.crops ?? [], [from, to]]; return png; }, fetch: async url => {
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
/** A base já foi baixada antes. */
async function ready(dir) { await fs.mkdir(path.join(dir, 'boxart'), { recursive: true }); await fs.writeFile(path.join(dir, 'boxart/base.json'), JSON.stringify({ v: 1, at: Date.now() })); }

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

test('nome colado, número de lista, nome do console e o outro Game Boy: só com o título inteiro', async t => {
  const { engine, games, state } = await setup(t, ['Vale Kart Wii (USA)', 'Nova Torre Bros. Wii (USA)', 'Rio Fundo (USA)', 'Graus (USA)', "Vale's Rei (USA)", 'Nave (USA)', 'Nave - Volta (USA)'], [
    ['wii', 'ValeKartWii.ini.iso'], ['wii', 'Nova TORRE BROS.side.iso'], ['psp', '1378 - Rio Fundo (Europe).iso'], ['psp', '053 Rio Fundo.iso'], ['psp', '720 Graus.iso'], ['psp', 'Vale s Rei.iso'], ['ps2', 'Nova Torre Bros.iso'], ['wii', 'ValeKartOutro.iso']]);
  const got = []; for (const g of games) got.push((await engine.find(g, 'front'))[0]?.label);
  assert.deepEqual(got, ['Vale Kart Wii (USA)', 'Nova Torre Bros. Wii (USA)', 'Rio Fundo (USA)', 'Rio Fundo (USA)', undefined, "Vale's Rei (USA)", undefined, undefined]);
  // Um .gb guardado com os de Game Boy Color, e o contrário.
  const pair = await setup(t, [], [['gb', 'Lua Nova (USA).zip'], ['gb', 'Sol (USA).zip'], ['snes', 'Lua Nova (USA).sfc']]);
  const real = pair.engine.list.bind(pair.engine); pair.engine.list = async s => s === 'gbc' ? new Map([['lua nova', ['Lua Nova (USA)']], ['sol', ['Sol (Japan)']]]) : s === 'gb' ? new Map([['sol', ['Sol (USA)']]]) : real(s);
  const [lua, sol, snes] = await Promise.all(pair.games.map(g => pair.engine.find(g, 'front')));
  assert.match(lua[0].url, /Game_Boy_Color/); assert.deepEqual(sol.map(x => x.label), ['Sol (USA)'], 'a lista do próprio console vem antes'); assert.equal(snes.length, 0);
});

test('apelido da base não passa na frente do título de verdade', async t => {
  const { engine, games, dir } = await setup(t, [], [['gbc', 'Bloco DX.gbc'], ['gbc', 'Pedra DX.gbc']]);
  await fs.mkdir(path.join(dir, 'boxart'), { recursive: true });
  await fs.writeFile(path.join(dir, 'boxart/base.json'), JSON.stringify({ v: 1, at: Date.now() }));
  await fs.writeFile(path.join(dir, 'boxart/base-gbc.json'), JSON.stringify([{ t: 'Bloco', n: ['bloco', 'bloco dx'], i: [['front', 'North America', 'errada.png']] }, { t: 'Bloco DX', n: ['bloco dx'], i: [['front', 'Japan', 'certa.png']] }, { t: 'Pedra', n: ['pedra', 'pedra dx'], i: [['front', 'Japan', 'pedra.png']] }]));
  assert.match((await engine.find(games[0], 'front'))[0].url, /certa/); assert.match((await engine.find(games[1], 'front'))[0].url, /pedra/, 'só com apelido ainda vale');
});

test('GameTDB pelo código escrito no nome ou na pasta, quando o arquivo ainda está no Drive', async t => {
  const { engine, calls, games, state, dir } = await setup(t, ['Nada (USA)'], [['wii', 'Ilha [RABE01].wbfs'], ['wii', 'Praia [RABP01]/RABP01.wbfs'], ['wii', 'Monte [EUROPE].iso'], ['gc', 'Gruta [GABE01].gcz'], ['snes', 'Rio [RABE01].sfc']]);
  await ready(dir);
  assert.ok(await engine.cover(games[0])); assert.ok(calls.includes('https://art.gametdb.com/wii/coverHQ/US/RABE01.png'));
  assert.equal(await engine.cover(games[1]), null, 'nenhuma região tem a imagem: não existe, em vez de erro');
  assert.ok(calls.filter(u => u.includes('RABP01')).length > 1, 'tenta as outras regiões do mesmo código');
  assert.ok(await engine.cover(games[3])); assert.equal(await engine.cover(games[2]), null); assert.equal(await engine.cover(games[4]), null);
  assert.ok(!calls.some(u => u.includes('EUROPE')));
  state.offline = true; await assert.rejects(engine.cover({ ...games[0], path: games[0].path.replace('RABE01', 'RACE01') }), 'sem rede não vira "não existe"');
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

test('código do disco, versão, tradução, pontos e "1" do primeiro: vale quando sobra um título inteiro', async t => {
  const { engine, games } = await setup(t, ['Vale Azul (USA)', 'Rio Fundo - Volta (USA)', 'Nave V3 (USA)', 'Nave (USA)', 'Lua God (USA)', 'Bob e Lia (USA)'], [
    ['ps2', 'SLUS_200.62.Vale Azul.iso'], ['ps3', 'BLUS30109-[Vale Azul].iso'], ['ps1', 'Vale Azul - SCES-50000.cue'], ['ps3', 'Rio.Fundo.Volta.USA.PS3-GRUPO.iso'], ['gba', 'Vale Azul v3.2 PT-BR.gba'], ['gb', '126 Vale Azul 1.gb'], ['gb', 'Outra ~ Bob e Lia (USA).gb'],
    ['gb', 'Nave V3 (USA).gb'], ['n3ds', 'Lua God v1.1.3ds'], ['gb', 'Nave V4.gb'], ['n3ds', 'Nave God.3ds'], ['ps2', 'Vale Verde v1.0.iso'], ['gb', 'Vale Azul 2.gb']]);
  const got = []; for (const g of games) got.push((await engine.find(g, 'front'))[0]?.label.replace(' (USA)', ''));
  assert.deepEqual(got, ['Vale Azul', 'Vale Azul', 'Vale Azul', 'Rio Fundo - Volta', 'Vale Azul', 'Vale Azul', 'Bob e Lia', 'Nave V3', 'Lua God', undefined, undefined, undefined, undefined]);
});

test('sem internet a capa volta a ser procurada sozinha; imagem que não existe não é pedida de novo', async t => {
  const { db, engine, calls, games, state, dir } = await setup(t, ['Vale (USA)'], [['snes', 'Vale.sfc']]);
  await ready(dir);
  await engine.list('snes');
  state.offline = true; engine.auto(games); await engine.idle();
  assert.equal(db.retro.art?.[games[0].id]?.front, undefined);
  state.offline = false;
  for (let i = 0; i < 100 && !db.retro.art?.[games[0].id]?.front; i++) await new Promise(r => setTimeout(r, 20));
  assert.equal(db.retro.art[games[0].id].front.source, 'auto', 'sem reabrir nem ler as pastas de novo');
  await engine.idle(); engine.cancel(); const before = calls.length; await new Promise(r => setTimeout(r, 80)); assert.equal(calls.length, before, 'deu certo: para de tentar');
});

test('lista de capas fora do ar: um pedido só, e não um por jogo', async t => {
  const { engine, calls, games, state } = await setup(t, ['Vale (USA)'], [['snes', 'Vale.sfc'], ['snes', 'Rio.sfc'], ['snes', 'Lua.sfc']]);
  state.offline = true;
  for (const g of games) await assert.rejects(engine.cover(g));
  assert.equal(calls.filter(u => u.startsWith('https://api.github.com/')).length, 1); engine.cancel();
});

test('jogo do Drive sem a base: ainda não dá para dizer que a capa não existe, e a base é buscada', async t => {
  const { engine, games, state } = await setup(t, ['Nada (USA)'], [['snes', 'Torre do Vale.sfc'], ['arcade', 'navaz.zip']]);
  await assert.rejects(engine.cover(games[1])); await engine.idle();
  assert.ok(await engine.cover(games[1]), 'o fliperama só tem nome com a base');
  assert.equal(await engine.cover(games[0]), null, 'com a base, não existe mesmo');
  state.auto = false;
});

test('jogo novo não espera a base terminar de baixar', async t => {
  const { db, engine, games, state } = await setup(t, ['Vale (USA)', 'Rio (USA)'], [['snes', 'Vale.sfc'], ['snes', 'Rio.sfc']]);
  let open; const gate = new Promise(r => { open = r; }), build = engine.buildBase.bind(engine);
  engine.buildBase = async () => { engine.state = { ...engine.state, phase: 'base' }; await gate; return build(); };
  engine.auto([games[0]]);
  for (let i = 0; i < 100 && engine.state.phase !== 'base'; i++) await new Promise(r => setTimeout(r, 10));
  engine.auto([games[1]]);
  for (let i = 0; i < 100 && !db.retro.art?.[games[1].id]?.front; i++) await new Promise(r => setTimeout(r, 10));
  assert.equal(db.retro.art[games[1].id].front.source, 'auto'); assert.equal(engine.state.phase, 'base');
  open(); await engine.idle(); assert.ok((await engine.status()).baseAt);
});

test('um site de capas fora do ar não deixa os outros consoles sem capa', async t => {
  const { db, engine, games, dir } = await setup(t, ['Vale (USA)'], [...Array.from({ length: 8 }, (_, i) => ['gc', `Jogo${i} [GABE0${i + 1}].rvz`]), ['snes', 'Vale.sfc']]);
  await ready(dir); const real = engine.io.fetch; let hits = 0;
  engine.io.fetch = async url => String(url).includes('gametdb') ? (hits++, new Response('x', { status: 503 })) : real(url);
  engine.auto(games); await engine.idle(); engine.cancel();
  assert.equal(db.retro.art[games[8].id].front.source, 'auto'); assert.ok(hits <= 5, 'não insiste jogo por jogo');
});
