// O guardião do Modo Console: um roteiro que só usa programas do Windows. Ele abre o launcher no lugar da área de
// trabalho e devolve a área de trabalho quando o launcher sai, cai, trava ou não abre. Nunca arma nada: só desarma.
//
// Recados em `preparo/console/` (o guardião apaga todos no começo de cada entrada, menos `entradas`):
//   vivo        launcher  a interface apareceu; o número dentro muda a cada 10 s
//   reiniciar   launcher  abra-me de novo
//   desligando  launcher  o PC está reiniciando, desligando ou saindo da conta
//   barra       os dois   a área de trabalho já voltou: o guardião não abre outra nem mexe no Shell
//   fim         guardião  o launcher saiu: o vigia pode parar
//   entradas    guardião  uma linha por entrada; o launcher apaga quando a sessão do modo termina bem ou o "sempre" é ligado
import path from 'node:path';

export const WINLOGON = 'Software\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon';
export const SESSION_ARG = '--sessao-console';
export const marks = { alive: 'vivo', again: 'reiniciar', leaving: 'desligando', desktop: 'barra', end: 'fim', entries: 'entradas' } as const;
export const GUARD = 'gml.cmd';
const KEY = `"HKCU\\${WINLOGON}"`;
const TAIL = `\\preparo\\${GUARD}`;
/** Só um roteiro inteiro termina com este número. Acima do 9009 do cmd ("comando não encontrado"). */
const DONE = 9999;

export interface GuardTools { cmd: string; reg: string; explorer: string; tasklist: string; find: string; ping: string; chcp: string }
export function windowsTools(root: string): GuardTools {
  const at = (name: string) => path.win32.join(root, 'System32', name);
  return { cmd: at('cmd.exe'), reg: at('reg.exe'), explorer: path.win32.join(root, 'explorer.exe'), tasklist: at('tasklist.exe'), find: at('find.exe'), ping: at('ping.exe'), chcp: at('chcp.com') };
}

/**
 * O valor Shell. O primeiro comando apaga o próprio valor, sem depender de nenhum arquivo nosso: mesmo sem a pasta do
 * launcher, a próxima entrada é normal. Sem o guardião, ou com ele vazio ou cortado, abre a área de trabalho.
 * Sem espaços à toa: ver safeShell.
 */
export function shellValue(tools: Pick<GuardTools, 'cmd' | 'reg'>, guard: string) {
  return `${tools.cmd} /d /c ${tools.reg.replace(/\.exe$/i, '')} delete ${KEY} /v Shell /f&call "${guard}"&if not errorlevel ${DONE} explorer`;
}
/** Vírgula separa programas nesse valor, % e ^ mudam no cmd e um valor longo demais poderia ser cortado. */
export function safeShell(value: string) { return value.length < 260 && !/[,%^\r\n]/.test(value); }
export const isOurs = (value: string | null) => !!value && value.toLowerCase().includes(`${TAIL}"`);

/** Um caminho dentro do roteiro: entre aspas e sem virar variável. */
export const quoted = (file: string) => `"${file.replace(/%/g, '%%')}"`;

export function guardScript(tools: GuardTools, launcher: string, args = `--console ${SESSION_ARG}`) {
  const t = Object.fromEntries(Object.entries(tools).map(([k, v]) => [k, quoted(v)])) as unknown as GuardTools;
  const app = quoted(launcher), m = Object.fromEntries(Object.entries(marks).map(([k, v]) => [k, `"%D%${v}"`])) as Record<keyof typeof marks, string>;
  const sleep = (seconds: number) => `call ${t.ping} -n ${seconds + 1} 127.0.0.1 >nul`;
  return [
    '@echo off',
    'rem Modo Console do GameModeLauncher. Devolve a area de trabalho se o launcher sair, cair, travar ou nao abrir.',
    'setlocal EnableExtensions DisableDelayedExpansion',
    // A última linha existe? Um roteiro cortado não abre nada: a linha do Shell abre a área de trabalho.
    'call :inteiro 2>nul || exit /b 1',
    `call ${t.chcp} 65001 >nul 2>&1`,
    'set "D=%~dp0console\\"',
    'if "%~1"=="--teste" goto teste',
    'if "%~1"=="--vigia" goto vigia',
    'title Modo Console - não feche esta janela',
    // O valor Shell já se apagou; aqui confere.
    'call :limpa',
    `del /q ${m.alive} ${m.again} ${m.leaving} ${m.desktop} ${m.end} >nul 2>&1`,
    `>>${m.entries} echo x`,
    `if not exist ${app} goto fim`,
    'echo Abrindo o launcher...',
    'echo.',
    'echo Não feche esta janela: ela traz a área de trabalho de volta quando o launcher sair.',
    `start "" /i /b ${t.cmd} /d /c call "%~f0" --vigia`,
    ':abre',
    `del /q ${m.alive} ${m.again} >nul 2>&1`,
    `start "" /i /b /wait ${app} ${args} >nul 2>&1`,
    `if exist ${m.desktop} goto fim`,
    `if exist ${m.leaving} goto desliga`,
    // Troca de perfil e restauração: o launcher pediu para ser aberto de novo.
    `if exist ${m.again} goto abre`,
    ':fim',
    `>${m.end} echo.`,
    `call :area&&exit /b ${DONE}`,
    'exit /b 1',
    '',
    'rem O Windows esta fechando: abrir o Explorer agora atrapalharia. Se em um minuto nao fechou, a pessoa desistiu.',
    ':desliga',
    'set /a N=0',
    ':desliga1',
    sleep(2),
    'set /a N+=1',
    `if exist ${m.leaving} if %N% lss 30 goto desliga1`,
    `del /q ${m.leaving} >nul 2>&1`,
    'goto fim',
    '',
    'rem Conta voltas, nao horas: suspender o PC para o vigia e o launcher juntos.',
    ':vigia',
    'set /a N=0',
    'set "V=ausente"',
    ':vigia1',
    sleep(10),
    `if exist ${m.end} exit /b 0`,
    `if exist ${m.desktop} exit /b 0`,
    'set "A=ausente"',
    `if exist ${m.alive} set /p A=<${m.alive}`,
    'set /a N+=1',
    'if not "%A%"=="%V%" set /a N=0',
    `if exist ${m.leaving} set /a N=0`,
    'set "V=%A%"',
    // 90 s para a interface aparecer; depois, 60 s sem sinal de vida.
    'set /a L=6',
    'if "%V%"=="ausente" set /a L=9',
    'if %N% lss %L% goto vigia1',
    'call :area',
    'exit /b 0',
    '',
    ':area',
    `if exist ${m.desktop} exit /b 0`,
    'call :limpa',
    `>${m.desktop} echo.`,
    'for %%i in (1 2 3) do call :explorer %%i',
    'exit /b 0',
    '',
    'rem Um explorer.exe aberto pode ser so uma janela de pastas: a primeira chamada acontece sempre.',
    ':explorer',
    `if not "%1"=="1" call ${t.tasklist} /nh /fi "imagename eq explorer.exe" /fi "username eq %USERDOMAIN%\\%USERNAME%" 2>nul | ${t.find} /i "explorer.exe" >nul && exit /b 0`,
    `start "" /i /b ${t.explorer}`,
    sleep(5),
    'exit /b 0',
    '',
    'rem Tira so o valor que e nosso.',
    ':limpa',
    `call ${t.reg} query ${KEY} /v Shell 2>nul | ${t.find} /i "${TAIL}" >nul && call ${t.reg} delete ${KEY} /v Shell /f >nul 2>&1`,
    'exit /b 0',
    '',
    'rem Ensaio antes de armar: nao muda nada.',
    ':teste',
    `call ${t.reg} query "HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion" >nul 2>&1 || exit /b 1`,
    `if not exist ${app} exit /b 2`,
    'exit /b 77',
    '',
    ':inteiro',
    'exit /b 0',
    '',
  ].join('\r\n');
}
