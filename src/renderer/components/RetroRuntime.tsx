import { useEffect, useState } from 'react';
import { BIOS, type BiosResult } from '../../shared/bios';
import { RETRO_FOLDERS, type FolderHints, type RetroFolder, type SystemConfig } from '../../shared/retro';
import { focusByKey } from '../lib/nav';
import { ipcMessage, setRetroState } from '../lib/retro';
import { catalogReadOnly } from '../lib/store';
import { Modal, nav } from './Modal';

const FOLDER_HELP: Record<RetroFolder, string> = {
  saves: 'Onde o emulador já guarda os saves hoje. O launcher usa para mostrar e copiar; nada é movido.',
  states: 'Onde o emulador já guarda os salvamentos rápidos.',
  bios: 'Onde estão os arquivos de BIOS deste console, para o launcher conferir.',
  textures: 'Atalho para abrir a pasta de texturas do emulador.',
  artDir: 'Capas e imagens suas para os jogos deste console.',
};
const flat = (p: string) => p.replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase() + '/';
/** Mesma pasta, ou uma dentro da outra: a pessoa pode ter escolhido só uma parte. */
const related = (a: string, b: string) => flat(a).startsWith(flat(b)) || flat(b).startsWith(flat(a));

// O renderer identifica o slot da pasta. Escolha, abertura e remoção são resolvidas no main.
export function RetroFolders({ system, config }: { system: string; config: SystemConfig }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [hints, setHints] = useState<FolderHints | null>(null);
  useEffect(() => {
    let live = true;
    setHints(null);
    window.api.retroFolderHints(system).then(h => { if (live) setHints(h); }, () => {});
    return () => { live = false; };
  }, [system, config.emulator, config.alt]);
  async function act(kind: RetroFolder, action: 'open' | 'choose' | 'clear' | 'use') {
    setBusy(true); setMessage('');
    try { setRetroState(await window.api.retroFolder(system, kind, action)); }
    catch (err) { setMessage(ipcMessage(err, 'Não foi possível usar a pasta.')); }
    finally {
      setBusy(false);
      requestAnimationFrame(() => focusByKey('rs-folder-' + kind + '-choose', false));
    }
  }
  return <section>
    <h3>Pastas</h3>
    {(Object.entries(RETRO_FOLDERS) as [RetroFolder, string][]).map(([kind, name]) => {
      const now = config[kind], found = kind === 'saves' || kind === 'states' ? hints?.[kind] : null;
      const offer = found && !(now && related(now, found)) ? found : null;
      return <div key={kind} className="retro-runtime-row">
      <div><strong>{name}</strong><p className="rs-note">{FOLDER_HELP[kind]}</p><p>{now ?? 'Nenhuma pasta escolhida'}</p>
        {offer && <p className="rs-folder-hint">{now ? `O ${hints!.emulator} usa outra pasta hoje: ` : `Encontrei no ${hints!.emulator}: `}{offer}</p>}
        {kind === 'saves' && !now && hints && !offer && <p className="rs-note">Não achei a pasta do {hints.emulator} sozinho. Salve uma vez em um jogo ou escolha a pasta à mão. Alguns emuladores guardam os saves junto dos jogos.</p>}</div>
      <div className="rs-actions">
        {offer && <button {...nav('rs-folder-' + kind + '-use')} className="folder-primary" disabled={busy || catalogReadOnly} onClick={() => act(kind, 'use')}>Usar esta pasta</button>}
        <button {...nav('rs-folder-' + kind + '-choose')} disabled={busy || catalogReadOnly} onClick={() => act(kind, 'choose')}>{offer ? 'Escolher outra' : now ? 'Trocar pasta' : 'Escolher pasta'}</button>
        <button {...nav('rs-folder-' + kind + '-open')} disabled={busy || !config[kind]} onClick={() => act(kind, 'open')}>Abrir pasta</button>
        <button {...nav('rs-folder-' + kind + '-clear')} disabled={busy || catalogReadOnly || !config[kind]} onClick={() => act(kind, 'clear')}>Esquecer pasta</button>
      </div>
    </div>; })}
    {message && <p role="alert">{message}</p>}
  </section>;
}

export function RetroBios({ system }: { system: string }) {
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<BiosResult[]>();
  const [error, setError] = useState('');
  if (!BIOS[system]) return null;
  const close = () => { setOpen(false); requestAnimationFrame(() => focusByKey('rs-bios', false)); };
  async function check() {
    setOpen(true); setResults(undefined); setError('');
    try { setResults(await window.api.retroBios(system)); }
    catch (err) { setError(ipcMessage(err, 'Não foi possível conferir a BIOS.')); }
  }
  return <section>
    <h3>BIOS</h3>
    <button {...nav('rs-bios')} onClick={check}>Verificar BIOS</button>
    {open && <Modal initial="rb-close" close={close}>
      <h2 id="folder-title">Verificação de BIOS</h2>
      <p>A necessidade da BIOS depende do núcleo e, em alguns consoles, da região do jogo.</p>
      {!results && !error && <p role="status">Conferindo arquivos locais…</p>}
      {results?.map(r => <div key={r.file} className="retro-runtime-row">
        <strong>{r.file}</strong>
        <p>{r.label === r.file ? '' : r.label + ' · '}{r.required ? 'Obrigatória para o núcleo ou região de referência' : 'Opcional'}</p>
        <p>{({ ok: 'OK', missing: 'Falta', different: 'Arquivo diferente (md5)' })[r.state]}</p>
      </div>)}
      {error && <p role="alert">{error}</p>}
      <footer><button {...nav('rb-close')} onClick={close}>Voltar</button></footer>
    </Modal>}
  </section>;
}

// A seleção usa tokens de uma lista paginada, sem aceitar um caminho digitado na interface.
export function RetroShader({ system, game = null, selected }: { system: string; game?: string | null; selected?: string | null }) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<{ token: string; label: string }[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState(0);
  const key = game ? 'rg-shader' : 'rs-shader';
  useEffect(() => {
    if (!open) return;
    let alive = true;
    window.api.retroShaderOptions(system, game).then(value => { if (alive) setOptions(value); })
      .catch(err => { if (alive) setError(ipcMessage(err, 'Não foi possível listar os presets.')); });
    return () => { alive = false; };
  }, [system, game, open]);
  function close() { setOpen(false); requestAnimationFrame(() => focusByKey(key, false)); }
  async function select(token: string | null) {
    setBusy(true); setError('');
    try { setRetroState(await window.api.retroShader(system, game, token)); close(); }
    catch (err) { setError(ipcMessage(err, 'Não foi possível salvar o shader.')); }
    finally { setBusy(false); }
  }
  return <section>
    <h3>Shader do RetroArch</h3>
    <button {...nav(key)} disabled={catalogReadOnly} onClick={() => { setPage(0); setOptions(undefined); setError(''); setOpen(true); }}>
      {selected?.split(/[/\\]/).at(-1) ?? (game ? 'Herdar do console' : 'Sem preset do launcher')} · Escolher shader
    </button>
    {open && <Modal initial="shader-close" close={busy ? () => {} : close}>
      <h2 id="folder-title">Presets de shader</h2>
      {options === undefined && !error && <p role="status">Lendo a pasta shaders…</p>}
      {options?.length === 0 && <p>Nenhum preset .slangp ou .glslp disponível.</p>}
      {error && <p role="alert">{error}</p>}
      <div className="rg-options shader-options">
        {options?.slice(page * 8, page * 8 + 8).map(item => <button key={item.token} {...nav('shader-' + item.token)} disabled={busy}
          onClick={() => select(item.token)}>{item.label}</button>)}
      </div>
      {(options?.length ?? 0) > 8 && <div className="rs-actions">
        <button {...nav('shader-prev')} disabled={busy || page === 0} onClick={() => setPage(page - 1)}>Anterior</button>
        <span>{page + 1} de {Math.ceil(options!.length / 8)}</span>
        <button {...nav('shader-next')} disabled={busy || (page + 1) * 8 >= options!.length} onClick={() => setPage(page + 1)}>Próxima</button>
      </div>}
      <footer>
        <button {...nav('shader-clear')} disabled={busy} onClick={() => select(null)}>{game ? 'Herdar do console' : 'Limpar preset'}</button>
        <button {...nav('shader-close')} disabled={busy} onClick={close}>Voltar</button>
      </footer>
    </Modal>}
  </section>;
}
