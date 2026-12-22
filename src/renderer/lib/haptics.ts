// Vibração curta no controle (Gamepad API). Desligada por padrão; silenciosa sem suporte.
import { getSettings } from './settings';

import { hapticDuration, hapticPower } from '../../shared/controllers';
import { activeController, gameHaptics } from './input';

export function pulse(kind: keyof typeof hapticDuration) {
  const s = getSettings();
  if(!document.hasFocus()){
    void window.api.vibrate(kind).catch(()=>{});
    return;
  }
  if (!(gameHaptics() ?? s.haptics)) return;
  const power = hapticPower[s.hapticStrength];
  const active=activeController();
  for (const pad of navigator.getGamepads?.() ?? []) {
    const actuator = (pad as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, p: object) => Promise<unknown> } }) | null)?.vibrationActuator;
    if (!actuator?.playEffect || active!==undefined && pad?.index!==active) continue;
    void actuator.playEffect('dual-rumble', { duration: hapticDuration[kind], strongMagnitude: power, weakMagnitude: power * 0.7 }).catch(() => {});
  }
}
