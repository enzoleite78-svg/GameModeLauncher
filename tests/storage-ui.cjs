const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
// Perfil descartável e Lixeira simulada. Nenhum pedido de desinstalação sai do teste.
require('./electron-ui.cjs')(__filename,async({js,key,pad,click,wait,catalog,press})=>{
  const until=async expr=>{
    for(let i=0;i<100;i++){if(await js(expr))return;await wait(100);}
    assert.fail(expr);
  };
  await js("window.__debug.go('settings-sistema')");await wait(250);
  await click('set-storage');
  await until("!!document.querySelector('[data-nav-key=storage-cache]')");
  assert.equal(await key(),'storage-main');
  await click('set-diskWarning');
  assert.equal((await catalog()).settings.diskWarning,15);
  await click('storage-thumbs');
  assert.equal(await key(),'storage-cancel');
  assert.match(await js("document.querySelector('dialog[open]').textContent"),/123 B/);
  await pad(1);await wait(250);
  assert.equal(await key(),'storage-thumbs');
  await pad(0);await wait(200);
  assert.equal(await key(),'storage-cancel');
  await click('storage-confirm');
  await until("document.querySelector('[data-nav-key=storage-thumbs]')?.disabled");
  await click('storage-steam');
  await click('storage-game-0');
  assert.equal(await key(),'storage-cancel');
  await press('Escape');await wait(200);
  assert.equal(await key(),'storage-game-0');
  await pad(1);await wait(250);
  assert.equal(await key(),'set-storage');
},dir=>{
  const thumb=path.join(dir,'capthumbs','42','foto.png.jpg');
  fs.mkdirSync(path.dirname(thumb),{recursive:true});
  fs.writeFileSync(thumb,Buffer.alloc(123));
  const {shell}=require('electron');
  shell.trashItem=async file=>{
    assert.equal(file,thumb);
    fs.renameSync(thumb,path.join(dir,'lixeira-simulada'));
  };
  shell.openExternal=async()=>{throw Error('Bloqueado no teste.');};
});
