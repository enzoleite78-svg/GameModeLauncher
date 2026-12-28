// Apoio dos testes de ROMs do Drive: um launcher de mentira, sem interface, ligado ao Drive de mentira.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { load, world } = require('./cloud-kit.cjs'), { drive, KEY } = require('./drive-kit.cjs');
const { DriveRoms, CatalogStore, scanSystem, readTitle, S } = (() => {
  const all = load(['driveRoms', 'catalog', 'retroScan', 'wiiu', '../shared/driveRoms']);
  return { ...all, S: all };
})();
const md5 = b => crypto.createHash('md5').update(b).digest('hex');
const big = (n, seed = 1) => { const b = Buffer.alloc(n); for (let i = 0; i < n; i++) b[i] = i * 31 + seed + (i >> 8); return b; };
const until = async (fn, what = 'condição', ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('Tempo esgotado: ' + what); await new Promise(r => setTimeout(r, 15)); } };

/** Um launcher de mentira ligado ao Drive de mentira. `open()` abre de novo, como depois de fechar. */
async function setup(t, { volumes, digests = {}, enter = true, embeddedKey = '', suggest } = {}) {
  const w = world(), g = await drive(), live = []; t.after(async () => { for (const r of live) await r.stop(); g.end(); w.end(); });
  fs.mkdirSync(w.at('disco'));
  const c = { w, g, digests, playing: false, trash: [], scans: 0, covers: 0 };
  c.catalog = new CatalogStore(w.at('.')); await c.catalog.load();
  c.scan = async system => {
    c.scans++;
    const all = c.catalog.retro.games, r = await scanSystem(system, c.catalog.retroSystem(system), all.filter(x => x.system === system), new Map(), { stableMs: 0 });
    await c.catalog.saveRetroGames([...all.filter(x => x.system !== system), ...r.games]);
  };
  c.open = (tuning = {}) => {
    const roms = c.roms = new DriveRoms({ dir: w.at('roms-drive'), catalog: c.catalog, digests: () => c.digests, digestRevision: () => JSON.stringify(c.digests), embeddedKey, suggest, hosts: g.hosts, pause: 1,
      protect: async s => Buffer.from(s).toString('base64'), unprotect: async s => Buffer.from(s, 'base64').toString(), openUrl: url => fetch(url).then(r => r.text()),
      volumes: volumes ?? (() => [{ root: w.at('disco'), label: 'T:', system: 'NTFS', removable: false }]), playing: () => c.playing, changed: () => {}, progress: () => {},
      register: async (system, dir) => { const cfg = c.catalog.retroSystem(system); await c.catalog.saveRetroSystem(system, { ...cfg, dirs: [...cfg.dirs, dir] }); }, scan: c.scan,
      trash: async f => { await c.onTrash?.(f); c.trash.push(path.relative(w.at('disco'), f)); fs.rmSync(f, { recursive: true }); }, cover: async game => { c.covers++; return c.cover ? c.cover(game) : Buffer.from([0x89, 1, 2]); },
      tuning: { spare: 0, sync: 64 * 1024, wait: 20, maxWait: 40, poll: 15, stall: 2000, ...tuning } });
    live.push(roms); return roms;
  };
  c.open();
  if (enter) { w.put('chave.json', JSON.stringify(KEY)); await c.roms.useKey(w.at('chave.json')); await c.roms.enter(); }
  c.choose = async (...names) => {
    for (const name of names) {
      const start = await c.roms.browse(null), mine = await c.roms.browse(start.folders[0].token);
      await c.roms.choose(mine.folders.find(f => f.name === name).token); await c.roms.refresh();
    }
  };
  c.view = () => c.roms.view();
  c.rom = async title => (await c.view()).roms.find(r => r.title === title);
  c.start = async title => { const r = await c.rom(title), [d] = await c.roms.disks(r.id); await c.roms.begin(r.id, d.token); return r.id; };
  c.job = async title => (await c.view()).jobs.find(j => j.title === title);
  c.phase = (title, ...phases) => until(async () => { const j = await c.job(title); return j && phases.includes(j.phase) && j; }, title + ' → ' + phases);
  c.dest = (...p) => w.at('disco', 'GameModeLauncher', 'roms', ...p);
  c.noWrites = () => assert.deepEqual(g.writes(), [], 'só GET vai para a API');
  return c;
}
module.exports = { setup, S, md5, big, until, DriveRoms, CatalogStore, scanSystem, readTitle };
