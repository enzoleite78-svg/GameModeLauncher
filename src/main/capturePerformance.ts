import { BrowserWindow } from 'electron';
import type { Overlay } from './overlay';

// Executado no renderer real de produção. Cada amostra espera o próximo frame do Chromium.
async function measureRenderer(started: number, retro: boolean) {
  const frame = () => new Promise<number>(resolve => requestAnimationFrame(resolve));
  const wait = async (selector: string) => {
    const until = performance.now() + 20_000;
    while (!document.querySelector(selector)) {
      if (performance.now() > until) throw new Error(`Tela não abriu: ${selector}`);
      await frame();
    }
    await frame();
  };
  await wait('.home .home-sections');
  const homeMs = Date.now() - started;
  let start = performance.now();
  window.__debug!.go('library');
  await wait('.library .card-slot');
  const gridMs = performance.now() - start;
  const grid = document.querySelector<HTMLElement>('.library')!;
  const samples: number[] = [];
  let cards = 0;
  let last = await frame();
  for (let i = 1; i <= 60; i++) {
    // Percorre a altura virtual inteira utilizando a rolagem normal do componente.
    grid.scrollTop = (grid.scrollHeight - grid.clientHeight) * i / 60;
    const next = await frame();
    samples.push(next - last);
    last = next;
    cards = Math.max(cards, grid.querySelectorAll('.card-slot').length);
  }
  const reachedEnd = grid.scrollHeight - grid.clientHeight - grid.scrollTop < 2;
  const focusEnd = (document.activeElement as HTMLElement)?.dataset.navKey;
  grid.scrollTop = 0;
  await wait('[data-nav-key="lib-capture:0"]');
  document.querySelector<HTMLElement>('[data-nav-key="lib-capture:0"]')!.focus({ preventScroll: true });
  const navigation: number[] = [];
  last = await frame();
  for (let i = 0; i < 24; i++) {
    window.__debug!.go('move-down');
    const next = await frame();
    navigation.push(next - last);
    last = next;
  }
  const focusAfterKeys = (document.activeElement as HTMLElement)?.dataset.navKey;
  let shelfMs: number | undefined;
  if (retro) {
    start = performance.now();
    window.__debug!.go('museum');
    await wait('#museum canvas.on');
    shelfMs = performance.now() - start;
  }
  samples.sort((a, b) => a - b);
  navigation.sort((a, b) => a - b);
  return { homeMs, gridMs: Math.round(gridMs), shelfMs: shelfMs === undefined ? undefined : Math.round(shelfMs),
    frameP95: Math.round(samples[Math.ceil(samples.length * .95) - 1]), worstFrame: Math.round(samples.at(-1)!),
    keyP95: Math.round(navigation[Math.ceil(navigation.length * .95) - 1]), cards, reachedEnd, focusEnd, focusAfterKeys };
}

async function cycleRenderer(cycles: number) {
  const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  const screens = [
    ['avatar', '[data-nav-key^="pick-"]'], ['accounts', '[data-nav-key="steam-input"]'], ['play', '.ready-profile'],
    ['library', '.library .card-slot'], ['game', '.game-page'], ['details', '.details-empty, .details-area'],
    ['folders', '.folder-list'], ['settings', '.settings-screen'], ['controllers-tester', '.control-tester'],
    ['system-main', '.system-page'], ['wireless-main', '.system-page'], ['storage-main', '.storage'],
    ['maintenance-main', '.maintenance'], ['quick-panel', '.quick-drawer[open]'],
    ['profile', '.profile-panel'], ['social-news', '.news-panel'], ['statistics', '.stats-page'],
    ['retro-setup', '.retro-setup'], ['museum', 'html[data-shelf]'], ['retro-game', '.retro-game-page'],
  ];
  const go = window.__debug!.go;
  const ready = async (selector: string, step: string, cycle: number) => {
    const deadline = performance.now() + 6000;
    for (;;) {
      await frame();
      const element = document.querySelector<HTMLElement>(selector);
      if (element) return element;
      if (performance.now() > deadline) {
        // O estado da tela separa uma falha de abertura de uma troca de tela que não chegou.
        const w = window as unknown as Record<string, unknown>;
        throw new Error(`Ciclo ${cycle}: ${step} não abriu ` + JSON.stringify({ app: document.querySelector('.app')?.className, retro: [...document.querySelectorAll('.retro-picker, .retro-load, .retro-setup, .rgrid, .retro-sheet, .retro-game-page, .retro')].map(e => e.className),
          focus: document.activeElement?.getAttribute('data-nav-key'), on: w.__museumOn, off: w.__museumOff, visible: document.visibilityState, toast: document.querySelector('.toast')?.textContent }));
      }
    }
  };
  for (let i = 0; i < cycles; i++) {
    for (const [step, selector] of screens) {
      go('performance-reset');
      await frame();
      if (step === 'retro-game') {
        // Abre a mesma ficha da estante pela lista, sem depender do tempo da animação 3D.
        go('retro-grid');
        (await ready('.rgrid button', step, i + 1)).click();
        (await ready('[data-nav-key=sheet-details]', step, i + 1)).click();
      } else go(step);
      await ready(selector, step, i + 1);
    }
  }
  go('performance-reset');
  await frame();
  return screens.map(([step]) => step);
}

export async function measureCapture(win: BrowserWindow, options: {
  pc: number; retro: boolean; cycles: boolean; started: number;
  overlay(): Overlay | undefined; showHud(): void; hideHud(): void;
}) {
  const contents = win.webContents;
  const run = <T>(code: string): Promise<T> => contents.executeJavaScript(code);
  const debuggerApi = contents.debugger;
  if (!Number.isFinite(options.started)) throw new Error('Horário de início da medição inválido.');
  const data = await run(`(${measureRenderer.toString()})(${options.started}, ${options.retro})`);
  console.log(`[performance] ${JSON.stringify({ pc: options.pc, retro: options.retro ? 5000 : 0, ...data as object })}`);
  if (!options.cycles) return;

  await run('window.__debug.settings({reduceMotion:true,sound:false})');
  const settle = () => new Promise(resolve => setTimeout(resolve, 1100));
  const sample = async () => {
    await settle();
    await debuggerApi.sendCommand('HeapProfiler.collectGarbage');
    const { usedSize } = await debuggerApi.sendCommand('Runtime.getHeapUsage');
    const dom = await debuggerApi.sendCommand('Memory.getDOMCounters');
    const resources = process.getActiveResourcesInfo();
    return { heap: usedSize, ...dom, windows: BrowserWindow.getAllWindows().length,
      watchers: resources.filter(kind => kind === 'FSEventWrap').length,
      timers: resources.filter(kind => kind === 'Timeout').length };
  };
  // O aquecimento separa carregamento legítimo de módulos e caches da retenção após fechar telas.
  await run(`(${cycleRenderer.toString()})(2)`);
  const initial = await sample();
  const screens = await run(`(${cycleRenderer.toString()})(25)`);
  const middle = await sample();
  await run(`(${cycleRenderer.toString()})(25)`);
  const final = await sample();

  // Cria as janelas com os mesmos serviços do app. No modo captura elas ficam fora da tela.
  for (let i = 0; i < 50; i++) {
    const menu = options.overlay();
    if (!menu) throw new Error('Overlay indisponível no ensaio.');
    menu.toggle();
    await menu.window!.webContents.executeJavaScript('document.readyState');
    menu.dismiss();
    options.showHud();
    const hud = BrowserWindow.getAllWindows().find(candidate => candidate !== win);
    if (!hud) throw new Error('HUD indisponível no ensaio.');
    await hud.webContents.executeJavaScript('document.readyState');
    options.hideHud();
    if (BrowserWindow.getAllWindows().length !== 1) throw new Error('Sobrou uma janela após fechar overlay e HUD.');
  }
  const afterWindows = await sample();
  console.log(`[lifecycle] ${JSON.stringify({ screens, cycles: 50, initial, middle, final, afterWindows })}`);
}
