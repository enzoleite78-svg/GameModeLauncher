// Segunda tela (v1.8): aviso quando falta configurar, página própria, tela virtual acesa só durante o jogo e duas telas no DS. Telas e emulador de mentira.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { EventEmitter } = require('node:events');
process.env.RETRO_STABLE_MS ??= '50'; process.env.SECOND_FIXTURE = '1';
let child;
require('./electron-ui.cjs')(__filename, async ({ js, click, key, pad, wait, capture }) => {
  const toml = path.join(process.env.UI_PROFILE, 'portable/melonDS.toml'), original = fs.readFileSync(toml, 'utf8');
  const until = async (code, label) => { for (let i = 0; i < 80; i++) { if (typeof code === 'function' ? await code() : await js(code)) return; await wait(100); } assert.fail(label); };
  const has = k => js(`!!document.querySelector('[data-nav-key="${k}"]')`), text = s => js(`document.querySelector(${JSON.stringify(s)})?.innerText ?? ''`);
  const lit = () => js("window.api.screenList().then(l => l.filter(s => s.active).map(s => s.name).join())");
  await until("window.api.retroState().then(s => s.data.games.length === 1)", 'ROM');
  const id = await js('window.api.retroState().then(s => s.data.games[0].id)');
  const launch = async () => { await js(`window.launched = ''; window.api.retroLaunch(${JSON.stringify(id)}).then(() => { window.launched = 'aberto'; }, e => { window.launched = e.message; }); 0`); await until(() => has('screens-two'), 'Escolha'); };
  // Sem segunda tela escolhida: avisa e não abre.
  await launch(); assert.match(await text('.cs-dialog'), /falta configurar/i); await wait(300); await pad(0);
  await until(() => has('screens-setup'), 'Aviso'); assert.match(await text('.cs-dialog'), /Falta configurar a segunda tela/); assert.equal(await key(), 'screens-setup'); await wait(300); await capture('segunda-tela-aviso');
  await pad(1); await until(() => has('screens-two'), 'B volta à escolha'); assert.equal(await key(), 'screens-two'); assert.equal(child, undefined);
  await pad(0); await until(() => has('screens-setup'), 'Aviso de novo'); await wait(150); await pad(0);
  await until(() => has('second-0'), 'Página da segunda tela'); assert.match(await js('window.launched'), /não foi aberto/); assert.equal(child, undefined);
  assert.match(await text('.settings-pane'), /Monitor do PC[\s\S]*Ligada agora[\s\S]*VDD by MTT[\s\S]*Tela virtual[\s\S]*Nenhuma escolhida ainda/); await wait(300); await capture('segunda-tela-config');
  await click('second-1'); await until("document.querySelector('[data-nav-key=second-1]').getAttribute('aria-checked') === 'true'", 'Virtual escolhida');
  assert.match(await text('.settings-pane'), /transmite TV da sala[\s\S]*ainda não transmite VDD by MTT[\s\S]*\{0f1e2d3c-/); assert.ok(await has('second-code')); assert.match(await text('.settings-pane'), /Sunshine no PC e o Moonlight no aparelho[\s\S]*Você já tem uma tela virtual/); await click('second-moonlight'); await click('second-virtual'); await assert.rejects(js("window.api.secondLink('http://x')"));
  await click('second-code'); await click('second-open-sunshine');
  await js("document.querySelector('[data-nav-key=second-code]').scrollIntoView({ block: 'center' })"); await wait(300); await capture('segunda-tela-moonlight'); await js("document.querySelector('.second-steps').scrollIntoView({ block: 'center' })"); await wait(300); await capture('segunda-tela-passos'); await js("document.querySelector('[data-nav-key=second-virtual]').scrollIntoView({ block: 'center' })"); await wait(300); await capture('segunda-tela-virtual');
  await js("window.__debug.settings({ retroTheme: 'light', pcTheme: 'light' })"); await wait(400); await capture('segunda-tela-claro'); await js("window.__debug.settings({ retroTheme: 'dark', pcTheme: 'dark' })");
  await click('setup-back'); await wait(300);
  // Agora abre: acende a virtual, só a tela de baixo na segunda janela e sem o -f.
  await launch(); assert.match(await text('.cs-dialog'), /VDD by MTT \(acende ao jogar\)/); await wait(300); await capture('segunda-tela-ds');
  await pad(0); await until("window.launched === 'aberto'", 'Aberto'); assert.match(child.toml, /ScreenSizing = 5/); assert.ok(!child.args.includes('-f')); assert.equal(await lit(), 'TV da sala,Monitor do PC,VDD by MTT');
  child.exitCode = 0; child.emit('exit', 0); child.emit('close', 0);
  await until(() => fs.readFileSync(toml, 'utf8') === original, 'Configuração devolvida'); await until(async () => await lit() === 'TV da sala,Monitor do PC', 'Apagada de novo');
  // Sem acender sozinho, a apagada não pode ser usada.
  await js('window.api.lightSecond(false)'); child = undefined; await launch(); assert.match(await text('.cs-dialog'), /VDD by MTT está apagada/i); assert.equal(await key(), 'screens-one');
  await pad(0); await until("window.launched === 'aberto'", 'Uma tela'); assert.equal(child.toml, original); assert.ok(child.args.includes('-f')); child.exitCode = 0; child.emit('exit', 0); child.emit('close', 0); await wait(400);
}, dir => {
  const roms = path.join(dir, 'roms'), exe = path.join(dir, 'melonDS.exe'), toml = path.join(dir, 'portable/melonDS.toml');
  fs.mkdirSync(roms); fs.writeFileSync(path.join(roms, 'Aurora.nds'), 'Teste'); fs.writeFileSync(exe, ''); fs.mkdirSync(path.dirname(toml));
  fs.writeFileSync(toml, '[Instance0]\nSaveFilePath = ""\n\n[Instance0.Window1]\nEnabled = false\n\n[Instance0.Keyboard]\nHK_FullscreenToggle = -1\n\n[Instance0.Window0]\nEnabled = true\nScreenSizing = 0\n');
  const emulator = { id: 'emu-melon001', preset: 'melonds', name: 'melonDS', exe, args: ['-f', '{rom}'], workdir: null, systems: ['nds'] };
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ version: 1, library: null, onboardingDone: true, migrated: true, userData: { favorites: [], progress: {} },
    retro: { emulators: [emulator], games: [], play: {}, systems: { nds: { dirs: [roms], recursive: false, emulator: emulator.id, alt: null } } } }));
  const cp = require('node:child_process'), spawn = cp.spawn;
  cp.spawn = (file, args, ...rest) => {
    if (file !== exe) return spawn(file, args, ...rest);
    child = Object.assign(new EventEmitter(), { pid: 99999999, exitCode: null, args, toml: fs.readFileSync(toml, 'utf8') }); const c = child; setImmediate(() => c.emit('spawn')); return child;
  };
});
