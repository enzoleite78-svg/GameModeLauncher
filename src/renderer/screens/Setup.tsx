import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Avatar, LibraryPayload } from '../../shared/types';
import { AvatarImage } from '../components/Header';
import { hoverFocus, type ToastMsg } from '../components/ui';
import { enterScreen } from '../lib/nav';
import { sfx } from '../lib/sound';

const steps = ['avatar', 'accounts', 'play'] as const;
const titles = { avatar: 'Avatar', accounts: 'Contas', play: 'Jogar', settings: 'Configurações' };
export type Panel = keyof typeof titles;

interface Props {
  panel: Panel;
  go: (panel: Panel | null) => void;
  avatar: Avatar;
  choose: (avatar: Avatar) => void;
  library: LibraryPayload;
  update: (lib: LibraryPayload) => void;
  toast: (text: string, tone?: ToastMsg['tone']) => void;
}

function SteamKey({ toast, next }: Pick<Props, 'toast'> & { next?: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const edited = useRef(false);
  const [suffix, setSuffix] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void window.api.steamKeySuffix().then((value) => {
      if (active && !edited.current) setSuffix(value);
    }).catch(() => { if (active && !edited.current) setError('Não foi possível consultar a chave protegida.'); });
    return () => { active = false; };
  }, []);

  async function save() {
    if (busy || !input.current) return;
    const key = input.current.value.trim();
    if (!/^[a-f0-9]{32}$/i.test(key)) {
      setError('Digite os 32 caracteres da chave hexadecimal.');
      input.current.focus();
      return;
    }
    edited.current = true;
    input.current.value = '';
    setBusy(true);
    setError('');
    try {
      setSuffix(await window.api.saveSteamKey(key));
      toast('Chave da Steam salva.', 'ok');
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
        <strong>Chave da Steam Web API</strong>
        <span>{suffix ? `•••• ${suffix}` : 'Opcional'}</span>
      </div>
      <p>A biblioteca local funciona sem chave. A chave fica protegida neste computador.</p>
      <div className="setup-line">
        <input type="password" ref={input} data-nav data-nav-key="steam-input" data-nav-down="steam-save"
          autoComplete="off" spellCheck={false} aria-label="Chave da Steam Web API"
          placeholder={suffix ? 'Inserir outra chave' : 'Digite ou cole a chave'} readOnly={busy}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              void save();
            }
          }} />
        <button data-nav data-nav-key="steam-save" data-nav-left="steam-input" data-nav-up="steam-input" data-nav-down={next ? 'continue' : 'setup-back'}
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
      <button data-nav data-nav-key="fullscreen" className="setup-line" role="switch" aria-checked={full}
        onMouseEnter={hoverFocus} onClick={() => void window.api.toggleFullscreen().then(setFull)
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
      <button data-nav data-nav-key="rescan" data-nav-down="steam-input" className="setup-line"
        onMouseEnter={hoverFocus} onClick={scan}>
        {scanning ? 'Procurando jogos…' : 'Reescanear biblioteca'}
        <span>{library.games.length} {library.games.length === 1 ? 'jogo' : 'jogos'} ↻</span>
      </button>
    </div>
  );
}

export function Setup({ panel, go, avatar, choose, library, update, toast }: Props) {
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
      toast('Não foi possível salvar. A configuração pode reaparecer ao abrir.', 'warn');
    }
    go(null);
  }

  return (
    <main className="screen scroll setup" data-nav-layer>
      <section className="setup-body">
        {!settings && <ol className="setup-steps">
          {steps.map((id, i) => <li key={id} aria-current={panel === id ? 'step' : undefined}>
            <b>{i < step ? '✓' : i + 1}</b>{titles[id]}
          </li>)}
        </ol>}
        <h1>{settings ? titles.settings : ['Escolha seu avatar', 'Conecte a Steam', 'Tudo pronto!'][step]}</h1>
        {settings && <Preferences library={library} update={update} toast={toast} />}
        {panel === 'avatar' && <div className="portraits">
          {(['steam', 'planet', 'bolt'] as const).map((id) => (
            <button key={id} data-nav data-nav-key={`pick-${id}`} data-nav-down="continue"
              aria-pressed={avatar === id} onMouseEnter={hoverFocus} onClick={() => choose(id)}>
              <div className="avatar"><AvatarImage avatar={id} profile={library.profile} /></div>
              {id === 'steam' ? library.profile?.name || 'Jogador' : id === 'planet' ? 'Órbita' : 'Raio'}
            </button>
          ))}
        </div>}
        {(settings || panel === 'accounts') &&
          <SteamKey toast={toast} next={settings ? undefined : () => go('play')} />}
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
