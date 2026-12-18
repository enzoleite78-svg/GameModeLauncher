import { useLayoutEffect, type CSSProperties } from 'react';
import { hoverFocus } from '../components/ui';
import { enterScreen } from '../lib/nav';

// Prévia do ambiente Retrô: identidade clara e colorida, uma "área" por console.
// A estante de caixas e o leitor de ROMs entram na próxima etapa.
const SYSTEMS: [string, string, number][] = [
  ['NES', 'Nintendo', 350],
  ['SNES', 'Nintendo', 265],
  ['Nintendo 64', 'Nintendo', 145],
  ['GameCube', 'Nintendo', 262],
  ['Wii', 'Nintendo', 200],
  ['Wii U', 'Nintendo', 195],
  ['Switch', 'Nintendo', 355],
  ['Game Boy', 'Nintendo', 95],
  ['GBA', 'Nintendo', 245],
  ['DS', 'Nintendo', 210],
  ['3DS', 'Nintendo', 5],
  ['PlayStation', 'Sony', 220],
  ['PS2', 'Sony', 230],
  ['PSP', 'Sony', 250],
  ['Mega Drive', 'Sega', 0],
  ['Saturn', 'Sega', 25],
  ['Dreamcast', 'Sega', 30],
  ['Ports & Recomps', 'PC nativo', 160],
];

export function Retro({ onToast }: { onToast: (t: string) => void }) {
  useLayoutEffect(() => {
    enterScreen('retro');
  }, []);

  return (
    <div className="screen retro scroll">
      <div className="retro-head">
        <span className="retro-tag">EM CONSTRUÇÃO</span>
        <h1>
          Seus jogos, <em>nas caixas.</em>
        </h1>
        <p>
          A estante com as caixas no plástico, uma área para cada console e o leitor automático das suas pastas de
          ROMs chegam na próxima etapa.
        </p>
      </div>
      <div className="systems">
        {SYSTEMS.map(([name, maker, hue], i) => (
          <button
            key={name}
            className="system"
            data-nav
            data-nav-group="systems"
            data-nav-key={`sys-${name}`}
            data-nav-default={i === 0 ? '' : undefined}
            style={{ '--hue': hue } as CSSProperties}
            onClick={() => onToast(`${name}: configure emulador e pastas na próxima etapa`)}
            onMouseEnter={hoverFocus}
          >
            <strong>{name}</strong>
            <span>{maker}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
