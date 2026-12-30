const assert=require('node:assert/strict');
require('./electron-ui.cjs')(__filename,async({js,click,key,pad,insertText,wait})=>{
 // O roteiro usa os mesmos botões e a mesma composição dos campos do aplicativo.
 await js("window.__debug.go('keyboard')");await wait(150);
 assert.equal(await key(),'key-0');
 // Nenhuma tecla quebra nem corta o texto, e o Espaço é a mais larga, na janela e por cima de outro programa.
 const cdp=require('electron').BrowserWindow.getAllWindows()[0].webContents.debugger;
 const fit=()=>js(`(()=>{const k=document.querySelector('.wide-keys'),edge=k.getBoundingClientRect().right,wide=e=>e.getBoundingClientRect().width,all=[...k.querySelectorAll('button')],space=k.querySelector('[data-nav-key=space]');
  const bad=all.filter(e=>{const r=document.createRange();r.selectNodeContents(e);const t=r.getBoundingClientRect(),b=e.getBoundingClientRect();return r.getClientRects().length>1||t.left<b.left-1||t.right>b.right+1||t.top<b.top-1||t.bottom>b.bottom+1||b.right>edge+1;}).map(e=>e.textContent);
  if([...space.parentElement.children].some(e=>e!==space&&wide(e)*1.2>wide(space)))bad.push('Espaço estreito');return bad;})()`);
 for(const [width,height] of [[1280,720],[1920,1080],[1080,1920]])for(const textScale of [100,130]){
  await cdp.sendCommand('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await js('window.__debug.settings({textScale:'+textScale+'})');await wait(250);
  assert.deepEqual(await fit(),[],'janela '+width+' '+textScale);
  await js("{const d=document.querySelector('.keyboard-preview');d.className='external-input';d.querySelector('[data-nav-key=clear]').textContent='Enter';d.querySelector('[data-nav-key=done]').textContent='Pronto';}");await wait(100);
  assert.deepEqual(await fit(),[],'por fora '+width+' '+textScale);
  await js("{const d=document.querySelector('dialog.external-input');d.className='folder-dialog keyboard-preview';d.querySelector('[data-nav-key=clear]').textContent='Limpar';d.querySelector('[data-nav-key=done]').textContent='Enter · Pronto';}");
 }
 await cdp.sendCommand('Emulation.clearDeviceMetricsOverride');await js('window.__debug.settings({textScale:100})');await wait(200);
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
