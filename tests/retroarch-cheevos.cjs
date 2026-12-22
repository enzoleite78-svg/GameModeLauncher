// Conquistas no RetroArch (v1.2, C4) com retroarch.cfg fictícios.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');

const mod = {};
const source = buildSync({ entryPoints: ['src/main/retroarchCheevos.ts'], bundle: true, platform: 'node', write: false, external: ['electron'] }).outputFiles[0].text;
new Function('module', 'exports', 'require', source)(mod, {}, name => name === 'electron' ? {} : require(name));
const { planCheevos, findConfig, RetroArchCheevos, mask } = mod.exports;

const CFG = [
  '# comentário do usuário',
  'video_fullscreen = "true"',
  'cheevos_enable = "false"',
  'cheevos_token = "TOKEN-DO-RETROARCH"',
  'cheevos_password = ""',
  '  cheevos_hardcore_mode_enable   =   "true"  ',
  'input_player1_a = "x"',
  '',
].join('\r\n');

test('troca só as chaves de conquistas e preserva o resto byte a byte', () => {
  const { text, changes } = planCheevos(CFG, { username: 'Jogador_1', hardcore: false });
  const before = CFG.split('\r\n'), after = text.split('\r\n');
  assert.equal(after.length, before.length + 1, 'só o usuário ausente entra no fim');
  for (const i of [0, 1, 3, 4, 6]) assert.equal(after[i], before[i]);
  assert.equal(after[2], 'cheevos_enable = "true"');
  assert.equal(after[5], '  cheevos_hardcore_mode_enable   =   "false"  ');
  assert.equal(after[7], 'cheevos_username = "Jogador_1"');
  assert.ok(text.endsWith('\r\n'));
  assert.ok(!/\r?\n/.test(text.replace(/\r\n/g, '')), 'mantém o \\r\\n do arquivo');
  assert.deepEqual(changes, [
    { key: 'cheevos_enable', before: 'false', after: 'true' },
    { key: 'cheevos_username', before: null, after: 'Jogador_1' },
    { key: 'cheevos_hardcore_mode_enable', before: 'true', after: 'false' }]);
  assert.match(text, /cheevos_token = "TOKEN-DO-RETROARCH"/);
  assert.match(text, /cheevos_password = ""\r\n/, 'a senha nunca é escrita');
});

test('arquivo sem quebra final, chaves repetidas, nada a mudar e usuário inválido', () => {
  const plain = planCheevos('a = "1"\ncheevos_enable = "false"\ncheevos_enable = "false"', { hardcore: true });
  assert.equal(plain.text, 'a = "1"\ncheevos_enable = "true"\ncheevos_enable = "true"\ncheevos_hardcore_mode_enable = "true"\n');
  assert.equal(plain.changes.length, 2);
  const done = planCheevos(plain.text, { hardcore: true });
  assert.equal(done.text, plain.text);
  assert.deepEqual(done.changes, []);
  assert.equal(planCheevos('', { hardcore: false }).text, 'cheevos_enable = "true"\ncheevos_hardcore_mode_enable = "false"\n');
  assert.throws(() => planCheevos('', { username: 'a" \nb', hardcore: false }));
  assert.equal(mask('Jogador_1'), '••••or_1');
});

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'retroarch-'));
  const exe = path.join(root, 'RetroArch', 'retroarch.exe');
  fs.mkdirSync(path.dirname(exe));
  fs.writeFileSync(exe, '');
  const state = { running: false, now: 1000 };
  const service = new RetroArchCheevos({ exe: id => id === 'emu-retroarc' ? exe : undefined, username: async () => 'Jogador_1',
    running: () => state.running, appData: path.join(root, 'AppData'), now: () => state.now });
  return { root, exe, cfg: path.join(path.dirname(exe), 'retroarch.cfg'), state, service };
}

test('revisa, grava com cópia de segurança e troca atômica', async () => {
  const { cfg, service } = setup();
  fs.writeFileSync(cfg, CFG);
  const review = await service.review('emu-retroarc', true);
  assert.equal(review.file, cfg);
  assert.equal(review.hasUsername, true);
  assert.deepEqual(review.changes.map(c => [c.key, c.before, c.after]),
    [['cheevos_enable', 'false', 'true'], ['cheevos_username', null, '••••or_1']]);
  assert.equal(fs.readFileSync(cfg, 'utf8'), CFG, 'a revisão não grava');
  await service.apply(review.token);
  assert.equal(fs.readFileSync(cfg + '.launcher-bak', 'utf8'), CFG);
  const saved = fs.readFileSync(cfg, 'utf8');
  assert.match(saved, /cheevos_enable = "true"/);
  assert.match(saved, /cheevos_username = "Jogador_1"/);
  assert.deepEqual(fs.readdirSync(path.dirname(cfg)).filter(n => n.endsWith('.tmp')), []);
  await assert.rejects(service.apply(review.token), /expirou/, 'token de uso único');
  const again = await service.review('emu-retroarc', true);
  assert.equal(again.token, null);
  assert.deepEqual(again.changes, []);
});

test('recusa com o RetroArch aberto, arquivo mudado, revisão velha ou emulador desconhecido', async () => {
  const { cfg, state, service, root } = setup();
  fs.writeFileSync(cfg, CFG);
  state.running = true;
  const review = await service.review('emu-retroarc', false);
  assert.equal(review.running, true);
  await assert.rejects(service.apply(review.token), /Feche o RetroArch/);
  state.running = false;
  fs.appendFileSync(cfg, 'outra = "linha"\r\n');
  await assert.rejects(service.apply(review.token), /mudou desde a revisão/);
  assert.ok(!fs.existsSync(cfg + '.launcher-bak'));
  const fresh = await service.review('emu-retroarc', false);
  state.now += 11 * 60_000;
  await assert.rejects(service.apply(fresh.token), /expirou/);
  await assert.rejects(service.apply('qualquer'), /expirou/);
  await assert.rejects(service.review('emu-outro', false), /RetroArch cadastrado/);
  fs.unlinkSync(cfg);
  await assert.rejects(service.review('emu-retroarc', false), /retroarch.cfg não encontrado/);
  // Sem o cfg portátil, usa o de %APPDATA%\RetroArch.
  const appCfg = path.join(root, 'AppData', 'RetroArch', 'retroarch.cfg');
  fs.mkdirSync(path.dirname(appCfg), { recursive: true });
  fs.writeFileSync(appCfg, 'cheevos_enable = "true"\n');
  assert.equal(await findConfig(path.join(root, 'RetroArch', 'retroarch.exe'), path.join(root, 'AppData')), appCfg);
  fs.writeFileSync(cfg, Buffer.from([0x61, 0, 0x62]));
  await assert.rejects(service.review('emu-retroarc', false), /texto/);
});
