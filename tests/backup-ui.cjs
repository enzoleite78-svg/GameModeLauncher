const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

// Diálogos e executáveis são simulados. O roteiro cancela uma revisão e confirma outra no perfil descartável.
require('./electron-ui.cjs')(__filename,async({js,key,click,pad,wait,before})=>{
  const until=async expr=>{
    for(let i=0;i<75;i++){if(await js(expr))return;await wait(100);}
    assert.fail(expr);
  };
  await js("window.__debug.go('settings-backup')");
  await until("!!document.querySelector('[data-nav-key=backup-import]')");
  await click('backup-captures');
  assert.equal(await js("document.querySelector('[data-nav-key=backup-captures]').getAttribute('aria-checked')"),'true');
  await click('backup-import');
  await until("!!document.querySelector('.backup-review')");
  assert.equal(await key(),'backup-cancel');
  assert.match(await js("document.querySelector('.backup-review').textContent"),/cópia dos dados atuais/);
  await pad(1);
  await until("document.activeElement.dataset.navKey==='backup-import'");
  await click('mod-choose-sync');
  await until("document.querySelector('[data-nav-key=mod-choose-sync]').textContent.includes('Disponível')");
  assert.equal((await js("window.api.modStatus()")).sync,'ready');
  await pad(1);
  await js("window.__debug.go('library')");
  const game=before.games[0];
  await until("!!document.querySelector('[data-nav-key="+JSON.stringify('lib-'+game.id)+"]')");
  await click('lib-'+game.id);
  await until("!!document.querySelector('[data-nav-key=game-mod-sync]')");
  await js("window.__debug.go('quick-panel')");
  await until("!!document.querySelector('[data-nav-key=quick-mod-sync]')");
  await pad(1);await wait(300);
  await js("window.__debug.go('settings-backup')");
  await until("!!document.querySelector('[data-nav-key=backup-import]')");
  await click('backup-import');
  await until("!!document.querySelector('.backup-review')");
  await click('backup-confirm');
  await until("window.api.getCatalog().then(s=>s.settings.volume===20)");
  assert.equal(fs.readFileSync(path.join(process.env.UI_PROFILE,'reinicio-simulado'),'utf8'),'solicitado');
},dir=>{
  const folder=path.join(dir,'exemplo.launcher-backup');
  fs.mkdirSync(folder);
  const catalog={version:1,library:null,userData:{favorites:[],progress:{}},migrated:true,settings:{volume:20},
    retro:{systems:{},games:[],emulators:[],play:{}}};
  fs.writeFileSync(path.join(folder,'manifest.json'),JSON.stringify({version:1,created:Date.now(),catalog,assets:[]}));
  const exe=path.join(dir,'Sync.exe'),pe=Buffer.alloc(68);
  pe.write('MZ');pe.writeUInt32LE(64,60);pe.write('PE',64);
  fs.writeFileSync(exe,pe);
  const {app,dialog}=require('electron');
  const quit=app.quit.bind(app);
  let simulatedQuit=false;
  app.relaunch=()=>{
    fs.writeFileSync(path.join(dir,'reinicio-simulado'),'solicitado');
    simulatedQuit=true;
  };
  app.quit=()=>{if(simulatedQuit){simulatedQuit=false;return;}quit();};
  dialog.showOpenDialog=async(_win,options)=>({
    canceled:false,filePaths:[options.properties.includes('openFile')?exe:folder],
  });
});
