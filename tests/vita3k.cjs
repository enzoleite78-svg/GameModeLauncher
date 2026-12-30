// Vita3K: receber de novo o arquivo de um jogo instalado apaga a pasta dele. Só pastas temporárias, sem abrir o emulador.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { crc32, deflateRawSync } = require('node:zlib');
const { buildSync } = require('esbuild');

const load = entry => {
  const mod = {};
  new Function('module', 'require', buildSync({ entryPoints: [entry], bundle: true, platform: 'node', write: false, external: ['electron'] }).outputFiles[0].text)(mod, id => id === 'electron' ? {} : require(id));
  return mod.exports;
};
const { RetroLauncher } = load('src/main/retroLaunch.ts'), { presetById } = load('src/shared/retro.ts');

function sfo(fields) {
  const keys = Object.keys(fields), names = Buffer.from(keys.join('\0') + '\0'), values = keys.map(k => Buffer.from(fields[k] + '\0')), data = 20 + 16 * keys.length + names.length;
  const head = Buffer.alloc(20 + 16 * keys.length); [0x46535000, 0x101, head.length, data, keys.length].forEach((n, i) => head.writeUInt32LE(n, i * 4));
  let k = 0, v = 0;
  keys.forEach((key, i) => { const at = 20 + i * 16; head.writeUInt16LE(k, at); head.writeUInt16LE(0x204, at + 2); head.writeUInt32LE(values[i].length, at + 4); head.writeUInt32LE(values[i].length, at + 8); head.writeUInt32LE(v, at + 12); k += key.length + 1; v += values[i].length; });
  return Buffer.concat([head, names, ...values]);
}
function zip(files, method = 8) {
  const parts = [], index = []; let at = 0;
  for (const [name, content] of Object.entries(files)) {
    const n = Buffer.from(name), raw = Buffer.from(content), body = method ? deflateRawSync(raw) : raw, common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); common.writeUInt16LE(method, 4); common.writeUInt32LE(crc32(raw), 10); common.writeUInt32LE(body.length, 14); common.writeUInt32LE(raw.length, 18); common.writeUInt16LE(n.length, 22);
    const tail = Buffer.alloc(14); tail.writeUInt32LE(at, 10);
    parts.push(Buffer.from('PK\x03\x04'), common, n, body); index.push(Buffer.from('PK\x01\x02\x14\0', 'latin1'), common, tail, n); at += 30 + n.length + body.length;
  }
  const dir = Buffer.concat(index), end = Buffer.alloc(22); end.write('PK\x05\x06', 'latin1'); end.writeUInt16LE(index.length / 4, 8); end.writeUInt16LE(index.length / 4, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}
const ID = 'PCSE00001', SFO = 'sce_sys/param.sfo', GAME = sfo({ CATEGORY: 'gd', TITLE: 'Jogo', TITLE_ID: ID });
const VPK = zip({ [SFO]: GAME, 'eboot.bin': 'x' });

function pc(t, { vpk = VPK, args = presetById('vita3k').args, own, workdir = null, machine = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-vita-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const at = (...p) => path.join(root, ...p), put = (f, text = 'x') => { fs.mkdirSync(path.dirname(at(f)), { recursive: true }); fs.writeFileSync(at(f), text); }, dir = f => fs.mkdirSync(at(f), { recursive: true });
  put('Emu/Vita3K.exe'); put('jogo.vpk', vpk);
  const emu = { id: 'emu-abcd1234', preset: 'vita3k', name: 'Vita3K', exe: at('Emu', 'Vita3K.exe'), args: [...args], workdir: workdir && at(workdir), systems: ['vita'] };
  const game = { id: 'r0123456789ab', system: 'vita', title: 'Jogo', path: at('jogo.vpk'), files: [at('jogo.vpk')], kind: 'rom', emulator: null };
  const retro = { emulators: [emu], games: [game], profiles: own ? { [game.id]: { args: own } } : {} };
  const launcher = new RetroLauncher({ retro, retroSystem: () => ({ emulator: emu.id }) }, machine ? { machine: { roaming: at('Roaming') } } : {});
  const install = (fsRoot, id = ID) => { put(`${fsRoot}/ux0/app/${id}/${SFO}`); put(`${fsRoot}/ux0/app/${id}/eboot.bin`); };
  return { at, put, dir, install, rom: at('jogo.vpk'), go: async () => (await launcher.command(game.id)).args };
}
const USUAL = 'Roaming/Vita3K/Vita3K', SAFE = /Para não apagar nada/;

test('vita3k: o arquivo só é entregue na primeira vez; instalado, abre pela identificação', async t => {
  for (const method of [0, 8]) {
    const w = pc(t, { vpk: zip({ [SFO]: GAME, 'eboot.bin': 'x' }, method) }); w.dir(USUAL + '/ux0/app');
    assert.deepEqual(await w.go(), ['-F', w.rom]);
    w.install(USUAL); assert.deepEqual(await w.go(), ['-F', '-r', ID]);
  }
});

test('vita3k: argumentos antigos, da versão de testes e do próprio jogo caem no mesmo lugar', async t => {
  for (const args of [['-F', '-r', '{rom}'], ['-F', '{rom}'], ['{rom}', '-F'], ['-F', '--installed-path', '{rom}'], ['-F', '--installed-path={rom}']]) for (const o of [{ args }, { own: args }]) {
    const w = pc(t, o); w.dir(USUAL + '/ux0'); assert.deepEqual((await w.go()).toSorted(), ['-F', w.rom].toSorted());
    w.install(USUAL); const now = await w.go(); assert.equal(now[now.indexOf('-r') + 1], ID); assert.ok(!now.includes(w.rom) && now.length === 3);
  }
  for (const args of [['-F', '-c', 'C:/outra', '{rom}'], ['-cC:/outra', '{rom}'], ['--config-location=C:/outra', '{rom}']]) { const w = pc(t, { args }); w.dir(USUAL + '/ux0'); await assert.rejects(w.go(), SAFE); }
});

test('vita3k: pasta do próprio programa e a escolhida na configuração', async t => {
  const own = pc(t); own.put('Emu/portable/config.yml', 'pref-path: C:\\nada\n'); own.install('Emu/portable/fs'); assert.deepEqual(await own.go(), ['-F', '-r', ID]);
  for (const quote of [p => p, p => JSON.stringify(p), p => `'${p}'`]) {
    const w = pc(t); w.put('Emu/config.yml', `log-level: 0\npref-path: ${quote(w.at('Meu Vita'))}\n`); w.install('Meu Vita'); assert.deepEqual(await w.go(), ['-F', '-r', ID]);
  }
  const relative = pc(t, { workdir: 'Trabalho' }); relative.put('Emu/config.yml', 'pref-path: ../Vita\n'); relative.install('Vita'); assert.deepEqual(await relative.go(), ['-F', '-r', ID]);
  const empty = pc(t); empty.put('Emu/config.yml', 'pref-path: ""\n'); empty.install(USUAL); assert.deepEqual(await empty.go(), ['-F', '-r', ID]);
});

test('vita3k: sem certeza, o jogo não abre e nada é entregue', async t => {
  const never = async (o, prepare, why) => { const w = pc(t, o); prepare?.(w); await assert.rejects(w.go(), err => SAFE.test(err.message) && !err.message.includes(w.at()), why); };
  await never({}, null, 'pasta não achada');
  await never({ machine: false }, w => w.dir(USUAL + '/ux0'), 'sem as pastas do PC');
  await never({}, w => { w.put('Emu/config.yml', 'pref-path: Z:\\sumiu\n'); w.dir(USUAL + '/ux0'); }, 'disco desligado');
  await never({}, w => w.put(`${USUAL}/ux0/app/${ID}/eboot.bin`), 'instalado pela metade');
  await never({}, w => { w.dir('Emu/portable/fs/ux0'); w.install(USUAL); }, 'instalado em outra pasta');
  const ready = w => w.dir(USUAL + '/ux0');
  const other = sfo({ CATEGORY: 'gd', TITLE_ID: 'PCSE00002' }), patch = sfo({ CATEGORY: 'gp', TITLE_ID: ID });
  for (const [why, vpk] of Object.entries({ 'não é zip': 'x', 'sem ficha': zip({ 'eboot.bin': 'x' }), 'ficha ilegível': zip({ [SFO]: 'nada' }), 'só atualização': zip({ [SFO]: patch }), 'dois jogos': zip({ ['a/' + SFO]: GAME, ['b/' + SFO]: other }),
    'identificação que é um caminho': zip({ [SFO]: sfo({ CATEGORY: 'gd', TITLE_ID: '..\\..\\abc' }) }), 'parece argumento': zip({ [SFO]: sfo({ CATEGORY: 'gd', TITLE_ID: '-d ABCDEF' }) }) })) await never({ vpk }, ready, why);
  const both = zip({ ['app/' + SFO]: GAME, ['patch/' + SFO]: patch }), w = pc(t, { vpk: both }); ready(w); assert.deepEqual(await w.go(), ['-F', w.rom]);
  await never({ vpk: both }, w => { ready(w); w.dir(`${USUAL}/ux0/patch/${ID}`); }, 'a atualização instalada seria apagada');
});
