import type { GridSource } from './gridArt';
import type { ImageService } from './images';
import type { Game, LibraryPayload, UserData } from '../shared/types';

// Somente em captura com perfil temporário. As opções simuladas reutilizam imagens da Steam.
export function captureGridSource(images: ImageService): GridSource {
  return {
    async search(_, kind) {
      const [width, height] = kind === 'capsule' ? [600, 900] : kind === 'hero' ? [3840, 1240] : [800, 400];
      return [413150, 620, 570940, 367520, 105600, 1145360, 400, 440, 550].map(id => ({
        id, width, height, url: `https://cdn2.steamgriddb.com/${kind}/${id}.png`,
      }));
    },
    async image(url) {
      const [, kind, file] = new URL(url).pathname.split('/');
      return images.handle(new Request(`gameimg://steam/${parseInt(file, 10)}/${kind}`));
    },
  };
}

export function validCaptureStep(step: string) {
  return /^[a-z][a-z0-9-]{0,99}$/i.test(step) && !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(step);
}

// IDs exclusivos em memória. Reutilizar as artes de uma amostra pequena evita
// que o teste faça milhares de requisições de imagens.
export function captureLibrary() {
  const covers = [413150, 620, 570940, 270880, 367520, 646570, 105600, 1145360,
    1245620, 1086940, 292030, 1091500, 400, 440, 632360, 588650, 294100, 2795090];
  const now = Math.floor(Date.now() / 1000);
  const userData: UserData = { favorites: [], progress: {} };
  const games = Array.from({ length: 1500 }, (_, i): Game => {
    const id = `capture:${i}`;
    if (i < 8) userData.progress[id] = i % 2 ? 'paused' : 'playing';
    if (i >= 8 && i < 18) userData.favorites.push(id);
    const played = i % 5 !== 4;
    return {
      id, source: 'steam', appId: covers[i % covers.length],
      name: `Jogo de teste ${String(i + 1).padStart(4, '0')}`,
      installed: true, playtimeMin: played ? 60 + i : 0,
      lastPlayed: played ? now - i * 3600 : 0, sizeBytes: 1024 ** 3,
    };
  });
  const library: LibraryPayload = { games, steamFound: true, runningAppId: 0, profile: { name: 'Jogador', hasAvatar: false } };
  return { library, userData };
}
