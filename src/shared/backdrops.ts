// Fundos dos jogos do PC (v1.8): o que a interface enxerga. Endereços e arquivos ficam no processo principal.
export interface BackdropOption { token: string; label: string; source: 'LaunchBox' | 'Steam' }
export interface BackdropOptions {
  items: BackdropOption[];
  /** Nome usado na busca. */
  title: string;
  /** Nada com o nome exato: são títulos parecidos. */
  similar?: boolean;
  /** A lista de fundos já foi baixada neste PC. */
  base: boolean;
  /** O que o jogo usa agora: a arte da loja, a do robô ou a escolhida pela pessoa. */
  current: 'original' | 'auto' | 'manual';
  /** A pessoa escolheu: o robô não mexe mais. */
  locked: boolean;
}
