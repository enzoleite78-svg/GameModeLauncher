const assert=require('node:assert/strict');
require('./electron-ui.cjs')(__filename,async({js,key,click,pad,wait})=>{
  const until=async(code,label)=>{
    for(let i=0;i<50;i++){if(await js(code))return;await wait(100);}
    assert.fail(label);
  };
  await js("window.__debug.go('settings')");await wait(250);
  await click('set-wireless');
  await until("!!document.querySelector('[data-nav-key=wireless-join-1]')",'Leitura simulada de rede');
  assert.match(await js("document.querySelector('.wireless-connection').textContent"),/Teste Wi-Fi/);
  assert.match(await js("document.querySelector('.wireless-devices li').textContent"),/Conectado/);
  await click('wireless-join-1');
  assert.equal(await key(),'wireless-cancel');
  await click('wireless-password');
  assert.equal(await key(),'key-0');
  await pad(0);
  assert.match(await js("document.querySelector('.wide-keys output').textContent"),/^•/);
  assert.ok(!(await js("document.querySelector('.wide-keys output').textContent")).includes('a'));
  await click('done');
  await click('wireless-cancel');
  await click('wireless-saved');
  await click('wireless-forget-0');
  assert.equal(await key(),'wireless-cancel');
  await pad(1);
  await until("!document.querySelector('.wireless-confirm[open]')",'Cancelar ao esquecer');
  assert.equal(await key(),'wireless-forget-0');
  await pad(1);await wait(250);
  assert.equal(await key(),'set-wireless');
});
