// A aba "Nuvem e Google Drive" como na versão publicada, com a chave que já vem no launcher (aqui, uma de mentira): saves e jogos lado a lado,
// só com login, sem nenhum arquivo de chave. O Google é o de drive-kit.cjs.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const kit = require('./drive-kit.cjs');
let g;
require('./electron-ui.cjs')(__filename, async ({ js, wait, key, click, press, pad, capture }) => {
  const until = async (code, what) => { for (let i = 0; i < 120; i++) { if (await js(code)) return; await wait(100); } await capture('google-falha'); assert.fail('não aconteceu: ' + what + ' · foco em ' + await key()); };
  const has = k => `!!document.querySelector('[data-nav-key="${k}"]')`, on = k => `document.activeElement.dataset.navKey === '${k}'`, page = () => js("document.querySelector('.settings-pane').innerText + (document.querySelector('dialog[open]')?.innerText ?? '')"), look = patch => js(`window.__debug.settings(${JSON.stringify(patch)})`);
  const clean = async when => assert.doesNotMatch(await page(), /json|chave/i, when + ': fala em arquivo de chave');
  const shots = async (name, at) => {
    for (const [theme, scale] of [['dark', 100], ['dark', 130], ['light', 100], ['light', 130]]) {
      await look({ pcTheme: theme, textScale: scale }); await wait(400);
      if (at) await js(`document.querySelector(${JSON.stringify(at)}).scrollIntoView({ block: 'start', behavior: 'instant' }); 0`);
      await wait(150); await capture(`google-${name}-${theme === 'dark' ? 'escuro' : 'claro'}-${scale}`);
    }
    await look({ pcTheme: 'dark', textScale: 100 }); await wait(250);
  };
  await js("window.__debug.go('settings')"); await until(has('cat-nuvem') , 'categorias'); await click('cat-nuvem'); await until(has('cloud-login') + ' && ' + has('drive-enter'), 'as duas ligações');
  assert.match(await page(), /duas ligações com o Google[^]*1\. Saves[^]*Entrar no Google[^]*2\. Jogos[^]*Escolher a pasta dos jogos/); await clean('sem conta'); await shots('aba', '.set-part');
  for (const k of ['cloud-key', 'cloud-key-change', 'drive-key', 'drive-help']) assert.equal(await js(has(k)), false, k);

  // Pelo direcional: dos saves aos jogos.
  await js("document.querySelector('[data-nav-key=cloud-login]').focus(); 0"); const seen = []; for (let i = 0; i < 12 && !seen.includes('drive-enter'); i++) { await press('Down'); seen.push(await key()); } assert.ok(seen.includes('drive-enter'), seen.join());

  // Um login e a pasta: os jogos aparecem, e a parte dos saves continua como estava.
  await pad(0); await until(on('drive-login-go'), 'explicação'); await clean('explicação'); await pad(0); await until(on('db-0'), 'pastas do Drive');
  await pad(0); await until("[...document.querySelectorAll('.drive-folders b')].some(b => b.textContent === 'Minhas ROMs')", 'Meu Drive'); await click(await js("[...document.querySelectorAll('.drive-folders button')].find(b => b.querySelector('b').textContent === 'Minhas ROMs').dataset.navKey"));
  await until(has('db-choose') + " && document.querySelector('.drive-folders').getAttribute('aria-busy') === 'false'", 'pasta'); await click('db-choose'); await until("!document.querySelector('dialog[open]') && /1 jogo encontrado/.test(document.querySelector('.drive-setup').innerText)", 'jogo da subpasta');
  assert.ok(await js(has('cloud-login')), 'os saves não foram ligados junto'); await clean('ligado'); await shots('ligado', '.drive-setup');
  assert.deepEqual(g.writes(), []); g.end(); console.log('Aba do Google OK');
}, dir => {
  const at = p => path.join(dir, p); process.env.GOOGLE_KEY_FIXTURE = at('chave.json'); fs.writeFileSync(at('chave.json'), JSON.stringify(kit.KEY));
  fs.writeFileSync(at('catalog.json'), JSON.stringify({ version: 1, library: null, migrated: true, onboardingDone: true, userData: { favorites: [], progress: {} } }));
  void kit.drive().then(d => { g = d; g.file(g.folder('GBA', g.folder('Nível 2', g.folder('Minhas ROMs'))), 'Castelo Azul.gba', Buffer.alloc(200_000, 1)); process.env.DRIVE_ROMS_FIXTURE = g.base; });
});
