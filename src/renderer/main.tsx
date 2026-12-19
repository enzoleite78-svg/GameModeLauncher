import { createRoot } from 'react-dom/client';
import type { LauncherApi } from '../shared/types';
import { App } from './App';
import './lib/input';
import './styles.css';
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
document.documentElement.classList.toggle('overlay', overlay);
createRoot(document.getElementById('root')!).render(overlay ? <Pause /> : <App />);
