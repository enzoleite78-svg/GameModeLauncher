// Trocar o fundo de um jogo do PC (v1.8): opções achadas pelo robô, busca pelo nome ou imagem da pessoa.
import { useEffect, useState } from 'react';
import type { BackdropOptions } from '../../shared/backdrops';
import type { Game } from '../../shared/types';
import { focusByKey } from '../lib/nav';
import { ipcMessage } from '../lib/retro';
import { sfx } from '../lib/sound';
import { cleanName } from '../lib/format';
import { progressText, SIMILAR, useStatus } from './ArtFinder';
import { Modal, nav, TextPad } from './Modal';

export function BackdropPicker({ game, close, done, toast }: { game: Game; close: () => void; done: () => void; toast: (t: string, tone?: 'info' | 'ok' | 'warn') => void }) {
  const [query, setQuery] = useState(''), [typed, setTyped] = useState(''), [pad, setPad] = useState(false);
  const [result, setResult] = useState<BackdropOptions>();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [status, reload] = useStatus();
  const loading = !!status && status.phase !== 'idle';
  useEffect(() => {
    if (pad) return;
    let active = true;
    setResult(undefined); setError('');
    window.api.backdropOptions(game.id, query || undefined).then(r => { if (active) setResult(r); }, err => { if (active) { setResult({ items: [], title: '', base: true, current: 'original', locked: false }); setError(ipcMessage(err, 'Não foi possível procurar agora.')); } });
    return () => { active = false; };
  }, [game.id, query, pad, loading]);
  const leave = () => { close(); requestAnimationFrame(() => focusByKey('game-backdrop', false)); };
  const act = async (work: () => Promise<unknown>, text: string) => {
    if (busy) return;
    setBusy(true); setError('');
    try { if (await work() === false) { setBusy(false); return; } sfx.accept(); done(); toast(text, 'ok'); leave(); }
    catch (err) { sfx.error(); setError(ipcMessage(err, 'Não foi possível trocar o fundo. Tente outro.')); setBusy(false); }
  };
  const search = () => { setQuery(typed.trim()); setPad(false); requestAnimationFrame(() => focusByKey('back-query', false)); };
  return <Modal initial={pad ? 'key-0' : 'back-query'} close={pad ? () => setPad(false) : busy ? () => {} : leave}>
    <h2 id="folder-title">{pad ? 'Procurar fundo pelo nome' : `Trocar fundo · ${cleanName(game.name)}`}</h2>
    {pad ? <TextPad value={typed} change={t => setTyped(t.slice(0, 200))} cancel={search} /> : <div className="art-finder">
      <div className="rs-tabs">
        <button {...nav('back-query')} onClick={() => { setTyped(query || result?.title || game.name); setPad(true); }}>{query ? `Busca: ${query}` : 'Procurar pelo nome'}</button>
        {query && <button {...nav('back-query-clear')} onClick={() => { setQuery(''); focusByKey('back-query', false); }}>Voltar ao nome do jogo</button>}
        <button {...nav('back-own')} disabled={busy} onClick={() => void act(() => window.api.backdropOwn(game.id), 'Fundo trocado.')}>Usar imagem minha</button>
        {result && result.current !== 'original' && <button {...nav('back-original')} disabled={busy} onClick={() => void act(() => window.api.backdropPick(game.id, null), 'Voltou o fundo original.')}>Usar o original</button>}
        {result?.base && <button {...nav('back-auto')} disabled={busy} onClick={() => void act(() => window.api.backdropPick(game.id, 'auto'), 'O launcher escolheu o melhor fundo que achou.')}>Escolher por mim</button>}
      </div>
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">Trocando…</p>}
      {result?.similar && <p role="status">{SIMILAR}</p>}
      {!result ? <p role="status">Procurando…</p> : result.items.length ? <div className="found-grid scroll backdrops">
        {result.items.map((o, i) => <button key={o.token} {...nav('back-' + i)} disabled={busy} onClick={() => void act(() => window.api.backdropPick(game.id, o.token), 'Fundo trocado.')}>
          <img src={'gameimg://fundo-opcao/' + o.token} alt="" loading="lazy" decoding="async" /><span>{o.label}</span><small>{o.source}</small></button>)}
      </div> : <p role="status">Nenhum fundo encontrado com este nome. Procure por uma parte dele, de preferência em inglês.</p>}
      {result && !result.base && <div className="rs-tabs"><button {...nav('back-base')} disabled={loading} onClick={() => void window.api.boxArtStart('base').then(reload, err => setError(ipcMessage(err, 'Não foi possível baixar.')))}>
        {loading ? progressText(status) : 'Baixar a lista de fundos (112 MB)'}</button></div>}
      <footer><button {...nav('back-close')} disabled={busy} onClick={leave}>Voltar</button></footer>
    </div>}
  </Modal>;
}
