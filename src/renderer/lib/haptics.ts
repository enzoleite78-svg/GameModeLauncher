// Vibração curta no controle (Gamepad API). Desligada por padrão; silenciosa sem suporte.
import { getSettings } from './settings';

import { hapticDuration, hapticPower } from '../../shared/controllers';
import { activeController } from './input';

export function pulse(kind: keyof typeof hapticDuration) {
  const s = getSettings();
  if (!s.haptics) return;
  if(!document.hasFocus()){
    void window.api.vibrate(kind).catch(()=>{});
    return;
  }
  const power = hapticPower[s.hapticStrength];
  const active=activeController();
  for (const pad of navigator.getGamepads?.() ?? []) {
    const actuator = (pad as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, p: object) => Promise<unknown> } }) | null)?.vibrationActuator;
    if (!actuator?.playEffect || active!==undefined && pad?.index!==active) continue;
    void actuator.playEffect('dual-rumble', { duration: hapticDuration[kind], strongMagnitude: power, weakMagnitude: power * 0.7 }).catch(() => {});
  }
}
