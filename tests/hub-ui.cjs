// Contas pedidas no GameModeHub (v1.8): na primeira abertura (padrão) e para quem já usa (HUB_ONCE=1). Nada sai para a internet.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const once = process.env.HUB_ONCE === '1';
let at;
require('./electron-ui.cjs')(__filename, async ({ js, key, catalog, click, pad, wait, capture }) => {
  const until = async (test, what) => { for (let i = 0; i < 80; i++) { if (await test()) return; await wait(100); } await capture('hub-falha'); assert.fail('não apareceu: ' + what); };
  const title = () => js("document.querySelector('.setup h1')?.innerText ?? ''"), at1 = async k => { await until(async () => await key() === k, 'foco em ' + k); };
  const saved = (await catalog());
  assert.equal(saved.settings.pcLayout, 'vitrine'); assert.equal(saved.settings.autoHdr, true); assert.equal(saved.settings.music, true, 'o que o Hub não mandou fica igual');
  assert.ok(!fs.existsSync(at('hub-setup.json')) && fs.existsSync(at('hub-setup.applied.json')));
  if (once) {
    await until(async () => await title() === 'Conecte a Steam', 'Steam'); assert.equal(await js("!!document.querySelector('.setup-steps')"), false);
  } else {
    await until(async () => await title() === 'Escolha seu avatar', 'avatar'); await click('continue');
    await until(async () => await title() === 'Conecte a Steam', 'Steam');
  }
  await at1('steam-link'); assert.match(await js("document.querySelector('.setup-count').innerText"), /1 de 3/); await wait(300); await capture('hub-steam-' + (once ? 'depois' : 'novo'));
  await click('continue'); await until(async () => await title() === 'Conecte o Google Drive', 'Google'); await at1('cloud-login'); await wait(300); await capture('hub-google');
  // B volta uma conta, e não fecha.
  await pad(1); await until(async () => await title() === 'Conecte a Steam', 'B volta'); await click('continue'); await at1('cloud-login');
  await click('cloud-login'); await until(async () => /Conectado/.test(await js("document.querySelector('.setup .key-state').innerText")), 'conectado'); await at1('continue');
  assert.match(await js("document.activeElement.innerText"), /Continuar/); await wait(200); await capture('hub-google-ok');
  await click('continue'); await until(async () => await title() === 'Conecte o RetroAchievements', 'RA'); await at1('ra-edit'); await wait(300); await capture('hub-ra');
  assert.match(await js("document.querySelector('[data-nav-key=continue]').innerText"), /Pular/);
  await click('continue');
  if (!once) { await until(async () => await title() === 'Tudo pronto!', 'fim'); await click('continue'); }
  await until(() => js("!document.querySelector('.setup:not(.settings-screen)') && /Consoles, Emuladores e Jogos|Emuladores/.test(document.body.innerText)"), 'configuração do Retrô'); await wait(300); await capture('hub-retro');
  const end = await catalog(); assert.equal(end.hubTodo, undefined, 'mostrado uma vez só'); assert.equal(end.onboardingDone, true);
  console.log('Hub OK');
}, dir => {
  at = f => path.join(dir, f);
  fs.writeFileSync(at('hub-setup.json'), JSON.stringify({ version: 1, app: 'GameModeLauncher', look: { layout: 'vitrine' }, play: { hdr: true }, accounts: ['steam', 'google', 'ra', 'retro'] }));
  fs.mkdirSync(at('roms')); fs.writeFileSync(at('emu.exe'), ''); fs.writeFileSync(at('roms/Aurora.sfc'), 'ROM');
  fs.writeFileSync(at('catalog.json'), JSON.stringify({ version: 1, library: null, migrated: true, onboardingDone: once, userData: { favorites: [], progress: {} } }));
});
