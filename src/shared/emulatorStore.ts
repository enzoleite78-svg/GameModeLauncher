// Emuladores que o launcher baixa do lugar oficial, só depois do sim da pessoa. Aqui ficam o que a interface enxerga e o que
// cada emulador precisa na primeira vez. Endereços de download, tamanhos e pastas são do processo principal (emulatorSources.ts
// e emulatorStore.ts). Origens, licenças e nomes de arquivo conferidos nas páginas oficiais em 29/12/2026.
import { BIOS } from './bios';
import { presetById, systemById } from './retro';

export interface StoreLink { id: string; label: string }
export interface StoreEmulator {
  /** Como a origem aparece para a pessoa. */
  from: string;
  /** Página oficial, aberta no navegador. null = não há. */
  site: string | null;
  license: string;
  /** Por que o launcher não baixa este. Só a página, ou o cadastro à mão. */
  manual?: string;
  /** O que falta para abrir de primeira, além da BIOS do console. */
  needs?: string;
  /** Páginas oficiais do que falta. */
  links?: Record<string, { label: string; url: string }>;
}
const SONY = 'https://www.playstation.com/pt-br/support/hardware/';
export const STORE: Record<string, StoreEmulator> = {
  retroarch: { from: 'buildbot.libretro.com', site: 'https://www.retroarch.com/?page=platforms', license: 'GPL-3.0' },
  dolphin: { from: 'dolphin-emu.org', site: 'https://dolphin-emu.org/download/', license: 'GPL-2.0 ou mais nova' },
  cemu: { from: 'github.com/cemu-project/Cemu', site: 'https://cemu.info', license: 'MPL-2.0', needs: 'Jogos em .wua e em pasta abrem direto. Os .wud e .wux pedem as chaves do seu Wii U, que o launcher não baixa.' },
  ryujinx: { from: '', site: null, license: '', manual: 'Os projetos originais de emulador de Switch foram encerrados, e o launcher não baixa cópias. Se você já tem um, adicione escolhendo o programa.' },
  azahar: { from: 'github.com/azahar-emu/azahar', site: 'https://azahar-emu.org/pages/download/', license: 'GPL-3.0', needs: 'O Azahar só abre jogos de 3DS sem criptografia.' },
  melonds: { from: 'github.com/melonDS-emu/melonDS', site: 'https://melonds.kuribo64.net/downloads.php', license: 'GPL-3.0', needs: 'O controle precisa ser escolhido uma vez dentro do melonDS.' },
  mgba: { from: 'github.com/mgba-emu/mgba', site: 'https://mgba.io/downloads.html', license: 'MPL-2.0' },
  mesen: { from: 'github.com/nesdev-org/MesenCE', site: 'https://www.mesen.ca', license: 'GPL-3.0' },
  snes9x: { from: 'github.com/snes9xgit/snes9x', site: 'https://github.com/snes9xgit/snes9x/releases', license: 'Snes9x (uso não comercial)', needs: 'O controle precisa ser escolhido uma vez dentro do Snes9x.' },
  duckstation: { from: 'github.com/stenzek/duckstation', site: 'https://www.duckstation.org', license: 'CC BY-NC-ND 4.0 (uso não comercial)' },
  pcsx2: { from: 'github.com/PCSX2/pcsx2', site: 'https://pcsx2.net/downloads', license: 'GPL-3.0' },
  rpcs3: { from: 'github.com/RPCS3/rpcs3-binaries-win', site: 'https://rpcs3.net/download', license: 'GPL-2.0',
    needs: 'Falta o sistema do PS3, que é da Sony. Baixe na página oficial da Sony e instale uma vez dentro do RPCS3, em Arquivo, Instalar firmware.',
    links: { firmware: { label: 'Sistema do PS3 no site da Sony', url: SONY + 'ps3/system-software/' } } },
  ppsspp: { from: 'github.com/hrydgard/ppsspp', site: 'https://www.ppsspp.org/download/', license: 'GPL-2.0 ou mais nova' },
  vita3k: { from: 'github.com/Vita3K/Vita3K', site: 'https://vita3k.org', license: 'GPL-2.0',
    needs: 'Faltam o sistema do PS Vita e o pacote de fontes, que são da Sony. O guia oficial do Vita3K mostra onde baixar, e ele instala os dois na primeira vez que abre.',
    links: { firmware: { label: 'Sistema do PS Vita no site da Sony', url: SONY + 'psvita/system-software/' }, guide: { label: 'Guia oficial do Vita3K', url: 'https://vita3k.org/quickstart.html' } } },
  xemu: { from: 'github.com/xemu-project/xemu', site: 'https://xemu.app', license: 'GPL-2.0',
    needs: 'Faltam os arquivos do seu Xbox (BIOS, MCPX e a imagem do HD), que o launcher não baixa. Escolha os três uma vez dentro do xemu.',
    links: { guide: { label: 'Arquivos que o xemu pede', url: 'https://xemu.app/docs/required-files/' } } },
  xenia: { from: 'github.com/xenia-canary/xenia-canary', site: 'https://github.com/xenia-canary/xenia-canary/releases', license: 'BSD-3-Clause' },
  flycast: { from: 'github.com/flyinghead/flycast', site: 'https://github.com/flyinghead/flycast/releases', license: 'GPL-2.0' },
};
/** Página oficial da Microsoft: alguns emuladores não abrem sem essas bibliotecas. O launcher não as instala. */
export const RUNTIME = { label: 'Visual C++ no site da Microsoft', url: 'https://learn.microsoft.com/pt-br/cpp/windows/latest-supported-vc-redist' };

/** Emuladores de cada console, o sugerido primeiro: o que já reconhece o controle e abre sem ajuste. */
export const SUGGESTED: Record<string, readonly string[]> = {
  nes: ['mesen', 'retroarch'], snes: ['mesen', 'snes9x', 'retroarch'], n64: ['retroarch'], gc: ['dolphin', 'retroarch'], wii: ['dolphin', 'retroarch'], wiiu: ['cemu'], switch: ['ryujinx'],
  gb: ['mgba', 'mesen', 'retroarch'], gbc: ['mgba', 'mesen', 'retroarch'], gba: ['mgba', 'retroarch'], nds: ['melonds', 'retroarch'], n3ds: ['azahar'],
  ps1: ['duckstation', 'retroarch'], ps2: ['pcsx2'], ps3: ['rpcs3'], psp: ['ppsspp', 'retroarch'], vita: ['vita3k'], xbox: ['xemu'], x360: ['xenia'],
  sms: ['mesen', 'retroarch'], md: ['retroarch'], saturn: ['retroarch'], dc: ['flycast', 'retroarch'], pce: ['mesen', 'retroarch'], arcade: ['retroarch'],
};

/** O que falta para este emulador abrir jogos deste console, em frases prontas. Sem console, só o que vale para todos. */
export function storeNotes(preset: string, system: string | null): string[] {
  const out: string[] = [], name = presetById(preset)?.name ?? '';
  const only = presetById(preset)?.systems, at = system ?? (only?.length === 1 ? only[0] : null);
  const files = at ? (BIOS[at] ?? []).filter(b => b.required) : [];
  if (at && files.length) {
    const list = files.map(b => b.anyBin ? b.label : `${b.file} (${b.label})`).join(', ');
    out.push(at === 'pce' ? `Só os jogos em CD do PC Engine pedem uma BIOS: ${list}. O launcher não baixa BIOS.`
      : `O ${systemById(at)!.name} precisa da BIOS do seu console, que o launcher não baixa: ${list}${files.length > 1 ? '. Basta a da região do jogo' : ''}. ${preset === 'retroarch' ? 'Coloque na pasta system do RetroArch.' : `Coloque na pasta bios do ${name}.`}`);
  }
  if (STORE[preset]?.needs) out.push(STORE[preset].needs);
  return out;
}

export interface StoreDisk { token: string; label: string; free: number; suggested: boolean; /** Pasta que será criada, só para mostrar. */ folder: string; warning?: string; /** Não dá para usar. */ problem?: string }
/**
 * O que a tela mostra antes de perguntar.
 *  download  baixar o emulador (e, no RetroArch, o núcleo do console)
 *  core      o RetroArch já está no launcher e só falta o núcleo deste console
 *  ready     já está neste PC: é só usar, sem baixar nada
 *  manual    o launcher não baixa este; `problem` explica
 *  offline   não deu para consultar a origem agora; `problem` explica
 */
export type StoreKind = 'download' | 'core' | 'ready' | 'manual' | 'offline';
export interface StoreOffer {
  /** Vale como o "sim" desta oferta, por 30 minutos. Ausente em manual e offline. */
  token?: string;
  kind: StoreKind;
  preset: string; name: string; system: string | null;
  /** Jogo que pediu, para abrir depois. */
  game?: string;
  problem?: string;
  from: string; license: string;
  version?: string;
  /** Data da versão, AAAA-MM-DD. */
  date?: string;
  /** Bytes a baixar, com o núcleo junto. */
  size?: number;
  /** Espaço usado enquanto instala. É uma estimativa: o valor certo só aparece depois de baixar. */
  need?: number;
  /** Como o arquivo é conferido. sha256 = soma publicada na origem ou já conhecida pelo launcher; site = tamanho e origem. */
  check?: 'sha256' | 'site';
  /** Núcleo do RetroArch que vem junto. */
  core?: string;
  notes: string[];
  /** Páginas oficiais: passe o id para emulatorStoreLink. */
  links: StoreLink[];
  disks: StoreDisk[];
  /** Outros que servem para o console: chame emulatorStoreOffer de novo com o `preset`. */
  others: { preset: string; name: string }[];
}
export type StorePhase = 'queued' | 'checking' | 'downloading' | 'waiting' | 'playing' | 'extracting' | 'finishing' | 'done' | 'error';
export interface StoreJob {
  id: string; preset: string; name: string; system: string | null; kind: 'download' | 'core' | 'ready';
  version?: string; phase: StorePhase;
  /** Bytes baixados; em `extracting`, bytes já descompactados. */
  received: number; total: number;
  /** Bytes por segundo. 0 = parado ou ainda medindo. */
  speed: number;
  /** Texto pronto de `error` e `waiting`. */
  message?: string; code?: StoreCode;
  /** Em `done`: id do emulador já cadastrado. */
  emulator?: string;
  /** Jogo que pediu: em `done`, a tela pode abrir com playRetro(). */
  game?: string;
  /** Em `done`: o que ainda falta para jogar. */
  notes: string[]; links: StoreLink[];
}
export interface StoreItem { preset: string; name: string; systems: string[]; from: string; license: string; /** Já está cadastrado. */ have: boolean; manual?: string; links: StoreLink[]; /** Baixado por aqui. */ installed?: { version: string; at: number } }
export interface StoreView { items: StoreItem[]; jobs: StoreJob[] }
export type StoreTarget = { game: string; preset?: string } | { system: string; preset?: string } | { preset: string };
/** nothing = pode abrir; emulator = falta o emulador; core = o RetroArch está sem o núcleo do console. */
export type StoreNeeds = 'nothing' | 'emulator' | 'core';
export type StoreAction = 'cancel' | 'retry' | 'dismiss';

export const STORE_TEXT = {
  offline: 'Sem conexão com o site oficial. Confira a internet e tente de novo.',
  busy: 'O site oficial está ocupado ou limitou os pedidos. Tente mais tarde (pode levar até uma hora).',
  gone: 'O site oficial não tem uma versão portátil para Windows agora. Veja a página oficial.',
  changed: 'Saiu uma versão nova enquanto o launcher baixava. Tente de novo.',
  recheck: 'O arquivo no site oficial não é mais o que o launcher mostrou antes. Nada foi baixado. Procure o emulador de novo para conferir a versão.',
  redirect: 'O download foi mandado para um endereço que não é o oficial. Por segurança, nada foi baixado.',
  corrupt: 'O arquivo chegou diferente do publicado no site oficial e foi descartado.',
  archive: 'O pacote veio com defeito e não abriu por inteiro. Tente de novo.',
  unsafe: 'O pacote tem conteúdo que não deveria estar ali. Por segurança, nada foi instalado.',
  program: 'O programa esperado não estava no pacote. Nada foi instalado.',
  tool: 'Este Windows não tem a ferramenta que abre .7z. Baixe pela página oficial e adicione o emulador à mão.',
  'disk-full': 'Não há espaço livre suficiente neste disco.',
  'disk-gone': 'O disco escolhido não está disponível.',
  write: 'O Windows não deixou gravar nesta pasta.',
  library: 'O emulador está na pasta, mas não entrou no launcher. Tente de novo.',
  other: 'Não foi possível baixar o emulador.',
} as const;
export type StoreCode = keyof typeof STORE_TEXT;

export const storeLinks = (preset: string): StoreLink[] => {
  const e = STORE[preset];
  return [...e?.site ? [{ id: 'site', label: 'Página oficial' }] : [], ...Object.entries(e?.links ?? {}).map(([id, l]) => ({ id, label: l.label }))];
};
/** Endereço de um link do catálogo. A interface só manda o id. */
export const storeUrl = (preset: unknown, link: unknown): string | null => {
  const e = typeof preset === 'string' && Object.hasOwn(STORE, preset) ? STORE[preset] : null;
  if (!e || typeof link !== 'string') return null;
  return link === 'site' ? e.site : link === 'runtime' ? RUNTIME.url : e.links && Object.hasOwn(e.links, link) ? e.links[link].url : null;
};

/*
 * API para a tela (window.api)
 *
 *   emulatorStoreNeeds(target)          nothing | emulator | core, na hora e sem internet. Chame antes de abrir ou instalar; se
 *                                       faltar algo, mostre a pergunta e só então peça a oferta.
 *   emulatorStoreOffer(target)          o que falta para um jogo, um console ou um emulador da lista. null = não falta nada.
 *                                       Só consulta: nada é baixado. Usa a internet.
 *   emulatorStoreGet(token, disk)       o "sim". `disk` é o token de offer.disks (null = o sugerido). Devolve o id do pedido.
 *                                       O download da ROM do Drive segue ao mesmo tempo, em outra fila.
 *   emulatorStoreJob(id, action)        cancel | retry (só em error) | dismiss (tira da lista os prontos e os com erro).
 *   emulatorStore()                     lista para "Baixar emulador" e os pedidos em andamento.
 *   emulatorStoreLink(preset, link)     abre a página oficial no navegador: um id de `links`.
 *                                       Erro `recheck`: a origem mudou depois da pergunta e `retry` não passa; peça uma oferta nova.
 *   onEmulatorStore(cb)                 pedidos mudaram. Em `done`, o emulador já está cadastrado (retro:changed sai junto).
 *
 * Pergunta: "Falta o emulador do PlayStation 2. Baixar o PCSX2 2.8.2 (25 MB) de github.com/PCSX2/pcsx2?" com Baixar, Escolher
 * outro (offer.others), Já tenho (retroAddEmulator) e Agora não. Mostre a pasta do disco escolhido e as `notes` antes do sim.
 * Em `done` com `game`: se `notes` estiver vazio, chame playRetro(game); senão mostre as notas e um botão Jogar.
 *
 * No perfil de teste (SAVE_HOME_SANDBOX) e na captura, o processo principal responde com os dados de mentira daqui, sem rede.
 */
export const demoOffer = (preset: string, system: string | null, game?: string): StoreOffer => {
  const e = STORE[preset], name = presetById(preset)!.name, base = { preset, name, system, ...(game && { game }), from: e.from, license: e.license, links: storeLinks(preset),
    others: (system ? SUGGESTED[system] ?? [] : []).filter(p => p !== preset).map(p => ({ preset: p, name: presetById(p)!.name })) };
  if (e.manual) return { ...base, kind: 'manual', problem: e.manual, notes: [], disks: [] };
  return { ...base, kind: 'download', token: `demo:${preset}:${system ?? ''}:${game ?? ''}`, version: '1.2.3', date: '2026-12-01', size: 48e6, need: 300e6, check: 'sha256', notes: storeNotes(preset, system),
    ...(preset === 'retroarch' && system && { core: 'núcleo de teste' }),
    disks: [{ token: 'demo-d', label: 'D:', free: 420e9, suggested: true, folder: `D:\\GameModeLauncher\\Emuladores\\${name}` }, { token: 'demo-c', label: 'C:', free: 100e6, suggested: false, folder: `C:\\GameModeLauncher\\Emuladores\\${name}`, problem: STORE_TEXT['disk-full'] }] };
};
