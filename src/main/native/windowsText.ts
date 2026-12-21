import { dll } from './dll';

// Ferramentas do Windows podem escrever UTF-8, UTF-16 ou a página OEM do console.
const convert=dll('kernel32')?.('MultiByteToWideChar','int','uint32','uint32','void *','int','void *','int');
export function windowsText(bytes:Buffer) {
  if (bytes[0]===255 && bytes[1]===254)return bytes.toString('utf16le',2);
  if(bytes[1]===0 && bytes[3]===0)return bytes.toString('utf16le');
  const utf8=bytes.toString('utf8').replace(/^\uFEFF/,'');
  if(!utf8.includes('\uFFFD')||!convert)return utf8;
  const wide=Buffer.alloc(bytes.length*2);
  const length=convert(1,0,bytes,bytes.length,wide,bytes.length);
  return length?wide.toString('utf16le',0,length*2):utf8;
}
