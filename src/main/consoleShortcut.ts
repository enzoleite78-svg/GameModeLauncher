// O ícone "Modo Console" da área de trabalho: um atalho para o launcher instalado, com um argumento que só abre a pergunta.
// O que vale é o arquivo: nada é lembrado à parte, e o launcher não recria o que a pessoa apagou.
import fs from 'node:fs';
import path from 'node:path';
import { SESSION_ARG } from './consoleGuard';
import { dropFile } from './jsonFile';

export const ASK_ARG = '--modo-console';
/** Ao reabrir o launcher, a pergunta não se repete. */
export const withoutAsk = (args: readonly string[]) => args.filter(a => a !== ASK_ARG);
/** Qualquer programa pode abrir o launcher com este argumento: ele nunca reinicia nada, e o que vier junto é ignorado. */
export const wantsAsk = (args: readonly string[]) => args.includes(ASK_ARG) && !args.includes(SESSION_ARG);

export interface ShortcutLink { target: string; args?: string }
export interface ShortcutOptions {
  /** A área de trabalho de verdade, que pode estar no OneDrive. */
  desktop(): string;
  exe: string; icon: string;
  /** Pasta nossa, para montar o atalho antes de levá-lo. */
  dir: string;
  read(file: string): ShortcutLink;
  write(file: string, link: { target: string; args: string; cwd: string; description: string; icon: string; iconIndex: number }): boolean;
}
const NAME = 'Modo Console.lnk';
const OTHER = 'Já existe um arquivo “Modo Console” na área de trabalho que não é deste launcher. Mude o nome dele para usar esta opção.';
const same = (a: string, b: string) => path.win32.normalize(a).toLowerCase() === path.win32.normalize(b).toLowerCase();

export class ConsoleShortcut {
  constructor(private o: ShortcutOptions) {}
  private get file() { return path.join(this.o.desktop(), NAME); }
  private look(): 'none' | 'ours' | 'other' {
    try { if (!fs.lstatSync(this.file).isFile()) return 'other'; }
    catch (error) { return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'none' : 'other'; }
    try { const link = this.o.read(this.file); return same(link.target, this.o.exe) && link.args?.trim() === ASK_ARG ? 'ours' : 'other'; } catch { return 'other'; }
  }
  state(): { on: boolean; reason: string | null } {
    const found = this.look();
    return { on: found === 'ours', reason: found === 'other' ? OTHER : null };
  }
  set(on: boolean) {
    const found = this.look();
    if (!on) {
      if (found !== 'ours') return;
      try { fs.unlinkSync(this.file); } catch { throw new Error('O Windows não deixou tirar o ícone. Tente de novo.'); }
      return;
    }
    if (found === 'ours') return;
    if (found === 'other') throw new Error(OTHER);
    const temp = path.join(this.o.dir, 'atalho.lnk');
    try {
      fs.mkdirSync(this.o.dir, { recursive: true });
      dropFile(temp);
      if (!this.o.write(temp, { target: this.o.exe, args: ASK_ARG, cwd: path.dirname(this.o.exe), description: 'Reiniciar o PC direto no launcher', icon: this.o.icon, iconIndex: 0 })) throw new Error();
      // Nunca por cima: outro arquivo pode ter surgido com esse nome.
      fs.copyFileSync(temp, this.file, fs.constants.COPYFILE_EXCL);
    } catch (error) {
      throw new Error((error as NodeJS.ErrnoException).code === 'EEXIST' ? OTHER : 'Não consegui criar o ícone na área de trabalho. Tente de novo.');
    } finally { try { dropFile(temp); } catch { /* Só um rascunho. */ } }
    if (this.look() !== 'ours') throw new Error('O ícone não ficou como deveria. Tente de novo.');
  }
}
