import type { Achievement } from './types';

/** Por que a consulta ao site não deu certo. */
export type RaProblem = 'offline' | 'key' | 'user' | 'limit' | 'down' | 'answer' | 'locked';

/** O que aconteceu e o que a pessoa faz. */
export const raProblems: Record<RaProblem, string> = {
  offline: 'Sem internet. Confira a conexão e tente de novo.',
  key: 'O site não aceita a chave salva. Copie a “Web API Key” em retroachievements.org, em Configurações → Keys, e salve de novo. Ela tem 32 letras e números e não é a sua senha.',
  user: 'O site não achou esse usuário. Confira se o nome está igual ao do seu perfil no site, não o e-mail.',
  limit: 'O site pediu uma pausa, porque foram muitas consultas seguidas. Espere alguns minutos e tente de novo.',
  down: 'O site está fora do ar ou demorando demais. Não é problema na sua conta. Tente mais tarde.',
  answer: 'O site respondeu de um jeito que o launcher não entendeu. Tente mais tarde. Se continuar, atualize o launcher.',
  locked: 'O Windows não liberou a chave guardada. Digite a conta de novo.',
};
/** Problemas que se resolvem digitando a conta de novo. */
export const raAccountProblem = (p?: string) => p === 'key' || p === 'user' || p === 'locked';

// O site cria a chave com 32 letras e números, e só aceita nome com 2 a 20 (ou o código fixo de 26).
export const validRaKey = (key: string) => /^[a-z0-9]{32}$/i.test(key);
export const validRaUser = (name: string) => /^(?:[a-z0-9]{2,20}|[a-z0-9]{26})$/i.test(name);

/** Conta salva, para as Configurações: só o final do nome e se algo está fora do formato do site. */
export interface RaAccount { mask: string; wrong?: 'key' | 'user' }

// A interface recebe só estados de consulta, progresso e URLs do protocolo local.
export type RaResult =
  | { status: 'ok'; items: Achievement[]; hardcore?: number; stale?: boolean; reason?: RaProblem }
  | { status: 'error'; reason?: RaProblem }
  | { status: 'no-key' | 'disc' | 'unsupported' | 'no-match' | 'missing' | 'empty' };
