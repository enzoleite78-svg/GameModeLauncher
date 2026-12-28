// Permissão para ver o FPS: o grupo "Usuários de log de desempenho" do Windows, só com o "sim" da pessoa e reversível.
// Antes de pedir, fica anotado que foi o launcher. O comando é fixo; só entra o SID, lido do próprio Windows.
import path from 'node:path';
import { fpsText, type FpsAccess as Access, type FpsAccessReply } from '../shared/fps';
import { dropFile, readJson, writeJson } from './jsonFile';
import { currentAccount, groupMembers, inToken, powershell, runAndWait, type RunResult } from './native/account';

export const LOG_USERS = 'S-1-5-32-559', ADMINS = 'S-1-5-32-544';
/** Contas de pessoas: deste PC ou de domínio (5-21) e as do Entra (12-1). */
const PERSON = /^S-1-(?:5-21|12-1)(?:-\d{1,10}){4}$/;
/** O módulo vem da pasta do Windows: variáveis da conta não trocam o que roda como administrador. */
export function accessCommand(action: 'Add' | 'Remove', sid: string) {
  if (!PERSON.test(sid)) throw new Error('Conta não reconhecida.');
  return `-NoProfile -NonInteractive -Command "try { Import-Module ([Environment]::SystemDirectory + '\\WindowsPowerShell\\v1.0\\Modules\\Microsoft.PowerShell.LocalAccounts') -ErrorAction Stop; ` +
    `Microsoft.PowerShell.LocalAccounts\\${action}-LocalGroupMember -SID '${LOG_USERS}' -Member '${sid}' -ErrorAction Stop; exit 0 } catch { exit 1 }"`;
}

interface System { account(): { sid: string; trusted: boolean } | undefined; inToken(group: string): boolean; members(group: string): string[] | undefined; run(parameters: string): Promise<RunResult> }
const windows: System = { account: currentAccount, inToken, members: groupMembers, run: parameters => runAndWait('runas', powershell, parameters) };

/** Capturas e testes: a pessoa aceita, mas nenhum aviso aparece e nada muda no Windows. */
export function pretendSystem(): System {
  const sid = 'S-1-5-21-1-1-1-1001', members: string[] = [];
  return { account: () => ({ sid, trusted: true }), inToken: () => false, members: () => [...members],
    run: async parameters => { members.length = 0; if (parameters.includes('Add-LocalGroupMember')) members.push(sid); return 'ok'; } };
}

/** Tempo em que o Windows ainda pode concluir um pedido, mesmo que o launcher feche no meio. O aviso dele some sozinho bem antes. */
const PENDING = 10 * 60_000;

export class FpsAccess {
  private busy = false;
  private file: string;
  constructor(dir: string, private system: System = windows) { this.file = path.join(dir, 'fps-permissao.json'); }

  private look() {
    const account = this.system.account();
    const member = account && this.system.members(LOG_USERS)?.includes(account.sid);
    const note = readJson<{ sid?: string; asked?: number }>(this.file), ours = !!account && note?.sid === account.sid, age = Date.now() - (note?.asked ?? -Infinity);
    return { account, member, ours, pending: this.busy || age >= 0 && age < PENDING };
  }
  state(): Access {
    const { account, member, ours, pending } = this.look();
    if (!account || member === undefined) return { state: 'unavailable', ours: false };
    // Tirada por fora: se alguém puser de novo, já não fomos nós. Sem conseguir apagar, tenta na próxima.
    if (ours && !member && !pending) try { dropFile(this.file); } catch { /* fica para a próxima */ }
    // Launcher aberto como administrador também pode ler.
    const now = this.system.inToken(LOG_USERS) || this.system.inToken(ADMINS);
    return { state: member ? now ? 'ready' : 'relogin' : this.system.inToken(LOG_USERS) ? 'leaving' : now ? 'ready' : 'off', ours: ours && member };
  }
  enable() { return this.once(async () => {
    const { account, member } = this.look();
    if (!account || member === undefined) return this.fail('O Windows não deixou conferir esta conta.');
    if (member) return this.state();
    if (!account.trusted) return this.fail('O launcher foi aberto com outra conta. Abra na sua e tente de novo.');
    const command = accessCommand('Add', account.sid);
    // Anotado antes: se o PC cair no meio, ainda dá para desfazer.
    writeJson(this.file, { sid: account.sid, asked: Date.now() });
    return this.finish(await this.system.run(command), true);
  }); }
  disable() { return this.once(async () => {
    const { account, member, ours } = this.look();
    if (!account || member === undefined) return this.fail('O Windows não deixou conferir esta conta.');
    if (!ours) return this.fail(fpsText.notOurs);
    if (!account.trusted) return this.fail('O launcher foi aberto com outra conta. Abra na sua e tente de novo.');
    if (!member) { dropFile(this.file); return this.state(); }
    return this.finish(await this.system.run(accessCommand('Remove', account.sid)), false);
  }); }

  /** Vale o que o Windows mostra depois, não o que o comando respondeu. */
  private finish(result: RunResult, wanted: boolean): FpsAccessReply {
    // Outra pessoa pode ter dado a permissão enquanto o aviso estava aberto.
    if (wanted && (result === 'refused' || result === 'failed')) {
      dropFile(this.file);
      return result === 'refused' ? { ...this.state(), refused: true } : this.fail('O Windows não fez a mudança.');
    }
    const { account, member, ours } = this.look();
    // Sem conseguir conferir, ou se o Windows ainda pode concluir, a anotação fica.
    if (member === false && result !== 'slow') dropFile(this.file);
    // Respondido: a anotação deixa de ser um pedido em aberto.
    else if (member && ours) writeJson(this.file, { sid: account!.sid });
    if (member === wanted) return this.state();
    return result === 'refused' ? { ...this.state(), refused: true } : this.fail(result === 'slow' ? 'O Windows ainda não respondeu. Confira de novo daqui a pouco.' : 'O Windows não fez a mudança.');
  }
  private fail(error: string): FpsAccessReply { return { ...this.state(), error }; }
  private async once(work: () => Promise<FpsAccessReply>): Promise<FpsAccessReply> {
    if (this.busy) return this.fail('Já existe um pedido aberto.');
    this.busy = true;
    try { return await work(); } catch { return this.fail('Não foi possível pedir a permissão.'); } finally { this.busy = false; }
  }
}
