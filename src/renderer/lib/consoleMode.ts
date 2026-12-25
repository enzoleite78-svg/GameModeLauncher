import { useCallback, useEffect, useState } from 'react';

/** Esta sessão está sem a área de trabalho? Vem do estado de Sistema, que também atende o menu sobre o jogo. */
export function useDesktopless(): boolean {
  const [value, setValue] = useState(false);
  const check = useCallback(() => void window.api.system('state').then(r => setValue(!!r.state?.desktopless), () => {}), []);
  useEffect(() => { check(); window.addEventListener('focus', check); return () => window.removeEventListener('focus', check); }, [check]);
  return value;
}
