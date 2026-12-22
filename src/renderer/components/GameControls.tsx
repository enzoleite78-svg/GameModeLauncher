import { useEffect, useRef, useState } from 'react';
import { gameShortcuts, gestureNames, gestures, type Controllers, type GameControls } from '../../shared/controllers';
import { configureControllers } from '../lib/input';
import { catalogReadOnly } from '../lib/store';
import { nav } from './Modal';

export function GameControlPanel({ id, steam }: { id: string; steam?: number }) {
  const [config, setConfig] = useState<Controllers>();
  const [error, setError] = useState('');
  const pending = useRef(false);
  useEffect(() => {
    let alive = true;
    void window.api.controllers().then(c => { if (alive) setConfig(c); })
      .catch(() => { if (alive) setError('Controles indisponíveis.'); });
    return () => { alive = false; };
  }, []);
  const game = config?.games?.[id] ?? {};
  const shortcuts = config && gameShortcuts(config.shortcuts, game);

  async function cycle(key: keyof GameControls) {
    if (!config || pending.current) return;
    const next = { ...game };
    if (key === 'pause' || key === 'quick') {
      // O ciclo pula o gesto da outra ação, inclusive quando ela é herdada.
      const options = [undefined, ...gestures].filter(g => (g ?? config.shortcuts[key]) !==
        shortcuts![key === 'quick' ? 'pause' : 'quick']);
      const value = options[(options.indexOf(game[key]) + 1) % options.length];
      if (value) next[key] = value;
      else delete next[key];
    } else if (game[key] === false) delete next[key];
    else next[key] = game[key] === undefined;
    const games = { ...config.games };
    if (Object.keys(next).length) games[id] = next;
    else delete games[id];
    pending.current = true;
    try {
      const saved = await window.api.saveControllers({ ...config, games });
      configureControllers(saved);
      setConfig(saved);
      setError('');
    } catch {
      setError(Object.keys(games).length > 2000 ? 'Limite de 2.000 jogos atingido.' : 'Não foi possível salvar os ajustes.');
    } finally { pending.current = false; }
  }

  function row(key: keyof GameControls, label: string) {
    const value = game[key];
    const text = value === undefined ? 'Herdar' : typeof value === 'string' ? gestureNames[value] :
      key === 'haptics' ? (value ? 'Ligada' : 'Desligada') : (value ? 'Sim' : 'Não');
    return <button {...nav('gc-' + key)} disabled={!config || catalogReadOnly} onClick={() => cycle(key)}>
      <span>{label}</span><strong>{text} ›</strong>
    </button>;
  }

  return <section className="panel glass game-controls">
    <h2>Controle neste jogo</h2>
    <p>Estes ajustes valem só para o launcher durante a partida. “Herdar” usa o perfil global.</p>
    <div className="rg-options">
      {row('haptics', 'Vibração do launcher')}
      {row('pause', 'Menu de pause')}
      {row('quick', 'Painel rápido')}
      {row('mouseOnPause', 'Modo mouse ao abrir o pause')}
      {shortcuts && shortcuts.mouse !== config?.shortcuts.mouse && <p>Modo mouse · {gestureNames[shortcuts.mouse]}</p>}
      {steam && <button {...nav('gc-steam')} onClick={() => window.api.steamControllerConfig(steam)
        .catch(() => setError('Não foi possível abrir a Steam.'))}>Configurar controle na Steam</button>}
    </div>
    {error && <p role="alert">{error}</p>}
  </section>;
}
