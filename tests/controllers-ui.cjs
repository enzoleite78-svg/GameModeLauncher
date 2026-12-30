const assert=require('node:assert/strict');
require('./electron-ui.cjs')(__filename,async({js,key,pad,click,wait,catalog})=>{
  const focus=id=>js('document.querySelector("[data-nav-key='+id+']").focus()');
  await js("window.__debug.go('settings-controles')");await wait(250);
  await focus('set-controllers');await pad(0);
  assert.equal(await key(),'control-tab-profiles');
  await focus('control-stick');await pad(0);await wait(150);
  assert.equal((await catalog()).controllers.profiles.xbox.stick,.2);

  // A vibração diz se está ligada, com o interruptor à vista e em palavras.
  const vibration=()=>js("(()=>{const e=document.querySelector('[data-nav-key=set-haptics]'),i=e.querySelector('i').getBoundingClientRect();return [e.getAttribute('aria-checked'),e.querySelector('.switch-word').textContent,i.width>20&&i.height>12].join()})()");
  const before=await vibration();assert.match(before,/^(true,Ligada|false,Desligada),true$/);
  await click('set-haptics');await wait(150);
  const after=await vibration();assert.match(after,/^(true,Ligada|false,Desligada),true$/);assert.notEqual(after,before);
  await click('set-haptics');await wait(150);

  await click('control-tab-tester');
  // Alimenta a mesma leitura bruta de eixos usada por um controle real.
  await js("window.dispatchEvent(new Event('blur'));navigator.getGamepads=()=>[{id:'Xbox',index:0,connected:true,axes:[.4,-.2,0,.6],buttons:[{value:1}]}];void 0");
  await wait(100);
  assert.equal(await key(),'control-tab-tester');
  assert.ok(await js("document.querySelector('[data-button=\"0\"]').dataset.pressed==='true'"));
  assert.equal(await js("document.querySelector('.stick-zone').style.width"),'20%');
  await focus('control-tab-tester');await pad(15);await pad(0);await wait(150);
  assert.equal(await key(),'control-tab-remap');
  await click('control-shortcut-pause');
  await click('control-shortcuts-save');
  assert.match(await js("document.querySelector('.control-error').textContent"),/já em uso/);
  await click('control-map-accept');
  assert.equal((await catalog()).controllers.profiles.xbox.bindings[0],1);
  await click('control-reset');
  assert.equal((await catalog()).controllers.profiles.xbox.bindings[0],0);
  await click('control-tab-profiles');
  await click('control-confirm');
  await focus('control-tab-profiles');await pad(1);
  assert.equal(await js("document.querySelector('.glyph-accept').textContent.trim()"),'B');
  await pad(0);await wait(250);
  assert.equal(await key(),'set-controllers');
});
