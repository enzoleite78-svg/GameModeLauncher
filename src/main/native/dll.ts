import path from 'node:path';

// Restringe a busca ao Windows. Falta do binário nativo ou de uma exportação
// desliga só a função afetada, inclusive em máquinas sem suporte ao XInput.
export const system32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
let enabled = true;

// O bootstrap fecha a entrada antes de os módulos resolverem suas funções nativas.
export function disableNative() { enabled = false; }

export function dll(name: string) {
  if (!enabled || process.platform !== 'win32') return;
  try {
    const koffi: typeof import('koffi') = require('koffi');
    const lib = koffi.load(path.join(system32, name + '.dll'));
    return (symbol: string | number, result: string, ...args: string[]) => {
      try { return lib.func('__stdcall', symbol, result, args); }
      catch { return undefined; }
    };
  } catch { return undefined; }
}

/** O koffi, para as poucas chamadas COM que não são funções exportadas de uma DLL. */
export function native() {
  if (!enabled || process.platform !== 'win32') return;
  try { return require('koffi') as typeof import('koffi'); } catch { return undefined; }
}
