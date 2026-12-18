// Parser do formato KeyValues em texto da Valve (.vdf / .acf).

export type VdfNode = { [key: string]: string | VdfNode };

export function parseVdf(text: string): VdfNode {
  let i = 0;
  const n = text.length;

  const space = (c: string) => /\s/.test(c);
  const skip = () => {
    while (i < n) {
      const c = text[i];
      if (space(c)) i++;
      else if (c === '/' && text[i + 1] === '/') {
        while (i < n && text[i] !== '\n') i++;
      } else break;
    }
  };

  const quoted = (): string => {
    i++; // abre aspas
    let out = '';
    while (i < n) {
      const c = text[i];
      if (c === '\\' && i + 1 < n) {
        const nx = text[i + 1];
        out += nx === 'n' ? '\n' : nx === 't' ? '\t' : nx;
        i += 2;
        continue;
      }
      if (c === '"') {
        i++;
        return out;
      }
      out += c;
      i++;
    }
    throw new SyntaxError('Texto VDF sem aspas de fechamento');
  };

  const bare = (): string => {
    const start = i;
    while (i < n && !space(text[i]) && !'{}"'.includes(text[i])) i++;
    if (i === start) throw new SyntaxError('Token VDF ausente');
    return text.slice(start, i);
  };

  const token = () => (text[i] === '"' ? quoted() : bare());

  const object = (nested = false): VdfNode => {
    const obj: VdfNode = {};
    for (;;) {
      skip();
      if (i >= n) {
        if (nested) throw new SyntaxError('Bloco VDF incompleto');
        return obj;
      }
      if (text[i] === '}') {
        if (!nested) throw new SyntaxError('Fechamento VDF inesperado');
        i++;
        return obj;
      }
      const key = token();
      skip();
      if (text[i] === '{') {
        i++;
        obj[key] = object(true);
      } else {
        obj[key] = token();
      }
    }
  };

  return object();
}

/** Acesso por caminho, sem diferenciar maiúsculas/minúsculas (a Steam mistura). */
export function vget(node: VdfNode | string | undefined, ...path: string[]): VdfNode | string | undefined {
  let cur: VdfNode | string | undefined = node;
  for (const part of path) {
    if (!cur || typeof cur === 'string') return undefined;
    const lower = part.toLowerCase();
    const key = Object.keys(cur).find((k) => k.toLowerCase() === lower);
    cur = key === undefined ? undefined : cur[key];
  }
  return cur;
}

export function vobj(node: VdfNode | string | undefined, ...path: string[]): VdfNode | undefined {
  const v = vget(node, ...path);
  return v && typeof v === 'object' ? v : undefined;
}

export function vstr(node: VdfNode | string | undefined, ...path: string[]): string | undefined {
  const v = vget(node, ...path);
  return typeof v === 'string' ? v : undefined;
}
