// Rotina exclusiva dos testes. Confina as janelas ao monitor secundário
// e usa foco virtual para não interromper o aplicativo em primeiro plano.
module.exports=function secondaryMonitor({app,screen,globalShortcut}){
  if(process.env.UI_SECONDARY!=='1')return;
  let focused;
  globalShortcut.register=()=>true;
  app.on('browser-window-created',(_,win)=>{
    const primary=screen.getPrimaryDisplay();
    const display=screen.getAllDisplays().find(d=>d.id!==primary.id);
    if(!display){console.error('Monitor secundário indisponível.');app.exit(1);return;}
    const work=display.workArea;
    const place=()=>{
      const size=win.getBounds();
      const width=Math.min(size.width,work.width),height=Math.min(size.height,work.height);
      const area={x:work.x+Math.floor((work.width-width)/2),y:work.y+Math.floor((work.height-height)/2),width,height};
      win.setBounds(area);
      // Entre monitores com escalas diferentes, o Windows muda o tamanho ao atravessar: repete já no destino.
      if(win.getBounds().width!==width||win.getBounds().height!==height)win.setBounds(area);
    };
    // Janelas secundárias e a instância cheia herdam a posição antes de aparecer.
    place();
    win.setFocusable(false);
    win.focus=()=>{focused=win;};
    win.isFocused=()=>focused===win;
    win.webContents.focus=()=>{focused=win;};
    win.webContents.isFocused=()=>focused===win;
    const showInactive=win.showInactive.bind(win);
    win.showInactive=()=>{
      place();
      if(screen.getDisplayMatching(win.getBounds()).id!==display.id){
        console.error('Janela de teste bloqueada fora do monitor secundário.');
        app.exit(1);
        return;
      }
      showInactive();
    };
    win.show=()=>{
      focused=win;
      win.showInactive();
    };
    win.on('closed',()=>{if(focused===win)focused=undefined;});
    win.webContents.once('did-finish-load',()=>{
      const debug=win.webContents.debugger;
      if(!debug.isAttached())debug.attach('1.3');
      void debug.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true}).catch(()=>{});
    });
  });
};
