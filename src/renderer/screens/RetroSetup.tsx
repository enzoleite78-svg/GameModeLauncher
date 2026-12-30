// Configurações do Retrô: "Consoles, Emuladores e Jogos" (v0.5, PLAN.md etapa 2).
//
// Duas visões:
//  - Consoles: lista à esquerda (estado + contagem) e detalhe do console focado à direita
//    (pastas de jogos, subpastas, emulador padrão/alternativo, testar, escanear).
//  - Emuladores: cada emulador cadastrado com comando, consoles atendidos, pasta de trabalho, testar e remover.
//
// Tudo que muda dados chama o main por id; o main abre os diálogos nativos e devolve o estado novo.
// B volta: fecha o modal → volta para Consoles → sai para a estante.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CHEEVOS_MENUS, EMULATOR_PRESETS, SYSTEMS, emptySystem, joinArgs, shelfOf, systemById, type CheevosReview, type Emulator } from '../../shared/retro';
import type { DetectCandidate, RetroState, ModelInfo, ModelOptions, ModelPart, PortCandidate, PortReview } from '../../shared/types';
import { RetroAchievementSettings } from '../components/RetroAchievements';
import { RetroSaveOptions } from '../components/RetroSaves';
import { RetroFolders, RetroBios, RetroShader } from '../components/RetroRuntime';
import { showSecondScreen } from '../components/SecondScreen';
import { ArtEngine } from '../components/ArtFinder';
import { SaveHomeAllModal, SaveHomeButtons, SaveHomeModal, SaveHomeNote, SaveHomePanel } from '../components/SaveHome';
import { EmulatorCloudModal } from '../components/EmulatorCloud';
import { EmulatorStoreDialog, storeHas } from '../components/EmulatorStore';
import { EmulatorFoldersDialog, EmulatorFoldersPanel } from '../components/EmulatorFolders';
import { SystemCloud } from '../components/SystemCloud';
import type { SaveHomeState } from '../../shared/saveHome';
import { ConfigureEmulator } from '../components/ConfigureEmulator';
import { EmulatorPadsDialog, PadsSwitch, padsStatus, useEmulatorPads, type PadsData } from '../components/EmulatorPads';
import { RetroScraperSettings } from '../components/RetroScraper';
import { RetroRegionsPanel } from '../components/RetroVersions';
import { Modal, TextPad, nav } from '../components/Modal';
import { updateSettings, useSettings } from '../lib/settings';
import { onAction } from '../lib/input';
import { enterScreen, focusByKey } from '../lib/nav';
import { STATE_LABEL, ipcMessage, setRetroState, useRetro } from '../lib/retro';
import { sfx } from '../lib/sound';
import { catalogReadOnly } from '../lib/store';

type Toast = (text: string, tone?: 'info' | 'ok' | 'warn') => void;
type ModalState =
  | { kind: 'add'; system: string }
  | { kind: 'args'; id: string }
  | { kind: 'systems'; id: string }
  | { kind: 'cheevos'; id: string }
  | { kind: 'saves'; id: string; undo: boolean }
  | { kind: 'saves-all' }
  | { kind: 'pads'; id: string }
  | { kind: 'cloud'; ids?: string[]; back: string }
  | { kind: 'folders'; id?: string }
  | { kind: 'store'; system?: string; back: string }
  | { kind: 'detect'; list: DetectCandidate[] }
  | { kind: 'remove'; id: string };

/** Executa uma chamada ao main uma de cada vez, aplica o estado devolvido e mostra o erro como toast. */
function useCall(toast: Toast) {
  const [busy, setBusy] = useState(false);
  const call = useCallback(async <T,>(fn: () => Promise<T>, ok?: string): Promise<T | undefined> => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await fn();
      if (result && typeof result === 'object' && 'data' in (result as object)) setRetroState(result as unknown as RetroState);
      if (result && ok) { sfx.accept(); toast(ok, 'ok'); }
      return result;
    } catch (err) {
      sfx.error();
      toast(ipcMessage(err, 'Não foi possível salvar.'), 'warn');
    } finally { setBusy(false); }
  }, [busy, toast]);
  return { call, busy };
}

export function RetroSetup({ exit, toast }: { exit: () => void; toast: Toast }) {
  const state = useRetro();
  const [view, setView] = useState<'systems' | 'emulators' | 'sources'>('systems');
  const [sel, setSel] = useState(SYSTEMS[0].id);
  const [modal, setModal] = useState<ModalState | null>(null);
  const { call, busy } = useCall(toast);
  const [home, setHome] = useState<SaveHomeState | null>(null);
  const emulators = state?.data.emulators;
  const loadHome = useCallback(() => { window.api.saveHome().then(setHome, () => setHome(null)); }, []);
  useEffect(() => { if (view === 'emulators') loadHome(); }, [view, emulators, loadHome]);
  const pads = useEmulatorPads(emulators, view === 'emulators');

  useLayoutEffect(() => { enterScreen('retro-setup-' + view, view === 'systems' ? 'rs-sys-' + SYSTEMS[0].id : view === 'emulators' ? 'rs-tab-emus' : 'rs-tab-sources'); }, [view, !!state]);

  // B: o Modal trata o próprio B (registrado depois, roda antes). Aqui: Emuladores → Consoles → sair.
  // Registrado uma vez: refazer com um diálogo aberto poria a tela à frente dele, e o B sairia por trás.
  const leave = useRef(() => {});
  leave.current = () => { if (view !== 'systems') setView('systems'); else exit(); };
  useLayoutEffect(() => onAction(a => {
    if (a !== 'back') return false;
    sfx.back();
    leave.current();
    return true;
  }), []);

  const closeModal = (focus: string) => { setModal(null); requestAnimationFrame(() => focusByKey(focus, false)); };

  if (!state) return <div className="screen retro retro-setup"><p className="rs-loading">Carregando…</p></div>;
  const { data, status } = state;
  const emus = data.emulators;

  /** Emulador novo: se a conta já está ligada e há uma pasta fora da nuvem, a tela de ligar abre sozinha. */
  async function offerCloud(ids: string[], back: string) {
    const plan = ids.length && !window.api.safeMode ? await window.api.cloudPlan(ids).catch(() => null) : null;
    if (plan?.account.state === 'connected' && plan.places.some(p => !p.problem)) setModal({ kind: 'cloud', ids, back });
  }
  async function detect() {
    const list = await call(() => window.api.retroDetect());
    if (list === null || list === undefined) return;
    if (!list.length) { toast('Nenhum emulador conhecido nessa pasta.', 'info'); return; }
    setModal({ kind: 'detect', list });
  }

  return (
    <div className="screen retro retro-setup scroll">
      <header className="rs-head">
        <h1>Consoles, <em>Emuladores</em> e Jogos</h1>
        <p>Escolha as pastas dos seus jogos e o emulador de cada console. Nada é apagado do disco: remover tira só da lista.</p>
        <div className="rs-tabs">
          <button {...nav('rs-tab-systems')} className={view === 'systems' ? 'active' : ''} onClick={() => setView('systems')}>Consoles</button>
          <button {...nav('rs-tab-emus')} className={view === 'emulators' ? 'active' : ''} onClick={() => setView('emulators')}>
            Emuladores <small>{emus.length}</small></button>
          <button {...nav('rs-tab-sources')} className={view === 'sources' ? 'active' : ''} onClick={() => setView('sources')}>Fontes de artes e dados</button>
          <button {...nav('rs-second-screen')} onClick={showSecondScreen}>Segunda tela</button>
          {!window.api.safeMode && <button {...nav('rs-store')} disabled={catalogReadOnly} onClick={() => setModal({ kind: 'store', system: view === 'systems' ? sel : undefined, back: 'rs-store' })}>Baixar emulador</button>}
          <button {...nav('rs-detect')} disabled={catalogReadOnly || busy} onClick={detect}>Detectar emuladores numa pasta</button>
          <button {...nav('rs-scan-all')} disabled={catalogReadOnly || busy} onClick={() => call(() => window.api.retroScan(null), 'Leitura concluída.')}>
            {busy ? 'Lendo…' : 'Escanear tudo'}</button>
        </div>
      </header>

      {view === 'systems' ? (
        <div className="rs-body">
          <div className="rs-list">
            {SYSTEMS.map(s => {
              const st = status[s.id];
              return (
                <button key={s.id} {...nav('rs-sys-' + s.id)} data-nav-group="rs-systems"
                  className={`rs-sys ${sel === s.id ? 'selected' : ''}`} style={{ '--hue': s.hue } as React.CSSProperties}
                  onFocus={() => setSel(s.id)} onClick={() => focusByKey('rs-add-dir', false)}>
                  <strong>{s.name}</strong>
                  <span className={`rs-chip ${st?.state ?? 'none'}`}>{STATE_LABEL[st?.state ?? 'none']}</span>
                  {!!st?.games && <small>{st.games} {st.games === 1 ? 'jogo' : 'jogos'}</small>}
                </button>
              );
            })}
          </div>
          <SystemDetail key={sel} id={sel} state={state} call={call} busy={busy} toast={toast} cloud={ids => setModal({ kind: 'cloud', ids, back: 'rs-system-cloud' })}
            addEmulator={() => setModal({ kind: 'add', system: sel })} />
        </div>
      ) : (
        view === 'sources' ? <div className="rs-emus"><ArtEngine toast={toast} /><RetroRegionsPanel state={state} /><RetroAchievementSettings /><RetroScraperSettings data={data} /></div> : <div className="rs-emus">
          {!emus.length && <p className="rs-empty">Nenhum emulador cadastrado. Use "Baixar emulador", adicione pelo detalhe de um console ou use "Detectar".</p>}
          {!!emus.length && <EmulatorFoldersPanel open={() => setModal({ kind: 'folders' })} />}
          <SaveHomePanel home={home} toast={toast} changed={setHome} busy={busy} all={() => setModal({ kind: 'saves-all' })} />
          {!!emus.length && <section className="rs-emu"><div className="rs-emu-head"><strong>Controle nos emuladores</strong></div>
            <p className="rs-note">{pads.error || 'Os botões de cada tipo de controle ficam em Controle, dentro de cada emulador abaixo.'}</p><PadsSwitch pads={pads} /></section>}
          {emus.map(e => <EmulatorCard key={e.id} emu={e} pads={pads} call={call} busy={busy} toast={toast} home={home} changed={setHome}
            saves={undo => setModal({ kind: 'saves', id: e.id, undo })}
            edit={kind => setModal({ kind, id: e.id })} />)}
        </div>
      )}

      {modal?.kind === 'add' && <AddEmulator system={modal.system} close={() => closeModal('rs-add-emu')}
        pick={async preset => {
          const r = await call(() => window.api.retroAddEmulator(preset, modal.system));
          if (r === undefined) return;
          closeModal('rs-emu');
          if (r) { sfx.accept(); toast(r.warning ?? (r.folders.length ? `Emulador cadastrado. Já encontrei: ${r.folders.join(' e ')}.` : 'Emulador cadastrado.'), r.warning ? 'warn' : 'ok'); setRetroState(r.state); void offerCloud([r.id], 'rs-emu'); }
        }}
        store={!window.api.safeMode && storeHas(modal.system) ? () => setModal({ kind: 'store', system: modal.system, back: 'rs-add-emu' }) : undefined}
        detect={() => { setModal(null); void detect(); }} />}
      {modal?.kind === 'store' && <EmulatorStoreDialog start={modal.system} toast={toast} close={() => closeModal(modal.back)} />}
      {modal?.kind === 'args' && <ArgsEditor emu={emus.find(e => e.id === modal.id)!} call={call}
        close={() => closeModal('rs-args-' + modal.id)} />}
      {modal?.kind === 'systems' && <SystemsPicker emu={emus.find(e => e.id === modal.id)!} call={call}
        close={() => closeModal('rs-systems-' + modal.id)} />}
      {modal?.kind === 'cheevos' && <CheevosModal emu={emus.find(e => e.id === modal.id)!} call={call}
        close={() => closeModal('rs-cheevos-' + modal.id)} />}
      {modal?.kind === 'pads' && <EmulatorPadsDialog id={modal.id} pads={pads} toast={toast} close={() => closeModal('rs-pads-' + modal.id)} />}
      {modal?.kind === 'saves' && <SaveHomeModal id={modal.id} undo={modal.undo} toast={toast}
        close={() => { closeModal('rs-saves-' + modal.id); loadHome(); }} />}
      {modal?.kind === 'saves-all' && home && <SaveHomeAllModal home={home} names={new Map(emus.map(e => [e.id, e.name]))} toast={toast} changed={setHome}
        close={() => { closeModal('rs-home-open'); loadHome(); }} />}
      {modal?.kind === 'detect' && <DetectList list={modal.list} call={call} close={() => closeModal('rs-detect')} added={before => { closeModal('rs-detect'); void window.api.retroState().then(s => offerCloud(s.data.emulators.filter(e => !before.includes(e.id)).map(e => e.id), 'rs-detect')); }} known={emus.map(e => e.id)} />}
      {modal?.kind === 'cloud' && <EmulatorCloudModal ids={modal.ids} toast={toast} close={() => closeModal(modal.back)} />}
      {modal?.kind === 'folders' && <EmulatorFoldersDialog start={modal.id} close={() => closeModal(modal.id ? 'rs-folders-' + modal.id : 'rs-folders-open')} />}
      {modal?.kind === 'remove' && (() => {
        const emu = emus.find(e => e.id === modal.id)!;
        return <Modal initial="rs-remove-no" close={() => closeModal('rs-remove-' + modal.id)}>
          <h2 id="folder-title">Remover {emu.name}?</h2>
          <p>Só o cadastro sai do launcher. O emulador continua instalado em{'\n'}{emu.exe}</p>
          <footer>
            <button {...nav('rs-remove-no')} onClick={() => closeModal('rs-remove-' + modal.id)}>Cancelar</button>
            <button {...nav('rs-remove-yes')} className="folder-primary" onClick={async () => {
              if (await call(() => window.api.retroRemoveEmulator(emu.id), 'Emulador removido.')) closeModal('rs-tab-emus');
            }}>Remover</button>
          </footer>
        </Modal>;
      })()}
    </div>
  );
}

type Call = ReturnType<typeof useCall>['call'];

/** Detalhe de um console: pastas, subpastas, escanear agora, emuladores, testar. */
function SystemDetail({ id, state, call, busy, toast, addEmulator, cloud }: {
  cloud: (ids: string[]) => void; id: string; state: RetroState; call: Call; busy: boolean; toast: Toast; addEmulator: () => void;
}) {
  const sys = systemById(id)!;
  const cfg = state.data.systems[id] ?? emptySystem();
  const st = state.status[id];
  const serving = state.data.emulators.filter(e => e.systems.includes(id));
  const nameOf = (eid: string | null) => serving.find(e => e.id === eid)?.name ?? 'Nenhum';
  // Selecionar avança para o próximo emulador compatível (Nenhum → A → B → Nenhum).
  const nextEmu = (eid: string | null) => {
    const opts = [null, ...serving.map(e => e.id)];
    return opts[(opts.indexOf(eid) + 1) % opts.length];
  };
  const ro = catalogReadOnly || busy;
  const ports = id === 'ports';
  const hidden = state.data.games.filter(g => g.system === id && g.hidden).length;
  return (
    <section className="rs-detail" style={{ '--hue': sys.hue } as React.CSSProperties}>
      <div className="rs-detail-head">
        <h2>{sys.name}</h2><span>{sys.maker}</span>
        <span className={`rs-chip ${st?.state ?? 'none'}`}>{STATE_LABEL[st?.state ?? 'none']}</span>
      </div>
      {!!st?.missing.length && <p className="rs-warn" role="alert">Não encontrado agora: {st.missing.join(' · ')}</p>}

      <h3>Pastas de jogos</h3>
      {!cfg.dirs.length && <p className="rs-note">Nenhuma pasta. Aceita: {sys.exts.join(' ')}</p>}
      {cfg.dirs.map((d, i) => (
        <div key={d} className="rs-row">
          <span className={st?.missing.includes(d) ? 'gone' : ''}>{d}</span>
          <button {...nav('rs-dir-' + i)} disabled={ro} onClick={async () => {
            if (await call(() => window.api.retroRemoveDir(id, i), 'Pasta tirada da lista (nenhum arquivo foi apagado).')) focusByKey('rs-add-dir', false);
          }}>Remover</button>
        </div>
      ))}
      <div className="rs-actions">
        <button {...nav('rs-add-dir')} disabled={ro} onClick={() => call(() => window.api.retroAddDir(id), 'Pasta adicionada.')}>Adicionar pasta</button>
        <button {...nav('rs-recursive')} disabled={ro} role="switch" aria-checked={cfg.recursive} className="rs-switch"
          onClick={() => call(() => window.api.retroSetSystem(id, { recursive: !cfg.recursive }))}>Incluir subpastas <i /></button>
        {hidden > 0 && <button {...nav('rs-unhide')} disabled={ro} onClick={async () => {
          for (const g of state.data.games.filter(x => x.system === id && x.hidden)) await window.api.retroHide(g.id, false).then(setRetroState);
          toast(`${hidden} ${hidden === 1 ? 'jogo voltou' : 'jogos voltaram'} para a estante.`, 'ok');
        }}>Mostrar ocultos ({hidden})</button>}
        {!!cfg.dirs.length && <button {...nav('rs-scan')} disabled={ro} onClick={() => call(() => window.api.retroScan(id), 'Leitura concluída.')}>
          {busy ? 'Lendo…' : 'Escanear agora'}</button>}
      </div>

      {!ports && <PortsSection key={id} origin={id} state={state} call={call} busy={busy} />}
      {!ports && <>
        <h3>Emulador</h3>
        <button {...nav('rs-emu')} disabled={ro} className="rs-cycle"
          onClick={() => serving.length ? call(() => window.api.retroSetSystem(id, { emulator: nextEmu(cfg.emulator) })) : addEmulator()}>
          Padrão <span>‹ {nameOf(cfg.emulator)} ›</span></button>
        {cfg.emulator && <p className="rs-note">{serving.find(e => e.id === cfg.emulator)?.exe}</p>}
        <button {...nav('rs-alt')} disabled={ro || !serving.length} className="rs-cycle"
          onClick={() => call(() => window.api.retroSetSystem(id, { alt: nextEmu(cfg.alt) }))}>
          Alternativo <span>‹ {nameOf(cfg.alt)} ›</span></button>
        <div className="rs-actions">
          <button {...nav('rs-add-emu')} disabled={ro} onClick={addEmulator}>Adicionar emulador</button>
          {cfg.emulator && <ConfigureEmulator id={cfg.emulator} nk="rs-configure" name={nameOf(cfg.emulator)} toast={toast} />}
          {cfg.emulator && <button {...nav('rs-test')} disabled={busy} onClick={async () => {
            const r = await call(() => window.api.retroTestEmulator(cfg.emulator!));
            if (r) toast(r.message, r.ok ? 'ok' : 'warn');
          }}>Testar emulador</button>}
        </div>
      </>}

      {!ports && !window.api.safeMode && (used => !!used.length && <SystemCloud ids={used} open={() => cloud(used)} toast={toast} />)([...new Set([cfg.emulator, cfg.alt].filter((e): e is string => !!e))])}
      <RetroFolders system={id} config={cfg} />
      <RetroSaveOptions system={id} config={cfg} />
      <RetroBios system={id} />
      {[cfg.emulator, cfg.alt].map(eid => serving.find(e => e.id === eid)).find(Boolean)?.preset === 'retroarch' &&
        <RetroShader key={'shader-' + id} system={id} selected={cfg.shader} />}
      {!ports && !window.api.safeMode && <ModelSection id={id} info={state.models[id]} call={call} busy={busy} />}
      {ports && <PortsSection state={state} call={call} busy={busy} />}
      <h3>Som ao entrar</h3>
      <p className="rs-note">{state.data.consoleSounds?.[id]
        ? 'Personalizado · ' + state.data.consoleSounds[id]?.toUpperCase()
        : 'Padrão'}</p>
      {window.api.safeMode ? <p className="rs-note">Sons indisponíveis no modo seguro.</p> : <>
        <div className="rs-actions">
          <ConsoleSoundSwitch toast={toast} />
          <button {...nav('rs-console-sound-import')} disabled={ro}
            onClick={async () => {
              await call(() => window.api.importConsoleSound(id), 'Som importado.');
              focusByKey('rs-console-sound-import', false);
            }}>Importar</button>
          {state.data.consoleSounds?.[id] && <button {...nav('rs-console-sound-remove')} disabled={ro}
            onClick={async () => {
              await call(() => window.api.removeConsoleSound(id), 'Som padrão restaurado.');
              requestAnimationFrame(() => focusByKey('rs-console-sound-import', false));
            }}>Remover</button>}
        </div>
        <p className="rs-note">MP3, WAV ou OGG de até 3 MB. Toca por até 15 segundos.</p>
      </>}

    </section>
  );
}

/**
 * Ports e Recomps (etapa 7). Os .exe achados nas pastas ficam "a revisar": nada entra na estante sem o usuário
 * confirmar título, exe principal, argumentos, console de origem e tipo. A busca (main/retroPorts.ts) nunca executa nada.
 * Os candidatos vêm com token; a interface nunca manda caminho de volta.
 */
function PortsSection({ state, call, busy, origin }: { state: RetroState; call: Call; busy: boolean; origin?: string }) {
  // Dentro de um console a busca só começa a pedido: as pastas de ROMs podem ser enormes.
  const dirs = state.data.systems[origin ?? 'ports']?.dirs, name = systemById(origin)?.name;
  const [list, setList] = useState<PortCandidate[] | null>(null);
  const [review, setReview] = useState<PortCandidate | null>(null);
  const find = useCallback(() => window.api.retroPortCandidates(origin).then(setList).catch(() => setList([])), [origin]);
  // procura de novo quando muda a lista de pastas, os ports cadastrados ou os ignorados
  const key = JSON.stringify([dirs, state.data.games.filter(g => g.system === 'ports').map(g => g.id), state.data.ignored?.length]);
  useEffect(() => { if (!origin || list) void find(); }, [key]);
  const added = state.data.games.filter(g => g.system === 'ports' && (!origin || g.origin === origin));
  const ro = catalogReadOnly || busy;
  return <>
    <h3>{origin ? 'Ports e recomps' : 'A revisar'} {list ? `(${list.length})` : ''}</h3>
    <p className="rs-note">{origin ? `Versões de PC de jogos de ${name}, na mesma estante dos outros. Depois de adicionar, abra o jogo e escolha “Montar a caixa” para pôr frente, verso, lombada e disco.`
      : 'Ports e recomps rodam direto no Windows, sem emulador. Procuro .exe até 2 pastas abaixo, sem executar nada; confirme cada um antes de ir para a estante.'}</p>
    {list?.map((p, i) => <div key={p.token} className="rs-row">
      <span className="rs-plain">{p.title} <small>· {p.exes.length} exe</small></span>
      <button {...nav('rs-port-review-' + i)} disabled={ro} onClick={() => setReview(p)}>Revisar</button>
    </div>)}
    {list && !list.length && <p className="rs-note">{dirs?.length ? 'Nada novo nas pastas.' : 'Adicione a pasta onde ficam seus ports, ou cadastre um .exe.'}</p>}
    <div className="rs-actions">
      <button {...nav('rs-port-manual')} disabled={ro} onClick={async () => {
        const p = await call(() => window.api.retroPortManual(origin));
        if (p) setReview(p);
      }}>Adicionar .exe</button>
      <button {...nav('rs-port-find')} disabled={ro} onClick={() => void find()}>{list || !origin ? 'Procurar de novo' : 'Procurar nas pastas'}</button>
      {!!state.data.ignored?.length && <button {...nav('rs-port-unignore')} disabled={ro}
        onClick={() => call(() => window.api.retroPortClearIgnored(), 'Os ignorados voltaram para a revisão.')}>Mostrar ignorados ({state.data.ignored.length})</button>}
    </div>
    {!!added.length && <h3>Na estante</h3>}
    {added.map(g => <div key={g.id} className="rs-row">
      <span className={'rs-plain' + (g.missing ? ' gone' : '')}>{g.title} <small>· {g.kind === 'recomp' ? 'Recomp' : 'Port'} de {systemById(g.origin)?.name}</small></span>
      <button {...nav('rs-port-place-' + g.id)} disabled={ro} onClick={() => call(() => window.api.retroPortPlace(g.id, !g.atOrigin))}>Aparece em: {systemById(shelfOf(g))?.name}</button>
      <button {...nav('rs-port-remove-' + g.id)} disabled={ro}
        onClick={async () => { if (await call(() => window.api.retroPortRemove(g.id), 'Tirado da estante (o jogo no disco continua lá).')) focusByKey('rs-port-manual', false); }}>Tirar da estante</button>
    </div>)}
    {review && <PortReviewModal cand={review} call={call} close={() => { setReview(null); requestAnimationFrame(() => focusByKey('rs-port-manual', false)); }} />}
  </>;
}

/** Formulário da revisão de um port/recomp. */
function PortReviewModal({ cand, call, close }: { cand: PortCandidate; call: Call; close: () => void }) {
  const guessRecomp = /recomp/i.test(cand.title + cand.exes[0]);
  const [v, setV] = useState<PortReview>({ title: cand.title, exe: 0, args: '', origin: cand.origin ?? '', kind: guessRecomp ? 'recomp' : 'port', atOrigin: !!cand.origin });
  const [pad, setPad] = useState<null | 'title' | 'args' | 'origin'>(null);
  const set = (p: Partial<PortReview>) => setV(o => ({ ...o, ...p }));
  const exeName = (f: string) => f.slice(cand.folder.length + 1) || f;
  if (pad === 'origin') return <Modal initial={'rs-origin-' + (v.origin || SYSTEMS[0].id)} close={() => setPad(null)}>
    <h2 id="folder-title">Console de origem</h2>
    <div className="rs-picks">
      {SYSTEMS.filter(s => s.id !== 'ports').map(s => <button key={s.id} {...nav('rs-origin-' + s.id)} role="switch" aria-checked={v.origin === s.id}
        onClick={() => { set({ origin: s.id }); setPad(null); }}>{s.name}</button>)}
    </div>
  </Modal>;
  if (pad) return <Modal initial="key-0" close={() => setPad(null)}>
    <h2 id="folder-title">{pad === 'title' ? 'Título' : 'Argumentos'}</h2>
    <TextPad pad={pad === 'title' ? 'name' : 'args'} value={pad === 'title' ? v.title : v.args}
      change={t => { if (t.length <= (pad === 'title' ? 200 : 2000)) set(pad === 'title' ? { title: t } : { args: t }); }} cancel={() => setPad(null)} />
  </Modal>;
  const confirm = async () => { if (await call(() => window.api.retroPortConfirm(cand.token, v), `${v.title} foi para a estante.`)) close(); };
  return <Modal initial="rs-review-title" close={close}>
    <h2 id="folder-title">Revisar port ou recomp</h2>
    <p className="rs-note">{cand.folder}</p>
    <div className="rs-review">
      <label>Título</label>
      <div className="folder-form-line">
        <input {...nav('rs-review-title')} value={v.title} spellCheck={false} aria-label="Título" maxLength={200} onChange={e => set({ title: e.target.value })} />
        <button {...nav('rs-review-title-pad')} onClick={() => setPad('title')}>Digitar</button>
      </div>
      <button {...nav('rs-review-exe')} className="rs-cycle" disabled={cand.exes.length < 2}
        onClick={() => set({ exe: (v.exe + 1) % cand.exes.length })}>Executável <span>‹ {exeName(cand.exes[v.exe])} ›</span></button>
      <button {...nav('rs-review-origin')} className="rs-cycle" onClick={() => setPad('origin')}>
        Console de origem <span>{v.origin ? systemById(v.origin)?.name : 'Escolher'}</span></button>
      <button {...nav('rs-review-kind')} className="rs-cycle" onClick={() => set({ kind: v.kind === 'port' ? 'recomp' : 'port' })}>
        Tipo <span>‹ {v.kind === 'port' ? 'Port' : 'Recomp'} ›</span></button>
      <button {...nav('rs-review-place')} className="rs-cycle" onClick={() => set({ atOrigin: !v.atOrigin })}>
        Aparece em <span>‹ {v.atOrigin ? systemById(v.origin)?.name ?? 'Console de origem' : 'Ports e Recomps'} ›</span></button>
      <label>Argumentos (opcional)</label>
      <div className="folder-form-line">
        <input {...nav('rs-review-args')} value={v.args} spellCheck={false} aria-label="Argumentos" onChange={e => set({ args: e.target.value })} />
        <button {...nav('rs-review-args-pad')} onClick={() => setPad('args')}>Digitar</button>
      </div>
    </div>
    <footer>
      <button {...nav('rs-review-ignore')} onClick={async () => { if (await call(() => window.api.retroPortIgnore(cand.token), 'Ignorado.')) close(); }}>Ignorar</button>
      <button {...nav('rs-review-cancel')} onClick={close}>Cancelar</button>
      <button {...nav('rs-review-ok')} className="folder-primary" disabled={!v.title.trim() || !v.origin} onClick={confirm}>Confirmar</button>
    </footer>
  </Modal>;
}

/**
 * Modelo 3D (etapa 6): .glb do próprio usuário para o console e o controle na estante.
 * Importar abre o diálogo nativo; o main valida (glTF 2, até 64 MB) e copia para userData/modelos.
 * "Girar" ajusta a frente do modelo em 90° (salvo em <id>.json); Remover apaga só a cópia do launcher.
 */
function ModelSection({ id, info, call, busy }: { id: string; info?: ModelInfo; call: Call; busy: boolean }) {
  const parts: [ModelPart, string][] = [['console', 'Console'], ['controle', 'Controle']];
  const opts = info?.options ?? {};
  const turn = (part: ModelPart) => {
    const cur = (part === 'controle' ? opts.controle?.girar : opts.girar) ?? 0, girar = (cur + 90) % 360;
    const next: ModelOptions = part === 'controle' ? { ...opts, controle: { ...opts.controle, girar } } : { ...opts, girar };
    return call(() => window.api.retroModelOptions(id, next));
  };
  return <>
    <h3>Modelo 3D</h3>
    <p className="rs-note">Opcional: um .glb seu (até 64 MB) no lugar do console desenhado pelo launcher. Fica só neste PC.</p>
    {parts.map(([part, label]) => {
      const has = !!info?.[part];
      const girar = (part === 'controle' ? opts.controle?.girar : opts.girar) ?? 0;
      return <div key={part} className="rs-row">
        <span className="rs-plain">{label}: {has ? 'modelo próprio' : 'padrão do launcher'}</span>
        <button {...nav(`rs-model-${part}`)} disabled={busy}
          onClick={() => call(() => window.api.retroModelImport(id, part), 'Modelo importado.')}>{has ? 'Trocar' : 'Importar .glb'}</button>
        {has && <button {...nav(`rs-model-turn-${part}`)} disabled={busy} onClick={() => turn(part)}>Girar ({girar}°)</button>}
        {has && <button {...nav(`rs-model-remove-${part}`)} disabled={busy}
          onClick={async () => { if (await call(() => window.api.retroModelRemove(id, part), 'Modelo removido.')) focusByKey(`rs-model-${part}`, false); }}>Remover</button>}
      </div>;
    })}
  </>;
}

/** Um emulador cadastrado: comando (prévia), consoles, pasta de trabalho, testar, remover. */
function EmulatorCard({ emu, pads, call, busy, toast, edit, home, saves, changed }: {
  pads: PadsData; changed: (s: SaveHomeState) => void; home: SaveHomeState | null; saves: (undo: boolean) => void; emu: Emulator; call: Call; busy: boolean; toast: Toast; edit: (kind: 'args' | 'systems' | 'remove' | 'cheevos' | 'pads' | 'folders') => void;
}) {
  const cheevosMenu = emu.preset ? CHEEVOS_MENUS[emu.preset] : undefined;
  const ro = catalogReadOnly || busy, mine = pads.view?.emulators.find(e => e.id === emu.id), pad = mine && padsStatus(mine, pads.view!.config.on);
  return (
    <div className="rs-emu">
      <div className="rs-emu-head">
        <strong>{emu.name}</strong>
        <span>{emu.systems.map(s => systemById(s)?.name).join(' · ')}</span>
      </div>
      <code title="Prévia do comando">{emu.exe} {joinArgs(emu.args)}</code>
      <p className="rs-note">Pasta de trabalho: {emu.workdir ?? 'a do emulador'}</p>
      <SaveHomeNote home={home} id={emu.id} />
      {cheevosMenu && <p className="rs-note">RetroAchievements: ligue no próprio emulador em {cheevosMenu}.</p>}
      {pad && <p className="rs-note rs-pads-note">Controle: <b>{pad.title}</b></p>}
      <div className="rs-actions">
        <button {...nav('rs-pads-' + emu.id)} disabled={busy} onClick={() => edit('pads')}>Controle</button>
        <button {...nav('rs-folders-' + emu.id)} disabled={busy} onClick={() => edit('folders')}>Pastas de saves</button>
        <ConfigureEmulator id={emu.id} nk={'rs-configure-' + emu.id} name={emu.name} toast={toast} />
        <SaveHomeButtons home={home} id={emu.id} busy={ro} toast={toast} open={saves} changed={changed} />
        {emu.preset === 'retroarch' && <button {...nav('rs-cheevos-' + emu.id)} disabled={busy} onClick={() => edit('cheevos')}>Ligar conquistas no RetroArch</button>}
        <button {...nav('rs-args-' + emu.id)} disabled={ro} onClick={() => edit('args')}>Argumentos</button>
        <button {...nav('rs-systems-' + emu.id)} disabled={ro} onClick={() => edit('systems')}>Consoles</button>
        <button {...nav('rs-workdir-' + emu.id)} disabled={ro}
          onClick={() => call(() => window.api.retroEmulatorWorkdir(emu.id, !!emu.workdir), 'Pasta de trabalho salva.')}>
          {emu.workdir ? 'Usar a pasta do emulador' : 'Escolher pasta de trabalho'}</button>
        <button {...nav('rs-test-' + emu.id)} disabled={busy} onClick={async () => {
          const r = await call(() => window.api.retroTestEmulator(emu.id));
          if (r) toast(r.message, r.ok ? 'ok' : 'warn');
        }}>Testar</button>
        <button {...nav('rs-remove-' + emu.id)} disabled={ro} onClick={() => edit('remove')}>Remover</button>
      </div>
    </div>
  );
}

/**
 * Conquistas no RetroArch (v1.2): mostra antes o que muda no retroarch.cfg e só grava ao confirmar,
 * com o RetroArch fechado. A senha nunca passa pelo launcher.
 */
function CheevosModal({ emu, call, close }: { emu: Emulator; call: Call; close: () => void }) {
  const [hardcore, setHardcore] = useState(false);
  const [review, setReview] = useState<CheevosReview | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async (mode: boolean) => {
    setError('');
    try { setReview(await window.api.retroCheevosReview(emu.id, mode)); }
    catch (err) { setReview(null); setError(ipcMessage(err, 'Não foi possível ler o retroarch.cfg.')); }
  }, [emu.id]);
  useEffect(() => { void load(hardcore); }, [load, hardcore]);
  const apply = async () => {
    if (!review?.token) return;
    if (await call(() => window.api.retroCheevosApply(review.token!), 'Conquistas ligadas no RetroArch.')) close();
    else void load(hardcore);
  };
  const others = EMULATOR_PRESETS.filter(p => CHEEVOS_MENUS[p.id]);
  return <Modal initial="rs-cheevos-hardcore" close={close}>
    <h2 id="folder-title">Conquistas no RetroArch</h2>
    <button {...nav('rs-cheevos-hardcore')} className="rs-cycle" onClick={() => setHardcore(h => !h)}>
      Modo hardcore <span>‹ {hardcore ? 'Ligado: sem save states nem trapaças' : 'Desligado'} ›</span></button>
    {error && <p className="rs-cheevos-warn">{error}</p>}
    {review && <>
      <p className="rs-note">{review.file}</p>
      {review.changes.length ? <ul className="rs-cheevos-changes">
        {review.changes.map(c => <li key={c.key}><code>{c.key}</code>
          <span>{c.before === null ? 'ausente' : '"' + c.before + '"'} → <b>"{c.after}"</b></span></li>)}
      </ul> : <p className="rs-note">Já está tudo ligado. Nada para mudar.</p>}
      {!review.hasUsername && <p className="rs-cheevos-warn">Salve o usuário do RetroAchievements em Fontes para o RetroArch usar a mesma conta.</p>}
      {review.running && <p className="rs-cheevos-warn">O RetroArch está aberto. Feche-o para gravar.</p>}
      <p className="rs-note">Antes de gravar, o launcher guarda uma cópia em retroarch.cfg.launcher-bak. As outras linhas não mudam.</p>
      <p className="rs-note">A senha nunca passa pelo launcher: na primeira vez, abra o RetroArch em Configurações → Conquistas e digite a senha. Ele guarda um token próprio e não pede de novo.</p>
    </>}
    <details className="rs-cheevos-others"><summary {...nav('rs-cheevos-others')}>Outros emuladores com RetroAchievements</summary>
      <ul>{others.map(p => <li key={p.id}><b>{p.name}</b>: {CHEEVOS_MENUS[p.id]}</li>)}</ul></details>
    <footer>
      <button {...nav('rs-cheevos-cancel')} onClick={close}>Cancelar</button>
      <button {...nav('rs-cheevos-ok')} className="folder-primary" disabled={!review?.token || review.running} onClick={apply}>Gravar no retroarch.cfg</button>
    </footer>
  </Modal>;
}

/** Escolha do emulador a cadastrar: presets que atendem o console, Personalizado ou Detectar numa pasta. */
function AddEmulator({ system, close, pick, detect, store }: {
  store?: () => void; system: string; close: () => void; pick: (preset: string | null) => void; detect: () => void;
}) {
  const presets = EMULATOR_PRESETS.filter(p => p.systems.includes(system));
  return <Modal initial={presets.length ? 'rs-preset-0' : 'rs-preset-custom'} close={close}>
    <h2 id="folder-title">Adicionar emulador — {systemById(system)?.name}</h2>
    <p>Já tem o emulador? Escolha qual é e depois o arquivo .exe dele. Se não tem, o launcher baixa do site oficial.</p>
    <div className="membership">
      {presets.map((p, i) => <button key={p.id} {...nav('rs-preset-' + i)} onClick={() => pick(p.id)}>
        {p.name}<small>{p.exes[0]}</small></button>)}
      {store && <button {...nav('rs-preset-store')} onClick={store}>Baixar do site oficial</button>}
      <button {...nav('rs-preset-custom')} onClick={() => pick(null)}>Outro (personalizado)</button>
      <button {...nav('rs-preset-detect')} onClick={detect}>Procurar emuladores numa pasta</button>
    </div>
    <footer><button {...nav('rs-add-cancel')} onClick={close}>Cancelar</button></footer>
  </Modal>;
}

/** Argumentos: texto (teclado físico) ou TextPad (controle). {rom} = jogo; {core} = core do RetroArch. */
function ArgsEditor({ emu, call, close }: { emu: Emulator; call: Call; close: () => void }) {
  const [text, setText] = useState(joinArgs(emu.args));
  const [pad, setPad] = useState(false);
  const preset = EMULATOR_PRESETS.find(p => p.id === emu.preset);
  const save = async (value: string) => { if (await call(() => window.api.retroUpdateEmulator(emu.id, { args: value }), 'Argumentos salvos.')) close(); };
  if (pad) return <Modal initial="key-0" close={() => setPad(false)}>
    <h2 id="folder-title">Argumentos</h2>
    <TextPad pad="args" value={text} change={v => { if (v.length <= 4000) setText(v); }} cancel={() => setPad(false)} />
  </Modal>;
  return <Modal initial="rs-args-input" close={close}>
    <h2 id="folder-title">Argumentos — {emu.name}</h2>
    <p>{'{rom}'} marca onde entra o jogo{emu.preset === 'retroarch' ? ' e {core} o core do console' : ''}. Use aspas para juntar palavras.</p>
    <div className="folder-form-line">
      <input {...nav('rs-args-input')} value={text} spellCheck={false} aria-label="Argumentos" onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); void save(text); } }} />
    </div>
    <p className="rs-note">Exemplo: {emu.exe} {text.replace('{rom}', '"E:\\Jogos\\Exemplo.iso"')}</p>
    <footer>
      {preset && <button {...nav('rs-args-reset')} onClick={() => setText(joinArgs(preset.args))}>Restaurar padrão</button>}
      <button {...nav('rs-args-pad')} onClick={() => setPad(true)}>Digitar</button>
      <button {...nav('rs-args-save')} className="folder-primary" onClick={() => save(text)}>Salvar</button>
    </footer>
  </Modal>;
}

/** Quais consoles este emulador atende (pelo menos um). */
function SystemsPicker({ emu, call, close }: { emu: Emulator; call: Call; close: () => void }) {
  const [chosen, setChosen] = useState(emu.systems);
  return <Modal initial={'rs-pick-' + SYSTEMS[0].id} close={close}>
    <h2 id="folder-title">Consoles do {emu.name}</h2>
    <div className="rs-picks">
      {SYSTEMS.filter(s => s.id !== 'ports').map(s => <button key={s.id} {...nav('rs-pick-' + s.id)} role="switch"
        aria-checked={chosen.includes(s.id)}
        onClick={() => setChosen(c => c.includes(s.id) ? c.filter(x => x !== s.id) : [...c, s.id])}>{s.name}</button>)}
    </div>
    <footer>
      <button {...nav('rs-pick-cancel')} onClick={close}>Cancelar</button>
      <button {...nav('rs-pick-save')} className="folder-primary" disabled={!chosen.length}
        onClick={async () => { if (await call(() => window.api.retroUpdateEmulator(emu.id, { systems: chosen }), 'Consoles salvos.')) close(); }}>Salvar</button>
    </footer>
  </Modal>;
}

/** Resultado do "Detectar": marcar quais cadastrar. */
function DetectList({ list, call, close, added, known }: { list: DetectCandidate[]; call: Call; close: () => void; added: (before: string[]) => void; known: string[] }) {
  const [chosen, setChosen] = useState(list.map(c => c.token));
  return <Modal initial="rs-found-0" close={close}>
    <h2 id="folder-title">Emuladores encontrados</h2>
    <div className="membership">
      {list.map((c, i) => <button key={c.token} {...nav('rs-found-' + i)} role="switch" aria-checked={chosen.includes(c.token)}
        onClick={() => setChosen(x => x.includes(c.token) ? x.filter(t => t !== c.token) : [...x, c.token])}>
        {c.name}<small>{c.file}</small></button>)}
    </div>
    <footer>
      <button {...nav('rs-found-cancel')} onClick={close}>Cancelar</button>
      <button {...nav('rs-found-save')} className="folder-primary" disabled={!chosen.length}
        onClick={async () => { if (await call(() => window.api.retroAddDetected(chosen), `${chosen.length} emulador(es) cadastrado(s).`)) added(known); }}>Cadastrar</button>
    </footer>
  </Modal>;
}

/** Chave geral (vale para todos os consoles), no mesmo estilo dos interruptores do Retrô. */
function ConsoleSoundSwitch({ toast }: { toast: (text: string, tone?: 'info' | 'ok' | 'warn') => void }) {
  const on = useSettings().consoleSound;
  return <button {...nav('set-consoleSound')} disabled={catalogReadOnly} role="switch" aria-checked={on} className="rs-switch"
    onClick={() => void updateSettings({ consoleSound: !on }).catch(() => toast('Não foi possível salvar a preferência.', 'warn'))}>
    Som ao trocar de console <i />
  </button>;
}
