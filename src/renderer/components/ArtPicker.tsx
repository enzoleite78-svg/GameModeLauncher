import { useEffect, useState } from 'react';
import { artNames, type Artwork, type ArtOptions, type ArtType } from '../../shared/artwork';
import type { Game } from '../../shared/types';
import { img } from '../lib/format';
import { focusByKey } from '../lib/nav';
import { Modal, nav } from './Modal';

const messages = {
  'no-key': 'Adicione sua chave da SteamGridDB nas Configurações para escolher outras artes.',
  invalid: 'A SteamGridDB recusou a chave. Confira a chave nas Configurações.',
  limit: 'Limite de consultas atingido. Tente novamente mais tarde.',
  empty: 'Nenhuma arte disponível nesta categoria.',
  error: 'Não foi possível consultar a SteamGridDB. Verifique sua conexão.',
};

export function ArtPicker({ game, close, settings, changed }: {
  game: Game; close: () => void; settings: () => void; changed: (art: Artwork) => void;
}) {
  const [kind, setKind] = useState<ArtType>('capsule');
  const [result, setResult] = useState<ArtOptions>();
  const [token, setToken] = useState('');
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    window.api.artOptions(game.appId, kind).then(value => {
      if (active) setResult(value);
    }).catch(() => { if (active) setResult({ status: 'error' }); });
    return () => { active = false; };
  }, [kind, game.appId, retry]);

  function select(next: ArtType) {
    if (busy) return;
    focusByKey('art-' + next, false);
    if (next === kind) setRetry(v => v + 1);
    setKind(next);
    setResult(undefined);
    setToken('');
    setError('');
  }
  async function apply(id: string | null) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      changed(await window.api.chooseArt(game.appId, kind, id));
      close();
    } catch {
      setBusy(false);
      setError('Falha ao salvar a arte. Verifique a conexão e tente novamente.');
    }
  }
  const items = result?.status === 'ok' ? result.items : [];
  const index = items.findIndex(item => item.token === token);
  const selected = items[index];
  const returnTo = index >= 0 ? 'option-' + index : undefined;
  const lastRow = Math.floor((items.length - 1) / 3) * 3;
  const needsKey = result?.status === 'no-key' || result?.status === 'invalid';
  const cancel = () => { if (!busy) close(); };
  return <Modal close={cancel} initial="art-capsule">
    <h2 id="folder-title">Personalizar arte</h2>
    <div className="art-tabs">
      {(Object.keys(artNames) as ArtType[]).map(k =>
        <button key={k} {...nav('art-' + k)} aria-pressed={kind === k}
          data-nav-down={items.length ? 'option-0' : undefined} onClick={() => select(k)}>
          {artNames[k]}{game.artwork?.[k] && ' ✓'}
        </button>)}
    </div>
    <div className={'art-picker art-' + kind}>
      <div className="art-preview">
        <img src={selected ? 'gameimg://grid/' + selected.token : img(game, kind)}
          alt={selected ? 'Prévia' : 'Arte atual'} key={selected?.token ?? kind}
          onError={e => { e.currentTarget.hidden = true; }} />
        <span>{selected ? selected.width + ' × ' + selected.height : 'Arte atual'}</span>
      </div>
      <div className="art-options">
        {!result ? <p role="status">Buscando artes…</p> : result.status === 'ok' ? <>
          <p>Selecione uma arte para aplicar.</p>
          <div className="art-grid">
            {items.map((item, i) =>
              <button key={item.token} {...nav('option-' + i)} data-nav-up={i < 3 ? 'art-' + kind : 'option-' + (i - 3)}
                data-nav-down={i < lastRow ? 'option-' + Math.min(i + 3, items.length - 1)
                  : game.artwork?.[kind] ? 'art-reset' : 'art-close'}
                aria-label={artNames[kind] + ' ' + (i + 1)} onFocus={() => setToken(item.token)}
                onClick={() => apply(item.token)}>
                <img src={'gameimg://grid/' + item.token} loading="lazy" alt=""
                  onError={e => { e.currentTarget.hidden = true; e.currentTarget.parentElement!.classList.add('unavailable'); }} />
              </button>)}
          </div>
        </> : <>
          <p>{messages[result.status]}</p>
          {needsKey ? <button {...nav('art-settings')} onClick={settings}>Abrir Configurações</button> :
            <button {...nav('art-retry')} onClick={() => select(kind)}>Tentar novamente</button>}
        </>}
      </div>
    </div>
    {busy && <p role="status">Salvando arte…</p>}
    {error && <p role="alert">{error}</p>}
    <footer>
      {game.artwork?.[kind] && <button {...nav('art-reset')} data-nav-up={returnTo} onClick={() => apply(null)}>Voltar à arte original</button>}
      <button {...nav('art-close')} data-nav-up={returnTo} onClick={cancel}>Voltar</button>
    </footer>
  </Modal>;
}
