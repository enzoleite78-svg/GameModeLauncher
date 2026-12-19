// Vibração curta no controle (Gamepad API). Desligada por padrão; silenciosa sem suporte.
import { getSettings } from './settings';

const STRENGTH = { low: 0.25, normal: 0.55, high: 0.9 };
const EFFECT = { select: 40, launch: 180, capture: 90 };

export function pulse(kind: keyof typeof EFFECT) {
  const s = getSettings();
  if (!s.haptics) return;
  const power = STRENGTH[s.hapticStrength];
  for (const pad of navigator.getGamepads?.() ?? []) {
    const actuator = (pad as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, p: object) => Promise<unknown> } }) | null)?.vibrationActuator;
    if (!actuator?.playEffect) continue;
    void actuator.playEffect('dual-rumble', { duration: EFFECT[kind], strongMagnitude: power, weakMagnitude: power * 0.7 }).catch(() => {});
  }
}
