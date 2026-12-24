// HDR de uma tela, pela API pública do Windows. O Windows 11 24H2 separou o HDR do gerenciamento automático de cor:
// a consulta antiga responde "cor avançada ligada" nos dois casos, e por isso o launcher mostrava HDR ligado sem estar.
type Call = ((packet: Buffer) => number) | undefined;
export function packet(type: number, size: number, identity: Buffer) {
  const b = Buffer.alloc(size);
  b.writeUInt32LE(type); b.writeUInt32LE(size, 4); identity.copy(b, 8, 0, 12);
  return b;
}
/** Consulta nova (24H2). undefined = este Windows não a conhece. */
function modern(getInfo: Call, identity: Buffer) {
  const b = packet(15, 36, identity);
  if (getInfo?.(b) !== 0) return undefined;
  const flags = b.readUInt32LE(20);
  // 0x10 = a tela aceita HDR; 0x08 = bloqueado por uma regra do PC; 0x20 = HDR ligado pela pessoa.
  return flags & 0x10 && !(flags & 8) ? !!(flags & 0x20) : null;
}
/** null = a tela não tem HDR ou não deu para saber. */
export function hdrState(getInfo: Call, identity: Buffer): boolean | null {
  const now = modern(getInfo, identity);
  if (now !== undefined) return now;
  const b = packet(9, 32, identity);
  if (getInfo?.(b) !== 0) return null;
  const flags = b.readUInt32LE(20);
  // 0x04 = só cores amplas, sem HDR.
  return flags & 1 && !(flags & 8) ? !!(flags & 2) && !(flags & 4) : null;
}
export function setHdrState(getInfo: Call, setInfo: Call, identity: Buffer, on: boolean) {
  const b = packet(modern(getInfo, identity) === undefined ? 10 : 16, 24, identity);
  b.writeUInt32LE(Number(on), 20);
  return setInfo?.(b) === 0;
}
