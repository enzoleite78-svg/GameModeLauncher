import { getSettings } from './settings';
import { connectConsoleMedia, consolePlim } from './sound';

const limit = 15_000;

// Uma entrada por console. Mudança de seleção na mesma prateleira preserva a entrada atual.
export class ConsoleSound {
  private system: string | null = null;
  private cancel?: () => void;
  private media?: HTMLAudioElement;

  private enabled() {
    const { sound, consoleSound, volume } = getSettings();
    return !window.api.safeMode && sound && consoleSound && volume > 0;
  }

  private stop() {
    const cancel = this.cancel;
    this.cancel = undefined;
    cancel?.();
  }

  syncVolume() {
    // Silenciar ou desligar também interrompe um arquivo que já esteja tocando.
    if (!this.enabled()) this.stop();
  }

  enter(system: string | null, custom = false) {
    if (system === this.system) return;
    this.system = system;
    this.stop();
    if (!system || !this.enabled()) return;
    if (!custom) {
      this.cancel = consolePlim();
      return;
    }

    // O navegador decodifica o arquivo local. Cada tentativa tem seu próprio elemento e prazo.
    const media = new Audio();
    media.crossOrigin = 'anonymous';
    media.src = 'gameimg://sound/console/' + system;
    const disconnect = connectConsoleMedia(media);
    this.media = media;
    const failed = () => {
      if (this.media !== media) return;
      this.stop();
      if (this.enabled()) this.cancel = consolePlim();
    };
    const ended = () => { if (this.media === media) this.stop(); };
    const timer = setTimeout(ended, limit);
    media.addEventListener('error', failed);
    media.addEventListener('ended', ended);
    this.cancel = () => {
      this.media = undefined;
      clearTimeout(timer);
      media.removeEventListener('error', failed);
      media.removeEventListener('ended', ended);
      disconnect();
      media.pause();
      media.removeAttribute('src');
      media.load();
    };
    void media.play().catch(failed);
  }
}
