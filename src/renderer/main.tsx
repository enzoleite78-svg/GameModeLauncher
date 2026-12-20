import { createRoot } from 'react-dom/client';
import type { LauncherApi } from '../shared/types';
import { App } from './App';
import './lib/input';
import './styles.css';
import { AutoKeyboard } from './components/Keyboard';
import { QuickHud } from './components/QuickPanel';
import { Pause } from './screens/Pause';

declare global {
  interface Window {
    api: LauncherApi;
    __debug?: { go(step: string): void; settings(patch: Partial<import('../shared/settings').Settings>): Promise<unknown>; playing(on: boolean): void };
  }
}

document.documentElement.dataset.mode = 'pc';
// O overlay não monta o App nem inicia outra varredura da biblioteca.
const overlay = location.hash === '#overlay';
const hud = location.hash === '#hud';
document.documentElement.classList.toggle('overlay', overlay || hud);
createRoot(document.getElementById('root')!).render(hud ? <QuickHud/> : overlay ? <Pause /> : <><App/><AutoKeyboard/></>);
