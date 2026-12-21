const test=require('node:test');
const assert=require('node:assert/strict');
const {buildSync}=require('esbuild');
const mod={};
const source=buildSync({entryPoints:['src/main/discordView.ts'],bundle:true,platform:'node',write:false,external:['electron']}).outputFiles[0].text;
new Function('module','require',source)(mod,name=>name==='electron'?{}:require(name));
const {discordHost,allowPermission,chromeAgent}=mod.exports;

test('navegação principal só no Discord, por HTTPS e sem credenciais',()=>{
  for(const url of ['https://discord.com/app','https://ptb.discord.com/channels/@me','https://discordapp.com/x','https://cdn.discordapp.com/a.png'])
    assert.ok(discordHost(url),url);
  for(const url of ['http://discord.com/app','https://discord.com.evil.com/','https://evildiscord.com/','https://user:pw@discord.com/',
    'https://discord.com:8443/','javascript:alert(1)','https://example.com/discord.com'])
    assert.ok(!discordHost(url),url);
});

test('permissões: só microfone e notificações para o Discord; câmera e tela negadas',()=>{
  assert.ok(allowPermission('media','https://discord.com',{mediaTypes:['audio']}));
  assert.ok(!allowPermission('media','https://discord.com',{mediaTypes:['video']}));
  assert.ok(!allowPermission('media','https://discord.com',{mediaTypes:['audio','video']}));
  assert.ok(!allowPermission('media','https://discord.com',{mediaTypes:[]}));
  assert.ok(allowPermission('notifications','https://discord.com'));
  assert.ok(!allowPermission('notifications','https://example.com'));
  assert.ok(!allowPermission('media','https://example.com',{mediaTypes:['audio']}));
  for(const p of ['geolocation','display-capture','openExternal','fileSystem','midi','hid','usb','serial'])
    assert.ok(!allowPermission(p,'https://discord.com'),p);
});

test('agente de usuário sem Electron nem o nome do app',()=>{
  const agent='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) gamemodelauncher/1.1.0 Chrome/140.0.0.0 Electron/45.0.0 Safari/537.36';
  assert.equal(chromeAgent(agent),'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36');
});
