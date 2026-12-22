const assert=require('node:assert/strict');
require('./electron-ui.cjs')(__filename,async({js,click,key,pad,wait})=>{
 // O roteiro usa os mesmos botões e a mesma composição dos campos do aplicativo.
 await js("window.__debug.go('keyboard')");await wait(150);
 assert.equal(await key(),'key-0');
 await pad(0);await click('key-167');await click('key-4');
 assert.match(await js("document.querySelector('.wide-keys output').textContent"),/AÉ/);
 await pad(2);await pad(3);
 await click('symbols');assert.ok(await js("document.querySelector('.wide-keys').textContent.includes('@')"));
 await pad(9);await wait(100);
 assert.ok(!await js("document.querySelector('.keyboard-preview')"));
 await js("window.__debug.go('keyboard-neon')");await wait(100);
 assert.equal(await js("document.querySelector('.wide-keys').dataset.theme"),'Neon');
 await pad(9);
 await js("window.__debug.go('settings-contas')");await wait(250);
 const password=await js("document.querySelector('input[type=password]').dataset.navKey");
 const save=password.replace(/-input$/,'-paste');
 // Foco direto pelo teclado físico não deve abrir o painel.
 await js('document.querySelector("[data-nav-key='+password+']").focus()');
 assert.ok(!await js("document.querySelector('.wide-keys')"));
 await js('document.querySelector("[data-nav-key='+save+']").focus()');
 await pad(14);await wait(150);
 assert.ok(await js("!!document.querySelector('.wide-keys')"));
 await pad(0);
 assert.match(await js("document.querySelector('.wide-keys output').textContent"),/^•/);
 await pad(1);
 assert.ok(!await js("document.querySelector('.wide-keys')"));
});
