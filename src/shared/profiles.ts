// Perfis de pessoas do launcher (v1.3). Compartilhado entre o processo principal e a interface.
export const MAIN_PROFILE = 'principal';
export const PROFILE_LIMIT = 8;

/** 'auto' segue a última conta conectada na Steam. */
export type SteamChoice = string;
export interface PersonProfile { id: string; name: string; steam: SteamChoice }
export interface ProfileInput { name: string; steam: SteamChoice }
export interface SteamAccount { id: string; name: string }
export interface ProfilesState { active: string; list: PersonProfile[]; accounts: SteamAccount[] }

export const validProfileId = (v: unknown): v is string => v === MAIN_PROFILE || (typeof v === 'string' && /^p[0-9a-f]{8}$/.test(v));
export const validSteamChoice = (v: unknown): v is SteamChoice => v === 'auto' || v === 'none' || (typeof v === 'string' && /^7656119\d{10}$/.test(v));

export function cleanProfileName(v: unknown) {
  if (typeof v !== 'string') return '';
  return [...v.normalize('NFC')].filter(c => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127).join('').replace(/\s+/g, ' ').trim().slice(0, 32).trim();
}

export const validProfile = (p: PersonProfile) => !!p && typeof p === 'object' && validProfileId(p.id) &&
  cleanProfileName(p.name) === p.name && p.name.length > 0 && validSteamChoice(p.steam);
