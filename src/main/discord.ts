import net from 'node:net';
import { randomUUID } from 'node:crypto';

// Discord Rich Presence (v1.1) pelo IPC local do aplicativo do Discord, sem dependência.
// O protocolo é público: named pipe `discord-ipc-N`, quadros com cabeçalho de 8 bytes
// (opcode e tamanho, little-endian) seguidos de JSON. Nada passa pela internet a partir daqui:
// quem publica o status é o próprio aplicativo do Discord do usuário.

/** ID público do aplicativo "GameModeLauncher" no portal do Discord. Não é segredo. */
export const DISCORD_CLIENT_ID = '1584706198345748572';

export interface Presence {
  /** Título do jogo (linha principal). */
  title: string;
  /** Plataforma: "Steam", "Epic Games", "GOG" ou o nome do console. */
  platform: string;
  /** Início da partida em ms, para o Discord mostrar o tempo jogando. */
  start: number;
  /** Imagem https pública (capa da Steam) ou chave de arte do aplicativo. */
  image?: string;
}

const op = { handshake: 0, frame: 1, close: 2, ping: 3, pong: 4 } as const;

export function encode(code: number, payload: unknown) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  const head = Buffer.alloc(8);
  head.writeUInt32LE(code, 0);
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

/** Separa quadros completos do buffer recebido. Quadros acima de 64 KiB derrubam a conexão. */
export function decode(buffer: Buffer): { frames: { op: number; data: Record<string, unknown> }[]; rest: Buffer } {
  const frames: { op: number; data: Record<string, unknown> }[] = [];
  let offset = 0;
  while (buffer.length - offset >= 8) {
    const code = buffer.readUInt32LE(offset), size = buffer.readUInt32LE(offset + 4);
    if (size > 65536) throw new Error('Quadro do Discord grande demais.');
    if (buffer.length - offset - 8 < size) break;
    const text = buffer.toString('utf8', offset + 8, offset + 8 + size);
    offset += 8 + size;
    try {
      const data = JSON.parse(text);
      frames.push({ op: code, data: data && typeof data === 'object' ? data : {} });
    } catch { frames.push({ op: code, data: {} }); }
  }
  return { frames, rest: buffer.subarray(offset) };
}

/** Monta a atividade "Jogando": título em destaque e a plataforma logo abaixo. */
export function activity(p: Presence, legacy = false) {
  const clean = (text: string, size: number) => text.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, size) || 'Jogo';
  const image = p.image && /^https:\/\/[\w.-]+\/[\w./%-]{1,300}$/.test(p.image) || p.image && /^[a-z0-9_]{1,32}$/.test(p.image) ? p.image : 'logo';
  return {
    type: 0,
    details: clean(p.title, 128),
    state: clean(`${p.platform} · via GameModeLauncher`, 128),
    timestamps: { start: Math.floor(p.start) },
    assets: { large_image: image, large_text: clean(p.title, 128) },
    // Mostra o nome do jogo na lista de membros em vez do nome do aplicativo.
    // Versões antigas do Discord recusam o campo; nesse caso reenviamos sem ele.
    ...(legacy ? {} : { status_display_type: 2 }),
  };
}

type Connect = (pipe: string) => net.Socket;

export class DiscordPresence {
  private socket?: net.Socket;
  private ready = false;
  private connecting?: Promise<boolean>;
  private wanted: Presence | null = null;
  private legacy = false;
  private retry?: NodeJS.Timeout;
  private stopped = false;

  constructor(private readonly clientId = DISCORD_CLIENT_ID, private readonly connect: Connect = pipe => net.connect(pipe),
    private readonly retryMs = 60_000) {}

  get available() { return /^\d{17,20}$/.test(this.clientId); }

  /** Define o status. `null` limpa e fecha a conexão (o Discord remove o status sozinho). */
  set(presence: Presence | null) {
    this.wanted = presence;
    if (!presence) { this.close(); return; }
    if (!this.available || this.stopped) return;
    if (this.ready) this.send();
    else void this.open();
  }

  dispose() { this.stopped = true; this.wanted = null; this.close(); }

  private send() {
    const socket = this.socket;
    if (!socket || !this.ready || !this.wanted) return;
    socket.write(encode(op.frame, {
      cmd: 'SET_ACTIVITY', nonce: randomUUID(),
      args: { pid: process.pid, activity: activity(this.wanted, this.legacy) },
    }));
  }

  private close() {
    clearTimeout(this.retry);
    this.retry = undefined;
    this.ready = false;
    const socket = this.socket;
    this.socket = undefined;
    socket?.removeAllListeners();
    socket?.on('error', () => {});
    socket?.destroy();
  }

  // Discord fechado ou ausente: nova tentativa espaçada, só enquanto houver jogo a mostrar.
  private later() {
    this.close();
    if (this.wanted && !this.stopped) this.retry = setTimeout(() => void this.open(), this.retryMs);
    this.retry?.unref?.();
  }

  private open(): Promise<boolean> {
    return this.connecting ??= (async () => {
      for (let n = 0; n < 10 && this.wanted && !this.stopped; n++) {
        if (await this.attempt(`\\\\?\\pipe\\discord-ipc-${n}`)) return true;
      }
      this.later();
      return false;
    })().finally(() => { this.connecting = undefined; });
  }

  private attempt(pipe: string) {
    return new Promise<boolean>(resolve => {
      let settled = false;
      let pending: Buffer = Buffer.alloc(0);
      const socket = this.connect(pipe);
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (!ok) { socket.removeAllListeners(); socket.on('error', () => {}); socket.destroy(); }
        resolve(ok);
      };
      const timer = setTimeout(() => done(false), 3000);
      socket.once('error', () => done(false));
      socket.once('connect', () => socket.write(encode(op.handshake, { v: 1, client_id: this.clientId })));
      socket.on('data', (chunk: Buffer) => {
        try {
          const parsed = decode(Buffer.concat([pending, chunk]));
          pending = parsed.rest;
          for (const frame of parsed.frames) this.receive(socket, frame, done);
        } catch { done(false); this.later(); }
      });
      socket.on('close', () => {
        if (!settled) { done(false); return; }
        if (this.socket === socket) this.later();
      });
    });
  }

  private receive(socket: net.Socket, frame: { op: number; data: Record<string, unknown> }, done: (ok: boolean) => void) {
    if (frame.op === op.ping) { socket.write(encode(op.pong, frame.data)); return; }
    if (frame.op === op.close) { done(false); return; }
    if (frame.data.evt === 'READY') {
      this.socket = socket;
      this.ready = true;
      done(true);
      this.send();
      return;
    }
    // Discord antigo sem `status_display_type`: repete a atividade no formato anterior.
    if (frame.data.evt === 'ERROR' && frame.data.cmd === 'SET_ACTIVITY' && !this.legacy) {
      this.legacy = true;
      this.send();
    }
  }
}
