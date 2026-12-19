import { useEffect, useState } from 'react';
import type { Achievement, AchievementResult } from '../../shared/types';
import { hoverFocus } from './ui';

const messages = {
  'no-key': 'Adicione sua chave da Steam Web API para ver as conquistas.',
  'no-player': 'Abra a Steam e entre na sua conta para ver as conquistas.',
  private: 'O perfil ou os detalhes dos jogos estão privados na Steam.',
  empty: 'Este jogo não tem conquistas na Steam.',
  error: 'Não foi possível consultar a Steam. Verifique sua conexão e a chave da API.',
};

export function Achievements({ id, onSettings }: { id: number; onSettings: () => void }) {
  const [result, setResult] = useState<AchievementResult>();
  useEffect(() => {
    let active = true;
    async function load() {
      const saved = await window.api.achievements(id);
      if (!active) return;
      setResult(saved);
      if (saved.status === 'ok' && saved.stale) {
        const fresh = await window.api.achievements(id, true);
        if (active) setResult(fresh);
      }
    }
    void load().catch(() => { if (active) setResult({ status: 'error' }); });
    return () => { active = false; };
  }, [id]);

  if (result?.status === 'ok') return <AchievementList items={result.items} previous="game-steam"
    stale={result.stale ? 'Exibindo o último progresso salvo. A atualização depende da conexão com a Steam.' : undefined} />;
  return (
    <div className="panel glass achievements">
      <h2>Conquistas</h2>
      <p>{result ? messages[result.status] : 'Consultando conquistas…'}</p>
      {result?.status === 'no-key' && <button className="btn-ghost" data-nav data-nav-key="achievement-0"
        onMouseEnter={hoverFocus} onClick={onSettings}>Abrir Configurações</button>}
    </div>
  );
}

// Steam e Retrô compartilham a mesma lista e as posições de navegação.
export function AchievementList({ items, previous, stale, hardcore, prefix = 'achievement' }: {
  items: Achievement[]; previous: string; stale?: string; hardcore?: number; prefix?: string;
}) {
  const done = items.filter(item => item.unlocked).length;
  const percent = items.length ? Math.round(100 * done / items.length) : 0;
  return <div className="panel glass achievements">
    <h2>Conquistas {items.length > 0 && <span>{done} de {items.length} · {percent}%</span>}</h2>
    <progress value={done} max={items.length} aria-label="Conquistas desbloqueadas" />
    {hardcore !== undefined && <p>Hardcore · {hardcore} de {items.length}</p>}
    {stale && <p>{stale}</p>}
    <ol>
      {items.map((item, i) => (
        <li key={i} data-nav tabIndex={0} data-nav-key={`${prefix}-${i}`}
          data-nav-up={i ? `${prefix}-${i - 1}` : previous}
          data-nav-down={i + 1 < items.length ? `${prefix}-${i + 1}` : undefined}
          className={item.unlocked ? 'unlocked' : ''} onMouseEnter={hoverFocus}>
          <div className="achievement-icon">
            {item.unlocked ? '★' : '☆'}
            {item.icon && <img key={item.icon} src={item.icon} alt="" loading="lazy" onError={(e) => e.currentTarget.hidden = true} />}
          </div>
          <div><strong>{item.name}</strong><p>{item.description}</p></div>
          <small>{item.hardcore ? 'Hardcore' : item.unlocked ? 'Desbloqueada' : 'Bloqueada'}</small>
        </li>
      ))}
    </ol>
  </div>;
}
