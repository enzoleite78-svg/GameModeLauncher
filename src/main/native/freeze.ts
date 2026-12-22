import { dll } from './dll';

// Congela e descongela processos pela API pública de depuração do ntdll, a mesma usada por gerenciadores
// de tarefas. Nada é escrito na memória do jogo. Acesso negado (jogo protegido) só deixa de congelar.
const nt = dll('ntdll');
const kernel = dll('kernel32');
const suspendProcess = nt?.('NtSuspendProcess', 'int', 'uintptr_t');
const resumeProcess = nt?.('NtResumeProcess', 'int', 'uintptr_t');
const open = kernel?.('OpenProcess', 'uintptr_t', 'uint32', 'int', 'uint32');
const close = kernel?.('CloseHandle', 'int', 'uintptr_t');
const PROCESS_SUSPEND_RESUME = 0x0800;

function change(pid: number, call: typeof suspendProcess) {
  if (!call || !open || !close || !pid || pid === process.pid) return false;
  const handle = open(PROCESS_SUSPEND_RESUME, 0, pid);
  if (!handle) return false;
  try { return call(handle) >= 0; } finally { close(handle); }
}
export const suspendPid = (pid: number) => change(pid, suspendProcess);
export const resumePid = (pid: number) => change(pid, resumeProcess);
