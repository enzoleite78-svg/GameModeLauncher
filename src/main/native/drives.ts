import { dll } from './dll';

// Só enumera volumes locais. Discos de rede entram quando usados por uma biblioteca.
export function localDrives() {
  const roots:string[] = [];
  try {
    const kernel = dll('kernel32');
    const mask = kernel?.('GetLogicalDrives','uint32')?.() ?? 0;
    const type = kernel?.('GetDriveTypeW','uint32','str16');
    for(let i=0;i<26;i++) {
      const root = String.fromCharCode(65+i)+':\\';
      if ((mask & (1<<i)) && type && [2,3,6].includes(type(root))) roots.push(root);
    }
  } catch { /* Sem DLL, ainda medimos os discos conhecidos do launcher. */ }
  return roots;
}
