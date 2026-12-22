const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

// O reg.exe é simulado e o executável fictício nunca é iniciado.
require('./electron-ui.cjs')(__filename,async({js,key,click,pad,catalog,wait})=>{
  const until=async code=>{
    for(let i=0;i<70;i++){if(await js(code))return;await wait(100);}
    assert.fail(code);
  };
  assert.equal((await catalog()).settings.gogLibrary,false);
  await js("window.__debug.go('settings-contas')");await wait(200);
  await click('set-gogLibrary');
  assert.equal((await catalog()).settings.gogLibrary,true);
  await js("window.__debug.go('library')");await until("!!document.querySelector('[data-nav-key=filter-store]')");
  await click('filter-store');
  await until("!!document.querySelector('[data-nav-key=\"lib-gog:123\"]')");
  assert.match(await js("document.querySelector('[data-nav-key=\"lib-gog:123\"]').textContent"),/GOG/);
  await js("document.querySelector('[data-nav-key=\"lib-gog:123\"]').focus()");
  await pad(0);
  await until("!!document.querySelector('.game-page')");
  assert.equal(await key(),'game-play');
  assert.equal(await js("!!document.querySelector('[data-nav-key=game-steam]')"),false);
  await pad(1);
  await until("!!document.querySelector('[data-nav-key=filter-store]')");
  assert.match(await js("document.querySelector('[data-nav-key=filter-store]').textContent"),/GOG/);
  await js("window.__debug.go('settings-contas')");await wait(200);
  await click('set-gogLibrary');
  assert.equal((await catalog()).settings.gogLibrary,false);
  await js("window.__debug.go('library')");
  await until("!!document.querySelector('.library') && !document.querySelector('[data-nav-key=filter-store]')");
},dir=>{
  const exe=path.join(dir,'Jardim.exe');
  fs.writeFileSync(exe,'fixture');
  const cp=require('node:child_process'), real=cp.execFile;
  cp.execFile=(file,args,...options)=>{
    if(path.basename(file).toLowerCase()==='reg.exe'&&String(args[1]).includes('GOG.com')){
      const key='HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\GOG.com\\Games\\123';
      setImmediate(()=>options.at(-1)(null,Buffer.from([
        key,'    gameName    REG_SZ    Jardim de Teste','    gameID    REG_SZ    123',
        '    path    REG_SZ    '+dir,'    exe    REG_SZ    '+exe
      ].join('\r\n'))));
      return;
    }
    return real(file,args,...options);
  };
});
