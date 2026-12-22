// Revistas, guias e manuais: busca só de itens abertos, redirecionamento preso ao archive.org, download em ordem e limites.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');

const mod = {};
new Function('module', 'require', buildSync({ entryPoints: ['src/main/reading.ts'], bundle: true, platform: 'node', write: false, external: ['electron'] })
  .outputFiles[0].text)(mod, id => id === 'electron' ? {} : require(id));
const { Reading } = mod.exports;

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jMhkAAAAASUVORK5CYII=', 'base64');
const page = n => new Response(Buffer.concat([PNG, Buffer.from([n])]));
const docs = list => Response.json({ response: { numFound: list.length, docs: list } });
function setup(route, retro = { games: [], manuals: {} }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reading-'));
  const calls = [], trashed = [], manuals = [];
  const reading = new Reading(path.join(dir, 'reading'), {
    catalog: { retro, saveRetroManual: async (id, file) => { manuals.push([id, file]); } },
    fetch: async (url, init) => { calls.push(url); assert.equal(init.redirect, 'manual'); return route(new URL(url)); },
    playing: () => false, changed: () => {}, trash: async d => { trashed.push(d); }, pause: 1,
  });
  return { reading, dir, calls, trashed, manuals };
}
const archive = (scans, last, extra = {}) => url => {
  if (url.pathname === '/advancedsearch.php') return docs([{ identifier: 'np_1', title: 'Nintendo Power #1', year: 1988, imagecount: last }, { identifier: '../fora', title: 'x' }]);
  if (url.pathname.startsWith('/metadata/')) return Response.json({ metadata: { collection: ['magazine_rack'], ...extra }, files: scans });
  const n = Number(/\/n(\d+)_/.exec(url.pathname)[1]);
  // O servidor repete a última página para números além do fim.
  return url.hostname === 'archive.org' ? new Response(null, { status: 302, headers: { location: 'https://ia1.us.archive.org' + url.pathname } }) : page(Math.min(n, last - 1));
};

test('baixa uma revista em ordem, para no fim real e guarda a página lida', async () => {
  const { reading, dir, calls, trashed } = setup(archive([{ name: 'edição 1_jp2.zip', filecount: '6' }], 5));
  const { items } = await reading.search('magazine', 'Nintendo Power', 1, true);
  assert.equal(items.length, 1, 'identificador estranho fica de fora');
  assert.match(decodeURIComponent(calls[0]), /NOT access-restricted-item:true AND NOT collection:\(inlibrary OR printdisabled OR lendinglibrary\)/);
  assert.match(decodeURIComponent(calls[0]), /language:\(por/);
  assert.deepEqual(await reading.start(items[0].token), {});
  await reading.idle();
  const [item] = await reading.list();
  assert.equal(item.pages, 5);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'reading', item.id)), ['0001.jpg', '0002.jpg', '0003.jpg', '0004.jpg', '0005.jpg']);
  assert.equal(fs.readdirSync(path.join(dir, 'reading')).some(n => n.endsWith('.part')), false);
  await reading.page(item.id, 3);
  await assert.rejects(reading.page(item.id, 5));
  assert.equal((await reading.list())[0].page, 3);
  assert.equal((await reading.serve(new URL(`gameimg://reading/page/${item.id}/5`))).status, 200);
  assert.equal((await reading.serve(new URL(`gameimg://reading/page/${item.id}/6`))).status, 404);
  assert.equal((await reading.search('magazine', 'Nintendo Power', 1, false)).items[0].owned, undefined);
  await assert.rejects(reading.start(items[0].token), /já foi baixada/);
  await reading.remove(item.id);
  assert.equal(trashed.length, 1);
  assert.deepEqual(await reading.list(), []);
});

test('publicação com várias edições pede a escolha; páginas iguais no meio não encerram', async () => {
  const { reading } = setup(url => {
    if (url.pathname.includes('/page/')) return page([0, 1, 1, 2, 3, 4, 5, 6][Number(/\/n(\d+)_/.exec(url.pathname)[1])]);
    return archive([{ name: 'Ação 2_jp2.zip', filecount: 3 }, { name: 'Ação 1_jp2.zip', filecount: 8 }], 8)(url);
  });
  const { items } = await reading.search('magazine', '', 1, false);
  const { parts } = await reading.start(items[0].token);
  assert.deepEqual(parts.map(p => p.title), ['Ação 1', 'Ação 2']);
  await reading.start(parts[0].token);
  await reading.idle();
  assert.equal((await reading.list())[0].pages, 8);
});

test('recusa item restrito e servidor de fora, e uma página perdida no meio não vira revista incompleta', async () => {
  const locked = setup(archive([{ name: 'a_jp2.zip', filecount: 4 }], 4, { collection: ['inlibrary'] }));
  await assert.rejects(locked.reading.start((await locked.reading.search('guide', 'zelda', 1, false)).items[0].token), /não está aberta/);
  const away = setup(url => url.pathname.includes('/page/') ? new Response(null, { status: 302, headers: { location: 'https://archive.org.evil.example/x' } }) : archive([{ name: 'a_jp2.zip', filecount: 4 }], 4)(url));
  await away.reading.start((await away.reading.search('guide', 'zelda', 1, false)).items[0].token);
  await away.reading.idle();
  assert.match(away.reading.status().message, /Não foi possível/);
  assert.equal(away.calls.some(c => c.includes('evil')), false);
  const lost = setup(url => /\/n4_/.test(url.pathname) ? new Response(null, { status: 404 }) : archive([{ name: 'a_jp2.zip', filecount: 20 }], 20)(url));
  await lost.reading.start((await lost.reading.search('guide', 'zelda', 1, false)).items[0].token);
  await lost.reading.idle();
  assert.deepEqual(await lost.reading.list(), []);
  assert.deepEqual(fs.readdirSync(path.join(lost.dir, 'reading')), []);
});

test('manual do jogo vem da coleção do console e fica ligado ao jogo', async () => {
  const game = { id: 'a'.repeat(16), system: 'snes', title: 'Chrono Trigger', path: 'C:\\roms\\Chrono Trigger (USA).sfc', tags: [] };
  const { reading, manuals, calls } = setup(archive([{ name: 'Chrono Trigger (USA)_jp2.zip', filecount: 4 }, { name: 'Outro (USA)_jp2.zip', filecount: 4 }], 3), { games: [game], manuals: {}, meta: {} });
  const { items } = await reading.manuals(game.id);
  assert.equal(items[0].title, 'Chrono Trigger (USA)');
  assert.equal(items.filter(i => /Outro/.test(i.title)).length, 0);
  await reading.start(items[0].token);
  await reading.idle();
  assert.equal(manuals[0][0], game.id);
  assert.equal(fs.readdirSync(manuals[0][1]).length, 3);
  assert.deepEqual(await reading.list(), [], 'manual não entra na estante de revistas');
  assert.ok(calls.some(c => c.includes('/download/SNESManuals/Chrono%20Trigger%20(USA)/page/n0_w1400.jpg')));
});
