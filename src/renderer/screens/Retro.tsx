// Tela inicial do modo RETRÔ (v0.5).
//
//  - Sem jogos: apresentação + "Configurar consoles" (e a grade dos consoles já configurados, com estado).
//  - Com jogos: o seletor (RetroPicker.tsx, v1.3). O botão "Museu" abre a estante 3D (etapa 5). O canvas fica em #museum, fora do React (lib/museum.ts);
//    esta tela só abre/fecha o Museu, repassa a entrada e mostra a faixa de seleção, a ficha e o "Abrindo…".
//  - Sem WebGL (ou se o Museu não carregar): grade simples de capas por console.
//
// Entrada na estante (só quando o foco está no elemento "shelf", que cobre a área abaixo do Header):
//   direcional = Museum.move · A = pegar/abrir (de novo com a caixa na mão = ficha) · X = ficha · Y = luz
//   B = voltar dentro do Museu; na visão geral, sobe para o Header. Analógico direito gira o que está na mão.
// LB/RB/Select continuam com o App (abas e PC/Retrô).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { SYSTEMS, displayTitle, systemById, retroArtUrl, shelfOf, recentRetroGames, type RetroData, type RetroGame, type RetroResume } from '../../shared/retro';
import type { RetroRun, RetroState } from '../../shared/types';
import { manualPages } from '../components/RetroManualPanel';
import { RetroGamePage } from './RetroGame';
import { WiiUPanel } from '../components/WiiU';
import { CloudTestModal } from '../components/CloudTest';
import { Modal, nav } from '../components/Modal';
import { glyphText, hoverFocus } from '../components/ui';
import { size as formatSize } from '../lib/format';
import { onAction } from '../lib/input';
import { groupVersions } from '../../shared/retroVersions';
import { loadMuseum, museumData, museumHost, rackItems, readingPage, perfLevel, preloadModels, refreshBoxes } from '../lib/museum';
import { enterScreen, focusByKey } from '../lib/nav';
import { BoxStudio } from '../components/BoxStudio';
import { ReadingRoom } from '../components/ReadingRoom';
import { ImageReader } from '../components/RetroMedia';
import type { ReadingItem } from '../../shared/reading';
import { RetroPicker } from './RetroPicker';
import { DriveButton, DriveChip, DriveHub } from './DriveHub';
import { DriveSheet, DriveUninstall } from '../components/DriveGame';
import type { DriveRom } from '../../shared/driveRoms';
import { toInstall, useDrive } from '../lib/driveRoms';
import { STATE_LABEL, ipcMessage, setRetroState, useRetro } from '../lib/retro';
import { onSettings, useSettings } from '../lib/settings';
import { sfx } from '../lib/sound';
import { ConsoleSound } from '../lib/consoleSound';
import { catalogReadOnly } from '../lib/store';

/** O que está à vista, para as dicas de botões. */
export type RetroView = 'museum' | 'picker' | null;
type Toast = (t: string, tone?: 'info' | 'ok' | 'warn') => void;

export function Retro({ onToast, onSetup, run, onShelf, recent, clearRecent }: { recent?: string[]; clearRecent: () => void; onToast: Toast; onSetup: () => void; run: RetroRun | null; onShelf: (view: RetroView) => void }) {
  const state = useRetro();
  const visible = state?.data.games.filter(g => !g.hidden) ?? [];
  const all = useDrive().view?.roms;
  // Recém-instalado, o jogo do Drive só dá lugar ao da biblioteca quando ele já está nela.
  const roms = useMemo(() => { const known = new Set(state?.data.games.map(g => g.id)); return all?.filter(r => toInstall(r) || r.status === 'installed' && r.match && !known.has(r.match.id)) ?? []; }, [all, state?.data.games]);
  const [hub, setHub] = useState(false);
  // Com o Google Drive aberto por cima, a tela de baixo não troca: a troca levaria o foco junto.
  const shelf = useRef(false);
  if (!hub) shelf.current = !!visible.length || !!roms.length;
  const openHub = () => { sfx.accept(); setHub(true); };
  const closeHub = useCallback(() => { setHub(false); requestAnimationFrame(() => { if (!focusByKey('rp-drive', false)) focusByKey('retro-drive', false); }); }, []);
  const play = (id: string) => void window.api.retroLaunch(id, null, false).then(() => { sfx.launch(); closeHub(); }, err => { sfx.error(); onToast(ipcMessage(err, 'Não foi possível abrir o jogo.'), 'warn'); });
  if (state && recent && !recentRetroGames(visible, recent).length) return <EmptyRecent close={clearRecent} />;
  return <>
    {state && shelf.current ? <Shelf state={state} toast={onToast} run={run} onShelf={onShelf} onSetup={onSetup}
      roms={recent ? NONE : roms} hub={openHub} covered={hub} recent={recent} clearRecent={clearRecent} /> : <Intro state={state} onSetup={onSetup} hub={openHub} />}
    {hub && <DriveHub toast={onToast} close={closeHub} play={play} />}
  </>;
}

const NONE: DriveRom[] = [];

// Uma remoção pode esvaziar o lote entre o aviso e a abertura da estante.
function EmptyRecent({ close }: { close: () => void }) {
  useLayoutEffect(() => { focusByKey('recent-back', false); }, []);
  useLayoutEffect(() => onAction(a => { if (a === 'back') { close(); return true; } }), [close]);
  return <div className="screen empty-state"><p>Nenhum jogo dessa leitura está disponível agora.</p>
    <button {...nav('recent-back')} onClick={close}>Voltar à estante</button></div>;
}

/** Sem jogos ainda: convite para configurar e os consoles já configurados. */
function Intro({ state, onSetup, hub }: { state: RetroState | null; onSetup: () => void; hub: () => void }) {
  useLayoutEffect(() => { enterScreen('retro', 'retro-setup'); }, [!!state]);
  const configured = state ? SYSTEMS.filter(s => state.status[s.id]?.state !== 'none') : [];
  return (
    <div className="screen retro scroll">
      <div className="retro-head">
        <span className="retro-tag">COMECE AQUI</span>
        <h1>Seus jogos, <em>nas caixas.</em></h1>
        <p>{configured.length
          ? 'Nenhum jogo encontrado ainda. Confira as pastas e as extensões aceitas de cada console.'
          : 'Escolha a pasta dos seus jogos e o emulador de cada console. O launcher monta a estante sozinho.'}</p>
        <button className="retro-setup-button" data-nav data-nav-key="retro-setup" onMouseEnter={hoverFocus} onClick={onSetup}>
          {configured.length ? 'Consoles, Emuladores e Jogos' : 'Configurar consoles'}
        </button>
        {!window.api.safeMode && <span className="retro-drive"><DriveButton k="retro-drive" open={hub} /></span>}
      </div>
      {!!configured.length && (
        <div className="systems">
          {configured.map(s => {
            const st = state!.status[s.id];
            return (
              <button key={s.id} className="system" data-nav data-nav-group="systems" data-nav-key={`sys-${s.id}`}
                style={{ '--hue': s.hue } as CSSProperties} onClick={onSetup} onMouseEnter={hoverFocus}>
                <strong>{s.name}</strong>
                <span>{STATE_LABEL[st.state]}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** O que o Museu diz que está selecionado (hooks.onSelect → current()). */
type Selection = { lib?: { title: string }; stack?: { series: string; n: number }; game?: { id: string }; row?: { id: string; name: string; games?: unknown[] }; wide?: { label: string; sub: string } } | null;

function Shelf({ state, toast, run, onShelf, onSetup, roms, hub, covered, recent, clearRecent }: { onSetup: () => void; roms: DriveRom[]; hub: () => void; /** O Google Drive está aberto por cima. */ covered: boolean; recent?: string[]; clearRecent: () => void; state: RetroState; toast: Toast; run: RetroRun | null; onShelf: (view: RetroView) => void }) {
  const { fluidity, reduceMotion } = useSettings();
  const [mode, setMode] = useState<'picker' | 'loading' | 'museum' | 'grid'>(window.api.safeMode ? 'grid' : 'picker');
  const [museum, setMuseum] = useState(false);
  const opened = useRef(false);
  useEffect(() => { opened.current = museum; }, [museum]);
  const [finder, setFinder] = useState<string | null>(null);
  // Revistas e guias baixados: a sala de leitura e as estantes ao lado do Museu.
  const [room, setRoom] = useState<'magazine' | 'guide' | null>(null);
  const [reading, setReading] = useState<ReadingItem | null>(null);
  const library = useRef<ReadingItem[]>([]);
  const loadReading = async () => {
    library.current = await window.api.readingList().catch(() => []);
    if (window.Museum?.isActive?.()) window.Museum.setLibrary(rackItems(library.current));
  };
  useEffect(() => window.api.onRetroChanged(() => void loadReading()), []);
  const [fromDrive, setFromDrive] = useState<string | null>(null);
  const driveRom = useDrive().view?.roms.find(r => r.id === fromDrive);
  useEffect(() => { if (fromDrive && !driveRom) setFromDrive(null); }, [fromDrive, driveRom]);
  const openMuseum = () => { sfx.accept(); setMode('loading'); setMuseum(true); };
  const leaveMuseum = () => { sfx.back(); setMuseum(false); setMode('picker'); };
  // Passo de captura e teste "museum": abre a estante sem passar pelo botão.
  useEffect(() => {
    // Pedido repetido com a estante já aberta não volta para 'Abrindo'.
    const on = () => {
      // O Museu mostra só o que está instalado.
      if (!latest.current.selectedGames.some(g => !g.hidden)) { toast('O Museu abre quando houver um jogo instalado.', 'info'); return; }
      if (!opened.current) setMode('loading'); opened.current = true; setMuseum(true); setSheet(null); setPage(null); setFinder(null); setRoom(null); setReading(null); (window as unknown as { __museumOn?: boolean }).__museumOn = false; };
    if ((window as unknown as { __museumOn?: boolean }).__museumOn) on();
    window.addEventListener('open-museum', on);
    const off = () => { setMuseum(false); setMode('picker'); setSheet(null); setPage(null); setFinder(null); setRoom(null); setReading(null); };
    window.addEventListener('open-picker', off);
    return () => { window.removeEventListener('open-museum', on); window.removeEventListener('open-picker', off); };
  }, []);
  const [consoleSound] = useState(() => new ConsoleSound());
  useLayoutEffect(() => {
    const unsubscribe = onSettings(() => consoleSound.syncVolume());
    return () => { unsubscribe(); consoleSound.enter(null); };
  }, [consoleSound]);
  const [sel, setSel] = useState<Selection>(null);
  const [sheet, setSheet] = useState<string | null>(null);
  const [page, setPage] = useState<string | null>(null);
  const busy = !!(sheet || page || finder || room || reading || fromDrive || covered);
  const focusRef = useRef<HTMLDivElement>(null);
  const light = useRef(0); // índice em Museum.lights() (o Museu não informa a iluminação atual)
  // Jogos com o título já resolvido (meta.title editado na página vence o nome do arquivo):
  // assim estante, grade, ficha e overlay mostram o mesmo nome.
  // Uma caixa por grupo. As demais versões continuam acessíveis nos detalhes.
  const groups = useMemo(() => groupVersions(state.data, recent ? recentRetroGames(state.data.games, recent) : state.data.games), [state.data, recent]);
  const selectedGames = useMemo(() => groups.map(group => group.primary), [groups]);
  const games = useMemo(() => selectedGames.map(g => { const t = displayTitle(state.data, g); return t === g.title ? g : { ...g, title: t }; }),
    [selectedGames, state.data.games, state.data.meta]);
  const shownGames = useMemo(() => games.filter(g => !g.hidden), [games]);
  // primeiro jogo na ordem da grade (SYSTEMS, depois título) — foco inicial da lista simples
  const firstGrid = SYSTEMS.map(s => games.find(g => shelfOf(g) === s.id && !g.hidden)).find(Boolean);
  // A página continua aberta se o usuário trocar a versão principal enquanto a consulta.
  // Guarda o jogo CRU (título do arquivo, usado no agrupamento de versões); para exibir, use displayTitle.
  const byId = useMemo(() => new Map(state.data.games.filter(g => !g.hidden).map(g => [g.id, g])), [state.data.games]);
  // Se a pasta for removida em segundo plano, a estante não fica pausada sem página.
  const detailed = page ? byId.get(page) : undefined;
  useEffect(() => { if (page && !detailed) setPage(null); }, [page, detailed]);
  // Reconstruir a sala só se a composição das prateleiras ou os modelos mudarem.
  const signature = useMemo(() => JSON.stringify([games.filter(g => !g.hidden).map(g => [g.id, shelfOf(g)]), state.models]),
    [games, state.models]);
  // Título e artes mudam só na caixa afetada, conservando a prateleira e a seleção.
  const shownArt = useRef(new Map<string, string>());
  useEffect(() => {
    if (mode !== 'museum') return;
    const next = new Map<string, string>();
    const changed = new Map<string, RetroGame>();
    for (const g of games) {
      const stamp = JSON.stringify([g.title, g.cover, g.mtime, g.missing, state.data.meta?.[g.id], state.data.art?.[g.id], state.data.artHidden?.[g.id]]);
      next.set(g.id, stamp);
      if (shownArt.current.has(g.id) && shownArt.current.get(g.id) !== stamp) changed.set(g.id, g);
    }
    shownArt.current = next;
    refreshBoxes(changed, state.data);
  }, [games, mode, state.data]);
  const latest = useRef({ ...state, selectedGames });
  latest.current = { ...state, selectedGames };

  // ---- abrir / fechar o Museu ----
  useEffect(() => {
    // Em recuperação a lista abre direto, sem importar scripts nem preparar o canvas.
    if (window.api.safeMode || !museum) return;
    let alive = true;
    let introTimer: ReturnType<typeof setInterval> | undefined;
    void loadMuseum().then(async ok => {
      if (!alive) return;
      if (ok) {
        const shown = [...new Set(latest.current.selectedGames.filter(g => !g.hidden).map(shelfOf))];
        const failed = await preloadModels(latest.current.models, shown);
        await loadReading();
        if (!alive) return;
        if (failed.length) toast(`Não consegui abrir ${failed.length === 1 ? 'um modelo 3D' : failed.length + ' modelos 3D'}; usando o console padrão.`, 'warn');
      }
      // window.__museumOff: passo de captura "retro-grid" (mostra a lista simples, como sem WebGL)
      if (!ok || (window as unknown as { __museumOff?: boolean }).__museumOff) { setMode('grid'); return; }
      const M = window.Museum;
      window.Perf?.set(perfLevel(fluidity));
      M.setShadows(fluidity !== 'eco');
      museumHost().hidden = false;
      document.documentElement.dataset.shelf = '';
      const hooks = {
        onSelect: (c: Selection) => {
          setSel(c);
          // A visão geral apenas destaca prateleiras. O toque pertence à entrada efetiva.
          const id = c?.row?.id;
          if (!id || c.wide || M.isWide() || M.isFilling()) consoleSound.enter(null);
          else consoleSound.enter(id, !!latest.current.data.consoleSounds?.[id]);
        },
        // As páginas entram na caixa por URLs, sem carregar o manual inteiro no renderer.
        booklet: async (box: { id: string; manual?: boolean }) => {
          const info = await window.api.retroManualInfo(box.id);
          box.manual = !!info;
          return info?.kind === 'pages' ? manualPages(box.id, info) : [];
        },
        libCover: async (d: { id: string }) => { const item = library.current.find(i => i.id === d.id); return item && readingPage(item, 0); },
        libBack: async (d: { id: string }) => { const item = library.current.find(i => i.id === d.id); return item && readingPage(item, item.pages - 1); },
        okWord: () => glyphText('accept'),
        onSound: (n: string) => {
          if (n === 'caseOpen') sfx.tab();
          else if (n === 'slideBack' || n === 'caseClose' || n === 'discIn') sfx.back();
        },
        log: (m: string) => console.debug('[museu]', m),
        // Com muitas prateleiras a visão geral fica longe: ao abrir, entra direto na primeira (como no protótipo).
        onShown: () => {
          introTimer = setInterval(() => { if (M.isFilling()) return; clearInterval(introTimer); if (M.isWide()) M.activate(); }, reduceMotion ? 50 : 400);
        },
      };
      if (reduceMotion) M.skipFill?.();
      M.open(museumData(latest.current.selectedGames, latest.current.data, library.current), hooks);
      if (reduceMotion) M.skipFill?.();
      setMode('museum');
    });
    return () => {
      alive = false;
      clearInterval(introTimer);
      consoleSound.enter(null);
      window.Museum?.close();
      museumHost().hidden = true;
      delete document.documentElement.dataset.shelf;
    };
  }, [signature, museum]);

  // A página pausa o Museu sem desmontar o canvas nem trocar a caixa selecionada.
  useLayoutEffect(() => {
    if (!page && !reading && !room && !finder || mode !== 'museum') return;
    window.Museum?.setPaused(true, 'page');
    return () => window.Museum?.setPaused(false, 'page');
  }, [page, reading, room, finder, mode]);

  // Jogo aberto: o Museu pausa (GPU livre para o emulador) e volta ao fechar.
  useEffect(() => { window.Museum?.setPaused?.(run?.phase === 'running' || run?.phase === 'launching', 'launcher-play'); }, [run?.phase, mode]);
  useEffect(() => { if (mode === 'museum') { window.Perf?.set(perfLevel(fluidity)); window.Museum?.setShadows(fluidity !== 'eco'); } }, [fluidity, mode]);

  useEffect(() => { onShelf(mode === 'museum' || mode === 'picker' ? mode : null); return () => onShelf(null); }, [mode]);
  useLayoutEffect(() => { if (mode !== 'loading' && mode !== 'picker') enterScreen('retro-' + mode, mode === 'museum' ? 'shelf' : firstGrid && 'rgrid-' + firstGrid.id); }, [mode, recent]);

  // ---- entrada ----
  useLayoutEffect(() => onAction(a => {
    // Fora da estante (grade, botão do filtro) B sai do filtro; na estante, o Museu devolve a caixa antes.
    if (a === 'back' && !busy && mode === 'grid' && museum) { leaveMuseum(); return true; }
    if (!recent && a === 'back' && !busy && mode === 'picker') {
      // B sobe para o menu e, já no menu, volta para a caixa escolhida.
      const box = document.activeElement?.closest('.topbar, .rail') && document.querySelector<HTMLElement>('.rp-item[aria-current]');
      return focusByKey(box ? box.dataset.navKey! : 'mode-retro');
    }
    if (recent && a === 'back' && !busy && (mode !== 'museum' || document.activeElement !== focusRef.current)) { clearRecent(); return true; }
    if (mode !== 'museum' || busy || document.activeElement !== focusRef.current) return false;
    const M = window.Museum;
    switch (a) {
      case 'up': M.move(0, -1); sfx.move(); return true;
      case 'down': M.move(0, 1); sfx.move(); return true;
      case 'left': M.move(-1, 0); sfx.move(); return true;
      case 'right': M.move(1, 0); sfx.move(); return true;
      case 'accept': {
        const r = M.activate();
        sfx.accept();
        if (r?.sealedLib) { M.unwrapHeld?.(); return true; }
        if (r?.lib) setReading(library.current.find(i => i.id === r.lib.id) ?? null);
        if (r?.find) setRoom(r.find);
        if (r?.inHand) openSheet();
        return true;
      }
      case 'x': {
        const now = M.current();
        if (now?.lib || now?.stack) { sfx.accept(); setRoom((now.lib ?? now.stack?.d)?.kind === 'guide' ? 'guide' : 'magazine'); } else openSheet();
        return true;
      }
      case 'y': {
        if (M.isHoldingCase?.()) {
          // O fluxo do launcher abre a caixa e o manual mesmo na primeira vez em que ela é pega.
          M.unwrapHeld?.();
          M.handX();
          return true;
        }
        const lights = M.lights().map((l: [string]) => l[0]);
        light.current = (light.current + 1) % lights.length;
        M.setLighting(lights[light.current]);
        return true;
      }
      case 'back':
        if (!M.back()) leaveMuseum();
        else sfx.back();
        return true;
    }
    return false;
  }), [mode, museum, sheet, page, finder, room, reading, fromDrive, covered, recent, clearRecent]);

  // Analógico direito gira a caixa/console na mão (a Gamepad API não passa pelo input.ts para os eixos 2/3).
  useEffect(() => {
    if (mode !== 'museum' || page) return;
    let raf = 0;
    const tick = () => {
      const M = window.Museum, p = [...(navigator.getGamepads?.() ?? [])].find(Boolean);
      if (p && p.axes.length > 3 && M?.isHolding?.()) M.turn?.(p.axes[2] || 0, p.axes[3] || 0);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [mode, page]);

  // Lê a seleção direto do Museu: o tratador de entrada é registrado uma vez e veria um `sel` antigo.
  function openSheet(id: string | undefined = window.Museum?.current()?.game?.id) {
    if (!id || !byId.has(id)) return;
    sfx.accept();
    setSheet(id);
  }
  const spot = (id: string | null) => mode === 'museum' ? 'shelf' : (mode === 'picker' ? 'rp-' : 'rgrid-') + id;
  const closeSheet = () => { setSheet(null); requestAnimationFrame(() => focusByKey(spot(sheet), false)); };
  const closeFinder = () => { setFinder(null); requestAnimationFrame(() => focusByKey(spot(finder), false)); };
  const closeDrive = () => { setFromDrive(null); requestAnimationFrame(() => focusByKey(spot(fromDrive), false)); };
  const favorite = (id: string) => {
    if (catalogReadOnly) return;
    if (roms.some(r => r.id === id)) { toast('Instale o jogo para pôr nos favoritos.', 'info'); return; }
    const on = !state.data.play[id]?.favorite;
    window.api.retroFavorite(id, on).then(next => { setRetroState(next); sfx.accept(); toast(on ? 'Adicionado aos favoritos.' : 'Removido dos favoritos.', 'ok'); })
      .catch(err => { sfx.error(); toast(ipcMessage(err, 'Não foi possível favoritar.'), 'warn'); });
  };

  const closePage = () => {
    setPage(null);
    requestAnimationFrame(() => focusByKey(spot(page), false));
  };

  const g = sel?.game ? byId.get(sel.game.id) : undefined;
  const launching = run?.phase === 'launching' ? byId.get(run.gameId) : undefined;

  return (
    <div className={`screen retro-shelf ${mode}`}>
      {recent && <button className="retro-recent" {...nav('retro-recent-back')} onClick={clearRecent}>Recém-adicionados · B volta</button>}
      {mode === 'museum' && <>
        <div ref={focusRef} className="shelf-focus" data-nav data-nav-key="shelf" tabIndex={-1} aria-label="Estante" />
        <div className="shelf-bar" aria-live="polite">
          {g ? (g.missing ? <><strong>{displayTitle(state.data, g)}</strong><span>Arquivo indisponível agora</span></> : null) : sel?.stack ? <><strong>{sel.stack.series}</strong><span>{sel.stack.n} edições</span></> : sel?.lib ? <><strong>{sel.lib.title}</strong><span>A pega e abre · X abre a coleção</span></> : sel?.wide ? <><strong>{sel.wide.label}</strong><span>{sel.wide.sub}</span></>
            : sel?.row ? <><strong>{sel.row.name}</strong><span>{sel.row.games?.length ?? 0} jogos</span></> : null}
        </div>
      </>}
      {mode === 'picker' && <RetroPicker key={recent ? 'new' : 'all'} games={shownGames} groups={groups} fresh={recent} roms={roms} hub={hub} data={state.data} open={id => { if (byId.has(id)) openSheet(id); else { sfx.accept(); setFromDrive(id); } }} favorite={favorite}
        details={id => { if (byId.has(id)) setPage(id); else setFromDrive(id); }} museum={shownGames.length ? openMuseum : undefined} setup={onSetup} reading={() => { sfx.accept(); setRoom('magazine'); }} active={!busy && !launching} consoleSound={consoleSound} />}
      {mode === 'loading' && <p className="shelf-wait">Abrindo a estante…</p>}
      {mode === 'grid' && <CoverGrid games={games} data={state.data} open={openSheet} consoleSound={consoleSound} />}
      {mode !== 'picker' && <DriveChip />}
      {driveRom && <DriveSheet rom={driveRom} toast={toast} close={closeDrive} downloads={() => { setFromDrive(null); hub(); }}
        emulator={state.data.emulators.some(e => e.systems.includes(driveRom.system ?? ''))}
        own={id => { setFromDrive(null); if (byId.has(id)) setSheet(id); else toast('Este jogo está oculto. Ele volta pela tela de Consoles.', 'info'); }} />}
      {sheet && byId.get(sheet) && <Modal initial="sheet-play" close={closeSheet}>
        <Summary game={byId.get(sheet)!} state={state} toast={toast} close={closeSheet} art={() => { setFinder(sheet); setSheet(null); }}
          details={() => { setPage(sheet); setSheet(null); }} />
      </Modal>}
      {finder && byId.get(finder) && <BoxStudio game={byId.get(finder)!} state={state} close={closeFinder} />}
      {room && <ReadingRoom start={room} read={setReading} close={() => { setRoom(null); void loadReading(); requestAnimationFrame(() => focusByKey(mode === 'museum' ? 'shelf' : 'rp-reading', false)); }} />}
      {reading && <ImageReader key={reading.id} start={reading.page} pages={Array.from({ length: reading.pages }, (_, i) => readingPage(reading, i))}
        onPage={n => void window.api.readingPage(reading.id, n).catch(() => {})}
        close={() => { setReading(null); void loadReading(); requestAnimationFrame(() => focusByKey(room ? 'read-' + reading.id : 'shelf', false)); }} />}
      {detailed && <RetroGamePage key={detailed.id} game={detailed} state={state} toast={toast} close={closePage}
        summary={<Summary game={detailed} state={state} toast={toast} close={closePage} />} />}
      {launching && <div className="launch-overlay retro-launch" data-nav-layer>
        <div className="launch-card"><strong>{displayTitle(state.data, launching)}</strong><div className="spinner" /><p>Abrindo no emulador…</p></div>
      </div>}
    </div>
  );
}

/** Sem WebGL: capas em grade, por console. */
function CoverGrid({ games, data, open, consoleSound }: { games: RetroGame[]; data: RetroData; open: (id: string) => void; consoleSound: ConsoleSound }) {
  return (
    <div className="retro-grid scroll">
      {!window.api.safeMode && <p className="rs-note">A estante 3D precisa de aceleração gráfica (WebGL). Mostrando a lista simples.</p>}
      {SYSTEMS.map(s => {
        const list = games.filter(g => shelfOf(g) === s.id && !g.hidden);
        if (!list.length) return null;
        // Na grade simples o foco em uma capa representa a entrada na seção.
        return <section key={s.id} onFocus={() => consoleSound.enter(s.id, !!data.consoleSounds?.[s.id])}>
          <h2>{s.name} <small>{list.length}</small></h2>
          <div className="rgrid">
            {list.map(g => <button key={g.id} {...nav('rgrid-' + g.id)} data-nav-group="rgrid" onClick={() => open(g.id)}
              style={{ '--hue': s.hue } as CSSProperties}>
              {(retroArtUrl(data, g.id, 'front') || g.cover && !data.artHidden?.[g.id]?.includes('front')) ? <img src={retroArtUrl(data, g.id, 'front') ?? `gameimg://retro/${g.id}/cover?v=${g.mtime}`} alt="" loading="lazy" /> : <span>{g.title}</span>}
              <small>{g.title}</small>
            </button>)}
          </div>
        </section>;
      })}
    </div>
  );
}

/** Ficha do jogo: informações, Jogar, Abrir com…, Favorito, Abrir pasta, Ocultar da estante. */
function Summary({ game, state, toast, close, details, art }: {
  game: RetroGame; state: RetroState; toast: Toast; close: () => void; details?: () => void; art?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const sys = systemById(shelfOf(game))!;
  const cfg = state.data.systems[game.system];
  const serving = state.data.emulators.filter(e => e.systems.includes(game.system));
  // mesma ordem do main (retroLaunch.resolveEmulator): do jogo → padrão → alternativo
  const chosen = [game.emulator, cfg?.emulator, cfg?.alt].map(id => serving.find(e => e.id === id)).find(Boolean);
  const others = serving.filter(e => e !== chosen);
  const play = state.data.play[game.id];
  const totalMs = play?.sessions.reduce((n, s) => n + s.durationMs, 0) ?? 0;
  const last = play?.sessions[0];
  const port = game.kind !== 'rom';

  async function act(fn: () => Promise<unknown>, after?: () => void) {
    if (busy) return;
    setBusy(true);
    try {
      const r = await fn();
      if (r && typeof r === 'object' && 'data' in r) setRetroState(r as RetroState);
      after?.();
    } catch (err) { sfx.error(); toast(ipcMessage(err, 'Não foi possível concluir.'), 'warn'); }
    finally { setBusy(false); }
  }
  const [testing, setTesting] = useState(false);
  const [saved, setSaved] = useState<RetroResume | null>(null);
  useEffect(() => {
    let on = true;
    if (!port) void window.api.retroResume(game.id).then(s => { if (on) setSaved(s); }, () => {});
    return () => { on = false; };
  }, [game.id, game.emulator]);
  const launch = (emu?: string, resume = false) => act(() => window.api.retroLaunch(game.id, emu ?? null, resume), () => { sfx.launch(); close(); });

  // Ficha e página compartilham os dados e as ações para manter o mesmo comportamento.
  return <div className="retro-sheet" style={{ '--hue': sys.hue } as CSSProperties}>
      <h2 id={details ? 'folder-title' : undefined}>{details ? state.data.meta?.[game.id]?.title ?? game.title : 'Resumo'}</h2>
      <p className="sheet-sub">{sys.name}{game.tags.length ? ' · ' + game.tags.join(' · ') : ''}{port ? ` · ${game.kind === 'port' ? 'Port' : 'Recomp'} de ${systemById(game.origin)?.name ?? ''}` : ''}</p>
      {game.missing && <p className="danger">Arquivo não encontrado agora (disco desconectado ou arquivo movido).</p>}
      <dl>
        <dt>Tempo jogado</dt><dd>{totalMs ? (totalMs >= 36e5 ? `${(totalMs / 36e5).toFixed(1).replace('.', ',')} h` : `${Math.round(totalMs / 6e4)} min`) : 'Nada ainda'}</dd>
        <dt>Última sessão</dt><dd>{last ? new Date(last.end).toLocaleDateString('pt-BR') : '—'}</dd>
        {!/(?:\.(?:rpx|tmd|xex)|\\eboot\.bin)$/i.test(game.path) && <><dt>Tamanho</dt><dd>{formatSize(game.size)}{game.files.length > 1 ? ` · ${game.files.length} arquivos` : ''}</dd></>}
        {!port && <><dt>Abre com</dt><dd>{chosen?.name ?? 'Nenhum emulador configurado'}</dd></>}
        <dt>Arquivo</dt><dd className="sheet-path">{game.path}</dd>
      </dl>
      {game.system === 'wiiu' && <WiiUPanel id={game.id} toast={toast} />}
      <footer className="sheet-actions">
        <button {...nav('sheet-play')} className="folder-primary" disabled={busy || game.missing || (!port && !chosen)} onClick={() => launch()}>Jogar</button>
        {saved && <button {...nav('sheet-resume')} className="sheet-resume" disabled={busy || game.missing} onClick={() => launch(undefined, true)}>
          {saved.thumb && <img src={saved.thumb} alt="" />}<span>Continuar<small>{new Date(saved.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</small></span></button>}
        {details && <button {...nav('sheet-details')} onClick={details}>Mais detalhes</button>}
        {art && <button {...nav('sheet-art')} disabled={busy || catalogReadOnly} onClick={art}>Montar a caixa</button>}
        {!port && others.map(e => <button key={e.id} {...nav('sheet-with-' + e.id)} disabled={busy || game.missing} onClick={() => launch(e.id)}>Abrir com {e.name}</button>)}
        <button {...nav('sheet-fav')} disabled={busy || catalogReadOnly} aria-pressed={!!play?.favorite}
          onClick={() => act(() => window.api.retroFavorite(game.id, !play?.favorite))}>{play?.favorite ? '★ Favorito' : '☆ Favoritar'}</button>
        {!port && <button {...nav('sheet-cloud-test')} onClick={() => setTesting(true)}>Testar integridade na nuvem</button>}
        <button {...nav('sheet-folder')} disabled={busy || game.missing} onClick={() => act(() => window.api.retroReveal(game.id))}>Abrir pasta</button>
        <DriveUninstall game={game} toast={toast} close={close} />
        <button {...nav('sheet-hide')} disabled={busy || catalogReadOnly}
          onClick={() => act(() => window.api.retroHide(game.id, true), () => { toast('Ocultado da estante. Os ocultos voltam pela tela de consoles.', 'ok'); close(); })}>Ocultar da estante</button>
      </footer>
      {testing && <CloudTestModal id={'retro:' + game.id} name={game.title} close={() => { setTesting(false); requestAnimationFrame(() => focusByKey('sheet-cloud-test', false)); }} />}
    </div>;
}
