import { useState } from 'react';
import { displayTitle, type RetroGame } from '../../shared/retro';
import { category, duplicate, gameRegions, groupKey, groupVersions, REGIONS } from '../../shared/retroVersions';
import type { RetroState } from '../../shared/types';
import { Modal, nav, TextPad } from './Modal';
import { focusByKey } from '../lib/nav';
import { ipcMessage, setRetroState } from '../lib/retro';
import { playRetro } from '../lib/retroPlay';
import { catalogReadOnly } from '../lib/store';

const labels = { Brazil: 'Brasil', USA: 'Estados Unidos', World: 'Mundial', Europe: 'Europa', Japan: 'Japão' };

// A lista usa o mesmo agrupamento da estante, mas mantém todas as ROMs jogáveis.
export function RetroVersionsPanel({ game, state }: { game: RetroGame; state: RetroState }) {
  const [joining, setJoining] = useState<string>();
  const [query, setQuery] = useState('');
  const [pad, setPad] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const key = groupKey(state.data, game);
  const groups = groupVersions(state.data);
  const group = groups.find(g => g.key === key);
  const games = group?.games ?? [game];
  const hashes = state.hashes ?? {};
  const close = () => {
    setJoining(undefined); setPad(false);
    requestAnimationFrame(() => focusByKey('rv-join-' + game.id, false));
  };
  async function action(work: () => Promise<RetroState | void>, after?: () => void) {
    setBusy(true); setMessage('');
    try {
      const next = await work();
      if (next) setRetroState(next);
      after?.();
    } catch (err) { setMessage(ipcMessage(err, 'Não foi possível aplicar a ação.')); }
    finally { setBusy(false); }
  }
  return <section className="glass panel">
    <h2>Versões</h2>
    {games.map(g => <div key={g.id} className="rg-options">
      <strong>{displayTitle(state.data, g)} {group?.primary.id === g.id && ' · Principal'}</strong>
      <p>{[gameRegions(g).map(r => labels[r]).join(', '), g.tags.join(', '), category(g),
        (g.size / 1024 ** 2).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' MiB',
        games.some(other => duplicate(g, other, hashes)) && 'Duplicado', g.missing && 'Arquivo indisponível'].filter(Boolean).join(' · ')}</p>
      <div className="rs-tabs">
        <button {...nav('rv-play-' + g.id)} disabled={busy || g.missing} onClick={() => action(async () => { await playRetro(g.id); })}>Jogar esta versão</button>
        {group?.primary.id !== g.id && <button {...nav('rv-primary-' + g.id)} disabled={busy || catalogReadOnly || g.missing}
          onClick={() => action(() => window.api.retroVersions(g.id, 'primary'))}>Usar como principal</button>}
        {games.length > 1 && <button {...nav('rv-split-' + g.id)} disabled={busy || catalogReadOnly}
          onClick={() => action(() => window.api.retroVersions(g.id, 'split'))}>Separar deste grupo</button>}
        <button {...nav('rv-join-' + g.id)} disabled={busy || catalogReadOnly} onClick={() => { setJoining(g.id); setQuery(''); }}>Juntar com…</button>
      </div>
    </div>)}
    {message && <p role="alert">{message}</p>}
    {joining && <Modal close={pad ? () => setPad(false) : close} initial={pad ? 'key-0' : 'rv-pad'}>
      <h2 id="folder-title">Juntar com outro jogo</h2>
      {pad ? <TextPad value={query} change={text => setQuery(text.slice(0, 160))} cancel={() => setPad(false)} /> : <>
        <input {...nav('rv-query')} aria-label="Buscar por título" value={query} maxLength={160} onChange={e => setQuery(e.target.value)} />
        <button {...nav('rv-pad')} onClick={() => setPad(true)}>Teclado na tela</button>
        <div className="rg-options scroll">
          {groups.filter(g => g.key !== key && g.primary.system === game.system &&
            displayTitle(state.data, g.primary).toLocaleLowerCase().includes(query.toLocaleLowerCase())).slice(0, 30)
            .map(({ primary }) => <button key={primary.id} {...nav('rv-target-' + primary.id)} disabled={busy}
              onClick={() => action(() => window.api.retroVersions(joining, 'join', primary.id), close)}>{displayTitle(state.data, primary)}</button>)}
        </div>
        {message && <p role="alert">{message}</p>}
        <button {...nav('rv-close')} onClick={close}>Voltar</button>
      </>}
    </Modal>}
  </section>;
}

export function RetroRegionsPanel({ state }: { state: RetroState }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const order = state.data.regionOrder ?? REGIONS;
  // Cada botão move uma posição e salva a lista completa como uma única preferência.
  async function move(index: number, offset: number) {
    const next = [...order];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    setBusy(true); setMessage('');
    try { setRetroState(await window.api.retroRegions(next)); }
    catch (err) { setMessage(ipcMessage(err, 'Não foi possível salvar as regiões.')); }
    finally {
      setBusy(false);
      requestAnimationFrame(() => focusByKey('rv-region-' + order[index] + (next[index + offset * 2] ? offset : -offset), false));
    }
  }
  return <section className="glass panel">
    <h2>Preferência de região</h2>
    <ol className="rv-regions">{order.map((r, i) => <li className="rs-tabs" key={r}>
      <strong>{labels[r]}</strong>
      <button {...nav('rv-region-' + r + '-1')} disabled={!i || busy || catalogReadOnly} onClick={() => move(i, -1)}>Subir</button>
      <button {...nav('rv-region-' + r + '1')} disabled={i === order.length - 1 || busy || catalogReadOnly} onClick={() => move(i, 1)}>Descer</button>
    </li>)}</ol>
    {message && <p role="alert">{message}</p>}
  </section>;
}
