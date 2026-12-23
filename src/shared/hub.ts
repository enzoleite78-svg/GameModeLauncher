// O que a pessoa marcou no GameModeHub para fazer na próxima abertura (v1.8). São só pedidos: o login é sempre feito aqui, nunca no Hub.
export const hubTodos = ['steam', 'google', 'ra', 'grid', 'retro'] as const;
export type HubTodo = typeof hubTodos[number];
/** Ignora nomes desconhecidos e repetidos. undefined = o Hub não falou de contas. */
export const hubTodoList = (value: unknown): HubTodo[] | undefined => Array.isArray(value) ? hubTodos.filter(t => value.includes(t)) : undefined;
