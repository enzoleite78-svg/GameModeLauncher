import { createRoot } from 'react-dom/client';
import type { LauncherApi } from '../shared/types';
import { App } from './App';
import './lib/input';
import './styles.css';

declare global {
  interface Window {
    api: LauncherApi;
    __debug?: { go(step: string): void; settings(patch: Partial<import('../shared/settings').Settings>): Promise<unknown>; playing(on: boolean): void };
  }
}

document.documentElement.dataset.mode = 'pc';
createRoot(document.getElementById('root')!).render(<App />);
