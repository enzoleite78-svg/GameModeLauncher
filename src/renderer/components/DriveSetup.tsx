// Ligação com o Google Drive das ROMs: chave, login, pastas e opções. A mesma parte aparece nas Configurações e no Retrô.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { DRIVE_LIMITS, type DriveBrowse, type DriveFolder } from '../../shared/driveRoms';
import { SYSTEMS, systemById } from '../../shared/retro';
import { count, refreshDrive, useDrive, useDriveAct, useFocusKeeper } from '../lib/driveRoms';
import { focusByKey } from '../lib/nav';
import { ipcMessage } from '../lib/retro';
import { sfx } from '../lib/sound';
import { ago } from './CloudSaves';
import { Modal, nav } from './Modal';
import './drive.css';

type Toast = (text: string, tone?: 'info' | 'ok' | 'warn') => void;
type Open = { kind: 'browse' } | { kind: 'login' } | { kind: 'leave' } | { kind: 'help' } | { kind: 'folder'; folder: DriveFolder };

/** O que a pessoa vai ver no navegador. Os nomes entre aspas são os das páginas do Google. */
const LOGIN_STEPS = [
  ['Entre com a conta que tem os jogos', 'A senha é digitada na página do Google. O launcher não vê.'],
  ['“O Google não verificou este app”', 'Esse aviso pode aparecer, porque o launcher ainda não passou pela verificação do Google. Se você instalou o launcher pelo GameModeHub, clique em “Avançado” e depois em “Acessar”, no fim da página.'],
  ['Deixe marcada a permissão do Google Drive', 'O Google fala do Drive inteiro, mas o launcher só lê, e só procura jogos nas pastas que você escolher.'],
  ['“Acesso bloqueado”', 'Se aparecer, o Google ainda não liberou o launcher para a sua conta. Volte aqui e cancele. Os seus saves continuam funcionando.'],
];

const KEY_STEPS = [
  ['Crie um projeto novo', 'No navegador, abra console.cloud.google.com com a conta que tem as ROMs. É de graça.'],
  ['Ative a Google Drive API', 'Em “APIs e serviços”, abra “Biblioteca”, procure “Google Drive API” e clique em “Ativar”.'],
  ['Escolha o público “Pessoal”', 'Em “Google Auth Platform”, clique em começar e preencha o nome e o seu e-mail. Se só der para usar “Externo”, abra “Público” e ponha o seu e-mail em “Usuários de teste”. Nesse caso o login vence a cada 7 dias, e é só entrar de novo.'],
  ['Crie o cliente', 'Em “Clientes”, “Criar cliente”, escolha o tipo “App para computador”.'],
  ['Baixe o arquivo na hora', 'O Google só entrega o arquivo .json completo nessa hora. Se perder, crie outro cliente. Não mande esse arquivo para ninguém.'],
  ['Escolha o arquivo aqui', 'Volte ao launcher e use “Escolher a sua chave do Google”. Depois entre no Google e marque a permissão do Drive.'],
];

export function DriveSetup({ toast }: { toast: Toast }) {
  const { view, error } = useDrive(), { busy, act } = useDriveAct(toast), [open, setOpen] = useState<Open>();
  const root = useRef<HTMLDivElement>(null);
  useFocusKeeper(root);
  const running = !!view?.scan.running;
  // A contagem da busca só interessa a quem está olhando para ela.
  useEffect(() => { if (!running) return; const t = setInterval(() => void refreshDrive(), 1500); return () => clearInterval(t); }, [running]);
  const close = () => setOpen(undefined);
  // Entrou sem ter pastas: a escolha já abre, que era o que a pessoa queria.
  const enter = () => { const first = !view?.folders.length; close(); void act('enter', () => window.api.driveRomsEnter(), 'Google Drive ligado.').then(ok => { if (ok && first) setOpen({ kind: 'browse' }); }); };
  const key = () => void act('key', () => window.api.driveRomsKey(), 'Chave guardada. Agora entre no Google.');
  const state = view?.account.state, ownKey = state === 'no-key' || !!view?.account.ownKey, scan = view?.scan;
  // Passo concluído: o foco vai para o próximo, se ainda estava aqui.
  const before = useRef(state);
  useLayoutEffect(() => {
    const was = before.current, el = document.activeElement;
    before.current = state;
    if (!was || was === state || document.querySelector('dialog[open]') || !(el === document.body || root.current?.contains(el))) return;
    focusByKey(state === 'connected' ? view?.folders.length ? 'drive-scan' : 'drive-add' : state === 'signing-in' ? 'drive-enter-cancel' : state === 'no-key' ? 'drive-key' : 'drive-enter', false);
  }, [state]);
  const found = view?.roms.length ?? 0, news = view?.roms.filter(r => r.status === 'new').length ?? 0, ask = view?.roms.filter(r => r.status === 'question').length ?? 0;
  return <div className="drive-setup" ref={root}>
    <section className="set-group" aria-label="Jogos no seu Google Drive"><h3>Jogos no seu Google Drive</h3>
      {!view ? <p className="setting-note" role="status">{error || 'Carregando…'}</p> : <>
        {state !== 'connected' && <p className="setting-note">Guarda ROMs no Google Drive? O launcher mostra esses jogos no Retrô e baixa os que você mandar instalar.</p>}
        {state === 'no-key' && <p className="setting-note">Esta cópia do launcher veio sem o login do Google. A versão instalada pelo GameModeHub já vem com ele. Se preferir, use uma chave sua.</p>}
        {(state === 'signed-out' || state === 'expired') && <>
          {(state === 'expired' || view.account.problem) && <p className="setting-note cloud-problem" role="alert">{view.account.problem ?? 'O login do Google venceu. Entre de novo para continuar.'}</p>}
          <button {...nav('drive-enter')} className="setup-line" aria-busy={busy === 'enter'} onClick={() => setOpen({ kind: 'login' })}><div className="row-text">{view.folders.length ? 'Entrar no Google' : 'Escolher a pasta dos jogos'}<small>{view.folders.length ? 'As suas pastas continuam guardadas.' : 'Primeiro você entra na sua conta do Google, no navegador.'}</small></div> <span>›</span></button></>}
        {state === 'signing-in' && <><p className="setting-note" role="status">Termine o login na página do Google que abriu no navegador.</p>
          <p className="setting-note">{view.account.ownKey ? 'Se o Google disser que o acesso foi bloqueado, abra “Google Auth Platform”, “Público”, ponha o seu e-mail em “Usuários de teste”, cancele e tente de novo.'
            : 'Apareceu “O Google não verificou este app”? Clique em “Avançado” e depois em “Acessar”. Apareceu “Acesso bloqueado”? O Google ainda não liberou o launcher para a sua conta: cancele aqui. Os seus saves continuam funcionando.'}</p>
          <button {...nav('drive-enter-cancel')} className="setup-line" onClick={() => void window.api.driveRomsCancelEnter().catch(() => {})}>Cancelar o login</button></>}
        {/* Com a chave que vem no launcher, a pessoa só faz o login: nada de arquivo de chave. */}
        {state !== 'connected' && state !== 'signing-in' && ownKey && <>
          <button {...nav('drive-key')} className="setup-line" aria-busy={busy === 'key'} onClick={key}><div className="row-text">{view.account.ownKey ? 'Trocar a sua chave do Google' : 'Escolher a sua chave do Google'}<small>Um arquivo .json, guardado cifrado neste PC. Quase ninguém precisa.</small></div> <span>›</span></button>
          <button {...nav('drive-help')} className="setup-line" onClick={() => setOpen({ kind: 'help' })}>Como criar essa chave <span>›</span></button>
          {state !== 'no-key' && view.account.ownKey && <button {...nav('drive-leave')} className="setup-line" onClick={() => setOpen({ kind: 'leave' })}>Desligar do Google Drive <span>Esquece também a sua chave</span></button>}</>}
        {state === 'connected' && <p className="setting-note">Ligado{view.account.name ? ` como ${view.account.name}` : ''}.</p>}
        {state === 'connected' && !view.folders.length && scan?.message && <p className="setting-note cloud-problem" role="alert">{scan.message}</p>}
      </>}
    </section>

    {view && scan && state === 'connected' && <>
      <section className="set-group" aria-label="Pastas dos jogos"><h3>Pastas dos jogos</h3>
        {!view.folders.length && <p className="setting-note">Falta dizer onde estão os jogos. As pastas de dentro entram junto.</p>}
        {view.folders.map(f => <button key={f.id} {...nav('drive-folder-' + f.id)} className="setup-line" onClick={() => setOpen({ kind: 'folder', folder: f })}>
          <div className="row-text">{f.name}<small className={f.missing ? 'cloud-problem' : ''}>{f.missing ? 'Não encontrei esta pasta. Ela foi apagada, ou a sua conta perdeu o acesso.' : f.system ? 'Tudo é de ' + systemById(f.system)?.name : 'Console: o launcher descobre'}</small></div> <span>›</span></button>)}
        <button {...nav('drive-add')} className="setup-line" onClick={() => setOpen({ kind: 'browse' })}>{view.folders.length ? 'Adicionar outra pasta' : 'Escolher a pasta dos jogos'} <span>›</span></button>
      </section>
      {!!view.folders.length && <section className="set-group" aria-label="Busca"><h3>Busca</h3>
        <button {...nav('drive-scan')} className="setup-line" onClick={() => void act('scan', () => running ? window.api.driveRomsCancelRefresh() : window.api.driveRomsRefresh())}>
          <div className="row-text">{running ? 'Parar a busca' : scan.at ? 'Procurar de novo' : 'Procurar jogos agora'}<small role="status">{running ? `Procurando… ${count(scan.seen, 'arquivo visto', 'arquivos vistos')}` : scan.at ? 'Última busca: ' + ago(scan.at) : 'Ainda não procurou'}</small></div> <span>{running ? '' : '↻'}</span></button>
        {scan.message && <p className="setting-note cloud-problem" role="alert">{scan.message}</p>}
        {!running && !!scan.at && <p className="setting-note">{!found ? 'Nenhum jogo nestas pastas. Confira se escolheu a pasta certa.'
          : `${count(found, 'jogo encontrado', 'jogos encontrados')}, ${count(news, 'para instalar', 'para instalar')}.${ask ? ` ${count(ask, 'jogo precisa', 'jogos precisam')} que você diga o console: no Retrô, abra Google Drive.` : ''}`}
          {scan.skipped > 0 && ` ${count(scan.skipped, 'arquivo ficou', 'arquivos ficaram')} de fora. O motivo está no Retrô, em Google Drive, na aba Com aviso.`}</p>}
        {scan.truncated && <p className="setting-note cloud-problem">A lista ficou incompleta. O launcher lê até {DRIVE_LIMITS.files.toLocaleString('pt-BR')} arquivos e {DRIVE_LIMITS.folders.toLocaleString('pt-BR')} pastas de cada vez. Escolha pastas menores, só com jogos.</p>}
      </section>}
      <section className="set-group" aria-label="Opções"><h3>Opções</h3>
        <button {...nav('drive-playing')} className="setup-line" role="switch" aria-checked={view.options.whilePlaying} onClick={() => void act('playing', () => window.api.driveRomsOptions({ whilePlaying: !view.options.whilePlaying }))}>
          <div className="row-text">Baixar durante o jogo<small>Desligado, o download espera você fechar o jogo.</small></div> <i /></button>
        <button {...nav('drive-leave')} className="setup-line" onClick={() => setOpen({ kind: 'leave' })}>Desligar do Google Drive <span>Os jogos instalados ficam</span></button>
      </section>
    </>}
    {view && <section className="set-group drive-about" aria-label="Como funciona">
      <p className="setting-note"><b>É uma permissão separada da nuvem dos saves.</b> Dá para usar uma, a outra ou as duas. Recusar esta não muda nada nos saves.</p>
      <p className="setting-note"><b>O launcher só lê.</b> Ele nunca muda nem apaga nada no seu Drive. Na hora de entrar, o Google avisa que o acesso é ao Drive inteiro, mas o launcher só procura jogos nas pastas que você escolher.</p></section>}

    {open?.kind === 'browse' && <Browser toast={toast} close={close} />}
    {open?.kind === 'folder' && <FolderDialog folder={open.folder} toast={toast} close={close} />}
    {open?.kind === 'login' && <Modal initial="drive-login-go" close={close} className="folder-dialog drive-dialog">
      <h2 id="folder-title">O navegador vai abrir na página do Google</h2>
      <ol className="drive-steps">{LOGIN_STEPS.map(([title, text], i) => <li key={i} {...nav('dl-' + i)} tabIndex={-1}><b>{title}</b><span>{text}</span></li>)}</ol>
      <footer><button {...nav('drive-login-no')} onClick={close}>Agora não</button><button {...nav('drive-login-go')} className="folder-primary" onClick={enter}>Abrir o Google</button></footer></Modal>}
    {open?.kind === 'help' && <Modal initial="dh-0" close={close} className="folder-dialog drive-dialog">
      <h2 id="folder-title">Como criar a chave do Google</h2>
      <p>Ela permite que só o seu launcher leia o seu Drive. Faça uma vez, neste ou em outro computador.</p>
      {/* Cada passo recebe o foco: com texto grande, é assim que o controle rola a janela. */}
      <ol className="drive-steps">{KEY_STEPS.map(([title, text], i) => <li key={i} {...nav('dh-' + i)} tabIndex={-1}><b>{title}</b><span>{text}</span></li>)}</ol>
      <footer><button {...nav('drive-help-ok')} className="folder-primary" onClick={close}>Entendi</button></footer></Modal>}
    {open?.kind === 'leave' && <Modal initial="drive-leave-no" close={close}>
      <h2 id="folder-title">Desligar do Google Drive?</h2>
      <p>Os jogos instalados continuam funcionando. O launcher esquece o login, as pastas e a lista de jogos para instalar.</p>
      {view?.account.ownKey && <p>A chave do Google que você escolheu também é esquecida, se o launcher tiver a dele. O seu arquivo .json não é apagado.</p>}
      <p>Downloads pela metade ficam parados até você entrar de novo. Nada muda no seu Drive.</p>
      <footer><button {...nav('drive-leave-no')} onClick={close}>Cancelar</button>
        <button {...nav('drive-leave-yes')} aria-busy={busy === 'leave'} className="drive-danger" onClick={() => void act('leave', () => window.api.driveRomsLeave(), 'Google Drive desligado. Os jogos instalados continuam aqui.').then(close)}>{busy === 'leave' ? 'Desligando…' : 'Desligar'}</button></footer></Modal>}
  </div>;
}

function FolderDialog({ folder, toast, close }: { folder: DriveFolder; toast: Toast; close: () => void }) {
  const { busy, act } = useDriveAct(toast), [consoles, setConsoles] = useState(false);
  const say = async (id: string | null) => { if (await act(id ?? 'auto', () => window.api.driveRomsConsole('folder', folder.id, id), id ? `Certo: tudo em “${folder.name}” é de ${systemById(id)!.name}.` : 'O launcher volta a descobrir o console sozinho.')) close(); };
  if (consoles) return <Modal key="consoles" initial={folder.system ? 'dc-' + folder.system : 'dc-auto'} close={() => setConsoles(false)} className="folder-dialog drive-dialog">
    <h2 id="folder-title">De qual console é “{folder.name}”?</h2>
    <p>Vale para os jogos desta pasta e das de dentro.</p>
    <button {...nav('dc-auto')} className="drive-cycle" onClick={() => void say(null)}><span>Pasta com vários consoles</span><b>O launcher descobre</b></button>
    <div className="drive-consoles">{SYSTEMS.filter(s => s.id !== 'ports').map(s => <button key={s.id} {...nav('dc-' + s.id)} aria-pressed={folder.system === s.id} aria-busy={busy === s.id} onClick={() => void say(s.id)}><b>{s.name}</b></button>)}</div>
    <footer><button {...nav('dc-close')} onClick={() => setConsoles(false)}>Voltar</button></footer></Modal>;
  return <Modal key="folder" initial="df-console" close={close}>
    <h2 id="folder-title">{folder.name}</h2>
    {folder.missing && <p role="alert">Não encontrei esta pasta no Drive. Ela foi apagada, ou a sua conta perdeu o acesso.</p>}
    <p>Tirar da lista não apaga nada: nem no Drive, nem os jogos já instalados.</p>
    <footer><button {...nav('df-close')} onClick={close}>Fechar</button>
      <button {...nav('df-forget')} aria-busy={busy === 'forget'} onClick={() => void act('forget', () => window.api.driveRomsForget(folder.id), 'Pasta tirada da lista.').then(ok => { if (ok) close(); })}>Tirar da lista</button>
      <button {...nav('df-console')} className="folder-primary" onClick={() => setConsoles(true)}>Dizer o console</button></footer></Modal>;
}

/** Pastas do Drive, uma por vez. B sobe um nível; no começo, fecha. */
function Browser({ toast, close }: { toast: Toast; close: () => void }) {
  const [at, setAt] = useState<DriveBrowse>(), [busy, setBusy] = useState(true), [error, setError] = useState('');
  const next = useRef(''), turn = useRef(0), way = useRef<string[]>([]), again = useRef<() => void>(() => {});
  /** `then` só acontece se a pasta abrir: o caminho mostrado é sempre o da lista na tela. */
  async function go(token: string | null, focus: string, then?: () => void, add = false) {
    const mine = ++turn.current;
    again.current = () => void go(token, focus, then, add);
    setBusy(true); setError('');
    try {
      const got = await window.api.driveRomsBrowse(token);
      if (mine !== turn.current) return;
      then?.();
      next.current = focus || (got.folders.length ? '0' : got.choose && !got.chosen ? 'choose' : 'up');
      setAt(old => add && old ? { ...got, folders: [...old.folders, ...got.folders] } : got);
    } catch (err) { if (mine === turn.current) { sfx.error(); setError(ipcMessage(err, 'Não foi possível abrir a pasta.')); next.current = 'retry'; } }
    finally { if (mine === turn.current) setBusy(false); }
  }
  useEffect(() => { void go(null, ''); return () => { turn.current = -1; }; }, []);
  useLayoutEffect(() => {
    if (busy || !next.current) return;
    const key = next.current, named = key.startsWith('=') ? at?.folders.findIndex(f => f.name === key.slice(1)) ?? -1 : -1;
    next.current = '';
    if (!focusByKey('db-' + (key.startsWith('=') ? Math.max(0, named) : key), false)) focusByKey('db-up', false);
  }, [busy, at, error]);
  const up = () => { if (!at || !way.current.length) { close(); return; } sfx.back(); void go(at.up, '=' + way.current.at(-1), () => { way.current = way.current.slice(0, -1); }); };
  const choose = async () => {
    if (!at?.choose || busy) return;
    setBusy(true);
    try { await window.api.driveRomsChoose(at.choose); sfx.accept(); toast(`Procurando jogos em “${at.title}”…`, 'ok'); close(); }
    catch (err) { sfx.error(); setError(ipcMessage(err, 'Não foi possível usar esta pasta.')); setBusy(false); }
  };
  const path = way.current.join(' › ');
  return <Modal initial="db-up" close={up} className="folder-dialog drive-dialog drive-browser">
    <h2 id="folder-title">{at?.choose ? at.title : 'Onde estão os seus jogos?'}</h2>
    <p>{path || 'Abra a pasta das ROMs e escolha “Usar esta pasta”.'}</p>
    <div className="drive-top"><button {...nav('db-up')} data-nav-down="db-0" onClick={up}>{way.current.length ? 'Voltar uma pasta' : 'Fechar'}</button>
      {at?.choose && (at.chosen ? <span role="status">Esta pasta já está na lista.</span> : <button {...nav('db-choose')} data-nav-down="db-0" className="folder-primary" aria-busy={busy} onClick={() => void choose()}>Usar esta pasta</button>)}
      <span role="status">{busy ? 'Abrindo…' : ''}</span></div>
    {error && <p role="alert">{error} <button {...nav('db-retry')} onClick={() => again.current()}>Tentar de novo</button></p>}
    <div className="drive-folders" aria-busy={busy}>{at?.folders.map((f, i) => <button key={i} {...nav('db-' + i)} data-nav-left="db-up" data-nav-right="db-choose" onClick={() => { if (!busy) void go(f.token, '', () => { way.current = [...way.current, f.name]; }); }}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.500 6.500h6l2 2.500h9v9.500h-17z" /></svg><b>{f.name}</b>{f.chosen && <em>Na lista</em>}<span>›</span></button>)}
      {at?.more && <button {...nav('db-more')} data-nav-left="db-up" data-nav-right="db-choose" onClick={() => { if (!busy) void go(at.more, String(at.folders.length), undefined, true); }}><b>Mostrar mais pastas</b></button>}
      {at && !busy && !error && !at.folders.length && <p className="drive-dim">Não há outras pastas aqui dentro.{at.choose && !at.chosen ? ' Se os jogos estão nesta, escolha “Usar esta pasta”.' : ''}</p>}</div>
  </Modal>;
}
