const electron = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function exercise(win, test, file) {
  const js = code => win.webContents.executeJavaScript(code);
  // As janelas aparecem sob o cursor do PC. Não misturar movimento físico
  // com a sequência simulada nem deixar o mouse acordar a tela de descanso.
  await js(`for (const type of ['mousemove', 'mouseover', 'mouseenter', 'pointermove', 'pointerover'])
    window.addEventListener(type, event => { if (event.isTrusted) event.stopImmediatePropagation(); }, true)`);
  // Como nas capturas, isola o controle simulado de outras janelas do Windows.
  // Pause, Detalhes e Discord verificam a transferência real de foco entre janelas.
  if (!['pause-ui.cjs', 'details-ui.cjs', 'discord-ui.cjs'].includes(path.basename(file))) {
    const debug = win.webContents.debugger;
    if(!debug.isAttached())debug.attach('1.3');
    await debug.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
  }
  await js('navigator.getGamepads=()=>[];void 0');
  const key = () => js('document.activeElement.dataset.navKey');
  const catalog = () => js('window.api.getCatalog()');
  const click = async id => {
    const selector = JSON.stringify('[data-nav-key="' + id + '"]');
    await js(`{ const el = document.querySelector(${selector}); el.focus(); el.click(); }`);
    await wait(250);
  };
  const press = async code => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: code });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: code });
    await wait(160);
  };
  // Alimenta a mesma leitura de quadros da Gamepad API usada pelo controle físico.
  const pad = button => js(`(async () => {
    const controller = { index: 0, id: 'Xbox', connected: true, axes: [], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    navigator.getGamepads = () => [controller];
    const connected = new Event('gamepadconnected');
    connected.gamepad = controller;
    window.dispatchEvent(connected);
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    await frame();
    controller.buttons[${button}] = { pressed: true };
    await frame();
    controller.buttons[${button}].pressed = false;
    await frame();
  })()`);
  const capture = async name => {
    const dir = path.join(__dirname, '../.captures');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name + '.png'), (await win.webContents.capturePage()).toPNG());
  };
  for (let i = 0; i < 80 && !(await catalog()).library?.games.length; i++) await wait(150);
  const before = (await catalog()).library;
  assert.ok(before?.games.length, 'O teste requer um jogo instalado.');
  // Eventos keyDown/keyUp sintéticos não inserem texto no Chromium.
  const insertText = text => win.webContents.insertText(text);
  return test({ js, key, catalog, click, press, insertText, pad, capture, before, wait });
}

module.exports = function run(file, test, prepare) {
  if (process.type === 'browser') {
    const { app } = electron;
    const dir = process.env.UI_PROFILE;
    assert.ok(dir);
    app.setPath('userData', dir);
    app.setPath('sessionData', dir);
    // Usa a biblioteca instalada para navegar, mas a partida do dono do PC não
    // deve bloquear lançamentos simulados nem mudar as horas durante o roteiro.
    const cp=require('node:child_process');
    const execFile=cp.execFile;
    cp.execFile=(exe,args,...rest)=>{
      const name=path.basename(exe).toLowerCase();
      if(name==='netsh.exe' && args[0]==='wlan'){
        const samples={
          interfaces:'Name : Wi-Fi\r\nState : connected\r\nSSID : Teste Wi-Fi\r\nSignal : 82%',
          networks:'There are 2 networks currently visible.\r\nSSID 1 : Teste Wi-Fi\r\nAuthentication : WPA2-Personal\r\nEncryption : CCMP\r\nSignal : 82%\r\nSSID 2 : Teste Visitantes\r\nAuthentication : WPA3-Personal\r\nEncryption : CCMP\r\nSignal : 61%',
          profiles:'All User Profile : Teste Wi-Fi'
        };
        const callback=rest.at(-1);
        setImmediate(()=>args[1]==='show'?callback(null,Buffer.from(samples[args[2]]??'')):callback(new Error('Mudança de Wi-Fi bloqueada no teste.')));
        return;
      }
      if(name==='powershell.exe' && args.some(arg=>arg.includes('Get-PnpDevice -Class Bluetooth'))){
        setImmediate(()=>rest.at(-1)(null,JSON.stringify([{name:'Controle de teste',connected:true}])));
        return;
      }
      if(exe==='reg' && Array.isArray(args) && args.at(-1)==='RunningAppID'){
        setImmediate(()=>rest.at(-1)(null,'RunningAppID REG_DWORD 0x0'));
        return;
      }
      return execFile(exe,args,...rest);
    };
    // A ferramenta de Bluetooth nunca toca no rádio nem nos aparelhos de quem roda a suíte.
    const spawn=cp.spawn;
    cp.spawn=(exe,args,...rest)=>{
      if(path.basename(String(exe)).toLowerCase()!=='powershell.exe'||!args?.includes('-EncodedCommand'))return spawn(exe,args,...rest);
      const {EventEmitter}=require('node:events');
      const {PassThrough}=require('node:stream');
      const child=Object.assign(new EventEmitter(),{pid:0,stdout:new PassThrough(),stdin:new EventEmitter()});
      const end=()=>{child.stdout.end();setImmediate(()=>child.emit('close',0));};
      const say=(...lines)=>child.stdout.write(lines.map(l=>l.join('\t')+'\n').join(''));
      let asked=false;
      child.kill=()=>{end();return true;};
      child.stdin.write=text=>{
        if(asked){if(text.startsWith('SIM'))say(['OK','Paired']);else say(['FAIL','Rejected']);end();return true;}
        asked=true;
        const ask=JSON.parse(text.split('\n')[0]);
        setTimeout(()=>{
          if(ask.op==='radios')say(['RADIO','Bluetooth','On'],['OK']);
          else if(ask.op==='scan')say(['DEV','Bluetooth#Bluetooth00:11-22:33','Fone de teste','','classic'],['OK']);
          else if(ask.op==='pair'){say(['PIN','ConfirmPinMatch','123456']);return;}
          else say(['OK']);
          end();
        },20);
        return true;
      };
      return child;
    };
    const promises=require('node:fs/promises');
    const readFile=promises.readFile;
    const history=new Map();
    promises.readFile=(file,...options)=>{
      if(typeof file==='string' && path.basename(file).toLowerCase()==='localconfig.vdf'){
        if(!history.has(file))history.set(file,readFile(file,...options));
        return history.get(file);
      }
      return readFile(file,...options);
    };
    // As ações da suíte vêm de dispositivos simulados. Ignore a entrada XInput
    // física, preservando as outras DLLs usadas nas leituras do Windows.
    const koffi=require('koffi');
    const loadDll=koffi.load;
    koffi.load=(file,...args)=>{
      if(/xinput(?:1_4|9_1_0)\.dll$/i.test(file))throw new Error('XInput físico isolado no teste.');
      return loadDll(file,...args);
    };
    require('./secondary-monitor.cjs')(electron);
    prepare?.(dir);
    app.once('browser-window-created', (_, win) => {
      win.once('ready-to-show', () => setTimeout(() => {
        exercise(win, test, file).then(() => app.quit(), error => { console.error(error); app.exit(1); });
      }, 500));
    });
    require('../dist/main/index.cjs');
  } else {
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'launcher-folders-ui-'));
    const child = require('node:child_process').spawn(electron, [file, '--windowed', '--user-data-dir=' + dir], {
      stdio: 'inherit', env: { ...process.env, UI_PROFILE: dir, VITE_DEV_URL: '', SAVE_HOME_SANDBOX: '1' },
    });
    child.on('exit', code => { process.exitCode = code ?? 1; });
  }
};
