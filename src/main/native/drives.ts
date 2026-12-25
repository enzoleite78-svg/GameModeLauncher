import { dll } from './dll';

/** Os mesmos discos, com o formato (FAT32 não aceita arquivos grandes) e se são removíveis. Nunca inclui discos de rede. */
export function localVolumes() {
  const kernel = dll('kernel32'), type = kernel?.('GetDriveTypeW','uint32','str16');
  const info = kernel?.('GetVolumeInformationW','bool','str16','void *','uint32','void *','void *','void *','void *','uint32');
  return localDrives().map(root => {
    const name = Buffer.alloc(64);
    let ok = false;
    try { ok = !!info?.(root,null,0,null,null,null,name,32); } catch { /* sem o formato, vale a conferência na hora de gravar */ }
    return { root, label: root.slice(0,2), removable: type?.(root) === 2, system: ok ? name.toString('utf16le').split('\0')[0] : '' };
  });
}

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
