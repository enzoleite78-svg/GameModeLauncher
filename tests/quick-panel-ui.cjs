const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {EventEmitter}=require('node:events');
process.env.CONSOLE_FIXTURE='1';
let quickShortcut;
let pauseShortcut;

// O mesmo callback registrado no Windows dispara o fluxo real do launcher.
require('./electron-ui.cjs')(__filename,async({js, key, click, pad, wait, catalog, capture})=>{
  const { BrowserWindow }=require('electron');
  const main=BrowserWindow.getAllWindows()[0];
  async function until(check,label,timeout=6000) {
    const deadline=Date.now()+timeout;
    while(Date.now()<deadline){if(await check())return;await wait(100);}
    assert.fail(label);
  }
  const shown=()=>js("!!document.querySelector('.quick-drawer[open]')");
  const sections=()=>js("Array.from(document.querySelectorAll('[data-quick-module]'),e=>e.dataset.quickModule)");
  // v1.1: os atalhos globais só existem durante uma partida. Um emulador fictício a inicia.
  assert.equal(quickShortcut,undefined);
  let id;
  for(let i=0;i<50&&!id;i++){id=await js('window.api.retroState().then(s=>s.data.games[0]?.id)');if(!id)await wait(100);}
  await js('window.api.retroLaunch('+JSON.stringify(id)+')');
  await until(()=>typeof quickShortcut==='function'&&typeof pauseShortcut==='function','Atalhos durante a partida');
  await js("window.__debug.go('home')");await wait(250);
  const previous=await key();
  main.focus();quickShortcut();
  await until(shown,'Painel no launcher');
  assert.equal(await key(),'quick-tab-inicio');
  // Abas laterais: LB/RB e o direcional trocam, A entra, esquerda volta para a lateral.
  assert.deepEqual(await sections(),['summary','actions']);
  await pad(13);
  assert.equal(await key(),'quick-tab-controles');
  await pad(5);
  assert.equal(await key(),'quick-tab-desempenho');
  assert.ok((await sections()).includes('system'));
  // Os cartões só de leitura também podem ser alcançados com o direcional.
  await pad(0);
  assert.equal(await key(),'meter-level-off');
  for(let i=0;i<12&&!/^quick-read-/.test(await key());i++)await pad(13);
  assert.equal(await key(),'quick-read-system');
  await pad(14);
  assert.equal(await key(),'quick-tab-desempenho');
  await pad(1);
  await until(async()=>!await shown(),'Voltar no controle');
  assert.equal(await key(),previous);

  await js("window.__debug.go('quick-panel-settings')");await until(()=>js("!!document.querySelector('.quick-settings')"),'Configurações do painel');
  await click('quick-module-network');
  // O medidor entra entre o Resumo e o Sistema: são duas subidas até o topo.
  await click('quick-up-system');
  await click('quick-up-system');
  const saved=(await catalog()).settings.quickLayout;
  assert.deepEqual(saved.hidden,['network']);
  assert.equal(saved.order[0],'system');
  await js("window.__debug.go('quick-tab-rede')");
  await until(async()=>(await sections())[0]==='wireless','Aba Rede');
  assert.ok(!(await sections()).includes('network'));
  // Saída de som (aparelhos de mentira no teste): abre a lista, troca e volta para a linha.
  await click('quick-tab-inicio');
  const audio=()=>js("document.querySelector('[data-nav-key=quick-audio]')?.innerText??''");
  await until(async()=>(await audio()).includes('TV da sala'),'Saída atual');
  await click('quick-audio');
  await until(()=>js("!!document.querySelector('[data-nav-key=quick-audio-1]')"),'Lista de saídas');
  await wait(200);await capture('painel-som');
  await click('quick-audio-1');
  await until(async()=>(await audio()).includes('Fones de ouvido'),'Saída trocada');
  assert.equal(await key(),'quick-audio');
  await assert.rejects(js("window.api.chooseAudio('demo0')"),/não está mais ligada/);
  await click('quick-tab-nuvem');
  await until(()=>js("(document.querySelector('.cp-title')?.innerText??'').includes('não conectada')"),'Nuvem sem conta');
  await click('quick-tab-inicio');
  await click('quick-dnd');
  assert.ok((await catalog()).settings.doNotDisturb);
  await click('quick-back'); await until(async()=>!await shown(),'Painel fechado');

  pauseShortcut();
  let overlay;
  await until(()=>{overlay=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('#overlay'));return !!overlay&&!overlay.webContents.isLoading();},'Overlay do pause',60000);
  const run=code=>overlay.webContents.executeJavaScript(code);
  // Jogo do Retrô: o painel abre pelo atalho, por cima do Menu HOME, e fechar volta para ele.
  await until(()=>run("document.activeElement?.dataset.navKey==='pause-resume'&&!!document.querySelector('.cs-home')"),'Menu HOME');
  quickShortcut();
  await until(()=>run("document.querySelector('.quick-drawer[open]')!==null"),'Painel no overlay');
  assert.ok(await run("!!document.querySelector('.cs-home')&&!document.querySelector('.pause')"),'O Menu HOME continua atrás do painel');
  // Sobre o jogo, a dúvida do save aparece e aponta para a página do jogo; ali não se escolhe nem se envia.
  const {ipcMain}=require('electron'),overview=ipcMain._invokeHandlers.get('cloud:overview'),base=await js('window.api.cloudOverview()');
  const swap=fn=>{ipcMain.removeHandler('cloud:overview');ipcMain.handle('cloud:overview',fn);};
  swap(()=>({...base,account:{state:'connected',ownKey:false},entries:[{key:'local:castelo',name:'Castelo Azul',status:'conflict',detail:'Escolha qual fica.',busy:false,at:0}]}));
  await run("document.querySelector('[data-nav-key=quick-tab-nuvem]').click()");
  await until(()=>run("!!document.querySelector('[data-nav-key=cloud-panel-later-0]')"),'Dúvida sobre o jogo');
  assert.match(await run("document.querySelector('.quick-drawer').innerText"),/Conflito[\s\S]*Escolha qual fica[\s\S]*volte ao launcher e abra a página do jogo/);
  assert.equal(await run("!!document.querySelector('[data-nav-key^=cloud-panel-choose-],[data-nav-key^=cloud-panel-sync-]')"),false);
  swap(overview);
  overlay.webContents.send('pause:action','back');
  await until(()=>run("!document.querySelector('.quick-drawer')"),'Voltar no overlay');
  await until(()=>run("document.activeElement?.dataset.navKey==='pause-resume'"),'Foco de volta no Menu HOME');
  // Modo Console: sobre o jogo, a volta à área de trabalho vem em destaque, e a falha aparece ali mesmo.
  const stuck=path.join(process.env.UI_PROFILE,'sem-area'),press=k=>run(`{const e=document.querySelector('[data-nav-key="${k}"]');e.focus();e.click();}`);
  fs.writeFileSync(stuck,'');quickShortcut();
  await until(()=>run("!!document.querySelector('[data-nav-key=quick-tab-sistema]')"),'Aba Sistema no overlay');await press('quick-tab-sistema');
  await until(()=>run("document.querySelector('.quick-body [data-nav]')?.matches('[data-nav-key=system-desktop][data-main]')"),'Volta em destaque');
  const back=async()=>{await press('system-desktop');await until(()=>run("!!document.querySelector('[data-nav-key=system-confirm]')"),'Confirmação');await press('system-confirm');};
  await back();await until(()=>run("/não abriu/.test(document.querySelector('.system-message')?.innerText??'')"),'Falha no próprio menu');
  fs.rmSync(stuck);await back();await until(()=>overlay.isDestroyed(),'O menu sai depois de a área de trabalho voltar');
  await until(()=>main.isMinimized(),'Launcher minimizado');
},dir=>{
  const {globalShortcut}=require('electron');
  const roms=path.join(dir,'roms');
  fs.mkdirSync(roms);
  fs.writeFileSync(path.join(roms,'Aurora.sfc'),'Teste');
  const emulator={id:'emu-retroarc',preset:'retroarch',name:'RetroArch',exe:path.join(dir,'retroarch.exe'),args:['{rom}'],workdir:null,systems:['snes']};
  fs.writeFileSync(emulator.exe,'');
  fs.writeFileSync(path.join(dir,'catalog.json'),JSON.stringify({
    version:1,library:null,onboardingDone:true,migrated:true,userData:{favorites:[],progress:{}},
    retro:{emulators:[emulator],games:[],play:{},systems:{snes:{dirs:[roms],recursive:false,emulator:emulator.id,alt:null}}},
  }));
  const cp=require('node:child_process');
  const spawn=cp.spawn;
  cp.spawn=(exe,...args)=>{
    if(exe!==emulator.exe)return spawn(exe,...args);
    const child=Object.assign(new EventEmitter(),{pid:99999999,exitCode:null});
    setImmediate(()=>child.emit('spawn'));
    return child;
  };
  globalShortcut.register=(key,fn)=>{
    if(key==='Control+Shift+End')quickShortcut=fn;
    if(key==='Control+Shift+Home')pauseShortcut=fn;
    return true;
  };
});
