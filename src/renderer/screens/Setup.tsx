import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cacheLimit, sectionNames, type HomeSection } from '../../shared/preferences';
import type { Avatar, LibraryPayload } from '../../shared/types';
import { AvatarImage } from '../components/Header';
import { hoverFocus, type ToastMsg } from '../components/ui';
import { enterScreen, focusByKey } from '../lib/nav';
import { catalogReadOnly } from '../lib/store';
import { sfx } from '../lib/sound';

const steps = ['avatar', 'accounts', 'play'] as const;
const titles = { avatar: 'Avatar', accounts: 'Contas', play: 'Jogar', settings: 'Configurações' };
export type Panel = keyof typeof titles;

interface Props {
  motion: boolean;
  changeMotion: (enabled: boolean) => void;
  sections: HomeSection[];
  changeSections: (sections: HomeSection[]) => void;
  panel: Panel;
  go: (panel: Panel | null) => void;
  avatar: Avatar;
  choose: (avatar: Avatar) => void;
  library: LibraryPayload;
  update: (lib: LibraryPayload) => void;
  toast: (text: string, tone?: ToastMsg['tone']) => void;
}

function ApiKey({ toast, next, grid = false }: Pick<Props, 'toast'> & { next?: () => void; grid?: boolean }) {
  const provider = grid ? 'SteamGridDB' : 'Steam Web API';
  const prefix = grid ? 'grid' : 'steam';
  const input = useRef<HTMLInputElement>(null);
  const edited = useRef(false);
  const [suffix, setSuffix] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void (grid ? window.api.gridKeySuffix() : window.api.steamKeySuffix()).then((value) => {
      if (active && !edited.current) setSuffix(value);
    }).catch(() => { if (active && !edited.current) setError('Não foi possível consultar a chave protegida.'); });
    return () => { active = false; };
  }, [grid]);

  async function save() {
    if (busy || !input.current) return;
    const key = input.current.value.trim();
    if (!(grid ? /^[a-z0-9_-]{16,128}$/i : /^[a-f0-9]{32}$/i).test(key)) {
      setError(grid ? 'Confira o formato da chave da SteamGridDB.' : 'Digite os 32 caracteres da chave hexadecimal.');
      input.current.focus();
      return;
    }
    edited.current = true;
    input.current.value = '';
    setBusy(true);
    setError('');
    try {
      setSuffix(await (grid ? window.api.saveGridKey(key) : window.api.saveSteamKey(key)));
      toast(`Chave da ${provider} salva.`, 'ok');
      if (input.current) next?.();
    } catch {
      setError('Não foi possível proteger ou salvar a chave. Tente novamente.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="key-box glass">
      <div className="setup-line">
        <strong>Chave da {provider}</strong>
        <span>{suffix ? `•••• ${suffix}` : 'Opcional'}</span>
      </div>
      <p>{grid ? 'Escolha capas, fundos e logos na página do jogo.' : 'A biblioteca local funciona sem chave.'} A chave fica protegida neste computador.</p>
      <div className="setup-line">
        <input disabled={catalogReadOnly} type="password" ref={input} data-nav data-nav-key={prefix + '-input'} data-nav-down={prefix + '-save'}
          autoComplete="off" spellCheck={false} aria-label={'Chave da ' + provider}
          placeholder={suffix ? 'Inserir outra chave' : 'Digite ou cole a chave'} readOnly={busy}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              void save();
            }
          }} />
        <button disabled={catalogReadOnly} data-nav data-nav-key={prefix + '-save'} data-nav-left={prefix + '-input'} data-nav-up={prefix + '-input'} data-nav-right={!grid && !next ? 'grid-input' : undefined} data-nav-down={next ? 'continue' : 'setup-back'}
          onMouseEnter={hoverFocus} onClick={save}>{busy ? 'Salvando…' : next ? 'Salvar e continuar' : 'Salvar'}</button>
      </div>
      {error && <div role="alert">{error}</div>}
    </div>
  );
}

function Preferences({ library, update, toast }: Pick<Props, 'library' | 'update' | 'toast'>) {
  const [autoplay, setAutoplay] = useState(() => localStorage.getItem('trailer-autoplay') !== 'off');
  const [sound, setSound] = useState(sfx.enabled);
  const [full, setFull] = useState(false);
  const [scanning, setScanning] = useState(false);
  useEffect(() => {
    void window.api.isFullscreen().then(setFull)
      .catch(() => toast('Não foi possível consultar a tela cheia.', 'warn'));
  }, [toast]);

  async function scan() {
    if (scanning) return;
    setScanning(true);
    try {
      const result = await window.api.refreshLibrary();
      update(result);
      if (result.error || !result.steamFound) toast(result.error ?? 'Steam indisponível. Catálogo mantido.', 'warn');
      else toast('Biblioteca atualizada.', 'ok');
    } catch {
      toast('Não foi possível atualizar a biblioteca.', 'warn');
    } finally {
      setScanning(false);
    }
  }

  return (
    <div className="preferences">
      <button data-nav data-nav-key="sounds" className="setup-line" role="switch" aria-checked={sound}
        onMouseEnter={hoverFocus} onClick={() => { sfx.setEnabled(!sound); setSound(!sound); }}>
        Sons da interface <i />
      </button>
      <button data-nav disabled={catalogReadOnly} data-nav-key="fullscreen" className="setup-line" role="switch" aria-checked={full}
        onMouseEnter={hoverFocus} onClick={() => void window.api.toggleFullscreen(true).then(setFull)
          .catch(() => toast('Não foi possível alternar a tela cheia.', 'warn'))}>
        Tela cheia <i />
      </button>
      <button data-nav data-nav-key="autoplay" className="setup-line" role="switch" aria-checked={autoplay}
        onMouseEnter={hoverFocus} onClick={() => {
          localStorage.setItem('trailer-autoplay', autoplay ? 'off' : 'on');
          setAutoplay(!autoplay);
        }}>
        Reproduzir trailers automaticamente <i />
      </button>
      <button data-nav data-nav-key="rescan" data-nav-down="cache-clear" className="setup-line"
        onMouseEnter={hoverFocus} onClick={scan}>
        {scanning ? 'Procurando jogos…' : 'Reescanear biblioteca'}
        <span>{library.games.length} {library.games.length === 1 ? 'jogo' : 'jogos'} ↻</span>
      </button>
    </div>
  );
}

function HomePreferences({ motion, changeMotion, sections, changeSections, toast }:
  Pick<Props, 'motion' | 'changeMotion' | 'sections' | 'changeSections' | 'toast'>) {
  const pending = useRef(false);
  async function edit(index: number, direction: -1 | 0 | 1) {
    const next = [...sections];
    const other = index + direction;
    if (pending.current || !next[other]) return;
    if (direction) [next[index], next[other]] = [next[other], next[index]];
    else next[index] = { ...next[index], enabled: !next[index].enabled };
    pending.current = true;
    try {
      await window.api.saveSections(next);
      changeSections(next);
      if (direction) {
        const key = `order-${sections[index].id}-${direction}`;
        requestAnimationFrame(() => focusByKey(key, false));
      }
    } catch {
      toast('Não foi possível salvar as seções do Início.', 'warn');
    } finally {
      pending.current = false;
    }
  }

  return (
    <div className="preferences section-settings">
      <h2>Seções do Início</h2>
      {sections.map(({ id, enabled }, i) => (
        <div key={id} className="section-setting">
          <button data-nav disabled={catalogReadOnly} data-nav-key={`section-${id}`} role="switch" aria-checked={enabled}
            className="setup-line" onClick={() => edit(i, 0)} onMouseEnter={hoverFocus}>
            {sectionNames[id]} <i />
          </button>
          {([-1, 1] as const).map((dir) => (
            <button key={dir} data-nav disabled={catalogReadOnly} data-nav-key={`order-${id}-${dir}`} aria-disabled={!sections[i + dir]}
              aria-label={`${dir < 0 ? 'Subir' : 'Descer'} ${sectionNames[id]}`}
              onClick={() => edit(i, dir)} onMouseEnter={hoverFocus}>{dir < 0 ? '↑' : '↓'}</button>
          ))}
        </div>
      ))}
      <button data-nav disabled={catalogReadOnly} data-nav-key="home-motion" className="setup-line" role="switch" aria-checked={motion}
        onMouseEnter={hoverFocus} onClick={() => {
          void window.api.saveHomeMotion(!motion).then(changeMotion)
            .catch(() => toast('Não foi possível salvar o movimento do Início.', 'warn'));
        }}>
        Animar fundo do Início após 2 s <i />
      </button>
    </div>
  );
}

function CaptureFolder({ toast }: Pick<Props, 'toast'>) {
  const [base, setBase] = useState<string>();
  const [custom, setCustom] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = () => window.api.capturesBase().then(setBase).catch(() => setBase(''));
  useEffect(() => {
    void load();
    void window.api.getCatalog().then(s => setCustom(!!s.capturesDir)).catch(() => {});
  }, []);
  async function run(reset: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      const dir = reset ? await window.api.resetCapturesDir() : await window.api.chooseCapturesDir();
      setCustom(!!dir);
      await load();
      if (reset) toast('Capturas voltaram para a pasta Imagens.', 'ok');
    } catch {
      toast('Não foi possível trocar a pasta das capturas.', 'warn');
    } finally { setBusy(false); }
  }
  return (
    <div className="capture-folder">
      <button className="setup-line" data-nav disabled={catalogReadOnly} data-nav-key="captures-dir" onMouseEnter={hoverFocus} onClick={() => run(false)}>
        Pasta das capturas (F11) <span title={base}>{base ? base : '—'}</span>
      </button>
      {custom && <button className="setup-line" data-nav disabled={catalogReadOnly} data-nav-key="captures-reset" onMouseEnter={hoverFocus}
        onClick={() => run(true)}>Voltar para a pasta Imagens</button>}
    </div>
  );
}

function CacheSettings({ toast }: Pick<Props, 'toast'>) {
  const [bytes, setBytes] = useState<number>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void window.api.imageCacheSize().then(setBytes).catch(() => toast('Falha ao medir o cache.', 'warn'));
  }, [toast]);

  async function clear() {
    if (busy) return;
    setBusy(true);
    try {
      setBytes(await window.api.clearImageCache());
      toast('Cache de imagens limpo.', 'ok');
    } catch {
      toast('Algumas imagens não puderam ser removidas.', 'warn');
      setBytes(await window.api.imageCacheSize().catch(() => undefined));
    } finally {
      setBusy(false);
    }
  }

  const mb = (value: number) => (value / 1024 ** 2).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  return (
    <button className="setup-line cache-setting" data-nav data-nav-key="cache-clear"
      onMouseEnter={hoverFocus} onClick={clear}>
      {busy ? 'Limpando…' : 'Limpar cache de imagens'}
      <span>{bytes === undefined ? '—' : mb(bytes)} de {mb(cacheLimit)} MB</span>
    </button>
  );
}

export function Setup({ motion, changeMotion, sections, changeSections, panel, go, avatar, choose, library, update, toast }: Props) {
  const settings = panel === 'settings';
  const [finishing, setFinishing] = useState(false);
  const step = settings ? -1 : steps.indexOf(panel);
  useLayoutEffect(() => {
    enterScreen(panel, settings ? 'sounds' : panel === 'avatar' ? `pick-${avatar}` : 'continue');
  }, [panel]);

  async function finish() {
    if (finishing) return;
    setFinishing(true);
    try {
      await window.api.completeOnboarding(avatar);
    } catch {
      choose((await window.api.getCatalog().catch(() => null))?.avatar ?? 'steam');
      toast('Não foi possível salvar o perfil. A configuração anterior foi mantida.', 'warn');
    }
    go(null);
  }

  return (
    <main className="screen scroll setup" data-nav-layer>
      <section className={settings ? 'setup-body settings-body' : 'setup-body'}>
        {!settings && <ol className="setup-steps">
          {steps.map((id, i) => <li key={id} aria-current={panel === id ? 'step' : undefined}>
            <b>{i < step ? '✓' : i + 1}</b>{titles[id]}
          </li>)}
        </ol>}
        <h1>{settings ? titles.settings : ['Escolha seu avatar', 'Conecte a Steam', 'Tudo pronto!'][step]}</h1>
        {settings && <div className="settings-columns">
          <div>
            <h2>Geral</h2>
            <Preferences library={library} update={update} toast={toast} />
            <CacheSettings toast={toast} />
            <CaptureFolder toast={toast} />
          </div>
          <HomePreferences motion={motion} changeMotion={changeMotion} sections={sections} changeSections={changeSections} toast={toast} />
        </div>}
        {panel === 'avatar' && <div className="portraits">
          {(['steam', 'planet', 'bolt'] as const).map((id) => (
            <button key={id} data-nav data-nav-key={`pick-${id}`} data-nav-down="continue"
              aria-pressed={avatar === id} onMouseEnter={hoverFocus} onClick={() => choose(id)}>
              <div className="avatar"><AvatarImage avatar={id} profile={library.profile} /></div>
              {id === 'steam' ? library.profile?.name || 'Jogador' : id === 'planet' ? 'Órbita' : 'Raio'}
            </button>
          ))}
        </div>}
        {settings && <div className="api-keys"><ApiKey toast={toast} /><ApiKey grid toast={toast} /></div>}
        {panel === 'accounts' && <ApiKey toast={toast} next={() => go('play')} />}
        {panel === 'play' && <div className="ready-profile">
          <div className="avatar"><AvatarImage avatar={avatar} profile={library.profile} /></div>
          <strong>{library.profile?.name || 'Jogador'}</strong>
          <p>{library.games.length ? 'Seu catálogo está pronto para explorar.' : 'Seus jogos aparecerão quando a Steam os encontrar.'}</p>
        </div>}
        <div className="setup-actions">
          {(settings || step > 0) && <button data-nav data-nav-key="setup-back" onMouseEnter={hoverFocus}
            onClick={() => go(settings ? null : steps[step - 1])}>Voltar</button>}
          {!settings && <button className="primary" data-nav data-nav-key="continue"
            data-nav-up={panel === 'avatar' ? `pick-${avatar}` : panel === 'accounts' ? 'steam-input' : undefined}
            onMouseEnter={hoverFocus} onClick={() => panel === 'play' ? finish() : go(steps[step + 1])}>
            {panel === 'avatar' ? 'Continuar' : panel === 'accounts' ? 'Pular' : 'Jogar'} →
          </button>}
        </div>
      </section>
    </main>
  );
}
