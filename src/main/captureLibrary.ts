import type { GridSource } from './gridArt';
import type { ImageService } from './images';
import type { Game, LibraryPayload, UserData } from '../shared/types';
import path from 'node:path';
import { SYSTEMS, type RetroGame } from '../shared/retro';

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
export function captureLibrary(count = 1500) {
  const covers = [413150, 620, 570940, 270880, 367520, 646570, 105600, 1145360,
    1245620, 1086940, 292030, 1091500, 400, 440, 632360, 588650, 294100, 2795090];
  const now = Math.floor(Date.now() / 1000);
  const userData: UserData = { favorites: [], progress: {} };
  const games = Array.from({ length: count }, (_, i): Game => {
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

export function capturePcCount(value: string | undefined) {
  return value === '50' || value === '2000' || value === '10000' ? Number(value) : undefined;
}

// Entradas válidas para a estante, com caminhos fictícios. O ensaio não cria nem varre arquivos de ROM.
export function captureRetroLibrary(root: string): RetroGame[] {
  const consoles = SYSTEMS.filter(system => system.id !== 'ports');
  return Array.from({ length: 5000 }, (_, i) => {
    const system = consoles[i % consoles.length].id;
    const file = path.join(root, system, `${i + 1}.rom`);
    return { id: `r${i.toString(16).padStart(12, '0')}`, kind: 'rom', system,
      title: `Jogo retrô ${String(i + 1).padStart(4, '0')}`, tags: [], path: file, files: [file],
      size: 1024, mtime: 1, added: Date.UTC(2026, 0, 2), missing: false, hidden: false, emulator: null, cover: null };
  });
}

// A mesma paleta reproduzível serve à grade e à Home durante a medição sem rede.
export function capturePerformanceImage(url: URL) {
  const [, id, kind] = url.pathname.split('/');
  if (url.hostname !== 'steam' || !/^\d+$/.test(id) || kind === 'logo') return new Response(null, { status: 404 });
  const [w, h] = kind === 'hero' ? [960, 360] : kind === 'header' ? [460, 215] : [300, 450];
  const hue = Number(id) % 360;
  return new Response(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="hsl(${hue} 61% 37%)"/><stop offset="1" stop-color="#11192c"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><circle cx="${w * .64}" cy="${h * .28}" r="${h * .2}" fill="#fff" opacity=".16"/><path d="M0 ${h} L${w * .6} ${h * .35} ${w} ${h * .75} V${h}Z" fill="#101b33" opacity=".75"/></svg>`,
    { headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'max-age=86400' } });
}
