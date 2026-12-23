// Avisa um programa que já está aberto por um evento com nome do Windows. Só abre um evento que ele criou; nunca cria.
import { dll } from './dll';

const kernel = dll('kernel32');
const open = kernel?.('OpenEventW', 'void *', 'uint32', 'int', 'str16');
const set = kernel?.('SetEvent', 'int', 'void *'), close = kernel?.('CloseHandle', 'int', 'void *');
export function signalEvent(name: string): boolean {
  const handle = open?.(2, 0, name);
  if (!handle) return false;
  try { return !!set?.(handle); } finally { close?.(handle); }
}
