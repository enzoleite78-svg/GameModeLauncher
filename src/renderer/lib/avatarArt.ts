// Criador de avatares: desenha símbolo, fundo e moldura em um canvas. Os símbolos vêm da fonte do Windows.
export const SYMBOLS = ['A', '🚀', '🎮', '🕹️', '👾', '👽', '🤖', '👻', '💀', '🎃', '🐉', '🦖', '🦊', '🐺', '🐱', '🐶', '🦁', '🐯', '🐼', '🐸',
  '🦉', '🦅', '🐧', '🦈', '🐙', '🦄', '🐝', '🦋', '🐢', '🐍', '⚔️', '🛡️', '🏹', '🔮', '🧙', '🥷', '🦸', '🧛', '👑', '💎',
  '🏆', '⚡', '🔥', '❄️', '🌙', '⭐', '☄️', '🪐', '🌈', '🍀', '🌵', '🍄', '⚽', '🏀', '🏎️', '🎸', '🎧', '🎲', '🧩', '☕'] as const;

export const BACKGROUNDS = [['#7b5cff', '#2a1a73'], ['#ff6aa8', '#7a1f6b'], ['#ff8a4c', '#a3273f'], ['#ffd34d', '#c9731a'], ['#4be08d', '#0f6b57'],
  ['#35d6cf', '#0f5f86'], ['#56a8ff', '#1f3fa6'], ['#5ce4ff', '#5a3fd6'], ['#ff5c5c', '#6d1226'], ['#8d9bb3', '#2b3446'], ['#2b2f42', '#0a0c14'], ['#ffffff', '#b9c4d6']] as const;

export const PATTERNS = { degrade: 'Degradê', liso: 'Liso', raios: 'Raios', pontos: 'Pontos', listras: 'Listras', espaco: 'Espaço' } as const;
export const FRAMES = { sem: 'Sem moldura', anel: 'Anel claro', cor: 'Anel colorido', neon: 'Neon' } as const;
export const INKS = { cor: 'Colorido', branco: 'Branco', preto: 'Preto' } as const;
export const SIZES = { p: 'Pequeno', m: 'Médio', g: 'Grande' } as const;

export interface AvatarSpec {
  symbol: string; background: number;
  pattern: keyof typeof PATTERNS; frame: keyof typeof FRAMES; ink: keyof typeof INKS; size: keyof typeof SIZES;
}

const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
export const randomAvatar = (): AvatarSpec => ({
  symbol: pick(SYMBOLS), background: Math.floor(Math.random() * BACKGROUNDS.length),
  pattern: pick(Object.keys(PATTERNS) as AvatarSpec['pattern'][]), frame: pick(Object.keys(FRAMES) as AvatarSpec['frame'][]),
  ink: Math.random() < .75 ? 'cor' : 'branco', size: 'm',
});

export function drawAvatar(canvas: HTMLCanvasElement, spec: AvatarSpec, initial: string) {
  const n = canvas.width, half = n / 2, x = canvas.getContext('2d')!;
  const [light, dark] = BACKGROUNDS[spec.background];
  x.clearRect(0, 0, n, n);
  x.fillStyle = light;
  if (spec.pattern !== 'liso') {
    const g = x.createLinearGradient(0, 0, n, n);
    g.addColorStop(0, light); g.addColorStop(1, dark);
    x.fillStyle = g;
  }
  x.fillRect(0, 0, n, n);
  x.fillStyle = 'rgba(255,255,255,.16)';
  if (spec.pattern === 'raios') for (let i = 0; i < 12; i++) {
    x.beginPath(); x.moveTo(half, half); x.arc(half, half, n, i * Math.PI / 6, (i + .5) * Math.PI / 6); x.fill();
  }
  if (spec.pattern === 'pontos') for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
    x.beginPath(); x.arc((c + (r % 2 ? 1 : .5)) * n / 8, (r + .5) * n / 8, n * .017, 0, 7); x.fill();
  }
  if (spec.pattern === 'listras') for (let i = -8; i < 9; i += 2) {
    x.beginPath(); x.moveTo(i * n / 8, 0); x.lineTo((i + 1) * n / 8, 0); x.lineTo((i + 9) * n / 8, n); x.lineTo((i + 8) * n / 8, n); x.fill();
  }
  if (spec.pattern === 'espaco') {
    const night = x.createRadialGradient(half, half, 0, half, half, n * .7);
    night.addColorStop(0, 'transparent'); night.addColorStop(1, 'rgba(4,5,18,.8)');
    x.fillStyle = night; x.fillRect(0, 0, n, n);
    x.fillStyle = '#fff';
    // Posições fixas: a prévia e a imagem gravada saem iguais.
    for (let i = 0; i < 46; i++) { x.globalAlpha = .35 + (i % 5) * .14; x.beginPath(); x.arc((i * 197 % 499) / 499 * n, (i * 331 % 503) / 503 * n, n * (.003 + (i % 4) * .0017), 0, 7); x.fill(); }
    x.globalAlpha = 1;
  }

  const layer = document.createElement('canvas');
  layer.width = layer.height = n;
  const y = layer.getContext('2d')!;
  const text = spec.symbol === 'A' ? initial : spec.symbol;
  const scale = { p: .42, m: .52, g: .64 }[spec.size];
  y.font = `800 ${Math.round(n * scale)}px 'Segoe UI Variable Display', 'Segoe UI', 'Segoe UI Emoji', sans-serif`;
  y.textAlign = 'center';
  y.fillStyle = spec.ink === 'preto' ? '#10131c' : '#fff';
  // Centraliza pelo desenho real, não pela linha de base da fonte.
  const m = y.measureText(text);
  y.fillText(text, half + (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2, half + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  if (spec.ink !== 'cor') { y.globalCompositeOperation = 'source-in'; y.fillRect(0, 0, n, n); }
  x.save();
  x.shadowColor = 'rgba(0,0,0,.4)'; x.shadowBlur = n * .035; x.shadowOffsetY = n * .015;
  x.drawImage(layer, 0, 0);
  x.restore();

  if (spec.frame !== 'sem') {
    x.save();
    x.lineWidth = n * .045;
    x.strokeStyle = spec.frame === 'cor' ? light : '#fff';
    if (spec.frame === 'neon') { x.shadowColor = light; x.shadowBlur = n * .07; }
    for (let i = 0; i < (spec.frame === 'neon' ? 3 : 1); i++) { x.beginPath(); x.arc(half, half, half - n * .045, 0, 7); x.stroke(); }
    x.restore();
  }
}
