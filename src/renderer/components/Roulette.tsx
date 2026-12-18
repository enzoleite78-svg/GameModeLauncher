import { useMemo, useState } from 'react';
import type { Game } from '../../shared/types';
import { cleanName, img } from '../lib/format';
import { candidates, draw } from '../lib/roulette';
import { Modal, nav } from './Modal';

export function Roulette({ games, close, open }: {
  games: Game[]; close: () => void; open: (game: Game) => void;
}) {
  const [installed, setInstalled] = useState(false);
  const [never, setNever] = useState(false);
  const [choice, setChoice] = useState<string>();
  const pool = useMemo(() => candidates(games, installed, never), [games, installed, never]);
  const index = pool.findIndex(g => g.id === choice);
  const selected = pool[index];
  const only = selected && pool.length === 1;
  const spin = !!selected && pool.length > 1;
  const center = spin ? 10 : 2;
  // Só as cinco capas visíveis e as oito que passam durante o giro.
  const strip = pool.length <= 1 ? pool : Array.from({ length: center + 3 }, (_, i) => {
    const offset = (i - center) % pool.length;
    return pool[(Math.max(index, 0) + offset + pool.length) % pool.length];
  });

  return <Modal initial="wheel-draw" close={close}>
    <div className="wheel">
      <h2 id="folder-title">O que jogar hoje?</h2>
      <div className="wheel-filters">
        <button {...nav('wheel-installed')} aria-pressed={installed} data-nav-down="wheel-draw"
          onClick={() => { setInstalled(!installed); setChoice(undefined); }}>
          {installed && '✓ '}Instalados
        </button>
        <button {...nav('wheel-never')} aria-pressed={never} data-nav-down="wheel-draw"
          onClick={() => { setNever(!never); setChoice(undefined); }}>
          {never && '✓ '}Nunca jogados
        </button>
        <span>{pool.length} {pool.length === 1 ? 'jogo' : 'jogos'}</span>
      </div>
      <div className="wheel-window" aria-hidden>
        <div key={selected?.id ?? 'preview'} className={'wheel-strip' + (spin ? ' spinning' : '')}>
          {strip.map((game, i) => <div className="wheel-cover" key={i}>
            <span>{cleanName(game.name)}</span>
            <img src={img(game, 'capsule')} alt="" key={game.id} decoding="async"
              onError={e => { e.currentTarget.hidden = true; }} />
          </div>)}
        </div>
        <div className={'wheel-frame' + (selected ? '' : ' waiting')}>{!selected && '?'}</div>
      </div>
      <div role="status" className="wheel-answer">
        {selected ? <strong key={selected.id} className={spin ? 'reveal' : ''}>{cleanName(selected.name)}</strong>
          : pool.length ? 'Escolha os filtros e sorteie um jogo.' : 'Nenhum jogo encontrado. Desative um filtro para tentar de novo.'}
      </div>
      <footer>
        <button {...nav('wheel-close')} onClick={close}>Voltar</button>
        <button {...nav('wheel-draw')} data-nav-up="wheel-installed" aria-disabled={!pool.length}
          className={spin ? '' : 'folder-primary'} onClick={() => {
            if (only) return open(selected);
            if (pool.length) setChoice(pool[draw(pool, index)].id);
          }}>{only ? 'Ver jogo' : spin ? 'Sortear de novo' : 'Sortear'}</button>
        {spin && <button {...nav('wheel-open')} className="folder-primary" data-nav-up="wheel-never"
          onClick={() => open(selected)}>Ver jogo</button>}
      </footer>
    </div>
  </Modal>;
}
