import type { Settings } from '../../shared/settings';
import { updateSettings, useSettings } from '../lib/settings';
import { catalogReadOnly } from '../lib/store';
import { nav } from './Modal';

const looks = [['classic', 'dark', 'Clássico escuro'], ['classic', 'light', 'Clássico claro'], ['vitrine', 'dark', 'Vitrine escura'], ['vitrine', 'light', 'Vitrine clara']] as const;

/** Layout e cores de um modo, escolhidos por miniaturas. */
export function LookSettings({ mode, toast }: { mode: 'pc' | 'retro'; toast: (text: string, tone?: 'info' | 'ok' | 'warn') => void }) {
  const s = useSettings();
  const layout = mode === 'pc' ? s.pcLayout : s.retroLayout, theme = mode === 'pc' ? s.pcTheme : s.retroTheme;
  return <div className="look-list">{looks.map(([l, t, name]) =>
    <button key={l + t} {...nav(`look-${mode}-${l}-${t}`)} data-nav-group={'look-' + mode} disabled={catalogReadOnly} aria-pressed={layout === l && theme === t}
      onClick={() => void updateSettings((mode === 'pc' ? { pcLayout: l, pcTheme: t } : { retroLayout: l, retroTheme: t }) as Partial<Settings>)
        .catch(() => toast('Não foi possível salvar a aparência.', 'warn'))}>
      <span className={`look-thumb look-${l} look-${t}`} aria-hidden="true"><i /><i /><b /><b /><b /><b /></span>{name}
    </button>)}</div>;
}
