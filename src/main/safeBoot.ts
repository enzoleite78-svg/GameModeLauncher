import { app } from 'electron';
import { startupButtons } from './native/startupButtons';
import { disableNative } from './native/dll';

export function chooseSafeMode(args: readonly string[], probe: () => boolean) {
  if (args.includes('--safe')) return true;
  if (args.includes('--portable-smoke') || args.some(arg => arg.startsWith('--capture='))) return false;
  return probe();
}

// Este módulo é a primeira importação do main. Os testes com perfil próprio não leem o controle físico.
export const safeMode = chooseSafeMode(process.argv.slice(1), () =>
  (app?.isPackaged || (!process.env.UI_PROFILE && (process.env.VITE_DEV_URL || process.argv[1] === '.'))) ? startupButtons() : false);
if (safeMode) disableNative();
