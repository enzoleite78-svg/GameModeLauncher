// Fundo da Biblioteca do modo PC: o padrão, uma cor, um papel de parede desenhado pelo launcher ou um vídeo ou uma foto da pessoa.

/** Cada cor tem a versão do tema escuro e a do claro, sempre com contraste para os textos. */
export const backgroundColors = {
  grafite: { name: 'Grafite', dark: '#1c2128', light: '#dfe3e8' },
  noite: { name: 'Azul-noite', dark: '#10203f', light: '#d3e0f7' },
  oceano: { name: 'Oceano', dark: '#0b3a4a', light: '#c9e8f0' },
  floresta: { name: 'Floresta', dark: '#12382a', light: '#cfeadb' },
  oliva: { name: 'Oliva', dark: '#33380f', light: '#e6e9bf' },
  cafe: { name: 'Café', dark: '#3a271c', light: '#eddccb' },
  telha: { name: 'Telha', dark: '#57230f', light: '#f8d8c4' },
  vinho: { name: 'Vinho', dark: '#4a1026', light: '#f6d0db' },
  ameixa: { name: 'Ameixa', dark: '#3b1650', light: '#e8d5f3' },
  indigo: { name: 'Índigo', dark: '#282466', light: '#dad9f8' },
} as const;

/** Desenhados em lib/libraryPapers.ts. */
export const backgroundPapers = {
  triangulos: 'Triângulos', quadrados: 'Quadrados', hexagonos: 'Hexágonos', ondas: 'Ondas', faixas: 'Faixas',
  circulos: 'Círculos', cubos: 'Cubos', confete: 'Confete', montanhas: 'Montanhas', prisma: 'Prisma',
} as const;

export type ColorId = keyof typeof backgroundColors;
export type PaperId = keyof typeof backgroundPapers;
export type LibraryBackground = 'default' | 'video' | 'photo' | `cor-${ColorId}` | `papel-${PaperId}`;

export const backgroundColor = (id: string) => id.startsWith('cor-') && Object.hasOwn(backgroundColors, id.slice(4)) ? id.slice(4) as ColorId : undefined;
export const backgroundPaper = (id: string) => id.startsWith('papel-') && Object.hasOwn(backgroundPapers, id.slice(6)) ? id.slice(6) as PaperId : undefined;
export const validBackground = (v: unknown): v is LibraryBackground =>
  typeof v === 'string' && (v === 'default' || v === 'video' || v === 'photo' || !!backgroundColor(v) || !!backgroundPaper(v));

/** O que a interface sabe do vídeo ou da foto: um código sorteado e o nome. O caminho fica no processo principal. */
export interface LibraryFile { id: string; name: string; /** O arquivo não está mais no lugar. */ missing?: boolean }
