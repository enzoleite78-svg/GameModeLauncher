import { useEffect, useRef, useState } from 'react';
import { keyPages, type KeyProvider } from '../../shared/keyPages';
import { focusByKey } from '../lib/nav';
import { catalogReadOnly } from '../lib/store';
import { Modal, TextPad } from './Modal';
import { hoverFocus, type ToastMsg } from './ui';

type Toast = (text: string, tone?: ToastMsg['tone']) => void;

/** Botão que abre a página oficial onde a chave é criada. O endereço fica visível para digitar em outro aparelho. */
export function KeyLink({ provider, k, toast }: { provider: KeyProvider; k: string; toast?: Toast }) {
  const [failed, setFailed] = useState(false);
  return <button type="button" className="key-link" data-nav data-nav-key={k} onMouseEnter={hoverFocus} onClick={() => {
    setFailed(false);
    void window.api.openKeyPage(provider).catch(() => { setFailed(true); toast?.('Não foi possível abrir o navegador.', 'warn'); });
  }}>
    <b>{failed ? 'Abra no navegador' : 'Pegar a chave no site'} ↗</b>
    <small>{keyPages[provider].replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '')}</small>
  </button>;
}

const steps = {
  steam: 'Entre na sua conta, digite qualquer nome em “domínio” (pode ser localhost) e copie a chave.',
  grid: 'Entre com a Steam no SteamGridDB, clique em gerar chave e copie.',
};

export function ApiKey({ toast, next, grid = false }: { toast: Toast; next?: () => void; grid?: boolean }) {
  const provider = grid ? 'SteamGridDB' : 'Steam Web API';
  const prefix = grid ? 'grid' : 'steam';
  const input = useRef<HTMLInputElement>(null);
  const edited = useRef(false);
  const [suffix, setSuffix] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pad, setPad] = useState<string>();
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
  async function paste() {
    const text = await window.api.pasteKey().catch(() => null);
    if (!input.current) return;
    if (!text) { setError('A área de transferência não tem uma chave. Copie a chave no site primeiro.'); return; }
    setError('');
    input.current.value = text;
    focusByKey(prefix + '-save', false);
  }
  function closePad() {
    if (input.current && pad !== undefined) input.current.value = pad;
    setPad(undefined);
    requestAnimationFrame(() => focusByKey(prefix + '-save', false));
  }

  return (
    <div className="key-box glass">
      <div className="key-head">
        <div><strong>Chave da {provider}</strong>
          <small>{grid ? 'Escolhe capas, fundos e logos na página do jogo.' : 'Libera conquistas e amigos. A biblioteca funciona sem ela.'}</small></div>
        <span className="key-state" data-ok={!!suffix}>{suffix ? `•••• ${suffix}` : 'Opcional'}</span>
      </div>
      <KeyLink provider={grid ? 'grid' : 'steam'} k={prefix + '-link'} toast={toast} />
      <p>{steps[grid ? 'grid' : 'steam']}</p>
      <div className="key-entry">
        <input disabled={catalogReadOnly} type="password" ref={input} data-nav data-nav-key={prefix + '-input'} data-nav-down={next ? prefix + '-paste' : undefined}
          autoComplete="off" spellCheck={false} aria-label={'Chave da ' + provider}
          placeholder={suffix ? 'Inserir outra chave' : 'Digite ou cole a chave'} readOnly={busy}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              void save();
            }
          }} />
        <button type="button" disabled={catalogReadOnly} data-nav data-nav-key={prefix + '-paste'} onMouseEnter={hoverFocus} onClick={paste}>Colar</button>
        <button type="button" disabled={catalogReadOnly} data-nav data-nav-key={prefix + '-type'} onMouseEnter={hoverFocus}
          onClick={() => setPad(input.current?.value ?? '')}>Digitar</button>
        <button type="button" className="primary" disabled={catalogReadOnly} data-nav data-nav-key={prefix + '-save'}
          data-nav-down={next ? 'continue' : undefined}
          onMouseEnter={hoverFocus} onClick={save}>{busy ? 'Salvando…' : next ? 'Salvar e continuar' : 'Salvar'}</button>
      </div>
      {error && <div role="alert">{error}</div>}
      <small className="key-safe">A chave fica protegida neste computador e nunca é exibida de novo.</small>
      {pad !== undefined && <Modal initial="key-0" close={closePad}>
        <h2 id="folder-title">Chave da {provider}</h2>
        <TextPad pad="secret" masked value={pad} change={v => setPad(v.slice(0, 128))} cancel={closePad} />
      </Modal>}
    </div>
  );
}
