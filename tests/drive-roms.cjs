// ROMs no Google Drive da pessoa: login só de leitura, reconhecer consoles e conjuntos, fila, retomada, conferência e
// desinstalar. O Drive é um servidor de mentira e o disco, uma pasta temporária.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { load, world } = require('./cloud-kit.cjs'), { drive, KEY } = require('./drive-kit.cjs');
const { setup, S, md5, big, until, DriveRoms, CatalogStore, scanSystem, readTitle } = require('./drive-launcher.cjs');

test('console pela pasta e pela extensão: só decide com certeza', () => {
  const of = (folders, ext) => { const r = S.guessConsole([].concat(folders).map(name => ({ name })), ext); return r.reason ?? r.system; };
  for (const [name, ext, want] of [['PS2', '.iso', 'ps2'], ['Playstation 2', '.iso', 'ps2'], ['Sony - PlayStation 2 (Redump)', '.chd', 'ps2'], ['Roms de PS2', '.iso', 'ps2'], ['GameCube', '.iso', 'gc'], ['GC', '.iso', 'gc'], ['Nintendo GameCube', '.rvz', 'gc'],
    ['Mega Drive', '.zip', 'md'], ['Mega Drive - Genesis', '.bin', 'md'], ['Genesis', '.7z', 'md'], ['Super Nintendo', '.zip', 'snes'], ['Jogos do Nintendinho', '.zip', 'nes'], ['Nintendo - Game Boy Advance', '.zip', 'gba'], ['PSX', '.cue', 'ps1'],
    ['Wii', '.iso', 'wii'], ['01 PSP', '.iso', 'psp'], ['Xbox 360', '.iso', 'x360'], ['MAME', '.zip', 'arcade']]) assert.equal(of(name, ext), want, name + ext);
  // Extensão de um console só vale sozinha, mesmo numa pasta com outro nome.
  for (const [ext, want] of [['.gba', 'gba'], ['.gbc', 'gbc'], ['.wbfs', 'wii'], ['.xci', 'switch'], ['.nds', 'nds']]) assert.equal(of('Meus jogos', ext), want);
  assert.equal(of('GB', '.gbc'), 'gbc');
  for (const [folders, ext] of [['Roms', '.iso'], [[], '.zip'], ['PlayStation', '.iso'], ['Xbox', '.iso'], ['Nintendo', '.zip'], ['Wii Sports', '.iso'], ['GB e GBC', '.zip'], ['GameCube e Wii', '.iso'], ['Dreamcast Collection', '.iso'], ['Roms', '.bin']]) assert.equal(of(folders, ext), null, folders + ext);
  // Título de jogo com nome de console não engana: vale a pasta de cima.
  assert.equal(of(['Wii Sports', 'PS2'], '.iso'), 'ps2');
  assert.equal(of(['Zelda', 'GameCube', 'Nintendo'], '.iso'), 'gc');
  assert.equal(of(['GBA'], '.iso'), 'unsupported'); assert.equal(of(['Game Gear', 'Sega'], '.zip'), 'skip'); assert.equal(of(['Roms'], '.md'), 'skip'); assert.equal(of(['Sega CD', 'Mega Drive'], '.cue'), 'skip');
  assert.deepEqual(S.guessConsole([{ name: 'PlayStation' }], '.iso').options.slice(0, 3), ['ps1', 'ps2', 'ps3']);
  assert.equal(S.guessConsole([{ name: 'X', picked: 'ps2' }], '.iso').system, 'ps2'); assert.equal(S.guessConsole([{ name: 'X', picked: 'ps2' }], '.iso', 'gc').system, 'gc');
  for (const [name, ext] of [['scph1001.bin', '.bin'], ['gba_bios.bin', '.bin'], ['Jogo (Update).nsp', '.nsp'], ['Jogo [0100ABCD00001800][v65536].nsp', '.nsp'], ['Jogo [0100ABCD00001001].nsp', '.nsp'], ['Jogo DLC.nsp', '.nsp'], ['neogeo.zip', '.zip'], ['Jogo [v65536].nsp', '.nsp'], ['Jogo [DLC 2].nsp', '.nsp'], ['Mario + Rabbids Kingdom Battle [DLC].nsp', '.nsp'], ['Mario + Rabbids Kingdom Battle [v65536].nsp', '.nsp'], ['Secret Base [DLC].nsp', '.nsp'], ['PS2 Bios 30004R V6 Pal.bin', '.bin'], ['SCPH-70012_BIOS_V12_USA_200.BIN', '.BIN'], ['README.md', '.md']]) assert.ok(S.notGame(name, ext), name);
  for (const name of ['Jogo [All DLC].nsp', 'Patch Quest.nsp', 'Jogo [English Patch].nsp', 'Jogo [1.0.2].nsp', 'Jogo v1.0.2.nsp', 'Jogo Season Pass.nsp', 'Mario + Rabbids Kingdom Battle [All DLC].nsp']) assert.equal(S.notGame(name, '.nsp'), 'maybe', name);
  // Palavra comum demais: só vale como nome inteiro da pasta.
  for (const name of ['Jogos dos Consoles', 'Jogos de PC', 'Meu Windows', 'Android e outros']) assert.equal(of(name, '.zip'), null, name);
  assert.equal(of('PC', '.zip'), 'skip'); assert.equal(of('MS-DOS', '.zip'), 'skip');
  for (const [name, ext] of [['Jogo [0100ABCD00001000].nsp', '.nsp'], ['Jogo (Base + Update + DLC).nsp', '.nsp'], ['Jogo (incl. Update).nsp', '.nsp'], ['Jogo + Update + DLC.nsp', '.nsp'], ['Jogo [Base, Update v1.0.2].nsp', '.nsp'], ['Mario + Rabbids Kingdom Battle.nsp', '.nsp'], ['Jogo [1.0.0].nsp', '.nsp'], ['Jogo 1.5 Remix.nsp', '.nsp'], ['Jogo [v0].nsp', '.nsp'], ['Jogo v1.0.2.iso', '.iso'], ['Zelda [English Patch].gba', '.gba'], ['Jogo (Update).zip', '.zip'], ['NeoGeo Battle Coliseum.iso', '.iso'], ['Firmware Hero.nsp', '.nsp'], ['PGM Racing.zip', '.zip'], ['License to Drive.zip', '.zip'], ['Jogo [0100ABCD00001000][v0].nsp', '.nsp'], ['Sonic (USA).md', '.md'], ['Biosfera.iso', '.iso']]) assert.ok(!S.notGame(name, ext), name);
});

test('nomes do Drive viram nomes seguros do Windows', () => {
  for (const [from, to] of [['..\\..\\Windows\\x.iso', '_.._Windows_x.iso'], ['../../x.iso', '_.._x.iso'], ['C:\\x.iso', 'C__x.iso'], ['CON.iso', '_CON.iso'], ['aux', '_aux'], ['com1.zip', '_com1.zip'], ['a:b.iso', 'a_b.iso'], ['a?*|<>".iso', 'a______.iso'],
    ['jogo.iso. . ', 'jogo.iso'], ['..', ''], ['jogo\u202eosi.exe', 'jogoosi.exe'], ['a\u0000b\n.iso', 'ab.iso'], ['Pokémon ♥ 日本.gba', 'Pokémon ♥ 日本.gba']]) assert.equal(S.safeName(from), to, JSON.stringify(from));
  const long = S.safeName('x'.repeat(400) + '.iso'); assert.equal(long.length, 150); assert.ok(long.endsWith('.iso'));
  const cut = S.safeName('x'.repeat(145) + '🎮🎮🎮.iso'); assert.ok(cut.isWellFormed(), 'o emoji não é cortado ao meio'); assert.ok(cut.endsWith('.iso'));
  for (const name of ['a.exe', 'a.LNK', 'b.js', 'c.bat']) assert.ok(S.PROGRAM.test(name));
  assert.deepEqual(['snes', 'ps2', 'x360', 'md', 'pce', 'arcade'].map(S.familyOf), ['Nintendo', 'PlayStation', 'Xbox', 'Outros', 'Outros', 'Outros']);
});

test('conta: permissão só de leitura, chave própria, segredos cifrados e desligar apaga a lista', async t => {
  const c = await setup(t, { enter: false }), { w, g } = c;
  assert.equal((await c.view()).account.state, 'no-key');
  await assert.rejects(c.roms.browse(null), /Entre na sua conta/);
  w.put('ruim.json', '{"installed":{"client_id":"x"}}'); await assert.rejects(c.roms.useKey(w.at('ruim.json')), /não é a chave/);
  w.put('chave.json', JSON.stringify(KEY));
  assert.equal((await c.roms.useKey(w.at('chave.json'))).state, 'signed-out');
  // A pessoa desmarcou a permissão na tela do Google.
  g.state.scope = 'openid'; await assert.rejects(c.roms.enter(), /Faltou marcar/); g.state.scope = undefined;
  assert.deepEqual(await c.roms.enter(), { state: 'connected', name: 'teste@exemplo', ownKey: true });
  assert.ok(g.log.filter(l => l.scope).every(l => l.scope === 'https://www.googleapis.com/auth/drive.readonly'));
  g.file(g.folder('GBA'), 'Azul.gba', 'azul'); await c.choose('GBA');
  const disk = fs.readFileSync(w.at('roms-drive/conta.json'), 'utf8'); assert.ok(!/segredo|token-longo/.test(disk));
  assert.ok(!/segredo-das-roms|token-longo|item\d/.test(JSON.stringify(await c.view())), 'nem segredos nem ids do Drive na tela');
  assert.equal((await c.view()).roms.length, 1);
  assert.equal((await c.roms.leave()).state, 'signed-out');
  const v = await c.view(); assert.deepEqual([v.roms.length, v.folders.length, w.has('roms-drive/lista.json')], [0, 0, false]);
  c.noWrites();
});

const OWN = { installed: { client_id: '999999999999-minha.apps.googleusercontent.com', client_secret: 'segredo-da-pessoa' } };
test('login com a chave que vem no launcher: nenhum arquivo, só leitura e a conta dos saves já sugerida', async t => {
  const c = await setup(t, { enter: false, embeddedKey: JSON.stringify(KEY), suggest: async () => 'saves@exemplo' }), { g, w } = c, asked = () => g.log.filter(l => l.path === '/login');
  assert.deepEqual((await c.view()).account, { state: 'signed-out', ownKey: false });
  assert.deepEqual(await c.roms.enter(), { state: 'connected', name: 'teste@exemplo', ownKey: false });
  assert.deepEqual([asked()[0].client, asked()[0].scope, asked()[0].hint], [KEY.installed.client_id, 'https://www.googleapis.com/auth/drive.readonly', 'saves@exemplo']);
  // A chave do launcher não é copiada para o cofre da pessoa, nem aparece na tela.
  assert.ok(!Buffer.from(fs.readFileSync(w.at('roms-drive/conta.json'), 'utf8'), 'base64').toString().includes('segredo')); assert.ok(!/segredo|apps\.googleusercontent/.test(JSON.stringify(await c.view())));
  // Venceu: sugere a conta que já estava ligada aqui, e não a dos saves.
  g.file(g.folder('GBA'), 'Azul.gba', 'azul'); await c.choose('GBA');
  g.state.refresh = false; g.state.valid = -1; await c.roms.refresh(); assert.equal((await c.view()).account.state, 'expired'); g.state.refresh = true;
  await c.roms.enter(); assert.equal(asked()[1].hint, 'teste@exemplo');
  // Sem conta nos saves, ou com um nome no lugar do e-mail, não sugere nada.
  await c.roms.leave();
  for (const suggest of [async () => undefined, async () => 'Conta Google', async () => { throw new Error('x'); }]) { c.roms.o.suggest = suggest; await c.roms.enter(); assert.equal(asked().at(-1).hint, null); await c.roms.leave(); }
  c.noWrites();
});

test('chave da pessoa: quem já usava continua igual, e desligar volta para a do launcher', async t => {
  const c = await setup(t, { enter: false }), { g, w } = c; w.put('minha.json', JSON.stringify(OWN)); w.put('chave.json', JSON.stringify(KEY));
  await c.roms.useKey(w.at('minha.json')); await c.roms.enter(); g.file(g.folder('GBA'), 'Azul.gba', 'azul'); await c.choose('GBA'); await c.roms.stop();
  // O launcher atualizou e agora traz a chave dele: o login e a lista de antes continuam valendo.
  c.open(); c.roms.o.embeddedKey = JSON.stringify(KEY); assert.deepEqual((await c.view()).account, { state: 'connected', name: 'teste@exemplo', ownKey: true });
  await c.roms.refresh(); let v = await c.view(); assert.equal(v.roms.length, 1); assert.equal(v.scan.message, undefined);
  assert.deepEqual(await c.roms.leave(), { state: 'signed-out', ownKey: false }); await c.roms.enter(); assert.equal(g.log.filter(l => l.path === '/login').at(-1).client, KEY.installed.client_id);
  // Trocar de chave pede login de novo; escolher o arquivo igual ao do launcher não derruba nada.
  assert.equal((await c.roms.useKey(w.at('chave.json'))).state, 'connected');
  assert.deepEqual(await c.roms.useKey(w.at('minha.json')), { state: 'signed-out', ownKey: true });
  c.noWrites();
});

test('recusas no login: cada uma com o seu motivo na tela, e dá para tentar de novo', async t => {
  const c = await setup(t, { enter: false, embeddedKey: JSON.stringify(KEY) }), { g } = c, problem = async () => (await c.view()).account.problem;
  g.state.deny = true; await assert.rejects(c.roms.enter(), /não autorizou/); assert.match(await problem(), /não autorizou/); g.state.deny = false;
  g.state.scope = 'openid'; await assert.rejects(c.roms.enter(), /marque a caixinha/); assert.match(await problem(), /marque a caixinha/); g.state.scope = undefined;
  g.state.badKey = true; await assert.rejects(c.roms.enter(), /recusou a chave deste launcher/); assert.doesNotMatch(await problem(), /arquivo/); g.state.badKey = false;
  // O Google aceitou o login, mas sem a permissão: não fica "ligado" sem funcionar.
  g.state.fail.push([403, 'insufficientPermissions']); await assert.rejects(c.roms.enter(), /permissão/); let a = (await c.view()).account; assert.notEqual(a.state, 'connected'); assert.match(a.problem, /permissão/);
  g.state.fail.push([403, 'domainPolicy']); await assert.rejects(c.roms.enter(), /conta pessoal/); assert.match((await c.view()).scan.message, /conta pessoal/);
  assert.equal((await c.roms.enter()).state, 'connected'); a = await c.view(); assert.deepEqual([a.account.problem, a.scan.message], [undefined, undefined]);
  // A permissão foi tirada depois, na página da conta do Google.
  g.state.fail.push([403, 'insufficientPermissions']); await assert.rejects(c.roms.browse((await c.roms.browse(null)).folders[0].token), /permissão/); assert.notEqual((await c.view()).account.state, 'connected');
  // Cancelar não é problema.
  c.roms.o.openUrl = async () => {}; const waiting = c.roms.enter(); await until(async () => (await c.view()).account.state === 'signing-in'); c.roms.cancelEnter(); await assert.rejects(waiting, /cancelado/); assert.equal(await problem(), undefined);
  c.noWrites();
});

test('subpastas: todos os níveis, com o console de qualquer pasta de cima', async t => {
  const c = await setup(t), { g } = c, top = g.folder('Roms'); let at = g.folder('PS2', top);
  for (let i = 1; i <= 40; i++) { at = g.folder('Nível ' + i, at); if (i % 10 === 0) g.file(at, `Jogo ${i}.iso`, 'j' + i); }
  // Círculo por atalho, pasta de outra pessoa e muitos atalhos de arquivo numa pasta só.
  g.link(at, 'Volta', top); const friend = g.folder('SNES', 'escondida', { shared: true }); g.file(g.folder('Aventura', friend), 'Verde.sfc', 'verde'); g.link(top, 'Do amigo', friend);
  const loose = g.folder('Soltos', 'escondida'), fav = g.folder('GBA', top); for (let i = 0; i < 620; i++) g.link(fav, `Atalho ${i}`, g.file(loose, `Mini ${i}.gba`, 'm' + i));
  g.file(g.folder('roms', g.folder('Emuladores', top)), 'Dentro.gbc', 'd');
  g.state.page = 100; await c.choose('Roms'); const v = await c.view(), of = title => v.roms.find(r => r.title === title)?.system;
  for (const i of [10, 20, 30, 40]) assert.equal(of('Jogo ' + i), 'ps2', 'nível ' + i);
  assert.equal(of('Verde'), 'snes'); assert.equal(of('Dentro'), 'gbc'); assert.equal(v.roms.filter(r => /^Mini/.test(r.title)).length, 620, 'nenhum atalho some calado');
  assert.equal(v.scan.truncated, false); assert.equal(v.roms.length, 626); c.noWrites();
});

test('subpastas: mais de 5 mil pastas entram, e parar no limite sempre avisa', async t => {
  const c = await setup(t), { g } = c, top = g.folder('GBA'); let last; for (let i = 0; i < 6000; i++) last = g.folder('P' + i, top); g.file(last, 'Fim.gba', 'fim');
  await c.choose('GBA'); let v = await c.view(); assert.deepEqual([v.roms.length, v.scan.truncated], [1, false]);
  // Uma pasta que não acaba nunca: a leitura para, e a tela fica sabendo.
  const inside = c.roms.reader.inside.bind(c.roms.reader); g.state.page = 1000;
  const cut = await inside([top], 2000); assert.equal(cut.get(top).more, true); assert.equal((await inside([top], 100_000)).get(top).more, undefined);
  c.roms.reader.inside = (parents, _limit, signal) => inside(parents, 2000, signal); await c.roms.refresh(); v = await c.view(); assert.equal(v.scan.truncated, true);
});

test('pastas: paginação, compartilhados, atalhos e pasta que sumiu', async t => {
  const c = await setup(t), { g } = c;
  for (let i = 0; i < 7; i++) g.folder('Pasta ' + i);
  g.folder('Do amigo', 'outro', { shared: true }); const real = g.folder('SNES', 'escondida'); g.link('root', 'Atalho', real); g.file(real, 'Verde.sfc', 'verde');
  g.state.page = 3;
  const start = await c.roms.browse(null); assert.deepEqual(start.folders.map(f => f.name), ['Meu Drive', 'Compartilhados comigo']); assert.equal(start.choose, null);
  let page = await c.roms.browse(start.folders[0].token); const names = page.folders.map(f => f.name);
  while (page.more) { page = await c.roms.browse(page.more); names.push(...page.folders.map(f => f.name)); }
  assert.equal(names.length, 8); const link = page.folders.find(f => f.name === 'Atalho');
  assert.deepEqual((await c.roms.browse(start.folders[1].token)).folders.map(f => f.name), ['Do amigo']);
  const inside = await c.roms.browse(link.token); assert.ok(inside.choose); assert.equal((await c.roms.browse(inside.up)).title, 'Meu Drive');
  await assert.rejects(c.roms.choose(start.folders[0].token), /de dentro do Drive/); await assert.rejects(c.roms.choose('inventado'), /de dentro/); await assert.rejects(c.roms.browse('inventado'), /lista mudou/);
  await c.roms.choose(link.token); await c.roms.refresh();
  assert.equal((await c.rom('Verde')).system, 'snes'); await assert.rejects(c.roms.choose(link.token), /já está/);
  // Varredura grande, em páginas e com o Drive sem dizer a pasta de cada item.
  const many = g.folder('N64'); for (let i = 0; i < 40; i++) g.file(g.folder('Sub ' + i, many), `Jogo ${i}.z64`, 'n' + i);
  g.link(many, 'Volta', many); await c.choose('N64').catch(() => {});
  const all = await c.roms.browse((await c.roms.browse(null)).folders[0].token); let p = all, hit; while (!(hit = p.folders.find(f => f.name === 'N64')) && p.more) p = await c.roms.browse(p.more);
  if (!(await c.view()).folders.some(f => f.name === 'N64')) await c.roms.choose(hit.token);
  await c.roms.refresh(); assert.equal((await c.view()).roms.length, 41);
  g.state.orphan = true; await c.roms.refresh(); assert.equal((await c.view()).roms.length, 41); g.state.orphan = false;
  // Sumiu do Drive: o que se sabia continua, com aviso.
  g.items.delete(many); await c.roms.refresh();
  const v = await c.view(); assert.equal(v.roms.length, 41); assert.deepEqual(v.folders.map(f => f.missing), [false, true]);
  await c.roms.forget(v.folders[1].id); await c.roms.refresh(); assert.equal((await c.view()).roms.length, 1);
  c.noWrites();
});

test('lista: ambíguos, conjuntos, incompletos, repetidos e o que não é jogo', async t => {
  const c = await setup(t), { g } = c, top = g.folder('Roms'), ps1 = g.folder('PS1', top), dc = g.folder('Dreamcast', top), solto = g.folder('Variados', top), gba = g.folder('GBA', top);
  g.file(ps1, 'Corrida (USA).cue', 'FILE "Corrida (USA) (Track 1).bin" BINARY\nFILE "Corrida (USA) (Track 2).bin" BINARY'); g.file(ps1, 'Corrida (USA) (Track 1).bin', 'c1'); g.file(ps1, 'Corrida (USA) (Track 2).bin', 'c2');
  g.file(ps1, 'Torto.cue', 'FILE "Torto.bin" BINARY'); g.file(ps1, 'Fora.cue', 'FILE "..\\..\\segredo.bin" BINARY'); g.file(ps1, 'Orfa (Track 2).bin', 'o2');
  for (const d of [1, 2]) { g.file(ps1, `Saga (Europe) (Disc ${d}).cue`, `FILE "Saga (Europe) (Disc ${d}).bin" BINARY`); g.file(ps1, `Saga (Europe) (Disc ${d}).bin`, 's' + d); }
  g.file(ps1, 'Metade (Disc 2).chd', 'm2'); g.file(ps1, 'Dupla (Disc 1).chd', 'd1'); g.file(ps1, 'Dupla (Disc 2).chd', 'd2');
  g.file(ps1, 'Lista.m3u', 'L (Disc 1).chd\nL (Disc 2).chd'); g.file(ps1, 'L (Disc 1).chd', 'l1'); g.file(ps1, 'L (Disc 2).chd', 'l2');
  g.file(dc, 'Onda.gdi', '2\n1 0 4 2352 track01.bin 0\n2 600 0 2352 track02.raw 0'); g.file(dc, 'track01.bin', 't1'); g.file(dc, 'track02.raw', 't2');
  g.file(solto, 'Misterio.iso', 'iso'); g.file(solto, 'Outro.iso', 'iso2'); g.file(solto, 'scph1001.bin', 'bios'); g.file(solto, 'foto.png', 'x'); g.file(solto, 'leia.txt', 'x'); g.file(solto, 'jogo.sav', 'x'); g.file(solto, 'virus.exe', 'x'); g.file(solto, 'Nota', 'x', { md5Checksum: undefined, size: undefined, mimeType: 'application/vnd.google-apps.document' });
  g.file(g.folder('BIOS', top), 'qualquer.zip', 'x'); g.file(gba, 'Azul (USA).gba', 'azul'); g.file(gba, 'Azul (Japan).gba', 'azul-jp'); g.file(gba, 'Rosa.gba', 'rosa'); g.file(gba, 'Nome Diferente.gba', 'mesmo-conteudo'); g.file(gba, 'Preso.gba', 'p', { capabilities: { canDownload: false } }); g.file(g.folder('Copia', gba), 'Rosa.gba', 'rosa');
  g.file(g.folder('Pasta PS3', top), 'PS3_DISC.SFB', 'x');
  // A biblioteca já tem dois jogos.
  c.w.put('meus/Azul (USA).gba', 'azul'); c.w.put('meus/Zero.gba', 'mesmo-conteudo');
  await c.catalog.saveRetroSystem('gba', { dirs: [c.w.at('meus')], recursive: true, emulator: null, alt: null }); await c.scan('gba');
  const zero = c.catalog.retro.games.find(x => x.title === 'Zero'); c.digests[zero.id] = { md5: md5('mesmo-conteudo'), size: 14, crc: '', sha1: '' };
  await c.choose('Roms');
  const v = await c.view(), by = Object.fromEntries(v.roms.map(r => [r.title + (r.tags[0] ? '/' + r.tags[0] : ''), r])), of = k => [by[k]?.system, by[k]?.status, by[k]?.files];
  assert.deepEqual(of('Corrida/USA'), ['ps1', 'new', 3]); assert.deepEqual(of('Saga/Europe'), ['ps1', 'new', 4]); assert.deepEqual(of('Dupla'), ['ps1', 'new', 2]); assert.deepEqual(of('Lista'), ['ps1', 'new', 3]); assert.deepEqual(of('Onda'), ['dc', 'new', 3]);
  for (const k of ['Torto', 'Fora', 'Orfa', 'Metade']) assert.equal(by[k].status, 'incomplete', k);
  assert.deepEqual(of('Misterio'), [null, 'question', 1]); assert.ok(by.Misterio.options.includes('ps2'));
  assert.equal(by['Azul/USA'].status, 'have'); assert.equal(by['Nome Diferente'].status, 'have', 'mesmo conteúdo com outro nome'); assert.deepEqual([by['Azul/Japan'].status, by['Azul/Japan'].match.title], ['new', 'Azul'], 'outra versão aparece com aviso');
  assert.equal(by.Preso.status, 'blocked'); assert.equal(by['Pasta PS3'].status, 'incomplete', 'pasta de PS3 sem o EBOOT.BIN'); assert.equal(v.roms.filter(r => r.title === 'Rosa').length, 1);
  assert.ok(!v.roms.some(r => /scph|qualquer|virus|jogo|foto|leia|Nota/i.test(r.title))); assert.ok(v.scan.skipped >= 3);
  assert.equal(c.catalog.retro.games.length, 2, 'nada entra na biblioteca antes de instalado');
  // A resposta vale para a pasta, é lembrada e pode ser corrigida em um jogo.
  await assert.rejects(c.roms.begin(by.Misterio.id, 'x'), /console/); assert.throws(() => c.roms.console('game', by.Misterio.id, 'gba'), /não abre/);
  c.roms.console('folder', by.Misterio.folders[0].id, 'ps2'); c.roms.console('game', by.Outro.id, 'gc');
  await c.roms.stop(); c.open(); assert.deepEqual([(await c.rom('Misterio')).system, (await c.rom('Outro')).system], ['ps2', 'gc']);
  // Buscar de novo não baixa outra vez as listas de faixas.
  const before = c.g.state.media; await c.roms.refresh(); assert.equal(c.g.state.media, before);
  c.noWrites();
});

test('instalar: confere, põe na pasta certa, registra o console e entra na biblioteca', async t => {
  const c = await setup(t), { g, w } = c, body = big(300_000), ps1 = g.folder('PS1'), md = g.folder('Mega Drive');
  g.file(md, 'Porco Azul (Brazil).md', body); g.file(ps1, 'Kart.cue', 'FILE "track01.bin" BINARY'); g.file(ps1, 'track01.bin', body);
  await c.choose('PS1', 'Mega Drive');
  await assert.rejects(c.roms.begin((await c.rom('Kart')).id, 'token'), /lista de discos/);
  await c.start('Kart'); await c.start('Porco Azul'); await assert.rejects(c.start('Porco Azul'), /já está na fila|Você já tem/);
  const done = await c.phase('Porco Azul', 'done'); await c.phase('Kart', 'done');
  assert.deepEqual(fs.readFileSync(c.dest('Outros', 'Mega Drive', 'Porco Azul (Brazil).md')), body); assert.ok(fs.existsSync(c.dest('PlayStation', 'PlayStation', 'Kart', 'track01.bin')));
  assert.deepEqual(c.catalog.retroSystem('md').dirs, [c.dest('Outros', 'Mega Drive')]);
  assert.equal(c.catalog.retro.games.find(x => x.id === done.game).title, 'Porco Azul'); assert.equal((await c.rom('Kart')).status, 'installed');
  assert.ok(!w.has('disco/GameModeLauncher/baixando'), 'nenhum resto'); assert.equal(done.received, done.total);
  // O console já cadastrado não ganha a pasta outra vez.
  g.file(md, 'Dois.md', 'dois'); await c.roms.refresh(); await c.start('Dois'); await c.phase('Dois', 'done'); assert.equal(c.catalog.retroSystem('md').dirs.length, 1);
  // Conjunto precisa de "Ler subpastas".
  await c.catalog.saveRetroSystem('ps1', { ...c.catalog.retroSystem('ps1'), recursive: false }); g.file(ps1, 'Moto.cue', 'FILE "moto.bin" BINARY'); g.file(ps1, 'moto.bin', 'm'); await c.roms.refresh();
  await assert.rejects(c.start('Moto'), /subpastas/);
  c.noWrites();
});

test('Wii U em pasta: baixa a pasta inteira; atualização, programa e nome estranho ficam de fora', async t => {
  const c = await setup(t), { g, w } = c, top = g.folder('Wii U');
  const game = (name, id) => { const f = g.folder(name, top), code = g.folder('code', f), content = g.folder('content', f), meta = g.folder('meta', f); g.file(code, 'app.xml', `<app><title_id type="hexBinary">${id}</title_id></app>`); g.file(code, 'main.rpx', 'p'); g.file(meta, 'meta.xml', '<menu></menu>'); g.file(content, 'vazio.bin', ''); const sub = g.folder('save', content); for (let i = 0; i < 12; i++) g.file(sub, `d${i}.bin`, 'dado' + i); return content; };
  game('Kirby [AXYE01]', '00050000101ABC00'); game('Kirby Update', '0005000E101ABC00'); g.file(game('Com Programa', '0005000010100000'), 'x.exe', 'x'); g.file(game('Com Nome', '0005000010200000'), 'a:b', 'x');
  await c.choose('Wii U');
  assert.deepEqual((await c.view()).roms.map(r => [r.title, r.system, r.status, r.files]).sort(), [['Com Nome', 'wiiu', 'blocked', 17], ['Com Programa', 'wiiu', 'blocked', 17], ['Kirby', 'wiiu', 'new', 16]]);
  await c.start('Kirby'); await c.phase('Kirby', 'done');
  const dir = c.dest('Nintendo', 'Wii U', 'Kirby'); assert.equal((await readTitle(dir)).id, '00050000101abc00'); assert.equal(fs.readFileSync(path.join(dir, 'content/save/d7.bin'), 'utf8'), 'dado7'); assert.equal(fs.statSync(path.join(dir, 'content/vazio.bin')).size, 0);
  // Sem nada estranho dentro, a pasta vai inteira para a Lixeira, num item só.
  const r = await c.roms.review((await c.rom('Kirby')).id); assert.equal(r.files, 16); await c.roms.uninstall(r.token); assert.deepEqual(c.trash, [path.join('GameModeLauncher', 'roms', 'Nintendo', 'Wii U', 'Kirby')]);
  c.noWrites();
});

test('queda no meio, login trocado, 429, 5xx: continua de onde parou', async t => {
  const c = await setup(t), { g } = c, body = big(3_000_000), f = g.folder('GBA'); g.file(f, 'Longo.gba', body); await c.choose('GBA');
  g.state.cut = [1_500_000]; g.state.failMedia = [[429, 'rateLimitExceeded'], [403, 'userRateLimitExceeded'], [503, 'backendError']]; g.state.ranges = [];
  await c.start('Longo'); await until(() => g.state.ranges.length === 1, 'primeiro pedido'); g.state.valid = -1; // o token deixa de valer
  await c.phase('Longo', 'done');
  assert.ok(g.state.ranges.some(r => Number(/^bytes=(\d+)-$/.exec(r)?.[1]) > 1_000_000), g.state.ranges.join()); assert.deepEqual(fs.readFileSync(c.dest('Nintendo', 'Game Boy Advance', 'Longo.gba')), body);
  // Servidor que ignora o Range: recomeça do zero, sem emendar no lugar errado.
  const other = big(2_500_000, 9); g.file(f, 'Teimoso.gba', other); await c.roms.refresh(); g.state.cut = [1_200_000]; g.state.noRange = true;
  await c.start('Teimoso'); await c.phase('Teimoso', 'done'); assert.deepEqual(fs.readFileSync(c.dest('Nintendo', 'Game Boy Advance', 'Teimoso.gba')), other);
  c.noWrites();
});

test('fechar o launcher no meio e abrir de novo: retoma, desconfiando do último trecho', async t => {
  const c = await setup(t), { g, w } = c, body = big(3_000_000); g.file(g.folder('GBA'), 'Longo.gba', body); await c.choose('GBA');
  g.state.slow = 25; await c.start('Longo'); const id = (await c.job('Longo')).id, part = w.at('disco/GameModeLauncher/baixando', id, 'Longo.gba.parte');
  await until(() => fs.existsSync(part) && fs.statSync(part).size > 1_100_000, 'parte no disco');
  assert.ok(!fs.existsSync(c.dest('Nintendo')), 'nada na pasta do console antes de conferir');
  const now = await c.job('Longo'); assert.ok(now.received > 0 && now.total === body.length);
  await c.roms.stop();
  // Como numa queda de energia: o fim da parte veio estragado.
  const size = fs.statSync(part).size, fd = fs.openSync(part, 'r+'); fs.writeSync(fd, Buffer.alloc(1000), 0, 1000, size - 1000); fs.closeSync(fd);
  g.state.slow = 0; g.state.ranges = []; c.open(); assert.equal((await c.job('Longo')).phase, 'queued'); await c.roms.start(); await c.phase('Longo', 'done');
  assert.deepEqual(g.state.ranges, [`bytes=${size - 65536}-`]); assert.deepEqual(fs.readFileSync(c.dest('Nintendo', 'Game Boy Advance', 'Longo.gba')), body);
  // Caiu no meio da troca de pasta: termina sem baixar de novo.
  const fila = w.at('roms-drive/fila.json'), dest = c.dest('Nintendo', 'Game Boy Advance', 'Longo.gba'); await c.roms.stop();
  fs.mkdirSync(path.dirname(part), { recursive: true }); fs.renameSync(dest, part.slice(0, -6));
  fs.rmSync(fila + '.copia', { force: true }); fs.writeFileSync(fila, JSON.stringify({ jobs: [{ id, rom: (await c.rom('Longo')).id, title: 'Longo', system: 'gba', root: w.at('disco'), disk: 'T:', folder: null, files: [{ id: 'item2', rel: 'Longo.gba', size: body.length, md5: md5(body) }], phase: 'finishing', placing: true, received: 0 },
    { id: '../../fora', rom: 'x', title: 'x', system: 'gba', root: w.at('disco'), disk: '', folder: null, files: [{ id: 'a', rel: '..\\x', size: 1, md5: 'x' }] }] }));
  g.state.media = 0; c.open(); await c.roms.start(); await c.phase('Longo', 'done'); assert.equal(g.state.media, 0); assert.ok(fs.existsSync(dest));
  c.noWrites();
});

test('arquivo mudou no Drive ou chegou diferente: nunca é instalado', async t => {
  const c = await setup(t), { g, w } = c, f = g.folder('GBA'), one = g.file(f, 'Muda.gba', big(2_500_000)), two = g.file(f, 'Estraga.gba', big(200_000, 5)); await c.choose('GBA');
  g.state.slow = 20; await c.start('Muda'); await until(async () => (await c.job('Muda'))?.received > 1_000_000, 'metade'); await c.roms.install.act((await c.job('Muda')).id, 'pause'); assert.equal((await c.job('Muda')).phase, 'paused');
  const fresh = big(2_400_000, 77); g.change(one, fresh); g.state.slow = 0; const id = (await c.job('Muda')).id; await c.roms.install.act(id, 'resume');
  let j = await c.phase('Muda', 'error'); assert.equal(j.code, 'changed'); assert.match(j.message, /mudou no Drive/); assert.ok(!fs.existsSync(c.dest('Nintendo')));
  await c.roms.install.act(id, 'resume'); await c.phase('Muda', 'done'); assert.deepEqual(fs.readFileSync(c.dest('Nintendo', 'Game Boy Advance', 'Muda.gba')), fresh);
  g.items.get(two).sent = big(200_000, 6); await c.start('Estraga'); j = await c.phase('Estraga', 'error'); assert.equal(j.code, 'corrupt');
  assert.ok(!fs.existsSync(c.dest('Nintendo', 'Game Boy Advance', 'Estraga.gba'))); assert.deepEqual(fs.readdirSync(w.at('disco/GameModeLauncher/baixando', j.id)), []);
  delete g.items.get(two).sent; await c.roms.install.act(j.id, 'resume'); await c.phase('Estraga', 'done');
  c.noWrites();
});

test('recusas do Google: cota, perigoso, API desligada, apagado e login vencido', async t => {
  const c = await setup(t), { g } = c, f = g.folder('GBA'); for (const n of ['A', 'B', 'C', 'D', 'E']) g.file(f, n + '.gba', 'corpo ' + n); await c.choose('GBA');
  for (const [title, status, reason, code] of [['A', 403, 'downloadQuotaExceeded', 'quota'], ['B', 403, 'cannotDownloadAbusiveFile', 'abusive'], ['C', 403, 'accessNotConfigured', 'api-off'], ['D', 404, 'notFound', 'gone']]) {
    g.state.failMedia = [[status, reason]]; await c.start(title); assert.equal((await c.phase(title, 'error')).code, code);
  }
  g.state.refresh = false; g.state.valid = -1; await c.start('E'); assert.equal((await c.phase('E', 'error')).code, 'login'); assert.equal((await c.view()).account.state, 'expired');
  await c.roms.refresh(); assert.ok((await c.view()).roms.length === 5, 'a última lista continua');
  g.state.refresh = true; await c.roms.enter(); await c.phase('E', 'done');
  await c.roms.install.act((await c.job('A')).id, 'resume'); await c.phase('A', 'done');
  // Sem internet: mostra a lista guardada.
  g.end(); await c.roms.refresh(); const v = await c.view(); assert.match(v.scan.message, /última lista/); assert.equal(v.roms.length, 5);
  c.noWrites();
});

test('discos: sugestão, FAT32, removível, espaço antes e durante', async t => {
  const dirs = {}, c = await setup(t, { volumes: () => dirs.list }), { g, w } = c; for (const d of ['a', 'b', 'fat']) fs.mkdirSync(w.at(d));
  dirs.list = [{ root: w.at('fat'), label: 'F:', system: 'FAT32', removable: true }, { root: w.at('a'), label: 'A:', system: 'NTFS', removable: false }, { root: w.at('b'), label: 'B:', system: 'NTFS', removable: false }, { root: w.at('sumiu'), label: 'S:', system: 'NTFS', removable: false }];
  const f = g.folder('GBA'); g.file(f, 'Um.gba', 'um'); g.file(f, 'Dois.gba', big(3_000_000)); await c.choose('GBA'); const id = (await c.rom('Um')).id;
  let list = await c.roms.disks(id); assert.deepEqual(list.map(d => [d.label, d.suggested, !!d.warning]), [['F:', false, true], ['A:', true, false], ['B:', false, false]]); assert.ok(!JSON.stringify(list).includes(w.dir.slice(3, 20)), 'sem caminhos');
  assert.match((await c.roms.install.disks(10, 4 * 1024 ** 3))[0].problem, /FAT32/);
  list = await c.roms.disks(id); await c.roms.begin(id, list[2].token); await c.phase('Um', 'done'); assert.ok(w.has('b/GameModeLauncher/roms/Nintendo/Game Boy Advance/Um.gba'));
  assert.equal((await c.roms.disks((await c.rom('Dois')).id)).find(d => d.suggested).label, 'B:', 'lembra a última escolha');
  // Disco cheio: antes de começar e no meio do caminho.
  const free = fs.statfsSync(w.dir); c.roms.install.t.spare = free.bavail * free.bsize * 4; list = await c.roms.disks((await c.rom('Dois')).id); assert.ok(list.every(d => d.problem));
  await assert.rejects(c.roms.begin((await c.rom('Dois')).id, list[1].token), /espaço livre/); c.roms.install.t.spare = 0;
  g.state.slow = 15; await c.start('Dois'); await until(async () => (await c.job('Dois'))?.received > 1_000_000, 'metade'); c.roms.install.t.spare = free.bavail * free.bsize * 4;
  const j = await c.phase('Dois', 'error'); assert.equal(j.code, 'disk-full'); c.roms.install.t.spare = 0; g.state.slow = 0; await c.roms.install.act(j.id, 'resume'); await c.phase('Dois', 'done');
});

test('nunca troca um arquivo que já existe: pergunta, e os dois podem ficar', async t => {
  const c = await setup(t), { g } = c, f = g.folder('GBA'); g.file(f, 'Azul.gba', 'do drive'); g.file(f, 'Igual.gba', 'igual'); g.file(f, 'Tarde.gba', big(2_000_000)); await c.choose('GBA');
  const at = n => c.dest('Nintendo', 'Game Boy Advance', n); fs.mkdirSync(path.dirname(at('x')), { recursive: true }); fs.writeFileSync(at('Azul.gba'), 'da pessoa'); fs.writeFileSync(at('Igual.gba'), 'igual');
  await c.start('Azul'); let j = await c.phase('Azul', 'question'); assert.match(j.message, /Nada foi trocado/); assert.equal(fs.readFileSync(at('Azul.gba'), 'utf8'), 'da pessoa');
  await c.roms.install.act(j.id, 'both'); await c.phase('Azul', 'done'); assert.deepEqual([fs.readFileSync(at('Azul.gba'), 'utf8'), fs.readFileSync(at('Azul (2).gba'), 'utf8')], ['da pessoa', 'do drive']);
  // Igual: aproveita sem baixar, e não passa a ser "instalado por aqui".
  const media = g.state.media; if ((await c.rom('Igual')).status === 'new') { await c.start('Igual'); await c.phase('Igual', 'done'); } assert.equal(g.state.media, media); await assert.rejects(c.roms.review((await c.rom('Igual')).id), /não foi instalado por aqui/);
  // O arquivo apareceu enquanto baixava.
  g.state.slow = 15; await c.start('Tarde'); await until(async () => (await c.job('Tarde'))?.received > 1_000_000, 'metade'); fs.writeFileSync(at('Tarde.gba'), 'chegou antes'); g.state.slow = 0;
  j = await c.phase('Tarde', 'question'); assert.equal(fs.readFileSync(at('Tarde.gba'), 'utf8'), 'chegou antes');
  await c.roms.install.act(j.id, 'cancel'); assert.equal(fs.readFileSync(at('Tarde.gba'), 'utf8'), 'chegou antes'); assert.equal(await c.job('Tarde'), undefined);
});

test('atalho no caminho do destino é recusado', async t => {
  const c = await setup(t), { g, w } = c; g.file(g.folder('GBA'), 'Azul.gba', 'azul'); await c.choose('GBA');
  fs.mkdirSync(w.at('fora')); fs.symlinkSync(w.at('fora'), w.at('disco/GameModeLauncher'), 'junction');
  await c.start('Azul'); assert.equal((await c.phase('Azul', 'error')).code, 'write'); assert.deepEqual(fs.readdirSync(w.at('fora')), []);
});

test('pausa durante o jogo, fila de um por vez e cancelar só apaga as partes', async t => {
  const c = await setup(t), { g, w } = c, f = g.folder('GBA'); for (const n of ['Um', 'Dois', 'Tres']) g.file(f, n + '.gba', big(2_000_000, n.length * 7 + n.charCodeAt(0))); await c.choose('GBA');
  w.put('disco/GameModeLauncher/baixando/da-pessoa.txt', 'fica');
  g.state.slow = 20; await c.start('Um'); await c.start('Dois'); await c.start('Tres'); await until(async () => (await c.job('Um'))?.received > 500_000, 'começo');
  assert.deepEqual((await c.view()).jobs.map(j => j.phase), ['downloading', 'queued', 'queued']);
  c.playing = true; await c.phase('Um', 'playing'); const at = g.state.media; await new Promise(r => setTimeout(r, 80)); assert.equal(g.state.media, at, 'nenhum pedido durante o jogo');
  c.roms.options({ whilePlaying: true }); await c.phase('Um', 'downloading'); assert.throws(() => c.roms.options({ whilePlaying: 'sim' }), /inválida/); c.playing = false;
  const um = await c.job('Um'); await c.roms.install.act(um.id, 'pause'); await c.phase('Dois', 'downloading'); assert.equal((await c.job('Um')).phase, 'paused');
  assert.ok(fs.existsSync(w.at('disco/GameModeLauncher/baixando', um.id, 'Um.gba.parte')));
  await c.roms.install.act(um.id, 'cancel'); assert.deepEqual([w.has(`disco/GameModeLauncher/baixando/${um.id}`), w.read('disco/GameModeLauncher/baixando/da-pessoa.txt')], [false, 'fica']); assert.equal((await c.rom('Um')).status, 'new');
  await c.roms.install.act((await c.job('Dois')).id, 'cancel'); g.state.slow = 0; await c.phase('Tres', 'done'); await assert.rejects(c.roms.install.act('nada', 'pause'), /não está mais/);
  // Desligar a conta para a fila, sem apagar o jogo instalado.
  g.state.slow = 20; await c.start('Um'); await until(async () => (await c.job('Um'))?.received > 0, 'andando'); await c.roms.leave(); assert.equal((await c.view()).jobs.find(j => j.title === 'Um').code, 'login'); assert.ok(fs.existsSync(c.dest('Nintendo', 'Game Boy Advance', 'Tres.gba')));
});

test('desinstalar: só o que foi instalado e continua igual; saves ficam; depois dá para instalar de novo', async t => {
  const c = await setup(t), { g } = c, ps1 = g.folder('PS1'), gba = g.folder('GBA'); g.file(ps1, 'Kart.cue', 'FILE "k.bin" BINARY'); g.file(ps1, 'k.bin', 'faixa'); g.file(gba, 'Azul.gba', 'azul'); g.file(gba, 'Mexido.gba', 'original'); await c.choose('PS1', 'GBA');
  for (const n of ['Kart', 'Azul', 'Mexido']) { await c.start(n); await c.phase(n, 'done'); }
  const dir = c.dest('PlayStation', 'PlayStation', 'Kart'), at = n => c.dest('Nintendo', 'Game Boy Advance', n); fs.writeFileSync(path.join(dir, 'Kart.sav'), 'save'); fs.writeFileSync(at('Azul.sav'), 'save'); fs.writeFileSync(at('Mexido.gba'), 'mexido!!');
  let r = await c.roms.review((await c.rom('Kart')).id); assert.deepEqual([r.files, r.kept], [2, 0]); await assert.rejects(c.roms.uninstall('outro'), /venceu/); await assert.rejects(c.roms.uninstall(r.token), /venceu/, 'vale uma vez só');
  r = await c.roms.review((await c.rom('Kart')).id); c.playing = true; await assert.rejects(c.roms.uninstall(r.token), /Feche o jogo/); c.playing = false;
  r = await c.roms.review((await c.rom('Kart')).id); await c.roms.uninstall(r.token); assert.deepEqual(fs.readdirSync(dir), ['Kart.sav']); assert.equal((await c.rom('Kart')).status, 'new');
  r = await c.roms.review((await c.rom('Azul')).id); await c.roms.uninstall(r.token); assert.equal(fs.readFileSync(at('Azul.sav'), 'utf8'), 'save'); assert.ok(!fs.existsSync(at('Azul.gba')));
  // Só a data mudou: continua sendo o mesmo arquivo. Conteúdo diferente nunca sai.
  r = await c.roms.review((await c.rom('Mexido')).id); assert.deepEqual([r.files, r.kept], [0, 1]); await c.roms.uninstall(r.token); assert.equal(fs.readFileSync(at('Mexido.gba'), 'utf8'), 'mexido!!');
  const old = c.catalog.retro.games.find(x => x.title === 'Azul'); assert.ok(old.missing); await c.start('Azul'); const done = await c.phase('Azul', 'done'); assert.equal(done.game, old.id, 'volta com o mesmo id'); fs.utimesSync(at('Azul.gba'), 1, 1);
  assert.equal((await c.roms.review((await c.rom('Azul')).id)).files, 1);
  await c.start('Kart'); await c.phase('Kart', 'done'); assert.equal(fs.readFileSync(path.join(dir, 'Kart.sav'), 'utf8'), 'save', 'o save continua ao lado');
  assert.ok(c.trash.every(p => /\.(cue|bin|gba)$/.test(p)));
  c.noWrites();
});

test('capa: pelo robô existente, uma vez, e nunca durante um jogo', async t => {
  const c = await setup(t), { g } = c, f = g.folder('Roms'); g.file(f, 'Azul.gba', 'azul'); g.file(f, 'Que.iso', 'x'); await c.choose('Roms');
  const url = new URL((await c.rom('Azul')).cover); c.playing = true; assert.equal((await c.roms.serve(url)).status, 503); assert.equal(c.covers, 0); c.playing = false;
  assert.equal((await c.roms.serve(url)).headers.get('content-type'), 'image/png'); await c.roms.serve(url); assert.equal(c.covers, 1);
  assert.equal((await c.roms.serve(new URL((await c.rom('Que')).cover))).status, 404, 'sem console, sem capa'); assert.equal((await c.roms.serve(new URL('gameimg://drive/../conta.json'))).status, 404); assert.equal(await c.roms.serve(new URL('gameimg://retro/x')), null);
});

test('nome do jogo: sem ".side", ".ini" e extensão dupla; a lista já guardada é corrigida sem outra busca', async t => {
  const c = await setup(t), { g, w } = c, f = g.folder('Wii');
  g.file(f, 'Vale Azul.side.iso', 'vale'); g.file(f, 'CorridaMaluca.ini.iso', 'corrida'); g.file(f, 'CorridaMaluca.ini', 'x'); g.file(f, 'Dr. Rio.nkit.iso', 'rio');
  g.file(g.folder('Ilha [RABE01]', f), 'RABE01.wbfs', 'ilha'); await c.choose('Wii');
  const names = async () => (await c.view()).roms.map(r => r.title).sort(), want = ['CorridaMaluca', 'Dr. Rio', 'Ilha', 'Vale Azul'];
  assert.deepEqual(await names(), want);
  // Como a versão anterior guardou.
  const file = 'roms-drive/lista.json', list = JSON.parse(fs.readFileSync(w.at(file), 'utf8')), ids = (await c.view()).roms.map(r => r.id).sort();
  for (const r of list.roms) r.title = path.parse(r.files[0].rel).name;
  await c.roms.stop(); w.put(file, JSON.stringify(list)); const asked = g.log.length; c.open();
  assert.deepEqual(await names(), want); assert.deepEqual((await c.view()).roms.map(r => r.id).sort(), ids, 'o id não muda'); assert.equal(g.log.length, asked, 'sem falar com o Drive');
  let seen; c.cover = game => { seen = game; return null; };
  assert.equal((await c.roms.serve(new URL((await c.rom('Ilha')).cover))).status, 404); assert.deepEqual([seen.title, path.basename(path.dirname(seen.path))], ['Ilha', 'Ilha [RABE01]']);
});

test('jogo já no PC com ponta no nome: a leitura seguinte corrige o título e mantém o id', async t => {
  const c = await setup(t, { enter: false }), { w } = c; w.put('jogos/Vale Azul.side.iso', 'vale');
  await c.catalog.saveRetroSystem('wii', { ...c.catalog.retroSystem('wii'), dirs: [w.at('jogos')] }); await c.scan('wii');
  const [g] = c.catalog.retro.games; assert.equal(g.title, 'Vale Azul');
  await c.catalog.saveRetroGames([{ ...g, title: 'Vale Azul.side' }]); await c.scan('wii');
  assert.deepEqual(c.catalog.retro.games.map(x => [x.id, x.title, x.added]), [[g.id, 'Vale Azul', g.added]]);
});

// ---- correções da revisão ----
const GBA = ['Nintendo', 'Game Boy Advance'];
/** Deixa a fila como uma queda deixaria: pedido no meio da mudança de pasta, com os arquivos onde o teste mandar. */
async function crashed(c, title, files, { folder = null, system = 'gba' } = {}) {
  const rom = await c.rom(title), id = 'abcdefabcdef'; await c.roms.stop();
  const dest = c.dest(...(system === 'gba' ? GBA : ['PlayStation', 'PlayStation']), ...(folder ? [folder] : [])), work = c.w.at('disco/GameModeLauncher/baixando', id);
  fs.mkdirSync(dest, { recursive: true }); fs.mkdirSync(work, { recursive: true });
  const list = files.map(f => ({ id: 'x' + f.rel.length, rel: f.rel, size: f.body.length, md5: md5(f.body) }));
  c.w.put('roms-drive/fila.json', JSON.stringify({ jobs: [{ id, rom: rom.id, title, system, root: c.w.at('disco'), disk: 'T:', folder, files: list, phase: 'finishing', placing: true, received: 0 }], disk: 'T:' }));
  c.w.put('roms-drive/instalados.json', JSON.stringify({ games: [{ rom: rom.id, title, system, root: c.w.at('disco'), folder, at: 1, files: list.map(f => ({ path: path.join(dest, f.rel), size: f.size, md5: f.md5, mtime: 0 })) }] }));
  for (const n of ['fila', 'instalados']) fs.rmSync(c.w.at('roms-drive/' + n + '.json.copia'), { force: true });
  return { dest, work, id, open: async () => { c.open(); await c.roms.start(); } };
}

test('1. retomada: arquivo trocado pela pessoa por outro do mesmo tamanho nunca vai para a Lixeira', async t => {
  const c = await setup(t); c.g.file(c.g.folder('GBA'), 'Azul.gba', 'original'); await c.choose('GBA');
  const s = await crashed(c, 'Azul', [{ rel: 'Azul.gba', body: Buffer.from('original') }]);
  fs.writeFileSync(path.join(s.dest, 'Azul.gba'), 'da gente'); // o pedido já tinha mudado o dele, e a pessoa trocou
  await s.open(); await c.phase('Azul', 'done');
  const r = await c.roms.review((await c.rom('Azul')).id); assert.deepEqual([r.files, r.kept], [0, 1]); await c.roms.uninstall(r.token);
  assert.equal(fs.readFileSync(path.join(s.dest, 'Azul.gba'), 'utf8'), 'da gente'); assert.deepEqual(c.trash, []);
});

test('2. uma lista ou pasta recusada marca só aquele jogo; login e limite param a busca', async t => {
  const c = await setup(t), { g } = c, top = g.folder('Roms'), ps1 = g.folder('PS1', top), gba = g.folder('GBA', top);
  const cue = g.file(ps1, 'Preso.cue', 'FILE "Preso.bin" BINARY'); g.file(ps1, 'Preso.bin', 'p'); g.file(ps1, 'Preso 2.chd', 'p2'); g.file(ps1, 'Livre.cue', 'FILE "Livre.bin" BINARY'); g.file(ps1, 'Livre.bin', 'l');
  g.file(gba, 'Azul.gba', 'azul'); const sub = g.folder('Particular', gba); g.file(sub, 'Verde.gba', 'verde'); g.file(g.folder('Outra', gba), 'Rosa.gba', 'rosa');
  const wii = g.folder('Wii U', top), kirby = g.folder('Kirby', wii), code = g.folder('code', kirby); g.folder('content', kirby); g.folder('meta', kirby); const app = g.file(code, 'app.xml', '<app><title_id type="hexBinary">00050000101ABC00</title_id></app>');
  for (const [status, reason] of [[403, 'downloadQuotaExceeded'], [403, 'cannotDownloadFile'], [403, 'cannotDownloadAbusiveFile'], [404, 'notFound']]) {
    for (const id of [cue, app]) g.items.get(id).denyMedia = [status, reason]; g.items.get(sub).denyList = [404, 'notFound'];
    if ((await c.view()).folders.length) await c.roms.refresh(); else await c.choose('Roms');
    const v = await c.view(), of = n => v.roms.find(r => r.title === n)?.status;
    assert.equal(v.scan.message, undefined, reason); assert.deepEqual([of('Preso'), of('Preso 2'), of('Livre'), of('Azul'), of('Rosa'), of('Kirby')], ['blocked', 'new', 'new', 'new', 'new', 'blocked'], reason);
    assert.equal(v.roms.filter(r => r.title === 'Preso').length, 1, 'a faixa não vira outro jogo'); assert.ok(v.scan.left.some(l => /não abriram/.test(l.why) && l.names.includes('Particular')));
  }
  // Passou: nada ficou guardado como se fosse a resposta certa.
  for (const id of [cue, app]) delete g.items.get(id).denyMedia; delete g.items.get(sub).denyList; await c.roms.refresh();
  const v = await c.view(); assert.ok(v.roms.every(r => r.status === 'new'), JSON.stringify(v.roms.map(r => [r.title, r.status]))); assert.ok(v.roms.some(r => r.title === 'Verde'));
  // Já conhecida, uma pasta que falha uma vez não some da lista.
  g.items.get(sub).denyList = [403, 'forbidden']; await c.roms.refresh(); assert.equal((await c.rom('Verde')).status, 'new'); delete g.items.get(sub).denyList;
  g.change(cue, 'FILE "Preso.bin" BINARY '); g.items.get(cue).denyMedia = [403, 'dailyLimitExceeded']; await c.roms.refresh(); assert.match((await c.view()).scan.message, /limite diário/); assert.equal((await c.view()).roms.length, 7);
});

test('3 e 12. nada some calado: o que fica de fora é contado por motivo e formato', async t => {
  const c = await setup(t), { g } = c, top = g.folder('Jogos dos Consoles'), sw = g.folder('Switch', top);
  g.file(top, 'Solto.zip', 'solto'); for (const n of ['A.nsz', 'B.nsz', 'C.xcz', 'D.cia', 'E.rar']) g.file(sw, n, n); g.file(sw, 'Mario [All DLC].nsp', 'm'); g.file(sw, 'Mario [v65536].nsp', 'u'); g.file(g.folder('Game Gear', top), 'Sonic.zip', 's'); g.file(g.folder('Saves', top), 'x.zip', 'x');
  g.file(g.folder('Neo Geo', top), 'NeoGeo Battle Coliseum.zip', 'n'); g.file(g.folder('Arcade', top), 'neogeo.zip', 'bios');
  await c.choose('Jogos dos Consoles'); const v = await c.view(), left = Object.fromEntries(v.scan.left.map(l => [/Arquivos (\S+):/.exec(l.why)?.[1] ?? l.why.split(' ')[0], l.count]));
  assert.deepEqual(v.roms.map(r => [r.title, r.status, !!r.maybe]).sort(), [['E', 'new', false], ['Mario', 'new', true], ['NeoGeo Battle Coliseum', 'new', false], ['Solto', 'question', false]]);
  assert.deepEqual([left['.nsz'], left['.xcz'], left['.cia'], left['.rar'] ?? 0, left['Atualizações'], left['BIOS']], [2, 1, 1, 0, 1, 1]); assert.ok(v.scan.left.some(l => l.names.includes('Game Gear'))); assert.ok(v.scan.left.some(l => l.names.includes('Saves')));
  assert.equal(v.scan.skipped, v.scan.left.reduce((n, l) => n + l.count, 0));
});

test('4. desinstalar continua possível sem a pasta, sem o arquivo no Drive e sem a conta', async t => {
  const c = await setup(t), { g } = c, f = g.folder('GBA'), files = {}; for (const n of ['Um', 'Dois', 'Tres']) files[n] = g.file(f, n + '.gba', n); await c.choose('GBA');
  for (const n of ['Um', 'Dois', 'Tres']) { await c.start(n); await c.phase(n, 'done'); }
  const out = async (title, again) => { const id = c.catalog.retro.games.find(x => x.title === title).id, mine = (await c.view()).installed.find(i => i.game === id); assert.ok(mine, title); assert.equal(mine.again, again);
    const r = await c.roms.review(mine.rom); assert.equal(r.files, 1); await c.roms.uninstall(r.token); assert.ok(!fs.existsSync(c.dest(...GBA, title + '.gba'))); };
  g.items.delete(files.Um); await c.roms.refresh(); await out('Um', false);
  await c.roms.forget((await c.view()).folders[0].id); await out('Dois', false);
  await c.roms.leave(); await c.roms.stop(); c.open(); assert.equal((await c.view()).account.state, 'signed-out'); await out('Tres', false);
});

test('5. "já tenho": conteúdo diferente não conta, e multidisco pede todos os discos', async t => {
  const c = await setup(t), { g, w } = c, gba = g.folder('GBA'), ps1 = g.folder('PS1'); g.file(gba, 'Azul.gba', 'azul-1'); g.file(gba, 'Rosa.gba', 'rosa-1');
  for (const d of [1, 2]) { g.file(ps1, `Saga (Disc ${d}).chd`, 'disco' + d); g.file(ps1, `Par (Disc ${d}).chd`, 'par' + d); }
  g.file(ps1, 'Faixa.cue', 'FILE "Faixa.bin" BINARY'); g.file(ps1, 'Faixa.bin', 'faixa');
  w.put('g/Azul.gba', 'azul-2'); w.put('g/Rosa.gba', 'rosa-1'); w.put('p/Saga (Disc 1).chd', 'disco1'); for (const d of [1, 2]) w.put(`p/Par (Disc ${d}).chd`, 'par' + d); w.put('p/Faixa.cue', 'FILE "Faixa.bin" BINARY'); w.put('p/Faixa.bin', 'faixa');
  for (const [s, d] of [['gba', 'g'], ['ps1', 'p']]) { await c.catalog.saveRetroSystem(s, { dirs: [w.at(d)], recursive: true, emulator: null, alt: null }); await c.scan(s); }
  await c.choose('GBA', 'PS1'); assert.equal((await c.rom('Azul')).status, 'have', 'sem o conteúdo conhecido, vale nome e tamanho');
  const of = n => c.catalog.retro.games.find(x => x.title === n && x.path.includes(n)).id;
  c.digests = { [of('Azul')]: { md5: md5('azul-2'), size: 6 }, [of('Rosa')]: { md5: md5('rosa-1'), size: 6 }, [of('Saga')]: { md5: md5('disco1'), size: 6 }, [of('Faixa')]: { md5: md5('faixa'), size: 5 } };
  const azul = await c.rom('Azul'); assert.equal(azul.status, 'new'); assert.equal(azul.match.title, 'Azul'); assert.match(azul.note, /Possível repetido/);
  assert.equal((await c.rom('Rosa')).status, 'have'); assert.equal((await c.rom('Saga')).status, 'new', 'só tem o disco 1'); assert.equal((await c.rom('Saga')).match.title, 'Saga'); assert.equal((await c.rom('Par')).status, 'have'); assert.equal((await c.rom('Faixa')).status, 'have');
});

test('6. queda entre dar o nome novo e tirar o antigo não vira conflito', async t => {
  const c = await setup(t), body = Buffer.from('original'); c.g.file(c.g.folder('GBA'), 'Azul.gba', body); await c.choose('GBA');
  const s = await crashed(c, 'Azul', [{ rel: 'Azul.gba', body }]); fs.writeFileSync(path.join(s.work, 'Azul.gba'), body); fs.linkSync(path.join(s.work, 'Azul.gba'), path.join(s.dest, 'Azul.gba'));
  await s.open(); await c.phase('Azul', 'done', 'question'); assert.equal((await c.job('Azul')).phase, 'done'); assert.ok(!fs.existsSync(s.work)); assert.deepEqual(fs.readFileSync(path.join(s.dest, 'Azul.gba')), body);
  assert.equal((await c.roms.review((await c.rom('Azul')).id)).files, 1);
});

test('7. conflito no meio da mudança: nada pela metade no disco, nem no registro', async t => {
  const c = await setup(t), ps1 = c.g.folder('PS1'), cue = 'FILE "Kart.bin" BINARY'; c.g.file(ps1, 'Kart.cue', cue); c.g.file(ps1, 'Kart.bin', 'faixa'); await c.choose('PS1');
  const files = [{ rel: 'Kart.cue', body: Buffer.from(cue) }, { rel: 'Kart.bin', body: Buffer.from('faixa') }], s = await crashed(c, 'Kart', files, { folder: 'Kart', system: 'ps1' });
  for (const f of files) fs.writeFileSync(path.join(s.work, f.rel), f.body); fs.writeFileSync(path.join(s.dest, 'Kart.cue'), 'da pessoa'); // o .bin muda primeiro; o .cue encontra o da pessoa
  await s.open(); const j = await c.phase('Kart', 'question'); assert.deepEqual(fs.readdirSync(s.dest), ['Kart.cue']); assert.equal(fs.readFileSync(path.join(s.dest, 'Kart.cue'), 'utf8'), 'da pessoa'); assert.deepEqual(fs.readdirSync(s.work).sort(), ['Kart.bin', 'Kart.cue']);
  await assert.rejects(c.roms.review((await c.rom('Kart')).id), /não foi instalado por aqui/); const media = c.g.state.media;
  await c.roms.install.act(j.id, 'both'); await c.phase('Kart', 'done'); assert.equal(c.g.state.media, media, 'sem baixar de novo'); assert.deepEqual(fs.readdirSync(c.dest('PlayStation', 'PlayStation', 'Kart (2)')).sort(), ['Kart.bin', 'Kart.cue']);
});

/** Kart com o .bin já na pasta do console e o .cue ainda na de trabalho. `off` e `on` desligam e ligam o disco. */
async function halfway(t) {
  const c = await setup(t), ps1 = c.g.folder('PS1'), cue = 'FILE "Kart.bin" BINARY'; c.g.file(ps1, 'Kart.cue', cue); c.g.file(ps1, 'Kart.bin', 'faixa'); await c.choose('PS1');
  const s = await crashed(c, 'Kart', [{ rel: 'Kart.cue', body: Buffer.from(cue) }, { rel: 'Kart.bin', body: Buffer.from('faixa') }], { folder: 'Kart', system: 'ps1' });
  fs.writeFileSync(path.join(s.work, 'Kart.cue'), cue); fs.writeFileSync(path.join(s.dest, 'Kart.bin'), 'faixa');
  const { w } = c, saved = () => { const job = JSON.parse(w.read('roms-drive/fila.json')).jobs[0]; assert.equal(job?.placing, true, 'a mudança continua anotada'); assert.equal(JSON.parse(w.read('roms-drive/instalados.json')).games.length, 1, 'o jogo continua no registro'); };
  return { ...s, c, saved, off: () => fs.renameSync(w.at('disco'), w.at('disco-fora')), on: () => fs.renameSync(w.at('disco-fora'), w.at('disco')) };
}
const gone = async c => { const j = await c.phase('Kart', 'error', 'question', 'done'); assert.equal(j.code, 'disk-gone'); return j; };
const complete = async (c, s) => { const j = await c.phase('Kart', 'done', 'question', 'error'); assert.equal(j.phase, 'done'); assert.deepEqual(fs.readdirSync(s.dest).sort(), ['Kart.bin', 'Kart.cue']); assert.ok(!fs.existsSync(s.work), 'nada para trás'); assert.equal((await c.roms.review((await c.rom('Kart')).id)).files, 2); };

test('disco desligado durante a mudança: tentar de novo e reabrir não perdem nada, e com ele de volta termina', async t => {
  const s = await halfway(t), { c } = s, media = c.g.state.media; s.off(); await s.open(); let j = await gone(c); s.saved();
  await c.roms.install.act(j.id, 'resume'); await gone(c); s.saved(); await c.roms.stop(); c.open(); await c.roms.start(); j = await gone(c); s.saved();
  s.on(); await c.roms.install.act(j.id, 'resume'); await complete(c, s); assert.equal(c.g.state.media, media, 'sem baixar de novo');
});

test('disco desligado durante a mudança: cancelar pede o disco, e com ele de volta desfaz tudo', async t => {
  const s = await halfway(t), { c } = s; s.off(); await s.open(); const j = await gone(c);
  await assert.rejects(c.roms.install.act(j.id, 'cancel'), /Ligue o disco/); await gone(c); s.saved();
  s.on(); await c.roms.install.act(j.id, 'cancel'); assert.equal(await c.job('Kart'), undefined); assert.ok(!fs.existsSync(s.dest)); assert.ok(!fs.existsSync(s.work)); assert.deepEqual(JSON.parse(c.w.read('roms-drive/instalados.json')).games, []);
});

test('disco que sai bem na hora de mudar um arquivo: a mudança continua anotada', async t => {
  const s = await halfway(t), { c } = s, real = fs.promises.link; t.after(() => { fs.promises.link = real; });
  // O primeiro a mudar é o .bin: volta para a pasta de trabalho, para haver dois a mudar.
  fs.renameSync(path.join(s.dest, 'Kart.bin'), path.join(s.work, 'Kart.bin'));
  let n = 0; fs.promises.link = async (a, b) => { await real(a, b); if (!n++) fs.promises.unlink = async f => { fs.promises.unlink = unlink; await unlink(f); s.off(); }; }; const unlink = fs.promises.unlink; t.after(() => { fs.promises.unlink = unlink; });
  await s.open(); const j = await gone(c); assert.equal(n, 1); s.saved(); s.on(); await c.roms.install.act(j.id, 'resume'); await complete(c, s);
});

/** Dois pendrives de mentira na mesma letra. `plug('b')` tira o que está e põe o outro; `serial` é o que o Windows responde. */
function drives(t, c) {
  const real = fs.promises.stat, root = c.w.at('disco'), d = { now: 'a', serial: { a: 111n, b: 222n } };
  fs.promises.stat = async (f, o) => { const st = await real(f, o); if (o?.bigint && f === root) st.dev = d.serial[d.now]; return st; };
  t.after(() => { fs.promises.stat = real; });
  fs.mkdirSync(c.w.at('pen-b'));
  d.plug = to => { if (to === d.now) return; fs.renameSync(root, c.w.at('pen-' + d.now)); fs.renameSync(c.w.at('pen-' + to), root); d.now = to; };
  return d;
}
const oneGame = async t => { const c = await setup(t), d = drives(t, c); c.g.file(c.g.folder('GBA'), 'Azul.gba', big(400_000)); await c.choose('GBA'); return { c, d }; };
const registry = c => JSON.parse(c.w.read('roms-drive/instalados.json')).games;

test('outro pendrive na mesma letra: o download espera o certo e não grava nada no errado', async t => {
  const { c, d } = await oneGame(t); c.g.state.slow = 40; await c.start('Azul'); await c.phase('Azul', 'downloading'); let j = await c.job('Azul'); await c.roms.install.act(j.id, 'pause'); c.g.state.slow = 0;
  d.plug('b'); await c.roms.install.act(j.id, 'resume'); j = await c.phase('Azul', 'error', 'done'); assert.equal(j.code, 'disk-gone'); assert.deepEqual(fs.readdirSync(c.w.at('disco')), []);
  await c.roms.stop(); c.open(); await c.roms.start(); await c.roms.install.act(j.id, 'resume'); assert.equal((await c.phase('Azul', 'error', 'done')).code, 'disk-gone', 'também depois de reabrir');
  d.plug('a'); await c.roms.install.act(j.id, 'resume'); await c.phase('Azul', 'done'); assert.equal(registry(c)[0].vol, '111');
});

test('outro pendrive na mesma letra: mudança de pasta pela metade fica anotada', async t => {
  const s = await halfway(t), { c } = s, d = drives(t, c);
  for (const [n, k] of [['fila', 'jobs'], ['instalados', 'games']]) { const v = JSON.parse(c.w.read('roms-drive/' + n + '.json')); v[k][0].vol = '111'; c.w.put('roms-drive/' + n + '.json', JSON.stringify(v)); }
  d.plug('b'); await s.open(); const j = await gone(c); s.saved(); await assert.rejects(c.roms.install.act(j.id, 'cancel'), /Ligue o disco/); s.saved(); assert.deepEqual(fs.readdirSync(c.w.at('disco')), []);
  d.plug('a'); await c.roms.install.act(j.id, 'resume'); await complete(c, s);
});

test('outro pendrive na mesma letra: o jogo instalado aparece como fora daqui e continua podendo ser desinstalado', async t => {
  const { c, d } = await oneGame(t), id = await c.start('Azul'); await c.phase('Azul', 'done');
  const [picked] = await c.roms.disks(id), { token } = await c.roms.review(id); d.plug('b'); await assert.rejects(c.roms.uninstall(token), /não está disponível/); await assert.rejects(c.roms.review(id), /não está disponível/); assert.ok(picked); assert.equal(registry(c).length, 1); assert.deepEqual(c.trash, []);
  await c.scan('gba'); assert.equal((await c.rom('Azul')).status, 'new', 'dá para instalar neste também'); assert.deepEqual((await c.view()).installed, []); assert.equal(registry(c).length, 1);
  fs.renameSync(c.w.at('disco'), c.w.at('fora')); assert.equal((await c.rom('Azul')).status, 'away'); fs.renameSync(c.w.at('fora'), c.w.at('disco'));
  d.plug('a'); await c.scan('gba'); assert.equal((await c.rom('Azul')).status, 'installed');
  // Windows sem resposta, ou registro de antes: vale só a letra, como sempre foi.
  d.serial.a = 0n; assert.equal((await c.roms.review(id)).files, 1); d.serial.a = 111n;
  await c.roms.stop(); const old = registry(c); delete old[0].vol; c.w.put('roms-drive/instalados.json', JSON.stringify({ games: old })); c.open(); await c.roms.uninstall((await c.roms.review(id)).token); assert.equal(c.trash.length, 1); assert.deepEqual(registry(c), []);
});

test('o mesmo jogo em dois pendrives da mesma letra: cada um com o seu registro', async t => {
  const { c, d } = await oneGame(t), id = await c.start('Azul'); await c.phase('Azul', 'done'); d.plug('b'); await c.scan('gba'); await c.start('Azul'); await c.phase('Azul', 'done'); assert.deepEqual(registry(c).map(g => g.vol), ['111', '222']);
  // Só o que está ligado vale, e é dele que o Desinstalar cuida.
  let v = await c.view(); assert.equal(v.installed.length, 1); assert.equal(v.roms[0].status, 'installed'); await c.roms.uninstall((await c.roms.review(id)).token); assert.deepEqual(registry(c).map(g => g.vol), ['111']); assert.equal(c.trash.length, 1);
  await c.scan('gba'); d.plug('a'); await c.scan('gba'); v = await c.view(); assert.equal(v.installed.length, 1); assert.equal((await c.roms.review(id)).files, 1);
});

test('dois jogos no mesmo caminho, em pendrives diferentes: só o do disco ligado é o instalado', async t => {
  const { c, d } = await oneGame(t), id = await c.start('Azul'); await c.phase('Azul', 'done'); await c.roms.stop();
  const [mine] = registry(c); c.w.put('roms-drive/instalados.json', JSON.stringify({ games: [{ ...mine, rom: 'd000000000000', vol: '222' }, mine] })); c.open();
  assert.deepEqual((await c.view()).installed.map(i => i.rom), [id]); assert.ok(d);
});

test('disco com número novo e os mesmos arquivos: é aceito depois de conferir; arquivo diferente nunca', async t => {
  const { c, d } = await oneGame(t), id = await c.start('Azul'); await c.phase('Azul', 'done'); d.serial.a = 999n;
  assert.equal((await c.rom('Azul')).status, 'installed', 'sem ficar preso'); const file = registry(c)[0].files[0].path, good = fs.readFileSync(file);
  fs.writeFileSync(file, Buffer.alloc(good.length)); await assert.rejects(c.roms.review(id), /não está disponível/); assert.equal(registry(c).length, 1); assert.ok(fs.existsSync(file));
  fs.writeFileSync(file, good); assert.equal((await c.roms.review(id)).files, 1); assert.deepEqual(registry(c).map(g => g.vol), ['111', '999']);
});

test('disco formatado, com número novo: dá para instalar de novo', async t => {
  const { c, d } = await oneGame(t), id = await c.start('Azul'); await c.phase('Azul', 'done'); d.serial.a = 999n; fs.rmSync(c.w.at('disco/GameModeLauncher'), { recursive: true }); await c.scan('gba');
  assert.equal((await c.rom('Azul')).status, 'new'); await c.start('Azul'); await c.phase('Azul', 'done'); assert.equal((await c.roms.review(id)).files, 1); assert.equal(c.trash.length, 0);
});

test('pendrive trocado depois de escolher o disco: pede de novo', async t => {
  const { c, d } = await oneGame(t), r = await c.rom('Azul'), [disk] = await c.roms.disks(r.id); d.plug('b'); await assert.rejects(c.roms.begin(r.id, disk.token), /não está disponível/); assert.equal(await c.job('Azul'), undefined);
});

test('cancelar com o arquivo de dois nomes: não sobra jogo sem registro; uma cópia da pessoa fica', async t => {
  for (const mine of [true, false]) {
    const c = await setup(t), body = Buffer.from('original'); c.g.file(c.g.folder('GBA'), 'Azul.gba', body); await c.choose('GBA');
    const s = await crashed(c, 'Azul', [{ rel: 'Azul.gba', body }]), to = path.join(s.dest, 'Azul.gba'), from = path.join(s.work, 'Azul.gba'); fs.writeFileSync(from, body); if (mine) fs.linkSync(from, to); else fs.writeFileSync(to, body);
    const q = JSON.parse(c.w.read('roms-drive/fila.json')); q.jobs[0].phase = 'paused'; c.w.put('roms-drive/fila.json', JSON.stringify(q)); await s.open();
    await c.roms.install.act(s.id, 'cancel'); assert.equal(fs.existsSync(to), !mine); assert.ok(!fs.existsSync(s.work)); assert.deepEqual(registry(c), []);
  }
});

test('API desligada: avisa logo depois do login, e o aviso some quando ela responde', async t => {
  const c = await setup(t, { enter: false }); c.w.put('chave.json', JSON.stringify(KEY)); await c.roms.useKey(c.w.at('chave.json')); c.g.state.fail.push([403, 'accessNotConfigured']);
  await assert.rejects(c.roms.enter(), /Biblioteca[^]*alguns minutos/); let v = await c.view(); assert.equal(v.account.state, 'connected'); assert.match(v.scan.message, /Google Drive API/);
  await c.roms.browse((await c.roms.browse(null)).folders[0].token); v = await c.view(); assert.equal(v.scan.message, undefined);
});

test('baixado mas fora da biblioteca: a tela sabe, e tirar da lista não apaga o jogo', async t => {
  const c = await setup(t); c.g.file(c.g.folder('GBA'), 'Azul.gba', 'azul'); await c.choose('GBA'); await c.roms.stop(); c.scan = async () => {}; c.open(); await c.view();
  await c.start('Azul'); const j = await c.phase('Azul', 'error'); assert.equal(j.code, 'library'); assert.equal(j.placed, true);
  await c.roms.install.act(j.id, 'cancel'); assert.equal(await c.job('Azul'), undefined); assert.equal(fs.readFileSync(c.dest(...GBA, 'Azul.gba'), 'utf8'), 'azul');
});

test('8. jogo em pasta entra na fila na hora, em "Conferindo", e pode ser cancelado', async t => {
  const c = await setup(t), { g, w } = c, f = g.folder('Kirby', g.folder('Wii U')), code = g.folder('code', f), content = g.folder('content', f); g.folder('meta', f); g.file(code, 'app.xml', '<app><title_id type="hexBinary">00050000101ABC00</title_id></app>'); g.file(code, 'main.rpx', 'p'); g.file(content, 'a.bin', 'dado'); await c.choose('Wii U');
  const inside = c.roms.reader.inside.bind(c.roms.reader); let free; const gate = new Promise(r => free = r); c.roms.reader.inside = async (...a) => { await Promise.race([gate, new Promise((_, no) => a[2].addEventListener('abort', () => no(a[2].reason)))]); return inside(...a); };
  await Promise.race([c.start('Kirby'), new Promise((_, no) => setTimeout(() => no(new Error('esperou a lista inteira')), 1500))]);
  const j = await c.phase('Kirby', 'checking'); assert.ok(j.total > 0); await c.roms.install.act(j.id, 'cancel'); assert.equal(await c.job('Kirby'), undefined);
  // Fechado antes da lista chegar: continua ao abrir.
  await c.start('Kirby'); await c.phase('Kirby', 'checking'); await c.roms.stop(); assert.deepEqual(JSON.parse(w.read('roms-drive/fila.json')).jobs[0].files, []); free(); c.open(); await c.roms.start(); await c.phase('Kirby', 'done'); assert.ok(fs.existsSync(c.dest('Nintendo', 'Wii U', 'Kirby', 'content', 'a.bin')));
});

test('9. capas: a mais recente primeiro, três por vez, antigas descartadas, falha tenta de novo', async t => {
  const c = await setup(t), f = c.g.folder('GBA'); for (let i = 0; i < 140; i++) c.g.file(f, `Jogo ${String(i).padStart(3, '0')}.gba`, 'j' + i); await c.choose('GBA');
  const roms = (await c.view()).roms.sort((a, b) => a.title.localeCompare(b.title)), order = []; let now = 0, top = 0; const png = Buffer.from([0x89, 1]), draw = c.roms.draw.bind(c.roms); let came = 0, last, open; const all = new Promise(r => open = r);
  // As três primeiras esperam todos os pedidos chegarem. A ordem de chegada depende do disco: vale a que aconteceu.
  c.roms.draw = (key, g) => { const run = draw(key, g); last = g.title; if (++came === roms.length) open(); return run; };
  c.cover = async g => { order.push(g.title); top = Math.max(top, ++now); await all; now--; return png; };
  const got = await Promise.all(roms.map(r => c.roms.serve(new URL(r.cover)))); assert.equal(top, 3); assert.equal(order[3], last, 'a mais recente primeiro'); assert.equal(got.filter(r => r.status === 503).length, 17, 'só as que já passaram ficam para depois'); assert.equal(got[roms.findIndex(r => r.title === last)].status, 200);
  // Falhou é diferente de não existe.
  const a = roms[got.findIndex(r => r.status === 503)], b = roms[got.findLastIndex(r => r.status === 503)], real = Date.now; let n = 0; c.cover = async () => { n++; throw new Error('sem rede'); };
  assert.equal((await c.roms.serve(new URL(a.cover))).status, 503, 'sem rede: a tela tenta de novo'); await c.roms.serve(new URL(a.cover)); assert.equal(n, 1, 'não insiste sem parar'); Date.now = () => real() + 60_000; t.after(() => Date.now = real); c.cover = async () => { n++; return png; }; assert.equal((await c.roms.serve(new URL(a.cover))).status, 200);
  n = 0; c.cover = async () => { n++; return null; }; assert.equal((await c.roms.serve(new URL(b.cover))).status, 404, 'não existe: a tela para'); Date.now = () => real() + 6e6; await c.roms.serve(new URL(b.cover)); assert.equal(n, 1, 'não existe: não procura outra vez');
});

test('10. com 20 mil jogos a lista não trava, e só vai de novo quando muda', async t => {
  const c = await setup(t), found = { at: Date.now(), left: {}, truncated: false, missing: [], lost: [], texts: {}, roms: Array.from({ length: 20000 }, (_, i) => ({ id: 'd' + String(i).padStart(12, '0'), title: 'Jogo Número ' + i, tags: ['USA'], ext: '.gba', folders: [{ id: 'f1', name: 'GBA' }, { id: 'f2', name: 'Roms' }], size: 1000 + i, count: 1, files: [{ id: 'x' + i, rel: `Jogo Número ${i} (USA).gba`, size: 1000 + i, md5: md5('' + i) }] })) };
  await c.roms.stop(); c.w.put('roms-drive/lista.json', JSON.stringify(found)); c.open();
  let last = performance.now(), gap = 0; const clock = setInterval(() => { const n = performance.now(); gap = Math.max(gap, n - last); last = n; }, 1); await new Promise(r => setTimeout(r, 20)); gap = 0; last = performance.now();
  const v = await c.view(); await new Promise(r => setTimeout(r, 5)); clearInterval(clock); t.diagnostic('maior parada: ' + gap.toFixed(1) + ' ms'); assert.equal(v.roms.length, 20000); assert.ok(gap < 60, 'parou ' + gap.toFixed(0) + ' ms');
  c.roms.options({ whilePlaying: true }); const again = await c.roms.view(v.version); assert.equal(again.roms, null, 'conta, busca e fila vão sem a lista'); assert.equal(again.options.whilePlaying, true); assert.equal((await c.view()).roms, v.roms, 'a mesma lista pronta');
  c.roms.console('folder', v.roms[0].folders[0].id, 'gba'); assert.ok((await c.roms.view(v.version)).roms, 'mudou: vai de novo');
});

test('11. fila ou registro ilegível: guardado, recuperado da cópia e avisado', async t => {
  const c = await setup(t), { g, w } = c, f = g.folder('GBA'); g.file(f, 'Azul.gba', 'azul'); g.file(f, 'Verde.gba', 'verde'); await c.choose('GBA'); await c.start('Azul'); await c.phase('Azul', 'done');
  await c.roms.leave(); await c.roms.stop(); const bad = () => fs.readdirSync(w.at('roms-drive')).filter(n => n.includes('ilegivel'));
  w.put('roms-drive/instalados.json', '{"games":[{"rom"'); c.open(); let v = await c.view(); assert.match(v.notice, /recuperado da cópia/); assert.equal(v.installed.length, 1); assert.equal(bad().length, 1); assert.equal(w.read('roms-drive/' + bad()[0]), '{"games":[{"rom"');
  await c.roms.stop(); w.put('roms-drive/instalados.json', '\0\0\0'); fs.rmSync(w.at('roms-drive/instalados.json.copia')); w.put('roms-drive/fila.json', '???'); c.open(); v = await c.view(); assert.match(v.notice, /não deu para recuperar/); assert.equal(bad().length, 3); assert.ok(fs.existsSync(c.dest(...GBA, 'Azul.gba')));
  await c.roms.stop(); c.open(); assert.equal((await c.view()).notice, undefined, 'sem nada ilegível, sem aviso');
});

test('11b. o recuperado é gravado na hora, e um item com defeito não leva os outros', async t => {
  const c = await setup(t), { g, w } = c, f = g.folder('GBA'); g.file(f, 'Azul.gba', 'azul'); g.file(f, 'Verde.gba', 'verde'); await c.choose('GBA'); for (const n of ['Azul', 'Verde']) { await c.start(n); await c.phase(n, 'done'); } await c.roms.leave(); await c.roms.stop();
  const file = 'roms-drive/instalados.json', again = async () => { const v = (c.open(), await c.view()); await c.roms.stop(); return v; };
  // Principal ilegível: a segunda abertura já não depende da cópia.
  w.put(file, '???'); assert.equal((await again()).installed.length, 2); fs.rmSync(w.at(file + '.copia')); let v = await again(); assert.equal(v.installed.length, 2); assert.equal(v.notice, undefined);
  // Principal ilegível e cópia com um item estragado: fica o que está bom, nas duas aberturas.
  const data = JSON.parse(w.read(file)); data.games[0].files[0].path = 'C:/fora.gba'; w.put(file + '.copia', JSON.stringify(data)); w.put(file, '???');
  v = await again(); assert.equal(v.installed.length, 1); assert.match(v.notice, /não deu para recuperar tudo/); v = await again(); assert.equal(v.installed.length, 1); assert.equal(v.notice, undefined);
  assert.ok(fs.readdirSync(w.at('roms-drive')).some(n => /ilegivel.*-copia/.test(n)), 'a cópia com defeito também é guardada');
});

test('14. arquivos de jogos em pasta não gastam o limite dos outros', async t => {
  const c = await setup(t), { g } = c, top = g.folder('Roms'), f = g.folder('Kirby', g.folder('Wii U', top)), code = g.folder('code', f), content = g.folder('content', f); g.folder('meta', f); g.file(code, 'app.xml', '<app><title_id type="hexBinary">00050000101ABC00</title_id></app>');
  for (let i = 0; i < 25; i++) g.file(content, i + '.bin', '' + i); const deep = g.folder('c', g.folder('b', g.folder('a', g.folder('GBA', top)))); g.file(deep, 'Azul.gba', 'azul');
  const inside = c.roms.reader.inside.bind(c.roms.reader), many = 60_000; // a pasta "content" responde como se tivesse 60 mil arquivos
  c.roms.reader.inside = async (...a) => { const out = await inside(...a), l = out.get(content); if (l) { const one = l.files[0]; l.files = Array.from({ length: many }, (_, i) => ({ ...one, id: 'z' + i, name: i + '.bin' })); } return out; };
  await c.choose('Roms'); const v = await c.view(); assert.equal(v.scan.truncated, false); assert.ok(v.roms.some(r => r.title === 'Azul')); assert.equal(v.roms.find(r => r.title === 'Kirby').files, many + 1);
});

test('15 e 17. arquivo grande que mudou é notado antes de baixar; pausar em "Conferindo" não zera', async t => {
  const c = await setup(t), { g } = c, f = g.folder('GBA'), id = g.file(f, 'Grande.gba', big(9 * 1024 * 1024)); await c.choose('GBA'); g.change(id, big(9 * 1024 * 1024, 3)); g.state.media = 0;
  await c.start('Grande'); let j = await c.phase('Grande', 'error'); assert.equal(j.code, 'changed'); assert.equal(g.state.media, 0, 'nem um byte baixado à toa');
  g.state.slow = 15; await c.roms.install.act(j.id, 'resume'); await until(async () => (await c.job('Grande'))?.received > 2e6, 'andando'); await c.roms.install.act(j.id, 'pause'); const had = (await c.job('Grande')).received; assert.ok(had > 2e6);
  const already = c.roms.install.already.bind(c.roms.install); c.roms.install.already = (job, signal) => new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason)));
  await c.roms.install.act(j.id, 'resume'); await c.phase('Grande', 'checking'); assert.equal((await c.job('Grande')).received, had); await c.roms.install.act(j.id, 'pause'); assert.equal((await c.job('Grande')).received, had);
  c.roms.install.already = already; g.state.slow = 0; await c.roms.install.act(j.id, 'resume'); await c.phase('Grande', 'done');
});

test('18 e 19. save que aparece durante a conferência fica; sem Lixeira nada é apagado', async t => {
  const c = await setup(t), ps1 = c.g.folder('PS1'); c.g.file(ps1, 'Kart.cue', 'FILE "k.bin" BINARY'); c.g.file(ps1, 'k.bin', 'faixa'); await c.choose('PS1'); await c.start('Kart'); await c.phase('Kart', 'done');
  const dir = c.dest('PlayStation', 'PlayStation', 'Kart'), id = (await c.rom('Kart')).id; let r = await c.roms.review(id);
  c.onTrash = () => { throw new Error('Failed to move item to trash'); }; await assert.rejects(c.roms.uninstall(r.token), /Lixeira.*não apaga de vez/); assert.deepEqual(fs.readdirSync(dir).sort(), ['Kart.cue', 'k.bin']); assert.equal((await c.rom('Kart')).status, 'installed', 'dá para tentar de novo'); c.onTrash = undefined;
  const inst = c.roms.install, untouched = inst.untouched.bind(inst); r = await c.roms.review(id); inst.untouched = async f => { fs.writeFileSync(path.join(dir, 'Kart.sav'), 'save'); return untouched(f); };
  await c.roms.uninstall(r.token); assert.deepEqual(fs.readdirSync(dir), ['Kart.sav']); assert.ok(!c.trash.some(p => p.endsWith('Kart')), 'a pasta não vai inteira');
});

test('dois perfis no mesmo disco: filas separadas, sem um estragar o outro', async t => {
  const a = await setup(t), b = await setup(t, { volumes: () => [{ root: a.w.at('disco'), label: 'T:', system: 'NTFS', removable: false }] }), body = big(2_000_000);
  for (const c of [a, b]) { c.g.file(c.g.folder('GBA'), 'Azul.gba', body); await c.choose('GBA'); c.g.state.slow = 10; }
  await a.start('Azul'); await b.start('Azul'); const ends = await Promise.all([a, b].map(c => c.phase('Azul', 'done', 'question'))); assert.ok(ends.some(j => j.phase === 'done'));
  assert.deepEqual(fs.readFileSync(a.dest(...GBA, 'Azul.gba')), body); assert.deepEqual(fs.readdirSync(a.dest(...GBA)), ['Azul.gba']);
  for (const [i, c] of [a, b].entries()) if (ends[i].phase === 'question') { await c.roms.install.act(ends[i].id, 'cancel'); }
  assert.deepEqual(fs.readFileSync(a.dest(...GBA, 'Azul.gba')), body, 'cancelar em um não tira o do outro');
});

test('processo encerrado à força no meio do download: abre de novo e termina igual', async t => {
  const c = await setup(t), { g, w } = c, body = big(12_000_000); g.file(g.folder('GBA'), 'Longo.gba', body); await c.choose('GBA'); const rom = (await c.rom('Longo')).id; await c.roms.stop(); g.state.slow = 20;
  const child = require('node:child_process').spawn(process.execPath, ['-e', `
    const { load } = require(${JSON.stringify(path.join(__dirname, 'cloud-kit.cjs'))}), { DriveRoms, CatalogStore } = load(['driveRoms', 'catalog']);
    (async () => { const catalog = new CatalogStore(${JSON.stringify(w.at('.'))}); await catalog.load();
      const r = new DriveRoms({ dir: ${JSON.stringify(w.at('roms-drive'))}, catalog, digests: () => ({}), digestRevision: () => 0, embeddedKey: '', hosts: ${JSON.stringify(g.hosts)}, pause: 1, protect: async s => Buffer.from(s).toString('base64'), unprotect: async s => Buffer.from(s, 'base64').toString(),
        openUrl: async () => {}, volumes: () => [{ root: ${JSON.stringify(w.at('disco'))}, label: 'T:', system: 'NTFS', removable: false }], playing: () => false, changed() {}, progress() {}, register: async () => {}, scan: async () => {}, trash: async () => {}, cover: async () => null, tuning: { spare: 0, sync: 1024 * 1024 } });
      const [d] = await r.disks('${rom}'); await r.begin('${rom}', d.token); })();`], { cwd: path.join(__dirname, '..'), stdio: 'ignore' });
  t.after(() => child.kill()); const at = w.at('disco/GameModeLauncher/baixando'), part = () => fs.existsSync(at) && fs.readdirSync(at).map(d => path.join(at, d, 'Longo.gba.parte')).find(f => fs.existsSync(f));
  await until(() => part() && fs.statSync(part()).size > 4e6, 'o outro processo baixando', 15000); const gone = new Promise(r => child.once('exit', r)); child.kill('SIGKILL'); await gone;
  g.state.slow = 0; g.state.ranges = []; c.open(); await c.roms.start(); await c.phase('Longo', 'done'); assert.match(g.state.ranges.at(-1), /^bytes=[1-9]\d{5,}-$/); assert.deepEqual(fs.readFileSync(c.dest(...GBA, 'Longo.gba')), body);
});
