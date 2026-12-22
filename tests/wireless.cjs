const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {buildSync}=require('esbuild');

function load(name){
  const module={};
  new Function('module','require',buildSync({entryPoints:['src/main/'+name+'.ts'],bundle:true,platform:'node',write:false,
    external:['koffi']}).outputFiles[0].text)(module,require);
  return module.exports;
}
const {parseInterfaces,parseNetworks,parseProfiles,Wifi,validPassword}=load('wifi');
const {parseBluetooth}=load('bluetooth');
const {WirelessService}=load('wireless');

const en='Name : Wi-Fi\nState : connected\nSSID : Casa: 5 GHz\nBSSID : 01:02:03:04:05:06\nSignal : 75%';
const pt='Nome : Wi-Fi\r\nEstado : conectado\r\nSSID : Casa: 5 GHz\r\nBSSID : 01:02:03:04:05:06\r\nSinal : 75%';
const nearbyPT='Há 2 redes visíveis no momento.\nSSID 1 : Casa: 5 GHz\nAutenticação : WPA2-Pessoal\nCriptografia : CCMP\nBSSID 1 : aa:bb:cc:dd:ee:ff\nSinal : 50%\nBSSID 2 : aa:bb:cc:dd:ee:10\nSinal : 82%\nSSID 2 : Café\nAutenticação : Aberta\nCriptografia : Nenhuma\nSinal : 27%';
const nearbyEN=nearbyPT.replace('Há 2 redes visíveis no momento.','There are 2 networks currently visible.')
  .replaceAll('Autenticação','Authentication').replaceAll('Criptografia','Encryption')
  .replaceAll('Pessoal','Personal').replaceAll('Sinal','Signal').replace('Aberta','Open').replace('Nenhuma','None');

test('interfaces e redes em pt-BR e inglês, SSID com dois-pontos e sinal do melhor BSSID',()=>{
  const expected=[{name:'Wi-Fi',connection:{name:'Casa: 5 GHz',signal:75}}];
  assert.deepEqual(parseInterfaces(en),expected);
  assert.deepEqual(parseInterfaces(pt),expected);
  assert.deepEqual(parseInterfaces(pt+'\nNome : Adaptador 2\nEstado : desconectado\nSSID : antiga'),[...expected,{name:'Adaptador 2'}]);
  const wireless=[{name:'Casa: 5 GHz',security:'wpa2',signal:82},{name:'Café',security:'open',signal:27}];
  assert.deepEqual(parseNetworks(nearbyPT),wireless);
  assert.deepEqual(parseNetworks(nearbyEN),wireless);
  assert.equal(parseNetworks(nearbyEN.replace('WPA2-Personal','WPA2-Enterprise'))[0].security,'other');
  assert.equal(parseNetworks(nearbyEN.replace('WPA2-Personal','WPA3-Personal'))[0].security,'wpa3');
});
test('perfis locais em pt-BR e inglês e recusa de seleção fora da lista atual',async()=>{
  assert.deepEqual(parseProfiles('Perfil de Todos os Usuários : Casa\nPerfil do usuário atual : Escritório\nPerfil de grupo : Política\nAll User Profile : *'),['Casa','Escritório']);
  assert.deepEqual(parseProfiles('All User Profile : Rede 1\nCurrent User Profile : Rede 2'),['Rede 1','Rede 2']);
  const calls=[];
  const wifi=new Wifi('',async args=>{
    calls.push(args);
    return args[1]==='interfaces'?pt:args[1]==='profiles'?'All User Profile : Casa':
      args[0]==='connect'?'Solicitação de conexão concluída com sucesso.':'Profile "Casa" is deleted from interface "Wi-Fi".';
  });
  assert.equal(await wifi.known('Wi-Fi','*',true),false);
  assert.equal(await wifi.known('Wi-Fi','Ausente',false),false);
  assert.ok(await wifi.known('Wi-Fi','Casa',false));
  assert.ok(await wifi.known('Wi-Fi','Casa',true));
  assert.deepEqual(calls.filter(a=>a[0]==='connect'||a[0]==='delete'),[
    ['connect','name=Casa','interface=Wi-Fi'],['delete','profile','name=Casa','interface=Wi-Fi'],
  ]);
});
test('perfil pessoal escapa XML, usa arquivo temporário e limpa mesmo se o netsh falhar',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'wifi-test-'));
  t.after(()=>fs.rmdir(root));
  const password=['abc','<&>','xyz'].join('');
  assert.ok(validPassword('wpa2',password));
  assert.ok(!validPassword('wpa3','a'.repeat(64)));
  let file;
  const wifi=new Wifi(root,async args=>{
    if(args[1]==='interfaces')return pt;
    if(args[0]==='add'){
      file=args.find(arg=>arg.startsWith('filename=')).slice(9);
      const xml=await fs.readFile(file,'utf8');
      assert.ok(file.startsWith(root+path.sep));
      assert.match(xml,/<keyMaterial>abc&lt;&amp;&gt;xyz<\/keyMaterial>/);
      assert.match(xml,/<connectionMode>manual<\/connectionMode>/);
      assert.match(xml,/<name>Casa &amp; TV<\/name>/);
      assert.ok(!args.some(arg=>arg.includes(password)));
      return undefined;
    }
    assert.fail('Tentou conectar após erro da importação.');
  });
  assert.equal(await wifi.join('Wi-Fi',{name:'Casa & TV',security:'wpa2'},password),false);
  await assert.rejects(fs.stat(file),{code:'ENOENT'});
  assert.deepEqual(await fs.readdir(root),[]);
});
test('Bluetooth agrupa Classic e LE sem confundir status de driver com conexão',()=>{
  const list=parseBluetooth(JSON.stringify([
    {key:'a',name:'Fone',connected:false},{key:'a',name:'Fone',connected:true},
    {key:'b',name:'Controle',status:'OK'},{key:'c',name:'Teclado',connected:false},
  ]));
  assert.ok(list.every(d=>d.ids.length===0));
  assert.deepEqual(list.map(({name,connected})=>({name,connected})),[{name:'Controle',connected:null},{name:'Fone',connected:true},{name:'Teclado',connected:false}]);
  assert.equal(parseBluetooth('erro'),null);
  assert.deepEqual(parseBluetooth('[]'),[]);
});
test('tokens de Wi-Fi exigem confirmação da mesma janela e nunca devolvem a senha',async()=>{
  const calls=[];
  const manager=new WirelessService({
    wifi:{interfaces:async()=>[{name:'Wi-Fi'}],networks:async()=>({available:true,networks:[{name:'Casa',security:'wpa2'}]}),
      profiles:async()=>['Salva'],known:async(...args)=>{calls.push(args);return true;},
      join:async(adapter,network,password)=>{calls.push([adapter,network.name,password.length]);return true;}},
    bluetooth:async()=>[],open:async key=>calls.push(key),
  });
  const {state}=await manager.command(1,'state');
  const adapter=state.adapters[0];
  const tokenFor=(kind,id)=>manager.command(1,'review',{kind,adapter:adapter.id,id});
  assert.ok((await tokenFor('forget','*')).error);
  const {review}=await tokenFor('forget',adapter.profiles[0].id);
  assert.ok((await manager.command(2,'confirm',review.token)).error);
  assert.deepEqual(calls,[]);
  const reply=await manager.command(1,'confirm',review.token);
  assert.match(reply.message,/removido/);
  assert.ok((await manager.command(1,'confirm',review.token)).error);
  const join=await tokenFor('join',adapter.networks[0].id);
  const secret=Array.from({length:11},(_,i)=>String.fromCharCode(65+i)).join('');
  const result=await manager.command(1,'confirm',join.review.token,secret);
  assert.ok(result.message);
  assert.ok(!JSON.stringify(result).includes(secret));
  assert.deepEqual(calls,[['Wi-Fi','Salva',true],['Wi-Fi','Casa',11]]);
});
test('rede nova recusada pelo Windows não deixa o perfil com a senha para trás',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'wifi-test-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const calls=[];
  const wifi=new Wifi(root,async args=>{
    calls.push(args);
    if(args[1]==='interfaces')return pt;
    if(args[0]==='add')return 'O perfil Casa foi adicionado na interface Wi-Fi.';
    if(args[0]==='delete')return 'O perfil foi excluído da interface Wi-Fi.';
    return undefined; // connect falhou
  });
  assert.equal(await wifi.join('Wi-Fi',{name:'Casa',security:'wpa2'},'senha-secreta'),false);
  const connect=calls.find(a=>a[0]==='connect'), remove=calls.find(a=>a[0]==='delete');
  assert.ok(connect&&remove,'removeu o perfil criado');
  assert.equal(remove.find(a=>a.startsWith('name=')),connect.find(a=>a.startsWith('name=')));
  assert.ok(remove.find(a=>a.startsWith('name=')).startsWith('name=Casa · '));
});

test('Bluetooth: tokens escondem os endereços, código é conferido e cancelar interrompe',async()=>{
  const calls=[];
  const pair=(id,code)=>{
    let finish;const done=new Promise(resolve=>{finish=resolve;});
    calls.push(['pair',id]);
    setImmediate(()=>code('ProvidePin',''));
    return {done,reply:text=>{calls.push(['reply',text]);finish({ok:true,detail:''});},stop:()=>{calls.push(['stop']);finish({ok:false,detail:''});}};
  };
  const manager=new WirelessService({
    wifi:{interfaces:async()=>[],networks:async()=>({available:true,networks:[]}),profiles:async()=>[],join:async()=>false,known:async()=>false},
    bluetooth:async()=>[{ids:['Bluetooth#a'],name:'Fone',connected:true},{ids:[],name:'Sem endereço',connected:null}],
    radio:async()=>true,setRadio:async on=>{calls.push(['radio',on]);return true;},
    scan:async()=>[{ids:['Bluetooth#novo'],name:'Controle'}],pair,unpair:async ids=>{calls.push(['unpair',...ids]);return true;},
    open:async()=>{},
  });
  assert.ok((await manager.command(1,'scan')).error,'precisa ler o estado antes');
  const {state}=await manager.command(1,'state');
  assert.equal(state.radio,true);
  assert.ok(!JSON.stringify(state).includes('Bluetooth#'));
  assert.equal(state.bluetooth[1].id,undefined);
  const {found}=await manager.command(1,'scan');
  assert.ok(!JSON.stringify(found).includes('Bluetooth#'));
  assert.ok((await manager.command(1,'review',{kind:'pair',id:'Bluetooth#novo'})).error,'endereço direto é recusado');
  const ask=async()=>(await manager.command(1,'confirm',(await manager.command(1,'review',{kind:'pair',id:found[0].id})).review.token)).review;
  const first=await ask();
  assert.equal(first.pin,true);
  assert.ok((await manager.command(1,'confirm',first.token,'')).error);
  assert.match((await manager.command(1,'confirm',first.token,'0000')).message,/pareado/);
  assert.deepEqual(calls,[['pair','Bluetooth#novo'],['reply','SIM 0000']]);
  const second=await ask();
  assert.ok(second.token);
  assert.match((await manager.command(1,'cancel')).message,/cancelado/);
  assert.deepEqual(calls.at(-1),['stop']);
  const remove=await manager.command(1,'review',{kind:'unpair',id:state.bluetooth[0].id});
  assert.match((await manager.command(1,'confirm',remove.review.token)).message,/removido/);
  assert.deepEqual(calls.at(-1),['unpair','Bluetooth#a']);
  const off=await manager.command(1,'review',{kind:'radio',on:false});
  assert.match(off.review.note,/desconectar/);
  await manager.command(1,'confirm',off.review.token);
  assert.deepEqual(calls.at(-1),['radio',false]);
});

test('Bluetooth: aparelho que termina antes da confirmação na tela ainda informa o resultado',async()=>{
  let finish;
  const manager=new WirelessService({
    wifi:{interfaces:async()=>[]},bluetooth:async()=>[],radio:async()=>true,scan:async()=>[{ids:['Bluetooth#t'],name:'Teclado'}],open:async()=>{},
    pair:(id,code)=>{const done=new Promise(r=>{finish=r;});setImmediate(()=>code('DisplayPin','4321'));return {done,reply:()=>assert.fail('não há o que responder'),stop:()=>finish({ok:false,detail:''})};},
  });
  await manager.command(1,'state');
  const {found}=await manager.command(1,'scan');
  const {review}=await manager.command(1,'review',{kind:'pair',id:found[0].id});
  const step=await manager.command(1,'confirm',review.token);
  assert.match(step.review.label,/4321/);
  finish({ok:true,detail:'Paired'});
  await new Promise(r=>setImmediate(r));
  assert.match((await manager.command(1,'confirm',step.review.token)).message,/pareado/);
});
