const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

// Histórico de uma loja local permite testar o fluxo sem usar partidas da conta da Steam.
require('./electron-ui.cjs')(__filename,async({js,key,click,pad,wait})=>{
  const until=async expr=>{
    for(let i=0;i<70;i++){if(await js(expr))return;await wait(100);}
    assert.fail(expr);
  };
  await js("window.__debug.go('home')");
  await until("!!document.querySelector('[data-nav-key=profile]')");
  await click('profile');
  await click('profile-statistics');
  assert.equal(await key(),'stats-overview');
  await until("!!document.querySelector('[data-nav-key=stats-monthly]')");
  assert.match(await js("document.querySelector('.stats-page').textContent"),/8 semanas/);
  await click('stats-months');
  assert.equal(await js("document.querySelectorAll('[data-nav-key=stats-card-time] svg').length"),12);
  await click('stats-monthly');
  assert.match(await js("document.querySelector('.stats-summary').textContent"),/dias de jogo/);
  await pad(15);
  assert.equal(await key(),'stats-yearly');
  await pad(0);
  assert.match(await js("document.querySelector('.stats-summary h3').textContent"),/^\d{4}$/);
  await pad(1);
  await until("document.activeElement.dataset.navKey==='profile-statistics'");
  await pad(1);
  await until("document.activeElement.dataset.navKey==='profile'");
},dir=>{
  const now=new Date(), y=now.getFullYear()-1;
  const date=(year,month,day)=>+new Date(year,month,day,12);
  const last=new Date(now.getFullYear(),now.getMonth()-1,1);
  const starts=[date(last.getFullYear(),last.getMonth(),10),date(last.getFullYear(),last.getMonth(),12),date(y,1,8),date(y,7,8)];
  const sessions=starts.map(start=>({start,end:start+3600000,durationMs:3600000}));
  fs.writeFileSync(path.join(dir,'catalog.json'),JSON.stringify({version:1,library:null,onboardingDone:true,migrated:true,
    userData:{favorites:[],progress:{'gog:123':'beaten'}},
    backlogs:{'gog:123':{rating:null,checkpoint:'',objectives:'',guides:[],sessions}}}));
});
