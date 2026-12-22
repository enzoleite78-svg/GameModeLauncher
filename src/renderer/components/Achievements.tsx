import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Achievement, AchievementResult, AchievementSet } from '../../shared/types';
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

  if (result?.status === 'ok') return <AchievementList items={result.items} sets={result.sets} previous="game-steam"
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
export function AchievementList({ items: all, sets, previous: before, stale, hardcore, prefix = 'achievement' }: {
  items: Achievement[]; sets?: AchievementSet[]; previous: string; stale?: string; hardcore?: number; prefix?: string;
}) {
  // Filtro por conjunto (jogo base e cada DLC), como na Steam. O progresso acompanha o que está à vista.
  const [set, setSet] = useState(-1);
  const [missing, setMissing] = useState(false);
  const group = sets && set < sets.length ? set : -1;
  const scope = group < 0 ? all : all.filter(a => a.set === group);
  const items = scope;
  const listed = missing ? scope.filter(a => !a.unlocked) : scope;
  const previous = sets ? `${prefix}-set-${group}` : before;
  // Os filtros quebram em várias linhas: só a primeira sobe para fora e só a última desce para a lista.
  const chips = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = chips.current;
    if (!el) return;
    const place = () => {
      const all = [...el.children] as HTMLElement[];
      const top = all[0].offsetTop, bottom = all[all.length - 1].offsetTop;
      all.forEach((b, i) => {
        const set = (dir: string, key?: string) => key ? b.setAttribute('data-nav-' + dir, key) : b.removeAttribute('data-nav-' + dir);
        set('up', b.offsetTop === top ? before : undefined);
        set('down', b.offsetTop === bottom ? prefix + '-0' : undefined);
        set('left', all[i - 1]?.dataset.navKey);
        set('right', all[i + 1]?.dataset.navKey);
      });
    };
    const observer = new ResizeObserver(place);
    observer.observe(el);
    place();
    return () => observer.disconnect();
  }, [sets, all, before, prefix]);
  const chip = (i: number, name: string) => {
    const own = i < 0 ? all : all.filter(a => a.set === i);
    return <button key={i} data-nav data-nav-group="achievement-sets" data-nav-key={`${prefix}-set-${i}`}
      aria-pressed={group === i} onMouseEnter={hoverFocus} onClick={() => setSet(i)}>{name.replace(/ Achievements$/i, '')} <small>{own.filter(a => a.unlocked).length}/{own.length}</small></button>;
  };
  const done = items.filter(item => item.unlocked).length;
  const percent = items.length ? Math.round(100 * done / items.length) : 0;
  return <div className="panel glass achievements">
    <h2>Conquistas {items.length > 0 && <span>{done} de {items.length} · {percent}%</span>}</h2>
    <progress value={done} max={items.length} aria-label="Conquistas desbloqueadas" />
    {hardcore !== undefined && <p>Hardcore · {hardcore} de {items.length}</p>}
    {stale && <p>{stale}</p>}
    {sets && <div className="achievement-sets" ref={chips} role="group" aria-label="Filtrar conquistas">
      {chip(-1, 'Todas')}
      {sets.map((s, i) => chip(i, s.name))}
      <button data-nav data-nav-group="achievement-sets" data-nav-key={prefix + '-missing'}
        aria-pressed={missing} onMouseEnter={hoverFocus} onClick={() => setMissing(!missing)}>Só as que faltam</button>
    </div>}
    {!listed.length && <p>Nenhuma conquista faltando aqui.</p>}
    <ol key={group + '/' + missing}>
      {listed.map((item, i) => (
        <li key={i} data-nav tabIndex={0} data-nav-key={`${prefix}-${i}`}
          data-nav-up={i ? `${prefix}-${i - 1}` : previous}
          data-nav-down={i + 1 < listed.length ? `${prefix}-${i + 1}` : undefined}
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
