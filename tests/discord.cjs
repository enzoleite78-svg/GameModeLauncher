const test=require('node:test');
const assert=require('node:assert/strict');
const net=require('node:net');
const {randomUUID}=require('node:crypto');
const {buildSync}=require('esbuild');
function load(entry){
  const mod={};
  const source=buildSync({entryPoints:['src/main/'+entry+'.ts'],bundle:true,platform:'node',write:false}).outputFiles[0].text;
  new Function('module','require',source)(mod,require);
  return mod.exports;
}
const {DiscordPresence,encode,decode,activity}=load('discord');
const wait=ms=>new Promise(r=>setTimeout(r,ms));

// Servidor que imita o aplicativo do Discord num pipe exclusivo do teste.
function fakeDiscord(t,{rejectDisplayType=false}={}){
  const pipe=`\\\\?\\pipe\\gml-discord-test-${randomUUID()}`;
  const seen=[];
  const sockets=new Set();
  const server=net.createServer(socket=>{
    sockets.add(socket);
    let pending=Buffer.alloc(0);
    socket.on('data',chunk=>{
      const parsed=decode(Buffer.concat([pending,chunk]));
      pending=parsed.rest;
      for(const frame of parsed.frames){
        seen.push(frame);
        if(frame.op===0)socket.write(encode(1,{cmd:'DISPATCH',evt:'READY'}));
        if(frame.op===1&&rejectDisplayType&&'status_display_type' in frame.data.args.activity)
          socket.write(encode(1,{cmd:'SET_ACTIVITY',evt:'ERROR',nonce:frame.data.nonce}));
      }
    });
    socket.on('close',()=>sockets.delete(socket));
    socket.on('error',()=>{});
  });
  server.listen(pipe);
  t.after(()=>new Promise(r=>{for(const s of sockets)s.destroy();server.close(r);}));
  return {seen,sockets,connect:name=>name.endsWith('discord-ipc-0')?net.connect(pipe):Object.assign(new net.Socket(),{}).destroy(new Error('ausente'))};
}

test('quadros: cabeçalho little-endian, quadros partidos e limite de tamanho',()=>{
  const frame=encode(1,{a:'ç'});
  assert.equal(frame.readUInt32LE(0),1);
  assert.equal(frame.readUInt32LE(4),frame.length-8);
  const half=decode(frame.subarray(0,10));
  assert.equal(half.frames.length,0);
  assert.equal(decode(Buffer.concat([half.rest,frame.subarray(10)])).frames[0].data.a,'ç');
  const huge=Buffer.alloc(8);huge.writeUInt32LE(1,0);huge.writeUInt32LE(70000,4);
  assert.throws(()=>decode(huge));
});

test('atividade: título, plataforma, início e imagem só de origem segura',()=>{
  const a=activity({title:'Jogo\nNovo',platform:'Steam',start:1000.7,image:'https://cdn.cloudflare.steamstatic.com/steam/apps/10/header.jpg'});
  assert.equal(a.details,'Jogo Novo');
  assert.equal(a.state,'Steam · via GameModeLauncher');
  assert.equal(a.timestamps.start,1000);
  assert.match(a.assets.large_image,/^https:/);
  assert.equal(activity({title:'x',platform:'y',start:1,image:'javascript:alert(1)'}).assets.large_image,'logo');
  assert.ok(!('status_display_type' in activity({title:'x',platform:'y',start:1},true)));
});

test('handshake com o ID, status enviado após READY e limpo ao fechar a partida',async t=>{
  const fake=fakeDiscord(t);
  const presence=new DiscordPresence('123456789012345678',fake.connect,50);
  presence.set({title:'Hades',platform:'Steam',start:5000});
  for(let i=0;i<40&&fake.seen.length<2;i++)await wait(25);
  assert.deepEqual(fake.seen[0],{op:0,data:{v:1,client_id:'123456789012345678'}});
  assert.equal(fake.seen[1].data.cmd,'SET_ACTIVITY');
  assert.equal(fake.seen[1].data.args.activity.details,'Hades');
  assert.equal(fake.seen[1].data.args.pid,process.pid);
  presence.set(null);
  for(let i=0;i<40&&fake.sockets.size;i++)await wait(25);
  assert.equal(fake.sockets.size,0);
  presence.dispose();
});

test('Discord antigo recusa status_display_type: reenvia no formato anterior',async t=>{
  const fake=fakeDiscord(t,{rejectDisplayType:true});
  const presence=new DiscordPresence('123456789012345678',fake.connect,50);
  presence.set({title:'Celeste',platform:'GOG',start:1});
  for(let i=0;i<40&&fake.seen.length<3;i++)await wait(25);
  assert.ok(!('status_display_type' in fake.seen[2].data.args.activity));
  presence.dispose();
});

test('sem ID configurado ou sem Discord aberto não conecta nem lança erro',async()=>{
  let calls=0;
  const none=new DiscordPresence('',()=>{calls++;return new net.Socket();});
  none.set({title:'x',platform:'y',start:1});
  assert.equal(calls,0);
  const absent=new DiscordPresence('123456789012345678',()=>{calls++;const s=new net.Socket();setImmediate(()=>s.destroy(new Error('ENOENT')));return s;},10_000);
  absent.set({title:'x',platform:'y',start:1});
  await wait(100);
  assert.equal(calls,10);
  absent.dispose();
});
