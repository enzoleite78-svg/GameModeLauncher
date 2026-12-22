// Formato da caixa de cada console na vitrine: proporção, espessura, cor do plástico e faixa da lombada.
// Medidas e cores da tabela STYLE do BoxShelf (GPL-3.0, app.js e systems-extra.js).
export interface BoxShape { ratio: number; depth: number; edge: number; color: string; side: string; ink: string; band: string; bandInk: string; label: string }
const box = (ratio: number, depth: number, edge: number, color: string, side: string, ink: string, band: string, bandInk: string, label: string): BoxShape =>
  ({ ratio, depth, edge, color, side, ink, band, bandInk, label });
const W = '#ffffff';
const shapes: Record<string, BoxShape> = {
  ps1: box(1.136, .073, .02, '#121216', '#08080a', W, '#0a0a0c', W, 'PS'),
  ps2: box(.711, .104, .03, '#0f1d55', '#0a1440', W, '#0f1d55', '#dfe6ff', 'PS2'),
  ps3: box(.787, .1, .03, '#203553', '#16263f', W, '#0c0d10', W, 'PS3'),
  psp: box(.589, .14, .03, '#101014', '#07070a', '#e8e8f0', '#0a0a0d', W, 'PSP'),
  vita: box(.69, .12, .03, '#0d1220', '#070a12', W, '#1a2a6a', W, 'VITA'),
  xbox: box(.711, .104, .022, '#141614', '#0a0c0a', '#e8f2e4', '#2f8f1f', W, 'XBOX'),
  x360: box(.711, .104, .018, '#1a7f1a', '#0f5a12', W, '#107c10', W, 'X360'),
  gc: box(.712, .105, .022, '#16161b', '#0b0b0e', '#e8e8f0', '#2c2c35', '#c3c3cf', 'GCN'),
  wii: box(.711, .104, .03, '#f2f3f5', '#d9dbe0', '#4a4f58', W, '#8e949e', 'Wii'),
  wiiu: box(.711, .104, .03, '#1d8fd1', '#146ea6', W, W, '#1d8fd1', 'Wii U'),
  switch: box(.612, .096, .035, '#d8101f', '#a30a16', W, '#d8101f', W, 'SW'),
  n3ds: box(1.107, .089, .03, '#f4f4f6', '#dcdde2', '#3a3d45', W, '#d40f2a', '3DS'),
  nds: box(1.107, .111, .03, '#f4f4f6', '#dcdde2', '#3a3d45', W, '#3a3d45', 'DS'),
  nes: box(.71, .21, .012, '#16161a', '#0c0c0f', W, '#111114', '#e8e8ec', 'NES'),
  snes: box(1.4, .185, .012, '#d9d9de', '#b9b9c1', '#3c3c46', '#4b3f8f', W, 'SNES'),
  n64: box(1.4, .185, .012, '#141418', '#0a0a0d', W, '#0d0d10', W, 'N64'),
  gb: box(1, .2, .012, '#cfd0c4', '#aeb0a2', '#2f3326', '#8b8c7e', W, 'GB'),
  gbc: box(1, .2, .012, '#e9e4f2', '#c9c2d8', '#3b2f52', '#6d3fa8', W, 'GBC'),
  gba: box(1, .2, .012, '#ecedf3', '#cdcfd9', '#2b2f6b', '#2b2f8f', W, 'GBA'),
  md: box(.72, .19, .03, '#16161a', '#0c0c0f', W, '#111114', W, 'MEGA'),
  sms: box(.72, .19, .03, '#f2f2f2', '#d4d4d4', '#222222', '#e2001a', W, 'SMS'),
  saturn: box(.696, .146, .02, '#141418', '#0b0b0e', W, '#0b0b0e', '#c9ccd8', 'SATURN'),
  dc: box(1.136, .073, .02, '#f4f4f4', '#d6d6d6', '#444444', W, '#f37021', 'DC'),
  pce: box(1, .073, .02, '#18181c', '#0d0d10', W, '#141414', '#ff8a00', 'PCE'),
  arcade: box(.71, .16, .012, '#16131d', '#0c0a10', W, '#1a1424', '#ff5ad1', 'ARCADE'),
  ports: box(.78, .15, .012, '#141614', '#0a0b0a', W, '#0a0b0a', '#7dff8a', 'PC'),
  pc: box(.667, .07, .015, '#1b1f27', '#11141a', '#dfe8f3', '#11141a', '#8fb4d9', 'PC'),
};
export const boxShape = (id: string): BoxShape => shapes[id] ?? shapes.pc;
