// Avatares prontos: 50 ícones do dono do projeto, na ordem de public/avatars.webp (10 colunas × 5 linhas).
import type { Avatar } from './types';

export const avatarIcons = ['Órbita', 'Raio', 'Fogo', 'Foguete', 'Espada', 'Controle', 'Coroa', 'Estrela', 'Escudo', 'Crânio',
  'Gema', 'Engrenagem', 'Alvo', 'Dado', 'Poção', 'Asas', 'Tornado', 'Fantasma', 'Coração', 'Robô',
  'Troféu', 'Chave', 'Âncora', 'Bússola', 'Máscara', 'Cometa', 'Martelo', 'Fênix', 'Dragão', 'Mago',
  'Ampulheta', 'Portal', 'Moeda', 'Cogumelo', 'Tridente', 'Garra', 'Pena', 'Olho', 'Radar', 'Ninja',
  'Cacto', 'Tentáculo', 'Cristal', 'Satélite', 'Hélice', 'Capacete', 'Dardo', 'Anel', 'Nuvem', 'Portátil'] as const;

/** Os dois primeiros já existiam com nome próprio; os perfis antigos continuam válidos. */
export const iconAvatar = (index: number): Avatar => index === 0 ? 'planet' : index === 1 ? 'bolt' : `icon-${index}`;

/** Posição do ícone na folha, ou -1 quando o avatar é a foto da Steam ou uma imagem própria. */
export function avatarIndex(avatar: unknown) {
  if (avatar === 'planet') return 0;
  if (avatar === 'bolt') return 1;
  const n = typeof avatar === 'string' && /^icon-[1-9]\d?$/.test(avatar) ? Number(avatar.slice(5)) : -1;
  return n >= 2 && n < avatarIcons.length ? n : -1;
}

export const validAvatar = (avatar: unknown): avatar is Avatar => avatar === 'steam' || avatar === 'custom' || avatarIndex(avatar) >= 0;
