// Abrir um jogo do Retrô. Sem emulador, primeiro oferece baixar o que falta. Depois, antes de pedir ao processo principal,
// pergunta uma vez por emulador quem cuida do controle, quando a pessoa já tinha configurado o dela. Nada aqui impede o jogo de abrir: na dúvida ou num erro, ele abre como está.
import type { RetroData, RetroGame } from '../../shared/retro';
import { padTargetsOf, type PadInUse } from '../../shared/emulatorPads';
import { refreshRetro, retroNow } from './retro';

/** Emulador que vai abrir o jogo, na mesma ordem do processo principal (retroLaunch.resolveEmulator). */
export function emulatorFor(data: RetroData, game: RetroGame, requested?: string | null) {
  const cfg = data.systems[game.system], serving = data.emulators.filter(e => e.systems.includes(game.system));
  return (requested ? [requested] : [game.emulator, cfg?.emulator, cfg?.alt]).map(id => serving.find(e => e.id === id)).find(Boolean);
}

export interface PadQuestion {
  id: string; emulator: string; game: string; system: string; pads: PadInUse[];
  done: () => void;
  /** Outra hora: volta a perguntar na próxima vez que o launcher abrir. */
  later: () => void;
}
let ask: ((q: PadQuestion) => void) | undefined;
/** Quem mostra a pergunta (PadsGuard). */
export function onPadQuestion(show: (q: PadQuestion) => void) { ask = show; return () => { if (ask === show) ask = undefined; }; }

const postponed = new Set<string>();
let retroOpen = false, pcOpen = false;
window.api?.onRetroRun?.(r => { retroOpen = r.phase !== 'stopped'; });
window.api?.onGameState?.(s => { pcOpen = s.phase !== 'stopped'; });

/** Há um jogo aberto, do PC ou do Retrô. */
export const gameOpen = () => retroOpen || pcOpen;

export interface EmulatorQuestion { game: string; title: string; /** true = o emulador ficou pronto: pode abrir. */ done: (go: boolean) => void }
let offerFor: ((q: EmulatorQuestion) => void) | undefined;
/** Quem mostra a pergunta (EmulatorGuard). */
export function onEmulatorQuestion(show: (q: EmulatorQuestion) => void) { offerFor = show; return () => { if (offerFor === show) offerFor = undefined; }; }

/** Falta o emulador ou o núcleo do RetroArch. A resposta vem deste PC, sem internet; com erro, segue como se nada faltasse. */
export const lacksEmulator = (target: { game: string } | { system: string }) => window.api.emulatorStoreNeeds(target).then(n => n !== 'nothing', () => false);
/** false = a pessoa desistiu, ou deixou baixando: o jogo não abre agora. */
async function settleEmulator(gameId: string, requested: string | null): Promise<boolean> {
  const data = retroNow()?.data, game = data?.games.find(g => g.id === gameId), show = offerFor;
  if (!data || !game || !show || game.kind !== 'rom' || game.missing || gameOpen() || window.api.safeMode) return true;
  // Quem escolheu "Abrir com" já tem o emulador. A internet só é consultada com a pergunta aberta.
  if (requested || !await lacksEmulator({ game: gameId })) return true;
  const go = await new Promise<boolean>(done => show({ game: gameId, title: data.meta?.[gameId]?.title ?? game.title, done }));
  if (go) await refreshRetro();
  return go;
}

const within = <T,>(work: Promise<T>, ms: number) => Promise.race([work, new Promise<undefined>(r => setTimeout(r, ms))]);

async function settlePads(gameId: string, requested: string | null) {
  const data = retroNow()?.data, game = data?.games.find(g => g.id === gameId);
  // Com um jogo aberto, "Jogar" volta para ele ou explica o que falta fechar.
  if (!data || !game || game.kind !== 'rom' || game.missing || !ask || retroOpen || pcOpen || window.api.safeMode) return;
  const emu = emulatorFor(data, game, requested);
  if (!emu || postponed.has(emu.id) || !padTargetsOf(emu.preset).length) return;
  const view = await within(window.api.retroPads(emu.id), 1500);
  if (!view?.config.on || !view.pads.length || !view.emulators.find(e => e.id === emu.id)?.ask) return;
  const show = ask;
  await new Promise<void>(done => show({ id: emu.id, emulator: emu.name, game: data.meta?.[game.id]?.title ?? game.title, system: game.system, pads: view.pads,
    done, later: () => { postponed.add(emu.id); done(); } }));
}

let opening: Promise<boolean> | undefined;
/** Responde false quando o jogo não abriu porque a pessoa desistiu ou deixou o emulador baixando. */
export function playRetro(gameId: string, emulatorId: string | null = null, resume = false): Promise<boolean> {
  return opening ??= settleEmulator(gameId, emulatorId).then(async go => {
    if (!go) return false;
    await settlePads(gameId, emulatorId).catch(() => {});
    await window.api.retroLaunch(gameId, emulatorId, resume);
    return true;
  }).finally(() => { opening = undefined; });
}
