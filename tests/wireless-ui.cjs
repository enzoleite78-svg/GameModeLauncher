const assert=require('node:assert/strict');
require('./electron-ui.cjs')(__filename,async({js,key,click,pad,wait})=>{
  const until=async(code,label)=>{
    for(let i=0;i<50;i++){if(await js(code))return;await wait(100);}
    assert.fail(label);
  };
  await js("window.__debug.go('settings-rede')");await wait(250);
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
  // Bluetooth: rádio, procura e pareamento com conferência do código, sem abrir o Windows.
  assert.match(await js("document.querySelector('[data-nav-key=wireless-radio]').textContent"),/Ligado/);
  await click('wireless-scan');
  await until("!!document.querySelector('[data-nav-key=wireless-pair-0]')",'Aparelho encontrado');
  await click('wireless-pair-0');
  assert.equal(await key(),'wireless-cancel');
  await click('wireless-confirm');
  await until("/123456/.test(document.querySelector('#wireless-title')?.textContent)",'Código do aparelho');
  await click('wireless-confirm');
  await until("/pareado/.test(document.querySelector('.system-message')?.textContent)",'Pareado');
  await js("document.querySelector('[data-nav-key=wireless-back]').focus()");
  await pad(1);await wait(250);
  assert.equal(await key(),'set-wireless');
});
