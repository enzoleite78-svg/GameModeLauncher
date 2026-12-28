import { useCallback, useEffect, useState } from 'react';

/** Lido antes de ativar: depois, com a tela vazia, já não dá para ler aqui. */
export const RESCUE = 'Se a tela ficar vazia: Ctrl + Shift + Esc, escolha GameModeLauncher e Finalizar tarefa. A área de trabalho volta. Tenha um teclado por perto.';

/** Esta sessão está sem a área de trabalho? Vem do estado de Sistema, que também atende o menu sobre o jogo. */
export function useDesktopless(): boolean {
  const [value, setValue] = useState(false);
  const check = useCallback(() => void window.api.system('state').then(r => setValue(!!r.state?.desktopless), () => {}), []);
  useEffect(() => { check(); window.addEventListener('focus', check); return () => window.removeEventListener('focus', check); }, [check]);
  return value;
}
