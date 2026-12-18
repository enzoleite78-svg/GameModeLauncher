import { useEffect, useState } from 'react';

export const motionKey = 'home-ken-burns';
export const motionEnabled = () => localStorage.getItem(motionKey) !== 'off';

export function useHomeMotion(hero: string | undefined, paused: boolean) {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    setIdle(false);
    if (!hero || paused || !motionEnabled()) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let timer: number | undefined;
    const reset = () => {
      clearTimeout(timer);
      setIdle(false);
      const focused = document.activeElement;
      if (reduced.matches || document.hidden || !document.hasFocus() || !focused?.closest('.home')) return;
      timer = window.setTimeout(() => {
        if (document.activeElement === focused && document.hasFocus()) setIdle(true);
      }, 2000);
    };
    reset();
    document.addEventListener('focusin', reset);
    document.addEventListener('focusout', reset);
    document.addEventListener('visibilitychange', reset);
    window.addEventListener('focus', reset);
    window.addEventListener('blur', reset);
    reduced.addEventListener('change', reset);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('focusin', reset);
      document.removeEventListener('focusout', reset);
      document.removeEventListener('visibilitychange', reset);
      window.removeEventListener('focus', reset);
      window.removeEventListener('blur', reset);
      reduced.removeEventListener('change', reset);
    };
  }, [hero, paused]);
  return idle && !paused;
}
