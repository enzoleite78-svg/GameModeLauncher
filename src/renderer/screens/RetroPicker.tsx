// Tela inicial do Retrô: os jogos por console na vitrine (Picker.tsx). O Museu (estante 3D) abre pelo botão "Museu".
import { useCallback, useMemo, useRef, useState } from 'react';
import type { DriveRom } from '../../shared/driveRoms';
import { SYSTEMS, retroArtUrl, shelfOf, systemById, type RetroData, type RetroGame } from '../../shared/retro';
import { size } from '../components/CloudSaves';
import { nav } from '../components/Modal';
import type { ConsoleSound } from '../lib/consoleSound';
import { useSettings } from '../lib/settings';
import { sfx } from '../lib/sound';
import { useWiiU } from '../lib/wiiu';
import { DriveButton } from './DriveHub';
import { Picker, type PickerView } from './Picker';

export const coverUrl = (data: RetroData, g: RetroGame) => retroArtUrl(data, g.id, 'front') ??
  (g.cover && !data.artHidden?.[g.id]?.includes('front') ? `gameimg://retro/${g.id}/cover?v=${g.mtime}` : undefined);

// Um jogo do Drive para instalar fica na mesma fileira dos outros.
type Item = RetroGame | DriveRom;
const isRom = (i: Item): i is DriveRom => 'status' in i;
const shelf = (i: Item) => isRom(i) ? i.system! : shelfOf(i);
const order = new Intl.Collator('pt-BR', { numeric: true });
const SHOW = { all: 'todos', here: 'instalados', drive: 'para instalar' };
// Sobrevive à troca de tela, como o filtro do console.
let lastShow: keyof typeof SHOW = 'all';
const sameGame = (system: string, title: string, tags: string[]) => [system, title, ...tags].join('|').toLowerCase();

export function RetroPicker({ games: here, roms, hub, data, open, details, favorite, museum, setup, reading, active, consoleSound }: {
  games: RetroGame[]; /** Jogos do Google Drive que dá para instalar. */ roms: DriveRom[]; hub: () => void; data: RetroData; open: (id: string) => void; details: (id: string) => void; favorite: (id: string) => void;
  /** Ausente quando a estante 3D não está disponível. */
  museum?: () => void; setup: () => void; reading: () => void; active: boolean; consoleSound: ConsoleSound;
}) {
  const { retroLayout, menuPlace, retroBox } = useSettings();
  const wiiu = useWiiU();
  const [show, setShow] = useState(lastShow), kind = roms.length ? show : 'all';
  // Desinstalado, o jogo guarda horas e favorito, mas na estante vale o do Drive. Instalado de novo, volta a ser ele.
  const pairs = useRef(new Map<string, string>());
  const games = useMemo(() => {
    const byGame = new Map(roms.map(r => [sameGame(r.system!, r.title, r.tags), r.id])), waiting = new Set<string>();
    for (const g of data.games) { const rom = byGame.get(sameGame(g.system, g.title, g.tags)); if (!rom) continue; pairs.current.set(g.id, rom); pairs.current.set(rom, g.id); if (g.missing) waiting.add(g.id); }
    return [...(kind === 'drive' ? [] : here.filter(g => !waiting.has(g.id))), ...(kind === 'here' ? [] : roms)] as Item[];
  }, [here, roms, data.games, kind]);
  const became = useCallback((id: string) => pairs.current.get(id), []);
  const fav = (g: Item) => !!data.play[g.id]?.favorite;
  const filters = useMemo(() => [
    { id: 'all', name: 'Todos', count: games.length },
    ...(games.some(fav) ? [{ id: 'fav', name: 'Favoritos', count: games.filter(fav).length }] : []),
    ...SYSTEMS.flatMap(s => { const count = games.filter(g => shelf(g) === s.id).length; return count ? [{ id: s.id, name: s.name, count }] : []; }),
  ], [games, data.play]);
  const select = useCallback((id: string) => games.filter(g => id === 'all' || (id === 'fav' ? fav(g) : shelf(g) === id))
    .sort((a, b) => order.compare(a.title, b.title)), [games, data.play]);
  const view = (g: Item): PickerView => {
    if (isRom(g)) {
      const sys = systemById(g.system!)!;
      return { title: g.title, platform: sys.name, hue: sys.hue, shape: sys.id, cover: g.cover, drive: g.id, facts: [sys.name, 'Para instalar', size(g.size), ...g.tags.slice(0, 1)] };
    }
    const sys = systemById(shelfOf(g))!, meta = data.meta?.[g.id];
    const played = data.play[g.id]?.sessions.reduce((n, s) => n + s.durationMs, 0) ?? 0;
    const time = played ? played >= 36e5 ? `${(played / 36e5).toFixed(1).replace('.', ',')} h jogadas` : `${Math.max(1, Math.round(played / 6e4))} min jogados` : null;
    return {
      title: g.title, platform: sys.name, hue: sys.hue, cover: coverUrl(data, g), media: retroArtUrl(data, g.id, 'media'), spine: retroArtUrl(data, g.id, 'spine'),
      back: retroArtUrl(data, g.id, 'back'), shape: shelfOf(g),
      hero: retroArtUrl(data, g.id, 'hero') ?? retroArtUrl(data, g.id, 'shot'), logo: retroArtUrl(data, g.id, 'logo'), desc: meta?.desc,
      facts: [sys.name, g.kind === 'port' ? 'Port' : g.kind === 'recomp' ? 'Recomp' : null, meta?.year, meta?.genre, g.tags[0], time].flatMap(f => f ? [String(f)] : []), favorite: fav(g),
      cloud: 'retro:' + g.id, install: g.missing ? undefined : wiiu[g.id],
      missing: g.missing ? 'Arquivo indisponível agora' : undefined,
    };
  };
  return <Picker kind="retro" size={retroBox} layout={retroLayout} filters={filters} select={select} view={view} open={open} extra={details} extraLabel="Detalhes" favorite={favorite} active={active}
    // Entrar em um console toca o som dele; "Todos" e "Favoritos" não têm som.
    became={became} onFilter={id => consoleSound.enter(systemById(id) ? id : null, !!data.consoleSounds?.[id])}
    tools={<>{!!roms.length && <button {...nav('rp-show')} data-nav-group="rp-tools" onClick={() => { sfx.tab(); setShow(lastShow = kind === 'all' ? 'here' : kind === 'here' ? 'drive' : 'all'); }}>Mostrar: {SHOW[kind]}</button>}
      {!window.api.safeMode && <DriveButton k="rp-drive" open={hub} />}
      <button {...nav('rp-reading')} data-nav-group="rp-tools" onClick={reading}>Revistas</button>
      {museum && <button {...nav('rp-museum')} data-nav-group="rp-tools" className="rp-museum" onClick={museum}>Museu</button>}
      {!(retroLayout === 'vitrine' && menuPlace === 'side') && <button {...nav('rp-setup')} data-nav-group="rp-tools" onClick={setup}>Consoles</button>}</>} />;
}
