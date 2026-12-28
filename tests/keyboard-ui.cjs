const assert=require('node:assert/strict');
require('./electron-ui.cjs')(__filename,async({js,click,key,pad,insertText,wait})=>{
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
 const open=()=>js("!!document.querySelector('.wide-keys')");
 // Passar com o controle só destaca o campo; quem abre é o A.
 await pad(14);await wait(150);
 assert.equal(await key(),password);assert.ok(!await open());
 await pad(0);await wait(150);assert.ok(await open());
 await pad(0);
 assert.match(await js("document.querySelector('.wide-keys output').textContent"),/^•/);
 await pad(1);await wait(150);
 // Fechar devolve o foco ao campo sem abrir de novo, e o controle sai dele.
 assert.ok(!await open());assert.equal(await key(),password);
 await pad(15);await wait(150);assert.equal(await key(),save);assert.ok(!await open());
 // Busca da biblioteca: o controle passa por cima, digitar direto funciona, clicar abre.
 await js("window.__debug.go('library')");await wait(500);
 await js("document.querySelector('[data-nav-key=sort]').focus()");
 await pad(15);await wait(150);assert.equal(await key(),'search');assert.ok(!await open());
 await insertText('zz');await wait(150);assert.equal(await js("document.querySelector('[data-nav-key=search]').value"),'zz');assert.ok(!await open());
 await pad(14);await wait(150);assert.equal(await key(),'sort');
 await click('search');assert.ok(await open());await click('clear');await click('done');
 assert.ok(!await open());assert.equal(await js("document.querySelector('[data-nav-key=search]').value"),'');
 await pad(13);await wait(200);assert.match(await key(),/^lib-/);
 // Campo com teclado próprio abre um só, também só com o A.
 const boards=()=>js("document.querySelectorAll('.wide-keys').length");
 await js("window.__debug.go('folders')");await wait(400);await click('folder-new');
 await js("document.querySelector('[data-nav-key=name-pad]').focus()");
 await pad(12);await wait(150);assert.equal(await key(),'folder-name');assert.equal(await boards(),0);
 await pad(0);await wait(150);assert.equal(await boards(),1);
 await pad(1);await wait(150);assert.equal(await boards(),0);assert.equal(await key(),'folder-name');
});
