// Robô das franquias: o que ele junta, o que só sugere e o que nunca refaz. Jogos e estúdios inventados; a Steam é uma pasta temporária.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const { load, world } = require('./cloud-kit.cjs'), { appinfo } = require('./franchises-kit.cjs');
const { FranchiseRobot, planFranchises, franchiseId, baseTitle, noticeText, CatalogStore, joinData, pick, place, validOrganization, validMemory, defaults, portable, normalizeSettings } =
  load(['franchises', 'catalog', 'accountData', 'backup', '../shared/organization', '../shared/settings']);

const empty = () => ({ ...structuredClone(defaults) }), none = () => ({ made: {} });
/** [id, nome, franquias, estúdios, data, tipo]. Sem franquias (undefined) = a Steam não conhece. */
const shelf = rows => ({ games: rows.map(([id, name]) => ({ id: typeof id === 'number' ? 'steam:' + id : id, name })),
  facts: new Map(rows.filter(r => typeof r[0] === 'number' && r[2]).map(([id, , series, studios = [], date = id, off]) => [id, { series, studios, date, ...(off && { off: true }) }])) });
const plan = (rows, o = empty(), m = none()) => { const { games, facts } = shelf(rows), p = planFranchises(games, facts, o, m); assert.ok(validOrganization(p.organization)); assert.ok(validMemory(p.memory)); return p; };
const shown = p => Object.fromEntries(p.organization.franchises.map(f => [f.name, f.gameIds.map(id => id.replace('steam:', '')).join()]));
const L = 'local:00000000-0000-4000-8000-00000000000';

test('acertos, erros e vazios', () => {
  const table = [
    ['franquia da Steam, pela data', [[1, 'Vale 2', ['Vale'], ['A'], 200], [2, 'Vale', ['VALE'], ['A'], 100]], { VALE: '2,1' }],
    ['nome da editora não é franquia', [[1, 'Caminhão Europa', ['Rota Software'], ['Rota Software']], [2, 'Caminhão América', ['Rota Software'], ['Rota Software']]], {}],
    ['nem com o nome um pouco diferente', [[1, 'Trem', ['Trilho Games'], ['Trilho Studios Ltd.']], [2, 'Barco', ['Trilho Games'], ['Trilho Studios Ltd.']]], {}],
    ['selo, assinatura e estúdio de outro jogo', [[1, 'Mar', ['EA Play', 'Casa Games', 'LuzStudios'], ['A']], [2, 'Céu', ['EA Play', 'Casa Games', 'LuzStudios'], ['A']], [3, 'Fogo', ['Lua Nova'], ['A']], [4, 'Água', ['Lua Nova'], ['A']], [5, 'Outro', [], ['Lua Nova']]], {}],
    ['a assinatura não esconde a franquia de verdade', [[1, 'Pista 1', ['EA Play', 'Pista Franchise'], ['A']], [2, 'Pista 2', ['Pista Franchise', 'EA Play'], ['A']]], { Pista: '1,2' }],
    ['teste fechado não conta', [[1, 'Vale', ['Vale'], ['A']], [2, 'Vale - Closed Beta', ['Vale'], ['A']]], {}],
    ['sem franquia, com título e estúdio iguais', [[1, 'Pista Azul 4', ['Pista'], ['A', 'M']], [2, 'Pista Verde', ['Pista'], ['A']], [3, 'Pista Azul 6', [], ['A']]], { Pista: '1,2,3' }],
    ['o primeiro sem franquia, o segundo com', [[1, 'Porta', [], ['V']], [2, 'Porta 2', ['Porta'], ['V']]], { Porta: '1,2' }],
    ['título igual de outro estúdio fica de fora', [[1, 'Porta 2', ['Porta'], ['V']], [2, 'Porta 3', ['Porta'], ['V']], [3, 'Porta', [], ['Z']]], { Porta: '1,2' }],
    ['dois grupos possíveis: nenhum', [[1, 'Lua 2', ['Lua A'], ['V']], [2, 'Lua A 1', ['Lua A'], ['V']], [3, 'Lua 3', ['Lua B'], ['V']], [4, 'Lua B 1', ['Lua B'], ['V']], [5, 'Lua', [], ['V']]], { 'Lua A': '1,2', 'Lua B': '3,4' }],
    ['duas franquias: a que tem mais jogos', [[1, 'Herói 1', ['Quadrinhos', 'Herói'], ['A']], [2, 'Herói 2', ['Herói'], ['A']], [3, 'Herói 3', ['Herói'], ['A']], [4, 'Vilão', ['Quadrinhos'], ['A']]], { Herói: '1,2,3' }],
    ['empate fica de fora', [[1, 'X1', ['P', 'Q'], ['A']], [2, 'X2', ['P', 'Q'], ['A']]], {}],
    ['um jogo só não vira franquia', [[1, 'Só', ['Só'], ['A']]], {}],
    ['o mesmo jogo em duas lojas conta uma vez', [[1, 'Só', ['Só'], ['A']], ['epic:so', 'Só']], {}],
    ['Epic e GOG com o nome igual ao de um da Steam', [[1, 'Só', ['Série'], ['A'], 10], [2, 'Só 2', ['Série'], ['A'], 20], ['epic:so', 'Só'], ['gog:12', 'Outro']], { Série: 'epic:so,1,2' }],
    ['demonstração e programa não contam', [[1, 'Vale', ['Vale'], ['A']], [2, 'Vale Demo', ['Vale'], ['A'], 5, true]], {}],
    ['Retrô e id estranho não entram', [['retro:abc', 'Vale'], [1, 'Vale 2', ['Vale'], ['A']]], {}],
    ['nada', [], {}],
  ];
  for (const [what, rows, want] of table) { const p = plan(rows); assert.deepEqual(shown(p), want, what); if (!Object.keys(want).length) assert.equal(p.organization.franchises.length, 0); }
  // Ocultos ficam de fora, e a ordem de chegada não muda o resultado.
  assert.deepEqual(shown(plan([[1, 'Vale', ['Vale'], ['A']], [2, 'Vale 2', ['Vale'], ['A']]], { ...empty(), hidden: ['steam:1'] })), {});
  const rows = [[1, 'Vale', ['Vale'], ['A'], 0], [2, 'Vale 2', ['vale™'], ['A'], 0], [3, 'Vale 10', ['Vale'], ['A'], 0]];
  assert.deepEqual(plan(rows).organization, plan([...rows].reverse()).organization); assert.deepEqual(shown(plan(rows)), { Vale: '1,2,3' });
  for (const [name, want] of [['Porta™ 2', 'porta'], ['Vale III: Game of the Year Edition', 'vale'], ['Vale 3 - Edição de Ouro', 'vale'], ['2048', '2048'], ['Bola 2K24', 'bola'], ['Vale 2: Episódio Um', 'vale 2 episodio um'], ['Vale Remastered', 'vale'], ["Vale Director's Cut", 'vale']]) assert.equal(baseTitle(name), want, name);
});

test('só pelo título: nunca cria, só sugere; a resposta é lembrada', () => {
  const two = [['epic:a', 'Rio'], ['gog:2', 'Rio 2']], p = plan(two);
  assert.equal(p.organization.franchises.length, 0); assert.equal(p.suggestions.length, 1); assert.deepEqual([p.suggestions[0].name, p.suggestions[0].gameIds], ['Rio', ['epic:a', 'gog:2']]);
  assert.equal(plan(two, empty(), { made: {}, no: [franchiseId('rio')] }).suggestions.length, 0);
  assert.equal(plan([[1, 'Rio', [], ['A']], [2, 'Rio 2', [], ['B']]]).suggestions.length, 0, 'estúdios diferentes');
  assert.equal(plan([[1, 'Rio', [], ['A']], [2, 'Rio 2', [], ['A']]]).suggestions.length, 1);
  assert.deepEqual(plan([[1, 'Rio', ['Rio'], ['A']], ['epic:b', 'Rio 2']]).suggestions[0].gameIds, ['steam:1', 'epic:b'], 'um da Steam com um de fora');
  const q = plan([[1, 'Rio', ['Rio'], ['A']], [2, 'Rio 2', ['Rio'], ['A']], [L + '1', 'Rio 3']]); assert.deepEqual(shown(q), { Rio: '1,2' }); assert.deepEqual([q.suggestions[0].franchise, q.suggestions[0].gameIds], [franchiseId('rio'), [L + '1']]);
});

test('franquia feita à mão nunca muda, só ganha sugestão', () => {
  const mine = { id: 'series:00000000-0000-4000-8000-000000000001', name: 'Meu Vale', gameIds: ['steam:2', 'steam:1'] }, o = { ...empty(), franchises: [mine] };
  const rows = [1, 2, 3].map(n => [n, 'Vale ' + n, ['Vale'], ['A']]), p = plan(rows, o);
  assert.equal(p.organization, o); assert.deepEqual(p.suggestions.map(s => [s.franchise, s.gameIds]), [[mine.id, ['steam:3']]]);
  assert.equal(plan(rows, o, { made: {}, no: [mine.id + '|steam:3'] }).suggestions.length, 0);
  assert.equal(plan(rows, { ...empty(), franchises: [{ ...mine, name: 'vale', gameIds: [] }] }).organization.franchises.length, 1, 'mesmo nome');
  // Uma lista misturada da pessoa não impede a do robô.
  assert.equal(plan([...rows, [9, 'Outro', [], ['Z']]], { ...empty(), franchises: [{ ...mine, gameIds: ['steam:1', 'steam:9'] }] }).created.length, 1);
});

test('jogo novo: na data certa, ou no fim se a pessoa mudou a ordem; renomeada continua a mesma', () => {
  const old = [[1, 'Vale', ['Vale'], ['A'], 100], [3, 'Vale 3', ['Vale'], ['A'], 300]], more = [...old, [2, 'Vale 2', ['Vale'], ['A'], 200]], first = plan(old), f = first.organization.franchises[0];
  assert.deepEqual(shown(plan(more, first.organization, first.memory)), { Vale: '1,2,3' });
  const turned = { ...first.organization, franchises: [{ ...f, name: 'Do meu jeito', gameIds: ['steam:3', 'steam:1'] }] }, p = plan(more, turned, first.memory);
  assert.deepEqual(shown(p), { 'Do meu jeito': '3,1,2' }); assert.equal(noticeText(p.created, p.added), 'Coloquei 1 jogo novo em Do meu jeito.');
  assert.equal(noticeText(first.created, first.added), 'Criei 1 franquia com 2 jogos.');
  // Sobrou um: ela fica.
  assert.equal(plan([old[0]], first.organization, first.memory).organization.franchises.length, 1);
  // Apagada: não volta, nem com jogo novo.
  const gone = plan(more, empty(), first.memory); assert.equal(gone.organization.franchises.length, 0); assert.equal(gone.suggestions.length, 0);
  // Jogo tirado: não volta, e o novo entra.
  assert.deepEqual(shown(plan(more, { ...empty(), franchises: [{ ...f, gameIds: ['steam:1'] }] }, first.memory)), { Vale: '1,2' });
});

// ---- com arquivos ----
const APPS = [[1, 'Vale', 'Vale', 'A', 100], [2, 'Vale 2', 'Vale', 'A', 200], [3, 'Vale 3', 'Vale', 'A', 300], [4, 'Rio', 'Rio', 'B', 100], [5, 'Rio 2', 'Rio', 'B', 200]];
async function setup(t, apps = APPS) {
  const w = world(), c = { w, on: true, playing: false, changes: 0, games: ids => ids.map(id => ({ id: 'steam:' + id, name: apps.find(a => a[0] === id)?.[1] ?? 'Jogo ' + id })) }; t.after(w.end);
  w.put('steam/appcache/appinfo.vdf', appinfo(apps));
  c.open = async () => { c.catalog = new CatalogStore(w.dir); await c.catalog.load(); c.robot = new FranchiseRobot({ file: w.at('franquias.json'), catalog: c.catalog, steam: () => c.nowhere ? null : w.at('steam'), now: () => c.now ?? Date.now(), enabled: () => c.on, playing: () => c.playing, changed: () => c.changes++ }); };
  c.list = () => shown({ organization: c.catalog.organization }); await c.open(); return c;
}

test('cria com aviso, desfaz e não refaz; sem jogo novo não lê nada', async t => {
  const c = await setup(t), notice = await c.robot.offer(c.games([1, 2, 4, 5]));
  assert.equal(notice.text, 'Criei 2 franquias com 4 jogos.'); assert.deepEqual(c.list(), { Rio: '4,5', Vale: '1,2' }); assert.equal(c.changes, 1);
  // Sem novidade: nem a Steam, nem o catálogo. Vale também depois de abrir de novo.
  const file = c.w.at('steam/appcache/appinfo.vdf'), bytes = fs.readFileSync(file), before = c.w.read('catalog.json'); fs.rmSync(file); await c.open();
  assert.equal(await c.robot.offer(c.games([5, 1, 2])), null); assert.equal(c.w.read('catalog.json'), before); assert.equal(c.changes, 1);
  fs.writeFileSync(file, bytes);
  const more = await c.robot.offer(c.games([1, 2, 3, 4, 5])); assert.equal(more.text, 'Coloquei 1 jogo novo em Vale.'); await assert.rejects(c.robot.undo('outro'), /desfeito/);
  await c.robot.undo(more.id); assert.deepEqual(c.list(), { Rio: '4,5', Vale: '1,2' }); await assert.rejects(c.robot.undo(more.id), /desfeito/);
  fs.rmSync(c.w.at('franquias.json')); await c.open(); assert.equal(await c.robot.offer(c.games([1, 2, 3, 4, 5])), null, 'cache apagado: lê de novo e respeita o que foi desfeito');
});

test('desligado, com jogo aberto ou só para leitura: espera e não perde o jogo novo', async t => {
  const c = await setup(t); c.on = false; assert.equal(await c.robot.offer(c.games([1, 2])), null); c.on = true; c.playing = true; assert.equal(await c.robot.offer(c.games([1, 2])), null); assert.equal(c.w.has('franquias.json'), false);
  c.playing = false; assert.ok(await c.robot.offer(c.games([1, 2])));
  c.w.put('catalog.json', '{'); await c.open(); assert.equal(await c.robot.offer(c.games([1, 2, 3])), null); assert.equal(c.w.read('catalog.json'), '{');
});

test('cache quebrado, Steam ausente e appinfo estranho não derrubam nada', async t => {
  const c = await setup(t);
  for (const bad of ['{', 'null', '{"version":2}', '{"version":1,"seen":[1,"x"],"facts":{"1":{"series":"x"},"2":null}}']) { c.w.put('franquias.json', bad); await c.open(); await c.robot.offer(c.games([1, 2])); assert.deepEqual(c.list(), { Vale: '1,2' }, bad); }
  const d = await setup(t); d.nowhere = true; assert.equal(await d.robot.offer(d.games([1, 2])), null); assert.equal((await d.robot.suggestions()).length, 1);
  // A Steam apareceu: o próximo jogo novo traz os outros junto.
  d.nowhere = false; assert.equal((await d.robot.offer(d.games([1, 2, 3]))).text, 'Criei 1 franquia com 3 jogos.');
  const e = await setup(t); e.w.put('steam/appcache/appinfo.vdf', 'lixo'); assert.equal(await e.robot.offer(e.games([1, 2])), null);
});

test('sugestões: aceitar cria ou junta, recusar não pergunta de novo', async t => {
  const c = await setup(t), games = [...c.games([1, 2]), { id: 'epic:v', name: 'Vale 9' }, { id: 'gog:1', name: 'Mar' }, { id: 'gog:2', name: 'Mar 2' }, { id: 'gog:3', name: 'Sol' }, { id: 'gog:4', name: 'Sol 2' }];
  await c.robot.offer(games); const list = await c.robot.suggestions(), of = name => list.find(s => s.name === name); assert.equal(list.length, 3);
  await c.robot.answer(of('Vale').id, true); await c.robot.answer(of('Mar').id, true); await c.robot.answer(of('Sol').id, false); assert.deepEqual(c.list(), { Vale: '1,2,epic:v', Mar: 'gog:1,gog:2' });
  assert.equal((await c.robot.suggestions()).length, 0); await assert.rejects(c.robot.answer(of('Sol').id, true), /não vale mais/); await assert.rejects(c.robot.answer('x', 'sim'), /inválida/);
  // Tirou o que tinha aceitado: nem volta, nem é sugerido.
  const o = c.catalog.organization; await c.catalog.saveOrganization({ ...o, franchises: o.franchises.map(f => ({ ...f, gameIds: f.gameIds.filter(id => id !== 'epic:v') })) }, o); assert.equal((await c.robot.suggestions()).length, 0);
});

test('tela aberta grava por cima: o robô e a pessoa ficam os dois', async t => {
  const c = await setup(t), before = c.catalog.organization; await c.robot.offer(c.games([1, 2]));
  // A tela ainda mostrava tudo vazio.
  const mine = { id: 'series:00000000-0000-4000-8000-000000000009', name: 'Minha', gameIds: ['steam:4'] };
  const saved = await c.catalog.saveOrganization({ ...before, titles: { 'steam:1': 'Outro' }, franchises: [mine] }, before); assert.deepEqual(saved, c.catalog.organization);
  assert.deepEqual(c.list(), { Minha: '4', Vale: '1,2' }); assert.equal(saved.titles['steam:1'], 'Outro');
  // Renomeou com a lista antiga enquanto entrava um jogo.
  const old = c.catalog.organization; await c.robot.offer(c.games([1, 2, 3])); await c.catalog.saveOrganization({ ...old, franchises: old.franchises.map(f => f.name === 'Vale' ? { ...f, name: 'V' } : f) }, old); assert.deepEqual(c.list(), { Minha: '4', V: '1,2,3' });
  // Apagou com a lista antiga: apagada fica, e o robô não refaz.
  const o = c.catalog.organization; await c.catalog.saveOrganization({ ...o, franchises: [mine] }, old); assert.deepEqual(c.list(), { Minha: '4' });
  await c.open(); fs.rmSync(c.w.at('franquias.json')); assert.equal(await c.robot.offer(c.games([1, 2, 3])), null); assert.deepEqual(c.list(), { Minha: '4' });
  // Jogo que a pessoa pôs na franquia do robô e depois tirou.
  const d = await setup(t); await d.robot.offer(d.games([1, 2])); const with3 = (o, ids) => ({ ...o, franchises: o.franchises.map(f => ({ ...f, gameIds: ids })) }); let p = d.catalog.organization;
  p = await d.catalog.saveOrganization(with3(p, ['steam:1', 'steam:2', 'steam:3']), p); await d.catalog.saveOrganization(with3(p, ['steam:1', 'steam:2']), p); assert.equal(await d.robot.offer(d.games([1, 2, 3])), null); assert.deepEqual(d.list(), { Vale: '1,2' });
});

test('dois PCs da mesma conta: o que foi apagado ou tirado em um não volta pelo outro', async t => {
  const a = await setup(t), b = await setup(t), V = franchiseId('vale'), data = c => pick(c.catalog.accountState), names = d => Object.fromEntries(d.organization.franchises.map(f => [f.name, f.gameIds.join()]));
  await a.robot.offer(a.games([1, 2, 3, 4, 5])); const first = data(a);
  const edit = (c, fn) => { const o = c.catalog.organization; return c.catalog.saveOrganization({ ...o, franchises: o.franchises.flatMap(fn) }, o); };
  await edit(a, f => f.id === V ? [{ ...f, gameIds: ['steam:1', 'steam:3'] }] : []);
  // O segundo PC fez as mesmas franquias antes de conhecer a conta.
  await b.robot.offer(b.games([1, 2, 4, 5]));
  for (const m of [joinData(undefined, data(b), data(a)), joinData(undefined, data(a), data(b))]) assert.deepEqual(names(m), { Vale: 'steam:1,steam:3' });
  const merged = joinData(undefined, data(b), data(a)); await b.catalog.updateAccount(c => place(c, merged)); fs.rmSync(b.w.at('franquias.json')); await b.open(); assert.equal(await b.robot.offer(b.games([1, 2, 3, 4, 5])), null); assert.deepEqual(b.list(), { Vale: '1,3' });
  // Já em dia: um apaga enquanto o robô do outro põe um jogo.
  const base = structuredClone(first), del = structuredClone(first), add = structuredClone(first); del.organization.franchises = []; const f = add.organization.franchises.find(x => x.id === V); f.gameIds.push('steam:99'); add.franchiseMemory.made[V].push('steam:99');
  for (const m of [joinData(base, del, add), joinData(base, add, del)]) assert.deepEqual(names(m), {});
  // A pessoa devolveu um jogo em um PC: o outro, que só sabia da retirada, não tira de novo.
  const now = data(a), back = structuredClone(now); back.organization.franchises[0].gameIds.push('steam:2'); for (const m of [joinData(now, now, back), joinData(now, back, now)]) assert.deepEqual(names(m), { Vale: 'steam:1,steam:3,steam:2' });
  // Conta e catálogo antigos, sem a memória, e memória estragada.
  const old = structuredClone(first); delete old.franchiseMemory; assert.doesNotThrow(() => place(a.catalog.accountState, joinData(undefined, old, first)));
  for (const bad of [[], { made: { x: [] } }, { made: { [V]: ['C:/x'] } }, { made: {}, no: [1] }, { made: {}, outro: 1 }]) assert.throws(() => place(a.catalog.accountState, { ...first, franchiseMemory: bad }));
});

test('biblioteca de 6 mil jogos: decidir é rápido', () => {
  const rows = Array.from({ length: 6000 }, (_, i) => [i + 1, `Série ${i >> 2} parte ${i % 4 + 1}`, i % 3 ? ['Série ' + (i >> 2)] : [], ['Casa ' + (i >> 2) % 50]]), at = performance.now(), p = plan(rows), ms = performance.now() - at;
  assert.ok(p.created.length > 1000); assert.ok(ms < 1500, ms + ' ms');
});

test('backup leva a memória, e quem atualiza começa com o robô ligado', async t => {
  const a = await setup(t); await a.robot.offer(a.games([1, 2])); const data = JSON.parse(JSON.stringify(portable(a.catalog.backupState())));
  assert.deepEqual(data.organization, a.catalog.organization); assert.deepEqual(data.franchiseMemory, a.catalog.franchiseMemory); assert.ok(validMemory(data.franchiseMemory)); assert.deepEqual(portable(data), data);
  assert.equal(normalizeSettings({}).autoFranchises, true); assert.equal(normalizeSettings({ autoFranchises: false }).autoFranchises, false); assert.equal(normalizeSettings({ autoFranchises: 'x' }).autoFranchises, true);
});

test('desfazer só vale para a franquia que ninguém mexeu, mesmo que ela tenha voltado a ficar igual', async t => {
  const V = franchiseId('vale'), games = c => c.games([1, 2, 4, 5]);
  const edits = {
    renomear: f => ({ ...f, name: 'Meu Vale' }), reordenar: f => ({ ...f, gameIds: [...f.gameIds].reverse() }), 'tirar um jogo': f => ({ ...f, gameIds: f.gameIds.slice(1) }), 'pôr um jogo': f => ({ ...f, gameIds: [...f.gameIds, 'steam:3'] }),
  };
  for (const [name, fn] of Object.entries(edits)) for (const back of [false, true]) {
    const c = await setup(t), notice = await c.robot.offer(games(c)), first = c.catalog.organization, change = async fn => { const o = c.catalog.organization; await c.catalog.saveOrganization({ ...o, franchises: o.franchises.map(f => f.id === V ? fn(f) : f) }, o); };
    await change(fn); if (back) await change(() => first.franchises.find(f => f.id === V));
    const left = c.catalog.organization.franchises.find(f => f.id === V), text = await c.robot.undo(notice.id);
    assert.deepEqual(c.catalog.organization.franchises, [left], name + (back ? ' e voltar' : '')); assert.equal(text, `Desfiz o resto. Mantive ${left.name} como está, porque você já mudou essa franquia.`);
  }
  // Mexeu em todas: nada é desfeito, e o menu deixa de oferecer. Uma troca em outra coisa não atrapalha.
  const d = await setup(t), n = await d.robot.offer(games(d)); let o = d.catalog.organization; assert.equal((await d.robot.state()).last.id, n.id);
  await d.catalog.saveOrganization({ ...o, franchises: o.franchises.map(f => ({ ...f, name: f.name + '!' })) }, o); assert.equal((await d.robot.state()).last, null);
  assert.equal(await d.robot.undo(n.id), 'Mantive Rio! e Vale! como está, porque você já mudou essas franquias.'.replace('como está', 'como estão')); assert.deepEqual(d.list(), { 'Rio!': '4,5', 'Vale!': '1,2' });
  const e = await setup(t), m = await e.robot.offer(games(e)); o = e.catalog.organization; await e.catalog.saveOrganization({ ...o, titles: { 'steam:1': 'Outro' } }, o); assert.match(await e.robot.undo(m.id), /^Desfeito/); assert.deepEqual(e.list(), {});
  // Jogo novo posto pelo robô em franquia que a pessoa mudou depois.
  const g = await setup(t); await g.robot.offer(g.games([1, 2])); const k = await g.robot.offer(g.games([1, 2, 3])); o = g.catalog.organization; await g.catalog.saveOrganization({ ...o, franchises: [edits.reordenar(o.franchises[0])] }, o);
  assert.match(await g.robot.undo(k.id), /^Mantive Vale/); assert.deepEqual(g.list(), { Vale: '3,2,1' });
});

test('franquia feita à mão e apagada não volta: nem criada, nem completada, nem sugerida', async t => {
  const apps = [...APPS, [6, 'Vale 4', 'Vale', 'A', 400], [7, 'Vale 5', 'Vale', 'A', 500]], M = 'series:00000000-0000-4000-8000-000000000001';
  const drop = async (c, f, rename) => { let o = c.catalog.organization; await c.catalog.saveOrganization({ ...o, franchises: [...o.franchises, f] }, o); if (rename) { o = c.catalog.organization; await c.catalog.saveOrganization({ ...o, franchises: o.franchises.map(x => x.id === f.id ? { ...x, name: rename } : x) }, o); }
    o = c.catalog.organization; await c.catalog.saveOrganization({ ...o, franchises: o.franchises.filter(x => x.id !== f.id) }, o); };
  for (const [name, f, rename] of [['mesmo nome', { id: M, name: 'Vale', gameIds: ['steam:1', 'steam:2'] }], ['vazia, só o nome', { id: M, name: 'Vale', gameIds: [] }], ['nome mudado antes', { id: M, name: 'Vale', gameIds: ['steam:1', 'steam:2'] }, 'Os favoritos']]) {
    const c = await setup(t, apps); await drop(c, f, rename); assert.equal(await c.robot.offer(c.games([1, 2])), null, name); assert.deepEqual(c.list(), {}); assert.deepEqual(await c.robot.suggestions(), [], name);
    // Jogos novos da mesma série, mesmo sem os antigos por perto e depois de abrir de novo.
    await c.open(); assert.equal(await c.robot.offer(c.games([3, 6, 7])), null, name); assert.deepEqual(c.list(), {}); assert.deepEqual(await c.robot.suggestions(), [], name);
    // Uma parecida da pessoa não recebe de volta o que ela apagou.
    const o = c.catalog.organization; await c.catalog.saveOrganization({ ...o, franchises: [{ id: M.slice(0, -1) + '2', name: 'Vale', gameIds: ['steam:3'] }] }, o); await c.robot.offer(c.games([1, 2, 3, 6])); assert.ok(!(await c.robot.suggestions()).some(s => s.gameIds.some(id => f.gameIds.includes(id))), name);
  }
  // Sem dados da Steam, só pelo título.
  const d = await setup(t, []), rio = [['epic:a', 'Rio'], ['gog:2', 'Rio 2'], ['gog:3', 'Rio 3'], ['gog:4', 'Rio 4']].map(([id, name]) => ({ id, name })); await drop(d, { id: M, name: 'Água', gameIds: ['epic:a', 'gog:2'] }); await d.robot.offer(rio.slice(0, 2)); assert.deepEqual(await d.robot.suggestions(), []); await d.robot.offer(rio); assert.deepEqual(await d.robot.suggestions(), []);
  // Uma lista misturada apagada não impede as franquias dos jogos dela.
  const e = await setup(t); await drop(e, { id: M, name: 'Jogar depois', gameIds: ['steam:1', 'steam:4'] }); await e.robot.offer(e.games([1, 2, 4, 5])); assert.deepEqual(e.list(), { Rio: '4,5', Vale: '1,2' });
  // Apagada a do robô, um título parecido que chega depois também não é sugerido.
  const g = await setup(t), late = [{ id: 'gog:8', name: 'Vale 8' }, { id: 'gog:9', name: 'Vale 9' }]; await g.robot.offer(g.games([1, 2])); const o = g.catalog.organization; await g.catalog.saveOrganization({ ...o, franchises: [] }, o); await g.robot.offer([...g.games([1, 2]), ...late]); assert.deepEqual([g.list(), await g.robot.suggestions()], [{}, []]);
  // Vai para o outro PC da conta e para o backup.
  const h = await setup(t), i = await setup(t); await drop(h, { id: M, name: 'Vale', gameIds: ['steam:1', 'steam:2'] }); const merged = joinData(undefined, pick(i.catalog.accountState), pick(h.catalog.accountState)); await i.catalog.updateAccount(c => place(c, merged)); await i.robot.offer(i.games([1, 2, 3])); assert.deepEqual(i.list(), {});
  assert.ok(portable(h.catalog.backupState()).franchiseMemory.gone[M]); for (const gone of [{ x: { name: 'a', gameIds: [] } }, { [M]: { name: '', gameIds: [] } }, { [M]: { name: 'a', gameIds: ['C:/x'] } }, []]) assert.equal(validMemory({ made: {}, gone }), false);
});

test('dados da Steam que não abrem: os jogos continuam novos, e a leitura espera antes de repetir', async t => {
  for (const broken of ['lixo', null]) {
    const c = await setup(t), file = c.w.at('steam/appcache/appinfo.vdf'), good = fs.readFileSync(file); c.now = 1e12; if (broken) fs.writeFileSync(file, broken); else fs.rmSync(file);
    assert.equal(await c.robot.offer(c.games([1, 2])), null); assert.equal(c.w.has('franquias.json'), false);
    // Voltou a abrir: só depois da espera, ou ao abrir o launcher de novo.
    fs.writeFileSync(file, good); c.now += 60_000; assert.equal(await c.robot.offer(c.games([1, 2])), null); c.now += 10 * 60_000; assert.ok(await c.robot.offer(c.games([1, 2]))); assert.deepEqual(c.list(), { Vale: '1,2' });
    assert.equal(await c.robot.offer(c.games([1, 2])), null);
  }
});

test('apagar uma lista pessoal não bloqueia a franquia de um jogo dela', async t => {
  const apps = [...APPS, [6, 'Rio 3', 'Rio', 'B', 300]], M = 'series:00000000-0000-4000-8000-000000000001', V = franchiseId('vale'), R = franchiseId('rio');
  const drop = async (c, name, ids) => { const o = c.catalog.organization; await c.catalog.saveOrganization({ ...o, franchises: [...o.franchises, { id: M, name, gameIds: ids.map(id => 'steam:' + id) }] }, o); const p = c.catalog.organization; await c.catalog.saveOrganization({ ...p, franchises: p.franchises.filter(f => f.id !== M) }, p); };
  const made = c => Object.keys(c.catalog.franchiseMemory.made);
  // Um de Vale e três de Rio, com só Vale carregado: a conta é sobre os quatro.
  const a = await setup(t, apps); await drop(a, 'Zerar depois', [1, 4, 5, 6]); assert.ok(await a.robot.offer(a.games([1, 2]))); assert.deepEqual(a.list(), { Vale: '1,2' });
  await a.robot.offer(a.games([1, 2, 3, 4, 5, 6])); assert.deepEqual(a.list(), { Vale: '1,2,3' }, 'a de Rio foi a maior parte da lista');
  // Lista de um jogo só, com outro nome, e metade certa: não bloqueiam.
  const b = await setup(t, apps); await drop(b, 'Meus', [1]); await b.robot.offer(b.games([1, 2])); assert.deepEqual(b.list(), { Vale: '1,2' });
  const c = await setup(t, apps); await drop(c, 'Meio a meio', [1, 2, 4, 5]); await c.robot.offer(c.games([1, 2, 4, 5])); assert.deepEqual(c.list(), { Rio: '4,5', Vale: '1,2' });
  // Nome igual bloqueia sempre, com qualquer jogo dentro.
  for (const ids of [[], [1], [4, 5, 6]]) { const d = await setup(t, apps); await drop(d, 'Vale', ids); await d.robot.offer(d.games([1, 2, 3])); assert.deepEqual(d.list(), {}, String(ids)); }
  // Parte da lista ainda não carregou: bloqueia agora, sem gravar. Com tudo carregado, grava.
  const e = await setup(t, apps); await drop(e, 'Zerar depois', [1, 2, 6]); await e.robot.offer(e.games([1, 2])); assert.deepEqual([e.list(), made(e)], [{}, []]);
  await e.robot.offer(e.games([1, 2, 6])); assert.deepEqual([e.list(), made(e)], [{}, [V]]); assert.ok(!made(e).includes(R));
  // Jogo que cabe em duas franquias muda de grupo conforme a biblioteca: também não grava.
  const x = id => [id, 'Jogo ' + id, ['Vale', 'Herói'], ['A']], o = empty(), gone = { made: {}, gone: { [M]: { name: 'Lista', gameIds: ['steam:1', 'steam:2'] } } };
  const early = plan([x(1), x(2), [3, 'Herói 3', ['Herói'], ['A']]], o, gone); assert.deepEqual([shown(early), early.memory.made], [{}, {}]);
});

test('revisão: apagar à mão vale mesmo quando o robô do outro PC já criou o grupo antes da primeira sincronização', async t => {
  const b = await setup(t);
  await b.robot.offer(b.games([1, 2, 4, 5]));
  const other = pick(b.catalog.accountState);
  for (const [name, ids, block] of [
    ['Vale', [], true], ['Preferidos', [1, 2, 3], true], ['Preferidos', [1, 2, 3, 6], false], ['Preferidos', [1], false],
  ]) {
    const a = await setup(t), id = 'series:00000000-0000-4000-8000-000000000001';
    await a.catalog.saveOrganization({ ...empty(), franchises: [{ id, name, gameIds: ids.map(i => 'steam:' + i) }] });
    await a.catalog.saveOrganization(empty(), a.catalog.organization);
    const mine = pick(a.catalog.accountState);
    for (const m of [joinData(undefined, mine, other), joinData(undefined, other, mine)]) {
      assert.deepEqual(shown(m), block ? { Rio: '4,5' } : { Rio: '4,5', Vale: '1,2' });
      assert.ok(m.franchiseMemory.gone[id]);
    }
    // Já sincronizada como apagada e trazida de volta, por exemplo por um backup: fica.
    if (block && ids.length) { const V = franchiseId('vale'), f = { id: V, name: 'Vale', gameIds: ['steam:1', 'steam:2'] }, base = { ...structuredClone(other), organization: empty(), franchiseMemory: { made: { [V]: f.gameIds }, gone: { [V]: { name: f.name, gameIds: f.gameIds } } } }, back = { ...structuredClone(base), organization: { ...empty(), franchises: [f] } };
      for (const m of [joinData(base, back, base), joinData(base, base, back)]) assert.deepEqual(shown(m), { Vale: '1,2' }); }
    // A pessoa já tinha trocado o nome da que o robô fez: é organização dela.
    const renamed = structuredClone(other); renamed.organization.franchises.find(f => f.name === 'Vale').name = 'Do meu jeito';
    for (const m of [joinData(undefined, mine, renamed), joinData(undefined, renamed, mine)]) assert.deepEqual(shown(m), { Rio: '4,5', 'Do meu jeito': '1,2' });
    // Qualquer mudança dela na franquia também poupa: outra ordem, jogo do Retrô, jogo tirado. Vale mesmo com a recusa já gravada pelo robô deste PC.
    const V = franchiseId('vale'), mark = structuredClone(mine); mark.franchiseMemory = { ...mark.franchiseMemory, made: { ...mark.franchiseMemory.made, [V]: [] } };
    for (const [change, want] of [[l => [...l].reverse(), '2,1'], [l => [...l, 'retro:' + 'a'.repeat(16)], '1,2,retro:' + 'a'.repeat(16)], [l => l.slice(1), '2'], [l => l, block ? undefined : '1,2']]) {
      const x = structuredClone(other), f = x.organization.franchises.find(f => f.id === V); f.gameIds = change(f.gameIds); x.franchiseMemory.made[V] = [...new Set([...x.franchiseMemory.made[V], ...f.gameIds])];
      for (const m of [joinData(undefined, mine, x), joinData(undefined, x, mine)]) assert.equal(shown(m).Vale, want);
      const now = want === '1,2' ? undefined : want;
      for (const m of [joinData(undefined, mark, x), joinData(undefined, x, mark)]) { assert.equal(shown(m).Vale, now); assert.equal(shown(joinData(m, m, m)).Vale, now); }
    }
    const manual = { ...other, franchiseMemory: none() };
    assert.deepEqual(shown(joinData(undefined, mine, manual)), { Rio: '4,5', Vale: '1,2' });
  }
});
