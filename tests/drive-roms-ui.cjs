// ROMs do Google Drive pelo launcher inteiro: ligar, escolher pasta, dizer o console, instalar escolhendo o disco, downloads e
// desinstalar (a Lixeira também é de mentira). O Drive é de mentira (drive-kit.cjs) e o disco é uma pasta do perfil temporário.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
process.env.RETRO_STABLE_MS ??= '50';
process.env.BOXART_NAMES = 'Castelo Azul (USA)|Estrada Longa (USA)|Rio Verde (USA)|Nave Prata (USA)';
const kit = require('./drive-kit.cjs');
let at, g, ids;
require('./electron-ui.cjs')(__filename, async ({ js, wait, key, click, press, capture }) => {
  const until = async (code, what) => { for (let i = 0; i < 120; i++) { if (await js(code)) return; await wait(100); } await capture('drive-falha'); assert.fail('não aconteceu: ' + what + ' · foco em ' + await key()); };
  const has = k => `!!document.querySelector('[data-nav-key="${k}"]')`, text = s => js(`document.querySelector(${JSON.stringify(s)})?.innerText ?? ''`), on = k => `document.activeElement.dataset.navKey === '${k}'`;
  const view = () => js('window.api.driveRoms()'), rom = async title => (await view()).roms.find(r => r.title === title), look = patch => js(`window.__debug.settings(${JSON.stringify(patch)})`);
  /** Põe o foco em um jogo da estante, no console em que ele estiver. */
  const reach = async id => {
    for (let i = 0; i < 20; i++) {
      for (const f of ['', ...await js("[...document.querySelectorAll('.rp-filters button')].map(b => b.dataset.navKey)")]) {
        if (f) await click(f);
        if (await js(has('rp-' + id))) { await js(`document.querySelector('[data-nav-key="rp-${id}"]').focus()`); return; }
      }
      await wait(200);
    }
    assert.fail('fora da estante: ' + id);
  };
  /** A mesma tela no escuro, no claro e com texto grande. Nada pode passar da largura nem ficar por cima. */
  const shots = async (name, big = true) => {
    const cut = async when => assert.deepEqual(await js(`(() => { const layers = document.querySelectorAll('[data-nav-layer]'), root = layers[layers.length - 1] ?? document.querySelector('.stage');
      return [...root.querySelectorAll('[data-nav]')].filter(e => e.getClientRects().length && !e.closest('.rp-row, .rp-filters') && (e.scrollWidth > e.clientWidth + 2 || e.getBoundingClientRect().right > innerWidth + 1)).map(e => e.dataset.navKey); })()`), [], `${name} (${when}): cortado`);
    // Na página do Google Drive os avisos do canto têm lugar próprio. (As janelas abrem por cima deles.)
    const over = async when => assert.deepEqual(await js(`(() => { const notes = [...document.querySelectorAll('.toast')].map(e => e.getBoundingClientRect());
      return [...document.querySelectorAll('.drive-hub :is(h1, h2, h3, p, button, .drive-numbers *, .drive-cover)')].filter(e => { if (e.closest('dialog')) return false; const b = e.getBoundingClientRect(); return notes.some(n => b.width && n.left < b.right && n.right > b.left && n.top < b.bottom && n.bottom > b.top); }).map(e => e.textContent); })()`), [], `${name} (${when}): aviso em cima`);
    await over('já'); await wait(500); await cut('escuro'); await capture('drive-' + name);
    await look({ retroTheme: 'light', pcTheme: 'light' }); await wait(350); await capture('drive-' + name + '-claro');
    if (big) { await look({ textScale: 130 }); await wait(350); await cut('texto grande'); await over('texto grande'); await capture('drive-' + name + '-grande'); await look({ textScale: 100 }); }
    await look({ retroTheme: 'dark', pcTheme: 'dark' }); await wait(250);
  };
  // O cursor de verdade pode estar parado em cima de um botão, quando o teste abre na tela principal.
  await js("for (const t of ['mouseout', 'pointerout']) window.addEventListener(t, e => { if (e.isTrusted) e.stopImmediatePropagation(); }, true); 0");
  await js('window.avisos = 0; window.andamento = 0; window.api.onDriveRoms(() => window.avisos++); window.api.onDriveRomsProgress(j => { if (Array.isArray(j)) window.andamento++; }); 0');
  assert.equal((await view()).account.state, 'no-key');
  // Todo aviso do canto que aparecer, com a página de downloads à vista ou não.
  await js("window.cantos = []; new MutationObserver(list => { for (const m of list) for (const n of m.addedNodes) if (n.classList?.contains('toast')) window.cantos.push({ text: n.textContent, page: !!document.querySelector('.drive-downloads') }); }).observe(document.body, { childList: true, subtree: true }); 0");

  // Sem nenhum jogo, o convite do Retrô já leva ao Google Drive.
  await js("window.__debug.go('retro')"); await until(has('retro-drive'), 'convite'); await shots('convite', false);
  await click('retro-drive'); await until(has('drive-key'), 'conta'); assert.equal(await key(), 'drive-tab-setup'); await shots('sem-chave');
  await click('drive-help'); await until(on('dh-0'), 'ajuda da chave'); assert.match(await text('dialog[open]'), /projeto novo[^]*Ativar[^]*Pessoal[^]*vence a cada 7 dias[^]*App para computador[^]*na hora[^]*Escolha o arquivo aqui/i); await shots('ajuda');
  // Com texto grande, descer passo a passo mostra tudo, até o botão.
  await look({ textScale: 130 }); for (const k of ['dh-1', 'dh-2', 'dh-3', 'dh-4', 'dh-5', 'drive-help-ok']) { await press('Down'); assert.equal(await key(), k); await wait(350); assert.ok(await js("(() => { const a = document.activeElement.getBoundingClientRect(), d = document.querySelector('dialog[open]').getBoundingClientRect(); return a.top >= d.top - 1 && a.bottom <= d.bottom + 1; })()"), k + ' inteiro na tela'); } await capture('drive-ajuda-grande-fim'); await look({ textScale: 100 }); await press('Escape'); await until(on('drive-help'), 'foco de volta na ajuda');
  await click('drive-key'); await until(on('drive-enter'), 'chave aceita, foco no próximo passo'); await capture('drive-entrar'); assert.ok(await js(has('drive-help')), 'a ajuda continua à mão depois da chave');
  await click('drive-enter'); await until(on('drive-login-go'), 'explicação antes do navegador'); assert.match(await text('dialog[open]'), /não verificou este app[^]*Avançado[^]*Acesso bloqueado/); await shots('login'); await click('drive-login-go'); await until(has('drive-add'), 'ligado'); await until(on('db-0'), 'a escolha da pasta abre sozinha'); await press('Escape'); await until("!document.querySelector('dialog[open]') && document.activeElement !== document.body", 'foco depois do login');
  assert.match(await text('.drive-setup'), /Ligado como teste@exemplo/);

  // Pastas: abrir, mostrar mais, voltar no mesmo lugar e escolher.
  g.state.page = 3;
  await click('drive-add'); await until(on('db-0'), 'começo do Drive'); assert.match(await text('.drive-folders'), /Meu Drive[^]*Compartilhados comigo/);
  await press('Down'); await press('Enter'); await until("document.querySelector('.drive-folders').innerText.includes('Dos amigos')", 'compartilhadas'); await press('Escape'); await until(on('db-1'), 'voltou em Compartilhados');
  await press('Up'); await press('Enter'); await until("document.querySelector('.drive-folders').innerText.includes('Minhas ROMs')", 'Meu Drive'); assert.equal(await js(has('db-choose')), false, 'o Drive inteiro não pode ser escolhido');
  const folder = name => js(`[...document.querySelectorAll('.drive-folders button')].find(b => b.querySelector('b').textContent === '${name}').dataset.navKey`);
  await click(await folder('Minhas ROMs')); await until(has('db-choose') + " && document.querySelector('.drive-folders').getAttribute('aria-busy') === 'false'", 'pasta das ROMs');
  assert.ok(await js(has('db-more')), 'lista em páginas'); await shots('pastas'); await click('db-more'); await until("document.querySelectorAll('.drive-folders svg').length > 3 && " + on('db-3'), 'mais pastas, com o foco na primeira nova');
  await press('Right'); assert.equal(await key(), 'db-choose', 'direita chega em Usar esta pasta');
  g.state.page = 1000; await press('Enter'); await until("!document.querySelector('dialog[open]')", 'pasta escolhida');
  await until("window.api.driveRoms().then(v => v.roms.length >= 10 && !v.scan.running)", 'lista'); await until("/para instalar/.test(document.querySelector('.drive-setup').innerText)", 'resumo da busca'); await shots('conta');
  assert.match(await text('.drive-setup'), /fic(?:ou|aram) de fora/);
  assert.equal((await js('window.api.retroState()')).data.games.length, 0, 'fora da biblioteca antes de instalar');

  // Uma capa que falha por um tempo, como sem internet.
  await js(`(() => { const real = window.fetch; window.semRede = true; window.fetch = (u, o) => window.semRede && String(u).endsWith('${(await rom('Estrada Longa')).id}') ? Promise.resolve(new Response(null, { status: 503 })) : real(u, o); })(); 0`);

  // "Qual é o console?": uma resposta para a pasta inteira.
  await press('Escape'); await until(has('rp-drive') + " && !document.querySelector('.drive-hub')", 'estante com os jogos do Drive'); assert.equal(await key(), 'rp-drive');
  assert.match(await text('.rp-filters'), /Game Boy Advance[^]*PlayStation 2/); assert.ok(await js("!!document.querySelector('.drive-dot')"), 'marca de que falta responder');
  await click('rp-drive'); await click('drive-tab-console'); await until("document.querySelectorAll('.drive-asks button').length === 1", 'uma pergunta para a pasta'); assert.match(await text('.drive-asks'), /Coleção[^]*3 jogos/); await shots('perguntas');
  await press('Down'); await press('Enter'); await until(has('dc-target'), 'consoles'); assert.match(await text('[data-nav-key=dc-target]'), /Coleção/); await shots('console');
  await click('dc-snes'); await until("window.api.driveRoms().then(v => v.roms.filter(r => r.system === 'snes' && r.status === 'new').length === 3)", 'respondido'); await until("!document.querySelector('dialog[open]') && document.activeElement !== document.body", 'foco não some');
  assert.match(await text('.drive-empty'), /Tudo certo/);
  await click('drive-tab-notes'); await until(has('dn-0'), 'com aviso'); assert.match(await text('.drive-asks'), /Faltam arquivos/); assert.match(await text('[aria-label="Fora da lista"]'), /BIOS e arquivos de sistema[^]*scph39001/); await shots('avisos', false);
  await press('Escape'); await until("!document.querySelector('.drive-hub')", 'fechou');

  // Na estante: marca, filtro e ficha. Um jogo local igual vira "possível repetido".
  fs.writeFileSync(at('gba/Rio Verde (Europe).gba'), 'jogo daqui'); await until("window.api.retroState().then(s => s.data.games.length === 1)", 'jogo local');
  // O aviso passageiro fica em cima do cartão fixo, sem cobrir.
  await until(has('retro-notice') + " && !!document.querySelector('.toast')", 'cartão e aviso juntos');
  const [card, note] = await js("['.retro-notice', '.toast'].map(s => { const r = document.querySelector(s).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, right: r.right }; })"); assert.ok(note.bottom <= card.top, JSON.stringify([note, card])); assert.ok(card.right <= await js('innerWidth')); await capture('drive-avisos-canto');
  ids = Object.fromEntries((await view()).roms.map(r => [r.title, r.id])); await until("window.api.driveRoms().then(v => !!v.roms.find(r => r.title === 'Rio Verde').match)", 'repetido');
  await look({ retroLayout: 'vitrine' }); await wait(600);
  await reach(ids['Castelo Azul']); await until("!!document.querySelector('.rp-item[aria-current] .rp-cover')", 'capa achada'); assert.match(await text('.rp-item[aria-current]'), /Para instalar/); await shots('vitrine');
  // A rede voltou: a capa aparece com a caixa parada na tela.
  await reach(ids['Estrada Longa']); await wait(600); assert.equal(await js("!!document.querySelector('.rp-item[aria-current] .rp-cover')"), false); await js('window.semRede = false');
  for (let i = 0; i < 4 && !await js("!!document.querySelector('.rp-item[aria-current] .rp-cover')"); i++) await wait(8000);
  await until("!!document.querySelector('.rp-item[aria-current] .rp-cover')", 'capa depois de a rede voltar');
  await look({ retroLayout: 'classic' }); await wait(400); await reach(ids['Castelo Azul']); await shots('classico'); await click('rp-view'); await wait(300); await capture('drive-classico-grade'); await click('rp-view'); await look({ retroLayout: 'vitrine' }); await wait(300);
  const shown = () => js("[...document.querySelectorAll('.rp-filters small')].reduce((n, s) => n + Number(s.textContent), 0)"); const total = await shown();
  await click('rp-show'); await wait(150); assert.equal(await shown(), 1, 'só os instalados');
  await click('rp-show'); await wait(150); assert.equal(await shown(), total - 1, 'só os para instalar'); await click('rp-show'); await wait(150);
  await reach(ids['Rio Verde']); await press('Enter'); await until(on('dg-main'), 'ficha com Instalar em foco'); assert.match(await text('.drive-dialog'), /Pode ser repetido[^]*Europe/); await shots('repetido');
  await press('Escape'); await until(on('rp-' + ids['Rio Verde']), 'foco de volta na caixa');

  // Instalar escolhendo o disco; pausar, continuar e cancelar.
  g.state.slow = 60;
  const install = async title => { await reach(ids[title]); await press('Enter'); await until(on('dg-main'), 'ficha: ' + title); };
  // Console sem emulador: depois do disco, a pergunta de baixar junto. Os emuladores são de mentira (DemoStore).
  const asked = async (shot, both) => { await until(on('es-yes'), 'pergunta do emulador'); assert.match(await text('.es-dialog'), /falta o emulador[^]*Baixar junto\?[^]*Só o jogo[^]*Baixar os dois/); if (shot) await shots(shot); await click(both ? 'es-yes' : 'es-only'); };
  await install('Castelo Azul'); await shots('ficha'); await press('Enter'); await until(on('dd-T:'), 'disco sugerido em foco');
  assert.match(await text('.drive-dialog'), /livres de[^]*GameModeLauncher › roms › Nintendo › Game Boy Advance/); await shots('disco'); await press('Enter');
  await until("!document.querySelector('dialog[open]')", 'na fila'); await until(on('rp-' + ids['Castelo Azul']), 'foco na caixa');
  await until("/\\d+%/.test(document.querySelector('.rp-item[aria-current] .drive-badge')?.innerText)", 'andamento na capa'); assert.match(await text('[data-nav-key=rp-drive]'), /Baixando \d+%/); await capture('drive-baixando-estante');
  await install('Estrada Longa'); await press('Enter'); await until(on('dd-T:'), 'disco'); await press('Enter'); await asked('emulador-junto'); await until("window.api.driveRoms().then(v => v.jobs.length === 2)", 'dois na fila');
  await click('rp-drive'); await until("!!document.querySelector('.drive-job.is-downloading')", 'página de downloads'); assert.equal(await key(), 'drive-tab-downloads');
  const job = async title => (await view()).jobs.find(j => j.title === title), blue = await job('Castelo Azul'), road = await job('Estrada Longa');
  await until("/\\/s/.test(document.querySelector('.drive-pace')?.innerText)", 'velocidade'); assert.match(await text('.drive-pace'), /falta/); await shots('downloads');
  await js(`document.querySelector('[data-nav-key="dj-main-${blue.id}"]').focus()`); await press('Enter'); await until(`document.querySelector('[data-nav-key="dj-main-${blue.id}"]')?.innerText === 'Continuar'`, 'pausado'); assert.equal(await key(), 'dj-main-' + blue.id, 'o foco segue o jogo');
  await capture('drive-pausado'); await click('dj-cancel-' + road.id); await until(on('dj-keep'), 'confirma antes de cancelar'); await shots('cancelar', false); await press('Enter'); await until("!document.querySelector('dialog[open]')", 'continuou');
  await click('dj-cancel-' + road.id); await click('dj-drop'); await until("window.api.driveRoms().then(v => v.jobs.length === 1)", 'cancelado'); await until("document.activeElement !== document.body", 'foco depois de cancelar');
  g.state.slow = 5; await click('dj-main-' + blue.id); await until(`document.querySelector('[data-nav-key="dj-main-${blue.id}"]')?.innerText === 'Jogar'`, 'pronto'); assert.equal(await key(), 'dj-main-' + blue.id);
  assert.deepEqual(fs.readFileSync(at('Disco/GameModeLauncher/roms/Nintendo/Game Boy Advance/Castelo Azul.gba')), [...g.items.values()].find(i => i.name === 'Castelo Azul.gba').data); await shots('pronto', false);

  assert.deepEqual((await js('window.cantos')).filter(a => a.page && /novo/.test(a.text)), [], 'a página já mostra que ficou pronto');

  // Erro que precisa da pessoa: explica e oferece a ação.
  await press('Escape'); await until("!document.querySelector('.drive-hub')", 'fechou'); g.state.failMedia.push([403, 'downloadQuotaExceeded']);
  await install('Estrada Longa'); await press('Enter'); await until(on('dd-T:'), 'disco'); await press('Enter'); await asked(); await until("/Download parou/.test(document.querySelector('[data-nav-key=rp-drive]').innerText)", 'aviso na estante');
  await click('rp-drive'); await until("!!document.querySelector('.drive-job.is-error')", 'erro'); assert.match(await text('.drive-job.is-error'), /limitou os downloads[^]*Tentar de novo/); await shots('erro');
  const again = await job('Estrada Longa'); await click('dj-main-' + again.id); await until(`document.querySelector('[data-nav-key="dj-main-${again.id}"]')?.innerText === 'Jogar'`, 'segunda tentativa'); await until("/Estrada Longa: pronto para jogar/.test(document.querySelector('.retro-notice')?.textContent)", 'cartão com o nome do jogo');
  await click('dj-cancel-' + again.id); await until("document.querySelectorAll('.drive-job').length === 1 && document.activeElement !== document.body", 'tirado da lista');
  await press('Escape'); await until("!document.querySelector('.drive-hub')", 'fechou');

  // Compactado com um jogo em pasta: o espaço na ficha, cada etapa com o nome dela e o jogo pronto.
  const inside = [{ name: 'Barco/PS3_GAME/USRDIR/EBOOT.BIN', data: 'eboot' }, ...Array.from({ length: 2500 }, (_, i) => ({ name: 'Barco/PS3_GAME/USRDIR/d/' + i, data: Buffer.alloc(6000, i) }))];
  g.file(g.folder('PS3', [...g.items.values()].find(i => i.name === 'Minhas ROMs').id), 'Barco Noturno.zip', require('./archive-kit.cjs').zip(inside)); await js('window.api.driveRomsRefresh()');
  await until("window.api.driveRoms().then(v => !v.scan.running && v.roms.some(r => r.title === 'Barco Noturno'))", 'compactado na lista'); ids['Barco Noturno'] = (await rom('Barco Noturno')).id; await reach(ids['Barco Noturno']);
  await install('Barco Noturno'); await until("/Precisa de[^]*MB livres/.test(document.querySelector('.drive-dialog').innerText)", 'espaço necessário'); assert.match(await text('.drive-dialog'), /Baixa[^]*O zip baixado é apagado quando o jogo ficar pronto\. O do Drive não muda\./); await shots('ficha-compactado');
  await press('Enter'); await until(on('dd-T:'), 'disco'); await until("/precisa de [^]*livres\\. Escolha/.test(document.querySelector('.drive-dialog').innerText)", 'espaço no disco'); await shots('disco-compactado'); await js("window.etapas = new Set(); window.relogio = setInterval(() => document.querySelectorAll('.drive-stages [aria-current] span').forEach(b => window.etapas.add(b.textContent)), 20); 0");
  await press('Enter'); await asked(); await until("!document.querySelector('dialog[open]')", 'na fila'); await click('rp-drive'); await until("document.querySelector('.drive-stages [aria-current]')?.innerText.includes('Descompactando')", 'descompactando');
  // Pausar no meio da extração: diz que já baixou, o foco fica no botão e continuar termina.
  const boat = (await job('Barco Noturno')).id; await js(`document.querySelector('[data-nav-key="dj-main-${boat}"]').focus()`); await press('Enter');
  await until(`document.querySelector('[data-nav-key="dj-main-${boat}"]')?.innerText === 'Continuar'`, 'pausado na extração'); assert.equal(await key(), 'dj-main-' + boat); assert.match(await text('.drive-job'), /Em pausa[^]*Já baixou\. Falta descompactar/); await shots('pausado-descompactando');
  await press('Enter');
  await until("[...document.querySelectorAll('.drive-job.is-done')].some(e => e.innerText.includes('Barco Noturno'))", 'pronto'); assert.ok((await js('clearInterval(window.relogio); [...window.etapas]')).includes('Descompactando')); assert.equal(await key(), 'dj-main-' + boat, 'o foco segue até o fim'); await shots('compactado-pronto', false);
  assert.deepEqual(fs.existsSync(at('Disco/GameModeLauncher/baixando')) ? fs.readdirSync(at('Disco/GameModeLauncher/baixando'), { recursive: true }).slice(0, 8) : [], [], 'o zip e o que foi extraído saíram do disco'); assert.ok((await js('window.api.retroState()')).data.games.some(x => x.title === 'Barco Noturno' && x.system === 'ps3'));

  // Cada etapa parada na tela, com o mesmo aviso que o main manda. As de verdade passam rápido demais para olhar.
  const made = await job('Barco Noturno'), blueRom = ids['Castelo Azul'], win = require('electron').BrowserWindow.getAllWindows()[0], show = list => win.webContents.send('driveRoms:progress', list);
  const fake = { ...made, game: undefined, message: undefined, id: 'etapa', speed: 0, eta: null, total: 9.4e9 }, step = "document.querySelector('.drive-stages [aria-current]')?.innerText ?? ''";
  const stage = async (name, patch, now, count = 4) => { show([{ ...fake, ...patch }]); await until(`(${step}).includes('${now}')`, name); assert.equal(await js("document.querySelectorAll('.drive-stages li').length"), count, name); await js("document.querySelector('[data-nav-key=dj-main-etapa]').focus()"); await shots(name); assert.equal(await key(), 'dj-main-etapa', 'foco em ' + name); };
  await stage('etapa-1-baixando', { phase: 'downloading', received: 3.9e9, speed: 4.2e7, eta: 131 }, 'Baixando');
  await stage('etapa-2-descompactando', { phase: 'extracting', received: 6.1e9, total: 14e9 }, 'Descompactando'); assert.equal(await text('.drive-pace'), '', 'velocidade só no download');
  // Em pé, e sem animação para quem pede menos movimento.
  await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', { width: 1080, height: 1920, deviceScaleFactor: 1, mobile: false }); await wait(400); await shots('etapa-2-retrato'); await win.webContents.debugger.sendCommand('Emulation.clearDeviceMetricsOverride'); await wait(300);
  const moves = () => js("getComputedStyle(document.querySelector('.drive-stages [aria-current] i')).animationName"); assert.equal(await moves(), 'drive-step'); await look({ reduceMotion: true }); await wait(100); assert.equal(await moves(), 'none'); await look({ reduceMotion: false });
  await stage('etapa-3-conferindo', { phase: 'finishing', received: 14e9, total: 14e9 }, 'Conferindo');
  await stage('etapa-sem-zip', { rom: blueRom, title: 'Castelo Azul', system: 'gba', phase: 'downloading', received: 3.9e9, speed: 4.2e7, eta: 131 }, 'Baixando', 3);
  await stage('etapa-parou-espaco', { phase: 'error', received: 9.4e9, code: 'disk-full', message: 'Não há espaço livre suficiente neste disco.' }, 'Descompactando'); assert.match(await text('.drive-job'), /Libere espaço[^]*guardado: não baixa outra vez/);
  await stage('etapa-pronto', { phase: 'done', received: 14e9, total: 14e9, game: made.game }, '', 0);
  show([made]); await until(has('dj-main-' + made.id), 'lista de verdade de volta');
  await click('dj-cancel-' + made.id); await press('Escape'); await until("!document.querySelector('.drive-hub')", 'fechou');

  // Com senha: avisa antes na ficha, para em Descompactando e tentar de novo não baixa outra vez.
  g.file(g.folder('PS3 com senha', [...g.items.values()].find(i => i.name === 'PS3').id), 'Cofre Fechado.zip', require('./archive-kit.cjs').zip([{ name: 'Cofre/PS3_GAME/USRDIR/EBOOT.BIN', data: 'eboot', password: true }])); await js('window.api.driveRomsRefresh()');
  await until("window.api.driveRoms().then(v => !v.scan.running && v.roms.some(r => r.title === 'Cofre Fechado'))", 'com senha na lista'); ids['Cofre Fechado'] = (await rom('Cofre Fechado')).id; await reach(ids['Cofre Fechado']);
  await install('Cofre Fechado'); await until("/tem senha/.test(document.querySelector('.drive-dialog').innerText)", 'senha avisada antes'); await shots('ficha-senha');
  // Com a ficha aberta, a etapa muda e o foco fica no botão principal.
  show([{ ...fake, rom: ids['Cofre Fechado'], title: 'Cofre Fechado', phase: 'extracting', received: 6.1e9, total: 14e9 }]); await until("!!document.querySelector('.drive-dialog .drive-stages')", 'etapas na ficha'); assert.equal(await key(), 'dg-main'); assert.match(await text('.drive-dialog'), /Descompactando 43%/); await shots('ficha-descompactando');
  show([]); await until("!document.querySelector('.drive-dialog .drive-stages')", 'sem o pedido');
  assert.equal(await text('[data-nav-key=dg-main]'), 'Entendi', 'não leva a um disco que não vai servir'); await press('Enter'); await until("!document.querySelector('dialog[open]')", 'ficha fechada');
  // Num .rar a senha só aparece depois de baixar.
  g.file([...g.items.values()].find(i => i.name === 'PS3').id, 'Cofre Antigo.rar', require('./archive-kit.cjs').rar5([{ name: 'Cofre/PS3_GAME/USRDIR/EBOOT.BIN', data: 'eboot', password: true }])); await js('window.api.driveRomsRefresh()');
  await until("window.api.driveRoms().then(v => !v.scan.running && v.roms.some(r => r.title === 'Cofre Antigo'))", 'rar na lista'); ids['Cofre Antigo'] = (await rom('Cofre Antigo')).id; await reach(ids['Cofre Antigo']);
  await install('Cofre Antigo'); await until("/pelo menos/.test(document.querySelector('.drive-dialog').innerText)", 'espaço mínimo'); await shots('ficha-rar'); await press('Enter'); await until(on('dd-T:'), 'disco'); await press('Enter'); await asked('', true); await until("!document.querySelector('dialog[open]')", 'na fila');
  // Os dois andam juntos, e o emulador fica pronto por conta própria.
  await until("window.api.retroState().then(s => s.data.emulators.some(e => e.preset === 'rpcs3' && s.data.systems.ps3.emulator === e.id))", 'emulador baixado junto');
  await js("window.api.emulatorStore().then(v => Promise.all(v.jobs.map(j => window.api.emulatorStoreJob(j.id, 'dismiss'))))");
  await until("!/pronto/.test(document.querySelector('.toasts')?.innerText ?? '')", 'aviso do emulador saiu');
  await click('rp-drive'); await until("!!document.querySelector('.drive-job.is-error')", 'parou pela senha'); assert.match(await text('.drive-job.is-error'), /tem senha[^]*Só baixa outra vez se[^]*Descompactando[^]*Tentar de novo/); await shots('etapa-parou-senha');
  const vault = (await job('Cofre Antigo')).id, sentBefore = g.state.media; await click('dj-main-' + vault); await until("!!document.querySelector('.drive-job.is-error [aria-busy=false]')", 'tentou de novo'); assert.equal(await key(), 'dj-main-' + vault); assert.equal(g.state.media, sentBefore, 'não baixou outra vez');
  await click('dj-cancel-' + vault); await until(on('dj-keep'), 'confirma'); assert.match(await text('dialog[open]'), /já foi baixado é apagado deste PC/); await click('dj-drop'); await until("window.api.driveRoms().then(v => !v.jobs.some(j => j.phase === 'error'))", 'cancelado'); await press('Escape'); await until("!document.querySelector('.drive-hub')", 'fechou');

  // Instalado vira um jogo normal da estante e pode ser desinstalado.
  const { data } = await js('window.api.retroState()'), mine = data.games.find(x => x.title === 'Castelo Azul'); assert.ok(mine);
  await reach(mine.id); await until(has('rp-' + mine.id) + ' && !' + has('rp-' + ids['Castelo Azul']), 'trocou de lugar na estante');
   await press('Enter'); await until(has('sheet-uninstall'), 'desinstalar na ficha'); await wait(200); await capture('drive-ficha-instalado');
  await click('sheet-uninstall'); await until(on('du-no'), 'revisão com Cancelar em foco'); assert.match(await text('dialog dialog'), /1 arquivo vai para a Lixeira[^]*saves ficam/); await shots('desinstalar'); await press('Enter'); await until(on('sheet-uninstall'), 'cancelado'); await press('Escape');
  assert.ok(fs.existsSync(at('Disco/GameModeLauncher/roms/Nintendo/Game Boy Advance/Castelo Azul.gba')));

  // Confirmado, volta a ser "Para instalar" no mesmo lugar e uma vez só. A Lixeira de verdade fica em paz.
  const { shell } = require('electron'), real = shell.trashItem, sent = []; shell.trashItem = async p => { sent.push(p); fs.rmSync(p, { recursive: true }); };
  assert.notEqual(shell.trashItem, real, 'a Lixeira de mentira precisa valer antes de confirmar');
  await until(on('rp-' + mine.id), 'foco na caixa'); await press('Enter'); await until(has('sheet-uninstall'), 'ficha'); await click('sheet-uninstall'); await until(on('du-no'), 'revisão'); await click('du-yes');
  await until(on('rp-' + ids['Castelo Azul']), 'o foco segue o jogo, que voltou a ser do Drive'); assert.equal(await js(has('rp-' + mine.id)), false, 'sem o jogo repetido na estante');
  assert.equal(sent.length, 1); assert.ok(sent[0].startsWith(at('')), 'só o arquivo do teste'); await wait(300); await capture('drive-desinstalado'); shell.trashItem = real;

  // As mesmas opções nas Configurações, e desligar com confirmação.
  await js("window.__debug.go('settings-retro')"); await until(has('drive-playing'), 'configurações'); await click('drive-playing'); await until("document.querySelector('[data-nav-key=drive-playing]').getAttribute('aria-checked') === 'true'", 'opção');
  await js("document.querySelector('[data-nav-key=drive-add]').focus()"); await shots('configuracoes'); await click((await js("document.querySelector('[data-nav-key^=drive-folder-]').dataset.navKey"))); await until(on('df-console'), 'pasta'); await capture('drive-pasta'); await press('Escape');
  g.state.refresh = false; g.state.valid = -1; await click('drive-scan'); await until("/venceu/.test(document.querySelector('.drive-setup').innerText)", 'login vencido'); await until("document.activeElement !== document.body", 'foco'); await capture('drive-vencido');
  g.state.refresh = true; await click('drive-enter'); await until(on('drive-login-go'), 'explicação'); await click('drive-login-go'); await until(has('drive-scan'), 'entrou de novo'); await until("window.api.driveRoms().then(v => !v.scan.running)", 'busca');
  await click('drive-leave'); await until(on('drive-leave-no'), 'confirma desligar'); await capture('drive-desligar'); await click('drive-leave-yes'); await until(has('drive-enter'), 'desligado');
  assert.equal((await view()).roms.length, 0); assert.ok((await js('window.api.retroState()')).data.games.some(x => x.title === 'Estrada Longa' && !x.missing), 'os instalados ficam');

  // Com a conta desligada, o que foi instalado ainda pode ser desinstalado.
  await js("window.__debug.go('retro')"); const kept = (await js('window.api.retroState()')).data.games.find(x => x.title === 'Estrada Longa').id; await until("!!document.querySelector('.rp-item')", 'estante'); await reach(kept); await press('Enter');
  await until(has('sheet-uninstall'), 'desinstalar sem a conta'); await click('sheet-uninstall'); await until(on('du-no'), 'revisão'); assert.match(await text('dialog dialog'), /1 arquivo vai para a Lixeira[^]*não está mais na lista/); await capture('drive-desinstalar-sem-conta'); await press('Enter');

  // A ponte recusa o que não veio dela.
  await assert.rejects(js("window.api.driveRomsInstall('x', 'C:/')"), /lista mudou/); await assert.rejects(js("window.api.driveRomsDisks('../x')"), /lista mudou/);
  assert.ok(await js('window.avisos > 0 && window.andamento > 0')); assert.deepEqual(g.writes(), []);
  assert.ok(!/Castelo|Estrada/.test(fs.readdirSync(at('logs')).map(f => fs.readFileSync(at('logs/' + f), 'utf8')).join()), 'nenhum nome no registro');
  g.end();
  console.log('ROMs do Drive OK');
}, dir => {
  at = p => path.join(dir, ...p.split('/'));
  const w = 460, h = 640, dots = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) dots.set([200 - y / 5, 90 + 80 * Math.sin(x / 50), 60 + y / 4, 255], (y * w + x) * 4);
  process.env.BOXART_FIXTURE = at('capa.png'); fs.writeFileSync(at('capa.png'), require('electron').nativeImage.createFromBitmap(dots, { width: w, height: h }).toPNG());
  process.env.DRIVE_ROMS_KEY = at('chave-teste.json'); fs.writeFileSync(at('chave-teste.json'), JSON.stringify(kit.KEY));
  fs.mkdirSync(at('gba')); fs.writeFileSync(at('mgba.exe'), '');
  fs.writeFileSync(at('catalog.json'), JSON.stringify({ version: 1, library: null, migrated: true, onboardingDone: true, userData: { favorites: [], progress: {} }, settings: undefined,
    retro: { emulators: [{ id: 'emu-0000mgba', preset: 'mgba', name: 'mGBA', exe: at('mgba.exe'), args: ['{rom}'], workdir: null, systems: ['gba'] }], games: [], play: {}, systems: { gba: { dirs: [at('gba')], recursive: true, emulator: 'emu-0000mgba', alt: null } } } }));
  void kit.drive().then(d => {
    g = d; let seed = 0; const file = (p, name, n = 200_000) => g.file(p, name, Buffer.alloc(n, ++seed));
    g.folder('Fotos da viagem'); const top = g.folder('Minhas ROMs'); g.folder('Documentos'); g.folder('Dos amigos', 'x', { shared: true });
    const gba = g.folder('GBA', top), ps2 = g.folder('PlayStation 2', top), mix = g.folder('Coleção', top), wii = g.folder('GameCube', top); g.folder('BIOS', top);
    file(gba, 'Castelo Azul (USA).gba', 9_000_000); g.items.get([...g.items.values()].find(i => i.name === 'Castelo Azul (USA).gba').id).name = 'Castelo Azul.gba';
    file(gba, 'Rio Verde (USA).gba'); file(gba, 'Pequena Aventura do Farol.gba'); file(ps2, 'Estrada Longa (USA).iso', 3_000_000); file(ps2, 'Dois Mundos (Disc 1).chd'); file(ps2, 'Dois Mundos (Disc 2).chd'); file(ps2, 'scph39001.bin');
    for (const n of ['Jogo Perdido', 'Nave Prata', 'Torre Alta']) file(mix, n + '.zip');
    file(wii, 'Floresta de Vidro.rvz'); g.file(ps2, 'Sem Faixa.cue', 'FILE "Sem Faixa.bin" BINARY\n  TRACK 01 MODE1/2352\n');
    process.env.DRIVE_ROMS_FIXTURE = g.base;
  });
});
