// De onde vem cada emulador. Só https e só os endereços daqui, inclusive a cada redirecionamento. O nome do arquivo tem de
// bater com o da versão portátil de Windows 64 bits: instaladores nunca entram. Conferido nas páginas oficiais em 29/12/2026.
import { RETROARCH_CORES } from '../shared/retro';
import { STORE_TEXT, type StoreCode } from '../shared/emulatorStore';

/** O texto nunca leva endereço nem caminho: ele pode parar no registro. */
export class StoreProblem extends Error {
  constructor(readonly code: StoreCode) { super(STORE_TEXT[code]); }
}

export interface Release {
  version: string; date: string;
  url: string; size: number;
  /** Endereços aceitos para este arquivo, também depois de redirecionar. */
  hosts: readonly string[];
  sha256?: string; etag?: string;
}

type Source =
  /**
   * `id`: número do projeto no GitHub. O nome pode ir parar com outro dono; o número, não.
   * `rolling`: a mesma versão é trocada no lugar, então o nome dela é a data.
   */
  | { kind: 'github'; repo: string; id: number; file: RegExp; rolling?: true }
  | { kind: 'dolphin' } | { kind: 'retroarch' };
const git = (repo: string, id: number, file: RegExp, rolling?: true): Source => ({ kind: 'github', repo, id, file, ...(rolling && { rolling }) });
export const SOURCES: Record<string, Source> = {
  retroarch: { kind: 'retroarch' }, dolphin: { kind: 'dolphin' },
  cemu: git('cemu-project/Cemu', 527719753, /^cemu-[\d.]+-windows-x64\.zip$/),
  azahar: git('azahar-emu/azahar', 767183985, /^azahar-windows-msvc-[\d.]+\.zip$/),
  melonds: git('melonDS-emu/melonDS', 58894582, /^melonDS-(?:[\d.]+-)?windows-x86_64\.zip$/),
  mgba: git('mgba-emu/mgba', 27788471, /^mGBA-[\d.]+-win64\.7z$/),
  // O autor parou o repositório antigo (SourMesen/Mesen2, na 2.1.1) e aponta para este, que ele mantém com a comunidade.
  mesen: git('nesdev-org/MesenCE', 1156946994, /^Mesen_[\d.]+_Windows\.zip$/),
  snes9x: git('snes9xgit/snes9x', 938908, /^snes9x-[\d.]+-win32-x64\.zip$/),
  duckstation: git('stenzek/duckstation', 207245092, /^duckstation-windows-x64-release\.zip$/, true),
  pcsx2: git('PCSX2/pcsx2', 15379620, /^pcsx2-v[\d.]+-windows-x64-Qt\.7z$/),
  rpcs3: git('RPCS3/rpcs3-binaries-win', 135854144, /^rpcs3-v[\d.]+-\d+-[0-9a-f]{8}_win64(?:_msvc)?\.7z$/),
  ppsspp: git('hrydgard/ppsspp', 6486826, /^PPSSPP-v[\d.]+-Windows-x64\.zip$/),
  vita3k: git('Vita3K/Vita3K', 119111364, /^windows-latest\.zip$/, true),
  xemu: git('xemu-project/xemu', 241270996, /^xemu-[\d.]+-windows-x86_64\.zip$/),
  xenia: git('xenia-canary/xenia-canary', 200145485, /^xenia_canary_windows\.(?:7z|zip)$/, true),
  flycast: git('flyinghead/flycast', 131286494, /^flycast-win64-[\d.]+\.zip$/),
};
const GITHUB = ['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'], API = ['api.github.com'];
const DOLPHIN = ['dl.dolphin-emu.org'], LIBRETRO = ['buildbot.libretro.com'];
/** Arquivos cuja origem não publica a soma, baixados e conferidos em 29/12/2026. */
const KNOWN: Record<string, string> = {
  'https://github.com/cemu-project/Cemu/releases/download/v2.6/cemu-2.6-windows-x64.zip': 'a6bcc2bc42a362d10213819948f3152fae7d47f70067f25939b51d3ddcfb0896',
  'https://github.com/snes9xgit/snes9x/releases/download/1.63/snes9x-1.63-win32-x64.zip': 'e2bd103819051eae57d163cdbbf6b3b92db73fdd4a6a0ee6a939e507eaa95db8',
  'https://dl.dolphin-emu.org/releases/2612/dolphin-2612-x64.7z': 'fc5a702ef369a822cd29c61e114ee36499ad747fe7acdc439bc2a907e890f5ad',
  'https://buildbot.libretro.com/stable/1.22.2/windows/x86_64/RetroArch.7z': 'b2139b1d0f9d4526dc6b5ce23cbb3efdc766096fa6f2c3df016818b486ac6372',
};
const LEAST = 256 * 1024, MOST = 800 * 1024 ** 2;
const sized = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= LEAST && (n as number) <= MOST;
const day = (v: unknown) => typeof v === 'string' && /^\d{4}-\d\d-\d\d/.test(v) ? v.slice(0, 10) : '';

export class StoreWeb {
  constructor(private readonly request: typeof fetch = fetch, private readonly wait = 30_000) {}

  /** Segue os redirecionamentos um por um: cada endereço novo passa pela mesma conferência. */
  async open(url: string, hosts: readonly string[], init: { method?: 'GET' | 'HEAD'; headers?: Record<string, string>; signal?: AbortSignal } = {}): Promise<Response> {
    for (let hop = 0; hop < 6; hop++) {
      const at = URL.canParse(url) ? new URL(url) : null;
      if (!at || at.protocol !== 'https:' || at.port || at.username || at.password || !hosts.includes(at.hostname)) throw new StoreProblem('redirect');
      // O relógio vale até a resposta começar; quem lê um arquivo grande tem o próprio.
      const timer = new AbortController(), clock = setTimeout(() => timer.abort(), this.wait);
      let res: Response;
      try {
        res = await this.request(at.href, { method: init.method ?? 'GET', redirect: 'manual', credentials: 'omit', headers: { 'user-agent': 'GameModeLauncher', ...init.headers }, signal: init.signal ? AbortSignal.any([init.signal, timer.signal]) : timer.signal });
      } catch { init.signal?.throwIfAborted(); throw new StoreProblem('offline'); } finally { clearTimeout(clock); }
      if (res.ok) return res;
      const next = [301, 302, 303, 307, 308].includes(res.status) ? res.headers.get('location') : null;
      await res.body?.cancel().catch(() => {});
      if (!next) throw new StoreProblem(res.status === 403 || res.status === 429 || res.status >= 500 ? 'busy' : res.status === 404 || res.status === 410 ? 'gone' : 'other');
      if (!URL.canParse(next, at.href)) throw new StoreProblem('redirect');
      url = new URL(next, at.href).href;
    }
    throw new StoreProblem('redirect');
  }
  private async text(url: string, hosts: readonly string[], signal?: AbortSignal) {
    const limit = AbortSignal.timeout(this.wait), parts: Uint8Array[] = [];
    let size = 0;
    try {
      const res = await this.open(url, hosts, { signal: signal ? AbortSignal.any([signal, limit]) : limit, headers: { accept: 'application/json, text/plain' } });
      for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) { size += part.length; if (size > 4 * 1024 ** 2) throw new StoreProblem('other'); parts.push(part); }
    } catch (err) { signal?.throwIfAborted(); throw err instanceof StoreProblem ? err : new StoreProblem('offline'); }
    return Buffer.concat(parts).toString('utf8');
  }
  private async json(url: string, hosts: readonly string[], signal?: AbortSignal) {
    try { return JSON.parse(await this.text(url, hosts, signal)) as Record<string, any>; } catch (err) { if (err instanceof SyntaxError) throw new StoreProblem('other'); throw err; }
  }
  /** Pede pelo número e confere o nome: projeto que mudou de dono ou de nome para aqui, até o launcher ser atualizado. */
  private async latest(repo: string, id: number, signal?: AbortSignal) {
    const r = await this.json(`https://api.github.com/repositories/${id}/releases/latest`, API, signal);
    if (!String(r?.html_url).toLowerCase().startsWith(`https://github.com/${repo}/releases/`.toLowerCase())) throw new StoreProblem('gone');
    if (!r || r.draft || r.prerelease || typeof r.tag_name !== 'string' || !/^[\w.+-]{1,80}$/.test(r.tag_name)) throw new StoreProblem('gone');
    return r;
  }
  /** Tamanho de um arquivo fora do GitHub. */
  private async head(url: string, hosts: readonly string[], signal?: AbortSignal) {
    const res = await this.open(url, hosts, { method: 'HEAD', signal }), size = Number(res.headers.get('content-length')), etag = res.headers.get('etag');
    if (!sized(size)) throw new StoreProblem('gone');
    return { size, ...(etag && { etag }), ...(KNOWN[url] && { sha256: KNOWN[url] }) };
  }

  /** Última versão estável. */
  async find(preset: string, signal?: AbortSignal): Promise<Release> {
    const source = Object.hasOwn(SOURCES, preset) ? SOURCES[preset] : null;
    if (!source) throw new StoreProblem('gone');
    if (source.kind === 'github') {
      const r = await this.latest(source.repo, source.id, signal), assets = Array.isArray(r.assets) ? r.assets as Record<string, unknown>[] : [];
      const found = assets.filter(a => typeof a?.name === 'string' && source.file.test(a.name) && a.state === 'uploaded' && sized(a.size));
      if (found.length !== 1) throw new StoreProblem('gone');
      // O endereço é montado aqui, e não lido da resposta.
      const [a] = found, url = `https://github.com/${source.repo}/releases/download/${encodeURIComponent(r.tag_name)}/${a.name as string}`;
      const sum = /^sha256:([0-9a-f]{64})$/.exec(String(a.digest ?? ''))?.[1] ?? KNOWN[url], date = day(source.rolling ? a.updated_at ?? r.published_at : r.published_at);
      return { version: source.rolling && date ? date.split('-').reverse().join('/') : preset === 'rpcs3' ? /v([\d.]+-\d+)/.exec(a.name as string)![1] : r.tag_name.replace(/^v(?=\d)/, ''), date, url, size: a.size as number, hosts: GITHUB, ...(sum && { sha256: sum }) };
    }
    if (source.kind === 'dolphin') {
      const r = await this.json('https://dolphin-emu.org/update/latest/beta', ['dolphin-emu.org'], signal), version = r?.shortrev;
      const url = `https://dl.dolphin-emu.org/releases/${version}/dolphin-${version}-x64.7z`;
      // Só vale se o próprio site apontar para o mesmo arquivo.
      if (typeof version !== 'string' || !/^\d{4}[a-z]?$/.test(version) || !Array.isArray(r.artifacts) || !r.artifacts.some((a: { url?: unknown }) => a?.url === url)) throw new StoreProblem('gone');
      return { version, date: day(r.date), url, hosts: DOLPHIN, ...await this.head(url, DOLPHIN, signal) };
    }
    const r = await this.latest('libretro/RetroArch', 689344, signal), version = /^v(\d+\.\d+\.\d+)$/.exec(r.tag_name)?.[1];
    if (!version) throw new StoreProblem('gone');
    const url = `https://buildbot.libretro.com/stable/${version}/windows/x86_64/RetroArch.7z`;
    return { version, date: day(r.published_at), url, hosts: LIBRETRO, ...await this.head(url, LIBRETRO, signal) };
  }

  /** Núcleo do RetroArch, do mesmo lugar que o próprio RetroArch usa. O site não publica SHA-256 deles. */
  async core(system: string, signal?: AbortSignal): Promise<Release & { name: string; dll: string }> {
    const name = RETROARCH_CORES[system], dll = name + '_libretro.dll', dir = 'https://buildbot.libretro.com/nightly/windows/x86_64/latest/';
    if (!name) throw new StoreProblem('gone');
    const line = (await this.text(dir + '.index-extended', LIBRETRO, signal)).split(/\r?\n/).map(l => /^(\d{4}-\d\d-\d\d) [0-9a-f]{8} (\S+)$/.exec(l)).find(m => m?.[2] === dll + '.zip');
    if (!line) throw new StoreProblem('gone');
    return { name, dll, version: line[1], date: line[1], url: dir + dll + '.zip', hosts: LIBRETRO, ...await this.head(dir + dll + '.zip', LIBRETRO, signal) };
  }
}
