// HID direto (v1.2, C2): SetupAPI para enumerar e ReadFile assíncrono (OVERLAPPED) para ler.
// Sempre com FILE_SHARE_READ | FILE_SHARE_WRITE: a Steam e o Windows continuam usando o controle.
// Nada aqui bloqueia o processo principal: cada leitura pendente é conferida sem espera no
// próximo ciclo (HasOverlappedIoCompleted) e drenada até a fila esvaziar.
import { dll } from './dll';

const setup = dll('setupapi');
const hidLib = dll('hid');
const kernel = dll('kernel32');

const getHidGuid = hidLib?.('HidD_GetHidGuid', 'void', 'void *');
const classDevs = setup?.('SetupDiGetClassDevsW', 'intptr_t', 'void *', 'void *', 'void *', 'uint32');
const enumInterfaces = setup?.('SetupDiEnumDeviceInterfaces', 'int', 'intptr_t', 'void *', 'void *', 'uint32', 'void *');
const interfaceDetail = setup?.('SetupDiGetDeviceInterfaceDetailW', 'int', 'intptr_t', 'void *', 'void *', 'uint32', 'void *', 'void *');
const destroyList = setup?.('SetupDiDestroyDeviceInfoList', 'int', 'intptr_t');
const createFile = kernel?.('CreateFileW', 'intptr_t', 'str16', 'uint32', 'uint32', 'void *', 'uint32', 'uint32', 'void *');
const closeHandle = kernel?.('CloseHandle', 'int', 'intptr_t');
const readFile = kernel?.('ReadFile', 'int', 'intptr_t', 'void *', 'uint32', 'void *', 'void *');
const writeFile = kernel?.('WriteFile', 'int', 'intptr_t', 'void *', 'uint32', 'void *', 'void *');
const overlappedResult = kernel?.('GetOverlappedResult', 'int', 'intptr_t', 'void *', 'void *', 'int');
const cancelIo = kernel?.('CancelIoEx', 'int', 'intptr_t', 'void *');
const attributes = hidLib?.('HidD_GetAttributes', 'int', 'intptr_t', 'void *');
const preparsed = hidLib?.('HidD_GetPreparsedData', 'int', 'intptr_t', 'void *');
const freePreparsed = hidLib?.('HidD_FreePreparsedData', 'int', 'uintptr_t');
const caps = hidLib?.('HidP_GetCaps', 'uint32', 'uintptr_t', 'void *');
const serialString = hidLib?.('HidD_GetSerialNumberString', 'int', 'intptr_t', 'void *', 'uint32');
const getFeature = hidLib?.('HidD_GetFeature', 'int', 'intptr_t', 'void *', 'uint32');
const inputBuffers = hidLib?.('HidD_SetNumInputBuffers', 'int', 'intptr_t', 'uint32');

export const hidAvailable = !!(getHidGuid && classDevs && enumInterfaces && interfaceDetail && createFile && readFile &&
  overlappedResult && cancelIo && attributes && preparsed && caps && closeHandle);

const GENERIC_READ = 0x80000000, GENERIC_WRITE = 0x40000000;
const SHARE = 0x1 | 0x2, OPEN_EXISTING = 3, FLAG_OVERLAPPED = 0x40000000;
const INVALID = -1;
const STATUS_PENDING = 0x103n;
/** Valor que o Windows nunca grava em OVERLAPPED.Internal: indica que a operação nem começou. */
const UNSTARTED = 0xffffffffffffffffn;

export interface HidInfo { path: string; vendor: number; product: number }

/** Caminhos e VID/PID dos dispositivos HID presentes. Abre cada um sem acesso, só para ler os atributos. */
export function listHid(): HidInfo[] {
  if (!hidAvailable) return [];
  const guid = Buffer.alloc(16);
  getHidGuid!(guid);
  const list = classDevs!(guid, null, null, 0x12) as number; // DIGCF_PRESENT | DIGCF_DEVICEINTERFACE
  if (list === INVALID || !list) return [];
  const out: HidInfo[] = [];
  try {
    const data = Buffer.alloc(32);
    const detail = Buffer.alloc(2048);
    for (let i = 0; i < 256; i++) {
      data.fill(0); data.writeUInt32LE(32, 0);
      if (!enumInterfaces!(list, null, guid, i, data)) break;
      detail.fill(0); detail.writeUInt32LE(8, 0); // cbSize de SP_DEVICE_INTERFACE_DETAIL_DATA_W no x64
      if (!interfaceDetail!(list, data, detail, detail.length, null, null)) continue;
      const raw = detail.toString('utf16le', 4);
      const path = raw.slice(0, raw.indexOf('\0') < 0 ? raw.length : raw.indexOf('\0'));
      if (!path) continue;
      const h = createFile!(path, 0, SHARE, null, OPEN_EXISTING, 0, null) as number;
      if (h === INVALID) continue;
      try {
        const attr = Buffer.alloc(12);
        attr.writeUInt32LE(12, 0);
        if (attributes!(h, attr)) out.push({ path, vendor: attr.readUInt16LE(4), product: attr.readUInt16LE(6) });
      } finally { closeHandle!(h); }
    }
  } finally { destroyList?.(list); }
  return out;
}

/** Operação assíncrona com buffer e OVERLAPPED vivos enquanto o Windows escreve neles. */
class Pending {
  readonly ov = Buffer.alloc(32);
  readonly count = Buffer.alloc(4);
  active = false;
  constructor(readonly buffer: Buffer) {}
  reset() { this.ov.fill(0); this.ov.writeBigUInt64LE(UNSTARTED, 0); }
  get status() { return this.ov.readBigUInt64LE(0); }
}

export interface HidDevice {
  readonly bluetooth: boolean;
  readonly serial: string;
  readonly writable: boolean;
  readonly outputLength: number;
  readonly inputLength: number;
  /** Página de uso HID: separa o canal de configuração do controle comum. */
  readonly usagePage: number;
  /** Relatórios que chegaram desde a última chamada (no máximo 64). Lança erro se o controle sumiu. */
  read(): Buffer[];
  /** Envia um relatório de saída sem esperar. Falso se ainda há um envio pendente. */
  write(report: Buffer): boolean;
  feature(id: number): Buffer | null;
  close(): void;
}

/** Abre para leitura (e escrita, se o Windows permitir), sempre compartilhado. */
export function openHid(path: string): HidDevice | null {
  if (!hidAvailable) return null;
  let writable = true;
  let h = createFile!(path, GENERIC_READ | GENERIC_WRITE, SHARE, null, OPEN_EXISTING, FLAG_OVERLAPPED, null) as number;
  if (h === INVALID) { writable = false; h = createFile!(path, GENERIC_READ, SHARE, null, OPEN_EXISTING, FLAG_OVERLAPPED, null) as number; }
  if (h === INVALID) return null;
  const pointer = Buffer.alloc(8);
  const info = Buffer.alloc(64);
  if (!preparsed!(h, pointer)) { closeHandle!(h); return null; }
  const data = pointer.readBigUInt64LE(0);
  const ok = caps!(data, info) === 0x110000;
  freePreparsed?.(data);
  const usagePage = info.readUInt16LE(2), inputLength = info.readUInt16LE(4), outputLength = info.readUInt16LE(6), featureLength = info.readUInt16LE(8);
  if (!ok || inputLength < 2 || inputLength > 1024) { closeHandle!(h); return null; }
  inputBuffers?.(h, 8);
  const serialBuffer = Buffer.alloc(256);
  const serial = serialString?.(h, serialBuffer, serialBuffer.length) ? serialBuffer.toString('utf16le').split('\0')[0].slice(0, 64) : '';
  const reading = new Pending(Buffer.alloc(inputLength));
  const sending = new Pending(Buffer.alloc(Math.max(1, outputLength)));
  let closed = false;

  const start = (p: Pending, fn: typeof readFile, length: number) => {
    p.reset();
    const done = fn!(h, p.buffer, length, null, p.ov);
    // Falhou antes de enfileirar (o Windows não tocou no OVERLAPPED): o controle saiu.
    if (!done && p.status === UNSTARTED) return false;
    p.active = true;
    return true;
  };
  const finish = (p: Pending) => {
    if (!p.active || p.status === STATUS_PENDING) return null;
    p.active = false;
    return overlappedResult!(h, p.ov, p.count, 0) ? p.count.readUInt32LE(0) : -1;
  };
  const stop = (p: Pending) => {
    if (!p.active) return;
    cancelIo!(h, p.ov);
    // Espera a própria operação cancelada terminar antes de liberar o buffer.
    overlappedResult!(h, p.ov, p.count, 1);
    p.active = false;
  };

  return {
    bluetooth: /00001124-0000-1000-8000-00805f9b34fb|bthenum|bthledevice/i.test(path),
    serial, writable, outputLength, inputLength, usagePage,
    read() {
      if (closed) throw new Error('Controle fechado.');
      const out: Buffer[] = [];
      for (let i = 0; i < 64; i++) {
        if (!reading.active && !start(reading, readFile, inputLength)) throw new Error('Controle desconectado.');
        const bytes = finish(reading);
        if (bytes === null) break;
        if (bytes < 0) throw new Error('Controle desconectado.');
        if (bytes > 0) out.push(Buffer.from(reading.buffer.subarray(0, bytes)));
      }
      return out;
    },
    write(report) {
      if (closed || !writable || !writeFile || outputLength < 2) return false;
      if (sending.active && finish(sending) === null) return false;
      sending.buffer.fill(0);
      report.copy(sending.buffer, 0, 0, Math.min(report.length, outputLength));
      return start(sending, writeFile, outputLength);
    },
    feature(id) {
      if (closed || !getFeature || featureLength < 2) return null;
      const buffer = Buffer.alloc(featureLength);
      buffer[0] = id;
      return getFeature(h, buffer, featureLength) ? buffer : null;
    },
    close() {
      if (closed) return;
      closed = true;
      stop(reading);
      stop(sending);
      closeHandle!(h);
    },
  };
}
