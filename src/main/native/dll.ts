import path from 'node:path';

// Restringe a busca ao Windows. Falta do binário nativo ou de uma exportação
// desliga só a função afetada, inclusive em máquinas sem suporte ao XInput.
export const system32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
export function dll(name: string) {
  if (process.platform !== 'win32') return;
  try {
    const koffi: typeof import('koffi') = require('koffi');
    const lib = koffi.load(path.join(system32, name + '.dll'));
    return (symbol: string | number, result: string, ...args: string[]) => {
      try { return lib.func('__stdcall', symbol, result, args); }
      catch { return undefined; }
    };
  } catch { return undefined; }
}
