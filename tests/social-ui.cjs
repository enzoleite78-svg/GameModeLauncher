const assert=require('node:assert/strict');
// O perfil usado pelo Electron é descartável. A rede de notícias é simulada no main.
require('./electron-ui.cjs')(__filename,async({js,key,click,pad,wait,before})=>{
  const until=async expr=>{
    for(let i=0;i<75;i++){if(await js(expr))return;await wait(100);}
    assert.fail(expr);
  };
  const game=before.games.find(g=>g.installed)??before.games[0];
  await js("window.api.saveUser({favorites:["+JSON.stringify(game.id)+"],progress:{}})");
  await js("window.__debug.go('home')");
  await until("!!document.querySelector('[data-nav-key=profile]')");
  await click('profile');
  await until("!!document.querySelector('[data-nav-key=profile-friends]')");
  await click('profile-friends');
  await until("document.querySelector('.profile-panel')?.textContent.includes('chave da Steam')");
  await pad(1);await until("document.activeElement.dataset.navKey==='profile'");
  await js("window.__debug.settings({doNotDisturb:true})");
  await click('tab-news');
  await until("document.querySelector('.news-panel')?.textContent.includes('Festival de teste')");
  assert.equal(await key(),'news-all');
  assert.match(await js("document.querySelector('.news-panel').textContent"),/avisos silenciados/);
  await pad(15);
  assert.equal(await key(),'news-patch');
  await pad(0);
  assert.match(await js("document.querySelector('.social-list').textContent"),/Melhorias de teste/);
  assert.ok(!(await js("document.querySelector('.social-list').textContent")).includes('Festival'));
  await click('news-event');
  assert.match(await js("document.querySelector('.social-list').textContent"),/Festival de teste/);
  await assert.rejects(js("window.api.openSteamNews('https://example.org/')"));
  await pad(1);
  await until("document.activeElement.dataset.navKey==='tab-news'");
},()=>{
  const real=global.fetch;
  global.fetch=async (input,options)=>{
    const url=new URL(input instanceof Request?input.url:input);
    if(url.pathname.includes('/ISteamNews/GetNewsForApp/')){
      const appid=Number(url.searchParams.get('appid'));
      const date=Math.floor(Date.now()/1000);
      return Response.json({appnews:{appid,newsitems:[
        {gid:'1',title:'Melhorias de teste',date,tags:['patchnotes'],feed_type:1},
        {gid:'2',title:'Festival de teste',date,tags:[],feed_type:1},
      ]}});
    }
    return real(input,options);
  };
});
