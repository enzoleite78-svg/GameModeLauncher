import { useLayoutEffect, useState, type ReactNode } from 'react';
import { ModButtons } from '../components/BackupControls';
import { joinArgs, META_FIELDS, shelfOf, systemById, type MetaField, type RetroGame } from '../../shared/retro';
import type { RetroState } from '../../shared/types';
import { Modal, nav, TextPad } from '../components/Modal';
import { Gallery } from '../components/Gallery';
import { RetroManualPanel } from '../components/RetroManualPanel';
import { RetroAchievementsPanel } from '../components/RetroAchievements';
import { CloudChip, CloudPanel } from '../components/CloudSaves';
import { RetroSavesPanel } from '../components/RetroSaves';
import { RetroShader } from '../components/RetroRuntime';
import { ExtraButtonsPanel, PlayOptionsPanel } from '../components/Gameplay';
import { GameControlPanel } from '../components/GameControls';
import { RetroScraperGame } from '../components/RetroScraper';
import { RetroVersionsPanel } from '../components/RetroVersions';
import { RetroMedia } from '../components/RetroMedia';
import { Hints } from '../components/ui';
import { onAction } from '../lib/input';
import { focusByKey } from '../lib/nav';
import { ipcMessage, setRetroState } from '../lib/retro';
import { catalogReadOnly } from '../lib/store';

const tabs = ['Mídias', 'Detalhes', 'Conquistas', 'Saves', 'Opções'] as const;
type Tab = typeof tabs[number];
const fields = Object.keys(META_FIELDS) as MetaField[];

// Camada própria de navegação. A estante segue montada com a caixa que abriu a página.
export function RetroGamePage({ game, state, summary, close, toast }: {
  toast: (text: string, tone?: 'info' | 'ok' | 'warn') => void;
  game: RetroGame; state: RetroState; summary: ReactNode; close: () => void;
}) {
  const [media, setMedia] = useState<'art' | 'manual' | 'captures'>('art');
  const [tab, setTab] = useState<Tab>('Detalhes');
  const [editing, setEditing] = useState<MetaField | 'args'>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const meta = state.data.meta?.[game.id];
  const profile = state.data.profiles?.[game.id];
  const serving = state.data.emulators.filter(e => e.systems.includes(game.system));
  const selected = serving.find(e => e.id === game.emulator);
  const config = state.data.systems[game.system];
  const fallback = [config?.emulator, config?.alt].map(id => serving.find(e => e.id === id)).find(Boolean);
  const emulator = selected ?? fallback;
  const options = [null, ...serving];
  const title = meta?.title ?? game.title;

  useLayoutEffect(() => { focusByKey('rg-tab-' + tabs.indexOf(tab), false); }, [tab]);
  useLayoutEffect(() => {
    if (editing) return;
    return onAction(action => {
      if (document.querySelector('dialog[open]')) return false;
      if (action === 'back') { close(); return true; }
      if (action === 'lb' || action === 'rb') {
        const step = action === 'lb' ? -1 : 1;
        setTab(current => tabs[(tabs.indexOf(current) + step + tabs.length) % tabs.length]);
        setError('');
        return true;
      }
      return action === 'select' || action === 'start';
    });
  }, [close, editing]);

  async function save(write: () => Promise<RetroState>, after?: () => void) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      setRetroState(await write());
      after?.();
    } catch (err) {
      setError(ipcMessage(err, 'Não foi possível salvar.'));
    } finally {
      setBusy(false);
    }
  }

  const edit = (field: MetaField | 'args') => { setError(''); setEditing(field); };
  const endEdit = () => {
    const field = editing;
    setEditing(undefined);
    setError('');
    requestAnimationFrame(() => focusByKey('rg-edit-' + field, false));
  };

  return <section className="retro-game-page scroll" aria-label="Página do jogo retrô" data-nav-layer>
    <div className="rg-body">
      <header className="rg-heading">
        <div><p>{systemById(shelfOf(game))?.name}</p><h1>{title}</h1><CloudChip id={'retro:' + game.id} /></div>
        <button className="btn-ghost" {...nav('rg-back')} onClick={close}>Voltar à estante</button>
      </header>
      <ModButtons scope="retro"/>
      <nav className="rg-tabs" aria-label="Seções do jogo">
        {tabs.map((name, i) => <button key={name} {...nav('rg-tab-' + i)} aria-current={tab === name ? 'page' : undefined}
          onClick={() => { setTab(name); setError(''); }}>{name}</button>)}
      </nav>
      {tab === 'Detalhes' && <div className="rg-details">
        <section className="glass panel">{summary}</section>
        {game.kind === 'rom' && <RetroVersionsPanel game={game} state={state} />}
        <section className="glass panel">
          <h2>Metadados</h2>
          <div className="rg-fields">{fields.map(field => <button {...nav('rg-edit-' + field)} key={field}
            disabled={catalogReadOnly} onClick={() => edit(field)}>
            <span>{META_FIELDS[field]}</span>
            <strong>{field === 'title' ? title : meta?.[field] ?? '—'}</strong>
          </button>)}</div>
        </section>
        <RetroScraperGame game={game} />
      </div>}
      {tab === 'Opções' && <section className="glass panel">
        <h2>Execução</h2>
        {game.kind !== 'rom' ? <p>Este jogo roda diretamente no Windows.</p> : <div className="rg-options">
          <button {...nav('rg-emulator')} disabled={busy || catalogReadOnly || !serving.length}
            onClick={() => {
              const index = options.indexOf(selected ?? null);
              void save(() => window.api.retroGameEmulator(game.id, options[(index + 1) % options.length]?.id ?? null));
            }}>
            <span>Emulador</span><strong>{selected?.name ?? 'Padrão do console'} ↻</strong>
          </button>
          {!selected && <p>{fallback ? 'Abre com ' + fallback.name : 'Nenhum emulador configurado para este console.'}</p>}
          <button {...nav('rg-edit-args')} disabled={busy || catalogReadOnly} onClick={() => edit('args')}>
            <span>Argumentos</span><strong>{profile?.args ? 'Personalizados' : 'Padrão do emulador'}</strong>
          </button>
          <code>{joinArgs(profile?.args ?? emulator?.args ?? ['{rom}'])}</code>
          {profile?.args && <button {...nav('rg-reset-args')} disabled={busy || catalogReadOnly}
            onClick={() => save(() => window.api.retroGameArgs(game.id, null), () => focusByKey('rg-edit-args', false))}>
            Usar argumentos do emulador
          </button>}
        </div>}
        {game.kind === 'rom' && emulator?.preset === 'retroarch' && <RetroShader system={game.system} game={game.id} selected={profile?.shader} />}
        {game.kind !== 'rom' && <button {...nav('rg-port-place')} disabled={busy || catalogReadOnly} onClick={() => void save(() => window.api.retroPortPlace(game.id, !game.atOrigin))}>
          <span>Aparece em</span><strong>{systemById(shelfOf(game))?.name} ↻</strong></button>}
        <PlayOptionsPanel key={'play-' + game.id + (emulator?.id ?? '')} id={'retro:' + game.id} />
        <GameControlPanel key={game.id} id={game.id} />
        {!window.api.safeMode && <ExtraButtonsPanel game={'retro:' + game.id} />}
        {error && !editing && <p role="alert">{error}</p>}
      </section>}
      {tab === 'Mídias' && <>
        <div className="retro-media-tabs" aria-label="Tipos de mídia">
          {([['art', 'Artes'], ['manual', 'Manual'], ['captures', 'Capturas']] as const).map(([key, label]) =>
            <button key={key} {...nav('rg-media-' + key)} aria-pressed={media === key} onClick={() => { setMedia(key); setError(''); }}>{label}</button>)}
        </div>
        {media === 'art' && <RetroMedia game={game} data={state.data} />}
        {media === 'manual' && <RetroManualPanel id={game.id} />}
        {media === 'captures' && <Gallery appId={game.id} onToast={setError} />}
        {error && !editing && <p role="status">{error}</p>}
      </>}
      {tab === 'Saves' && <><CloudPanel id={'retro:' + game.id} toast={toast} /><RetroSavesPanel id={game.id} /></>}
      {tab === 'Conquistas' && <RetroAchievementsPanel game={game} retroarch={emulator?.preset === 'retroarch'} />}
      {editing && <FieldEditor key={editing} field={editing}
        initial={editing === 'args' ? joinArgs(profile?.args ?? emulator?.args ?? ['{rom}'])
          : String(editing === 'title' ? title : meta?.[editing] ?? '')}
        busy={busy} error={error} close={endEdit}
        save={text => save(() => editing === 'args' ? window.api.retroGameArgs(game.id, text)
          : window.api.retroGameMeta(game.id, editing, text), endEdit)} />}
    </div>
    <Hints items={[['accept', 'Selecionar'], ['lb', 'Aba anterior'], ['rb', 'Próxima aba'], ['back', 'Voltar']]} />
  </section>;
}

function FieldEditor({ field, initial, busy, error, close, save }: {
  field: MetaField | 'args'; initial: string; busy: boolean; error: string;
  close: () => void; save: (text: string) => void;
}) {
  const [value, setValue] = useState(initial);
  const [pad, setPad] = useState(false);
  const label = field === 'args' ? 'Argumentos do jogo' : META_FIELDS[field];
  const max = field === 'args' || field === 'desc' ? 4000 : 200;
  // O teclado virtual edita o mesmo rascunho do campo físico. Só Salvar grava no catálogo.
  const cancel = () => { if (!busy) { if (pad) setPad(false); else close(); } };
  return <Modal initial={pad ? 'key-0' : 'rg-input'} close={cancel}>
    <h2 id="folder-title">{label}</h2>
    {pad ? <TextPad pad={field === 'args' ? 'args' : field === 'desc' ? 'note' : 'name'}
      value={value} change={text => setValue(text.slice(0, max))} cancel={cancel} /> : <>
      {field === 'args' && <p>Use {'{rom}'} uma vez para o jogo. {'{core}'} é exclusivo do RetroArch.</p>}
      {field === 'desc' ? <textarea className="rg-input" rows={5} {...nav('rg-input')}
        aria-label={label} maxLength={max} value={value} onChange={e => setValue(e.target.value)} /> :
        <input className="rg-input" {...nav('rg-input')} data-nav-down="rg-keyboard"
          aria-label={label} maxLength={max} value={value} onChange={e => setValue(e.target.value)} />}
      {error && <p role="alert">{error}</p>}
      <footer>
        <button {...nav('rg-cancel')} onClick={cancel}>Cancelar</button>
        <button {...nav('rg-keyboard')} disabled={busy} onClick={() => setPad(true)}>Digitar</button>
        <button {...nav('rg-save')} className="folder-primary" aria-busy={busy} onClick={() => save(value)}>Salvar</button>
      </footer>
    </>}
  </Modal>;
}
