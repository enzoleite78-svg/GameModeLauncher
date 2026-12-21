import { lstatSync, mkdirSync } from 'node:fs';
import path from 'node:path';

interface PortableHost {
  isPackaged: boolean;
  setPath(name: 'userData' | 'sessionData', folder: string): void;
}

// O NSIS extrai o Electron em uma pasta temporária. Os dados ficam ao lado
// do executável externo, que é a localização escolhida pelo usuário.
export function configurePortableProfile(
  app: PortableHost,
  capture: boolean,
  environment: NodeJS.ProcessEnv = process.env,
  platform = process.platform,
) {
  if (!app.isPackaged || capture || platform !== 'win32') return false;
  const exe = environment.PORTABLE_EXECUTABLE_FILE;
  const dir = environment.PORTABLE_EXECUTABLE_DIR;
  if (!exe || !dir || !path.isAbsolute(exe) || !path.isAbsolute(dir) ||
      path.relative(dir, path.dirname(exe)) || path.extname(exe).toLowerCase() !== '.exe') return false;
  const data = path.join(dir, 'dados');
  mkdirSync(data, { recursive: true });
  const stat = lstatSync(data);
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error('A pasta dados da versão portátil precisa ser uma pasta local.');
  }
  app.setPath('userData', data);
  app.setPath('sessionData', data);
  return true;
}
