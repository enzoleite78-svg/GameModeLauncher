// FPS pelos eventos do Windows. A permissão é pedida só quando a pessoa aperta "Ativar FPS".
export interface FpsReading { state: 'off' | 'measuring' | 'ready' | 'unavailable'; fps?: number; /** Tempo médio de um quadro. */ ms?: number; /** Último segundo em 30 partes: o quadro mais demorado de cada uma. */ graph?: number[] }
/** `relogin`: já autorizado, falta sair da conta. `leaving`: já retirado, e vale até sair da conta. */
export interface FpsAccess { state: 'unavailable' | 'off' | 'relogin' | 'ready' | 'leaving'; /** Foi o launcher que colocou, então ele pode tirar. */ ours: boolean }
export interface FpsAccessReply extends FpsAccess { /** A pessoa recusou o aviso do Windows. Não é erro. */ refused?: boolean; error?: string }
export const fpsText = {
  ask: 'O Windows só mostra o FPS dos jogos para contas autorizadas. O launcher pede essa autorização uma vez, e o aviso do Windows pode precisar de mouse ou teclado.',
  scope: 'A permissão vale para todos os programas que você abrir nesta conta, não só para o launcher.',
  relogin: 'Saia da conta do Windows e entre de novo, ou reinicie o PC, para a mudança valer.',
  notOurs: 'Esta permissão não foi colocada pelo launcher, então ele não a retira.',
} as const;
