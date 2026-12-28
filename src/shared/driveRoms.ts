// ROMs no Google Drive da pessoa: o que a interface enxerga e as regras que não precisam de disco nem de rede.
// Tudo aqui trabalha com ids e tokens; caminhos do PC e ids do Drive ficam no processo principal.
import { SYSTEMS, systemById } from './retro';

export interface DriveAccount {
  /** no-key = esta versão veio sem a chave do launcher, e a pessoa não escolheu uma própria. */
  state: 'no-key' | 'signed-out' | 'signing-in' | 'connected' | 'expired';
  name?: string;
  /** Usa a chave que a pessoa criou, no lugar da que vem no launcher. */
  ownKey: boolean;
  /** Por que o login não deu certo ou caiu. */
  problem?: string;
}
/** O que a busca lê de cada vez. Passou disso, a tela avisa que a lista ficou incompleta. */
export const DRIVE_LIMITS = { files: 50_000, folders: 20_000 };
export interface DriveFolder {
  id: string; name: string;
  /** Console escolhido pela pessoa para a pasta inteira. */
  system: string | null;
  /** Não respondeu na última busca: foi apagada, ou a conta não tem mais acesso. */
  missing: boolean;
}
export interface DriveBrowse {
  title: string;
  /** Token da pasta de cima. null = início. */
  up: string | null;
  folders: { token: string; name: string; chosen: boolean }[];
  /** Dá para escolher a pasta que está aberta. */
  choose: string | null; chosen: boolean;
  /** Token do resto da lista, para passar ao mesmo pedido. */
  more: string | null;
}
export type DriveStatus =
  /** Dá para instalar. */
  | 'new'
  /** Falta dizer qual é o console. */
  | 'question'
  /** Faltam arquivos do jogo no Drive. */
  | 'incomplete'
  /** O launcher não consegue instalar; `note` explica. */
  | 'blocked'
  /** Já está na biblioteca: mesmo arquivo. */
  | 'have'
  /** Instalado por aqui. */
  | 'installed'
  /** Instalado por aqui, em um disco que não está ligado agora. */
  | 'away';
export interface DriveRom {
  id: string; title: string; tags: string[];
  system: string | null;
  /** Consoles que aceitam este arquivo, os mais prováveis primeiro. */
  options: string[];
  size: number; files: number;
  /** Compactado (.zip, .rar, .7z) que o launcher descompacta ao instalar. */
  packed?: boolean;
  status: DriveStatus;
  note?: string;
  /** Jogo da biblioteca igual ou parecido. Com `status: 'new'` é só um possível repetido. */
  match?: { id: string; title: string; tags: string[] };
  /** O nome fala em atualização ou DLC, sem dizer se o jogo vem junto. */
  maybe?: boolean;
  /** Pastas do Drive onde ele está, da mais próxima à escolhida. Servem para responder o console de uma vez. */
  folders: { id: string; name: string }[];
  cover: string;
}
export type DrivePhase = 'queued' | 'checking' | 'downloading' | 'waiting' | 'playing' | 'extracting' | 'finishing' | 'paused' | 'question' | 'error' | 'done';
export interface DriveJob {
  id: string; rom: string; title: string; system: string; disk: string;
  phase: DrivePhase;
  /** Bytes baixados; em `extracting`, bytes já descompactados. */
  received: number; total: number;
  /** Bytes por segundo, suavizado. 0 = parado ou ainda medindo. */
  speed: number;
  /** Segundos que faltam. null = ainda não dá para dizer. */
  eta: number | null;
  /** Texto pronto de `error`, `waiting` e `question`. Em `done`, um aviso. */
  message?: string;
  code?: DriveCode;
  /** Já baixou e está na pasta do console, mas ainda não entrou na biblioteca. */
  placed?: boolean;
  /** Próxima tentativa (ms), em `waiting`. */
  retryAt?: number;
  /** Jogo da biblioteca, em `done`. */
  game?: string;
}
export interface DriveDisk { token: string; label: string; free: number; total: number; suggested: boolean; warning?: string; /** Não dá para usar. */ problem?: string }
/** Espaço que a instalação ocupa enquanto acontece. Num compactado, ele e o jogo extraído ficam juntos até o fim. */
export interface DriveNeed { download: number; need: number; /** false = o tamanho extraído só será conhecido depois de baixar; `need` é o mínimo. */ sure: boolean }
export interface DriveOptions { /** Continuar baixando durante o jogo. */ whilePlaying: boolean }
/** Arquivos que ficaram de fora da lista, pelo motivo. */
export interface DriveLeft { why: string; count: number; /** Alguns exemplos. */ names: string[] }
export interface DriveRomsView {
  account: DriveAccount;
  folders: DriveFolder[];
  scan: { running: boolean; /** Arquivos vistos até agora. */ seen: number; at: number; message?: string; /** Passou do limite de arquivos ou de pastas. */ truncated: boolean; /** BIOS, saves, atualizações e o que não é jogo. */ skipped: number; left: DriveLeft[] };
  /** Aumenta quando `roms` muda. Quem já tem esta versão recebe `roms` null. */
  version: number;
  roms: DriveRom[] | null;
  /** Jogos da biblioteca que vieram daqui e podem ser desinstalados, com ou sem conta. `again`: ainda dá para baixar. */
  installed: { rom: string; game: string; again: boolean }[];
  jobs: DriveJob[];
  options: DriveOptions;
  /** Algo da fila ou do registro precisou ser recuperado. */
  notice?: string;
}
export interface DriveRemoval { token: string; title: string; files: number; bytes: number; /** Mudaram depois de instalados: ficam onde estão. */ kept: number }
export type DriveAction = 'pause' | 'resume' | 'cancel' | 'both';

/** Motivos de parada. O texto pronto vai junto; o código serve para a tela escolher o botão. */
export const DRIVE_TEXT = {
  offline: 'Sem conexão com o Google Drive. O launcher tenta de novo sozinho.',
  busy: 'O Google Drive está ocupado. O launcher tenta de novo sozinho.',
  login: 'O login do Google venceu. Entre de novo para continuar.',
  scope: 'O Google não liberou a leitura do Drive. Entre de novo e marque a permissão para ver os arquivos.',
  'api-off': 'A Google Drive API está desligada na chave usada pelo launcher. Não é problema da sua conta: avise quem fez o launcher. Se a chave é sua, abra “APIs e serviços”, “Biblioteca” no Google Cloud, procure “Google Drive API” e clique em “Ativar”. Pode levar alguns minutos para valer.',
  policy: 'A empresa ou escola dona desta conta não deixa o launcher ler o Drive. Entre com uma conta pessoal.',
  limit: 'O launcher chegou ao limite diário do Google. Tente de novo amanhã.',
  quota: 'O Google limitou os downloads deste arquivo por enquanto. Costuma liberar em até um dia.',
  abusive: 'O Google marcou este arquivo como perigoso e não deixa baixar.',
  denied: 'O dono deste arquivo não deixa baixar.',
  gone: 'Este arquivo não está mais no Drive, ou a sua conta perdeu o acesso.',
  changed: 'O arquivo mudou no Drive. Continue para baixar a versão nova.',
  corrupt: 'O arquivo chegou diferente do que está no Drive e foi descartado. Continue para baixar de novo.',
  'disk-full': 'Não há espaço livre suficiente neste disco.',
  fat: 'Este disco é FAT32 e não aceita arquivos de 4 GB ou mais. Cancele e escolha outro.',
  'disk-gone': 'O disco escolhido não está disponível. Ligue o disco e continue.',
  write: 'O Windows não deixou gravar neste disco.',
  name: 'Um nome de arquivo deste jogo é comprido demais ou não é aceito pelo Windows.',
  incomplete: 'O jogo está incompleto no Drive.',
  library: 'O jogo foi baixado, mas não entrou na biblioteca. Continue para tentar de novo.',
  exists: 'Já existe um arquivo diferente com este nome. Nada foi trocado.',
  locked: 'Este compactado tem senha. Guarde no Drive um sem senha e tente de novo.',
  archive: 'O compactado está com defeito e não abriu por inteiro. Teste o arquivo no seu PC e guarde de novo no Drive.',
  volumes: 'Este compactado está dividido em partes, e o launcher não junta partes. Guarde no Drive um arquivo só.',
  method: 'O launcher não abre este tipo de compactação. Refaça o arquivo como .zip comum.',
  letters: 'Há nomes em outro alfabeto neste compactado, e o Windows não os extrai de .rar e .7z. Refaça o arquivo como .zip.',
  unsafe: 'Este compactado tem atalhos ou nomes que levariam arquivos para fora da pasta do jogo. Por segurança, nada foi instalado.',
  bomb: 'O conteúdo deste compactado é grande demais para ser um jogo. Por segurança, nada foi extraído.',
  tool: 'Este Windows não tem a ferramenta que abre .rar e .7z. Refaça o arquivo como .zip.',
  empty: 'Não há um jogo deste console dentro do compactado.',
  other: 'O Google Drive recusou o pedido.',
} as const;
export type DriveCode = keyof typeof DRIVE_TEXT;
/** O compactado foi baixado, mas não virou um jogo. Ele fica guardado para tentar de novo sem baixar. */
export const PACK_CODES: readonly DriveCode[] = ['locked', 'archive', 'volumes', 'method', 'letters', 'unsafe', 'bomb', 'tool', 'empty'];

// ---- pastas no disco ----
const FAMILY: Record<string, string> = { Nintendo: 'Nintendo', Sony: 'PlayStation', Microsoft: 'Xbox' };
export const familyOf = (system: string) => FAMILY[systemById(system)?.maker ?? ''] ?? 'Outros';

/**
 * Nome vindo do Drive → nome de arquivo aceito pelo Windows. Nunca devolve um caminho: barras e dois-pontos viram "_",
 * nomes reservados ganham "_" na frente. '' = não sobrou nada.
 */
export function safeName(name: string, max = 150): string {
  const clean = (s: string) => s.replace(/^[\s.]+|[\s.]+$/g, '');
  // Os marcadores invisíveis de direção escondem a extensão verdadeira.
  let out = clean(name.normalize('NFC').replace(/[\p{Cc}\p{Cf}\u2028\u2029\ud800-\udfff]/gu, m => m.length > 1 ? m : '').replace(/[<>:"/\\|?*]/g, '_'));
  if (out.length > max) {
    const dot = out.lastIndexOf('.'), ext = dot > 0 && out.length - dot <= 10 ? out.slice(dot) : '';
    out = clean(out.slice(0, max - ext.length).replace(/[\ud800-\udbff]$/, '')) + ext;
  }
  return /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])\s*(\.|$)/i.test(out) ? '_' + out : out;
}
/** Um nome que já veio num compactado e pode ficar como está: nada é trocado, porque o jogo procura por ele. O ponto na frente é aceito. */
export const plainName = (name: string) => { const n = name.normalize('NFC').replace(/^\./, ''); return !!n && safeName(n) === n; };
/** O que o Windows executa com dois cliques. Nunca é baixado, nem dentro da pasta de um jogo. */
export const PROGRAM = /\.(exe|com|bat|cmd|scr|pif|msi|msp|msix|appx|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|hta|lnk|url|cpl|jar|reg|dll|sys|inf|scf|chm)$/i;

// ---- qual é o console ----
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const of = (...makers: string[]) => SYSTEMS.filter(s => s.id !== 'ports' && makers.includes(s.maker)).map(s => s.id);
// [consoles, nomes de pasta]. Mais de um console = só o fabricante foi dito. Lista vazia = console que o launcher não tem.
const NAMES: [string[], string][] = [
  [['nes'], 'nes|nintendinho|famicom|nintendo entertainment system|famicom disk system'],
  [['snes'], 'snes|super nintendo|super nintendo entertainment system|super famicom|super nes|supernintendo|sfc'],
  [['n64'], 'n64|nintendo 64|nintendo64'], [['gc'], 'gc|ngc|gcn|gamecube|game cube'], [['wii'], 'wii'], [['wiiu'], 'wii u|wiiu'], [['switch'], 'switch|nsw'],
  [['gb'], 'gb|game boy|gameboy'], [['gbc'], 'gbc|game boy color|gameboy color|gameboycolor|game boy colour'], [['gba'], 'gba|game boy advance|gameboy advance|gameboyadvance'],
  [['nds'], 'nds|ds|dsi|nintendo ds|nintendo dsi'], [['n3ds'], '3ds|n3ds|new 3ds|nintendo 3ds|new nintendo 3ds'],
  [['ps1'], 'ps1|psx|psone|ps one|playstation 1|playstation1|playstation one|play station 1|play 1|play1'], [['ps2'], 'ps2|playstation 2|playstation2|play station 2|play 2|play2'],
  [['ps3'], 'ps3|playstation 3|playstation3|play station 3|play 3|play3'], [['psp'], 'psp|playstation portable|play station portable'],
  [['vita'], 'vita|ps vita|psvita|psv|playstation vita|play station vita'],
  [['xbox'], 'xbox classico|xbox classic|xbox original|original xbox|og xbox'], [['x360'], 'xbox 360|xbox360|x360'],
  [['sms'], 'sms|master system|mastersystem|mark iii'], [['md'], 'md|smd|mega drive|megadrive|genesis'], [['saturn'], 'saturn'], [['dc'], 'dc|dreamcast|dream cast'],
  [['pce'], 'pce|pc engine|pcengine|turbografx|turbografx 16|turbografx16|turbo grafx 16|tg16|pc engine cd|turbografx cd'],
  [['arcade'], 'arcade|arcades|mame|fbneo|fb neo|fbalpha|fba|fliperama|fliperamas|neogeo|neo geo|cps1|cps2|cps3'],
  [of('Nintendo'), 'nintendo'], [of('Sony'), 'sony|playstation|play station'], [of('Microsoft'), 'microsoft|xbox'], [of('Sega'), 'sega'],
  [[], 'switch 2|virtual boy|game gear|gamegear|32x|sega cd|mega cd|segacd|megacd|ps4|playstation 4|ps5|playstation 5|xbox one|xbox series|xbox series x|neo geo pocket|neo geo pocket color|ngp|neo geo cd|' +
    'wonderswan|atari|atari 2600|atari 7800|jaguar|lynx|msx|colecovision|amiga|commodore 64|c64|3do|ms dos|j2me|zx spectrum'],
];
/** Palavras comuns demais: só valem quando são o nome inteiro da pasta. "Jogos de PC" pode ter de tudo. */
const ALONE = new Set(['pc', 'windows', 'android']);
const ALIAS = new Map(NAMES.flatMap(([ids, names]) => names.split('|').map(n => [n, ids] as const)));
const ALIAS_RE = new RegExp('(?<= )(?:' + [...ALIAS.keys()].sort((a, b) => b.length - a.length).join('|') + ')(?= )', 'g');
/** Palavras que não mudam o sentido: "Roms de PS2" e "Sony - PlayStation 2 (Redump)" são só o console. */
const FILLER = /(?<= )(?:roms?|jogos?|games?|isos?|chd|rvz|zip|de|do|da|dos|das|para|e|and|the|my|meus|minhas|os|as|consoles?|backups?|colecao|romset|sets?|pack|completos?|redump|no intro|nintendo|sony|sega|microsoft|nec|usa|eua|brasil|brazil|europe|europa|japan|japao|pt br|ptbr|emulador(?:es)?|emulators?)(?= )/g;

/** Consoles ditos pelo nome da pasta. `sure`: o nome é só isso; senão pode ser o título de um jogo ("Wii Sports"). null = nada. */
export function folderConsoles(name: string): { ids: string[]; sure: boolean } | null {
  const text = ' ' + plain(name).replace(/^\d{1,2} (?=\D)/, '') + ' ';
  if (ALONE.has(text.trim())) return { ids: [], sure: true };
  const found: (readonly string[])[] = [];
  const rest = text.replace(ALIAS_RE, m => { found.push(ALIAS.get(m)!); return ''; });
  if (!found.length) return null;
  // "Nintendo Switch": o fabricante só vale quando nenhum console foi dito.
  const exact = found.filter(ids => ids.length < 2), use = exact.length ? exact : found;
  return { ids: [...new Set(use.flat())], sure: !(' ' + rest.trim().replace(/\s+/g, ' ') + ' ').replace(FILLER, '').trim() };
}

/** O emulador deste console não abre o compactado: o launcher precisa extrair. No Arcade o .zip é o próprio jogo, e nunca é aberto. */
export const unpacks = (id: string, ext: string) => /^\.(?:zip|rar|7z)$/.test(ext) && id !== 'ports' && id !== 'arcade' && !!systemById(id) && !systemById(id)!.exts.includes(ext);
const accepts = (id: string, ext: string) => id !== 'ports' && !!systemById(id)?.exts.includes(ext) || unpacks(id, ext);
export const consolesFor = (ext: string) => SYSTEMS.filter(s => accepts(s.id, ext)).map(s => s.id);
/** Extensões que existem em muita coisa que não é o único console da tabela. Só valem com o console dito pela pasta. */
const LOOSE = new Set(['.bin', '.img', '.md', '.app', '.gz', '.pkg', '.ciso']);
/** Entre elas, as que sem pasta nenhuma quase nunca são jogos. */
const NOISE = new Set(['.md', '.app', '.gz']);

export interface ConsoleGuess {
  system: string | null; options: string[];
  /** unsupported = a pasta diz o console, mas o launcher não abre este formato dele; skip = não é jogo de um console daqui. */
  reason?: 'unsupported' | 'skip';
}
/**
 * Console de um arquivo pelas pastas (da mais próxima à mais distante) e pela extensão.
 * `picked` é o que a pessoa já respondeu. Sem certeza, `system` é null e ela escolhe.
 */
export function guessConsole(folders: { name: string; picked?: string }[], ext: string, own?: string): ConsoleGuess {
  const able = consolesFor(ext);
  if (own && accepts(own, ext)) return { system: own, options: able };
  if (able.length === 1 && !LOOSE.has(ext)) return { system: able[0], options: able };
  let maybe: string[] = [];
  for (const f of folders) {
    if (f.picked) {
      if (accepts(f.picked, ext)) return { system: f.picked, options: able };
      return LOOSE.has(ext) ? { system: null, options: able, reason: 'skip' } : { system: null, options: able, reason: 'unsupported' };
    }
    const hint = folderConsoles(f.name);
    if (!hint) continue;
    if (!hint.sure) { maybe = [...maybe, ...hint.ids]; continue; }
    const fits = hint.ids.filter(id => accepts(id, ext));
    if (!fits.length) return { system: null, options: able, reason: !hint.ids.length || LOOSE.has(ext) ? 'skip' : 'unsupported' };
    if (fits.length === 1 && (hint.ids.length === 1 || !LOOSE.has(ext))) return { system: fits[0], options: able };
    return { system: null, options: [...fits, ...able.filter(id => !fits.includes(id))] };
  }
  if (NOISE.has(ext)) return { system: null, options: able, reason: 'skip' };
  maybe = maybe.filter(id => able.includes(id));
  return { system: null, options: [...new Set([...maybe, ...able])] };
}

// ---- o que não é jogo ----
const SKIP_FOLDERS = new Set(('bios|bioses|firmware|firmwares|system|save|saves|savefiles|savestates|save states|states|memcards|memory cards|cheats|cheat|trapacas|covers|capas|boxart|box art|artes|imagens|images|media|screenshots|' +
  'manuais|manuals|textures|texturas|updates|update|atualizacoes|atualizacao|dlc|dlcs|patches|patch|shaders|keys').split('|'));
export const skipFolder = (name: string) => SKIP_FOLDERS.has(plain(name));
// Sempre o nome inteiro: "NeoGeo Battle Coliseum" e "Firmware Hero" são jogos.
const BIOS_FILE = /^(?:scph[-_ ]?\d+(?:[-_ ].*)?|ps[123x]?[-_ ]?bios(?:[-_ ].*)?|gba_bios|gbc?_bios|bios(?:7|9|nds|dsi|_cd_[eju])?|firmware|dsi_nand|nds_firmware|dc_(?:boot|flash|nvmem)|naomi_boot|sega_10[01]|mpr-\d+|saturn_bios|syscard\d|disksys|mcpx_\S*|complex_4627\S*|ps3updat|neogeo|pgm|decocass|skns|stvbios|naomi|awbios|isgsm|midssio|nmk004|ym2608|cchip|bubsys|neocdz|coleco)$/i;
const EXTRA = 'update|upd|patch|dlcs?|add ?on|atualizacao', EXTRA_WORD = new RegExp(`\\b(?:${EXTRA})\\b`), ONLY_EXTRA = new RegExp(`^(?:v?\\d[\\d ]* )?(?:${EXTRA})(?: v?\\d[\\d ]*)?$`);
/** O jogo junto com a atualização: "Jogo + Update + DLC", "(Base, Update)", "(incl. all DLC)". O "+" de um título não conta. */
const BUNDLE = new RegExp(`(?:\\+|\\b(?:incl|includes|including|inclui|with|com)\\b|[([]\\s*base\\b)(?:[\\s.,()[\\]+&_-]|\\b(?:all|todos|todas|os|as|o|a|e|and|the|v?\\d+)\\b)*(?:${EXTRA})\\b`, 'i');
/** "[1.0.2]" e "v1.0.2" costumam ser só a atualização. 1.0 é o próprio jogo. */
const LATER = /[([]v?(?!1(?:\.0)+[)\]])\d+(?:\.\d+)+[)\]]|\bv(?!1(?:\.0)+(?![.\d]))\d+(?:\.\d+)+/i;
/** Formatos em que a atualização e o DLC são arquivos à parte. Nos outros, a palavra no nome é parte do jogo. */
const SPLIT = new Set(['.nsp', '.xci', '.nsz', '.xcz', '.pkg', '.wua', '.vpk', '.app', '.cia']);
const NOTES = /^(?:readme|read me|leia ?me|leia|license|licenca|changelog)$/i;
/** O que não é jogo. 'maybe': pode ser só a atualização, então aparece na lista com aviso. null = jogo. */
export function notGame(name: string, ext: string): 'bios' | 'notes' | 'update' | 'maybe' | null {
  const stem = name.slice(0, name.length - ext.length), bare = stem.replace(/(?:\s*[([][^)\]]*[)\]])+\s*$/, '').trim();
  if (BIOS_FILE.test(bare) || /\[bios\]/i.test(name)) return 'bios';
  if (NOTES.test(bare)) return 'notes';
  if (!SPLIT.has(ext)) return null;
  // Título do Switch (01…), do 3DS (0004…) e do Wii U (0005…): o próprio código diz se é jogo, atualização ou DLC.
  const id = /(?:^|[^0-9a-f])(0(?:100|004|005)[0-9a-f]{12})(?:$|[^0-9a-f])/i.exec(name)?.[1].toLowerCase();
  if (id) return id.startsWith('01') ? id.endsWith('000') ? null : 'update' : /^000[45]00(?:0e|0c|8c)/.test(id) ? 'update' : null;
  if (BUNDLE.test(stem.normalize('NFD').replace(/\p{M}/gu, ''))) return null;
  // No Switch a versão anda de 65536 em 65536, e só a atualização passa de zero.
  const version = Number(/\[v(\d+)\]/i.exec(name)?.[1] ?? 0);
  if (version && version % 65536 === 0) return 'update';
  const tags = [...stem.matchAll(/[([]([^)\]]{1,60})[)\]]/g)].map(m => plain(m[1]));
  if (tags.some(t => ONLY_EXTRA.test(t)) || /\b(?:update|upd|dlcs?|atualizacao)$/.test(plain(bare))) return 'update';
  if (tags.some(t => /^(?:base|full game|jogo base)\b/.test(t))) return null;
  return EXTRA_WORD.test(plain(stem)) || /\bseason pass\b|\bpasse de temporada\b/.test(plain(stem)) || LATER.test(stem) ? 'maybe' : null;
}
