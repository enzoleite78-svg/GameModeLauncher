import { useEffect, useState } from 'react';
import type { RetroGame } from '../../shared/retro';
import { raAccountProblem, raProblems, validRaKey, validRaUser, type RaAccount, type RaResult } from '../../shared/retroAchievements';
import { AchievementList } from './Achievements';
import { KeyLink } from './ApiKey';
import { Modal, nav, TextPad } from './Modal';
import { focusByKey } from '../lib/nav';
import { catalogReadOnly } from '../lib/store';

const instructions = 'Informe seu usuário e a “Web API Key” do site do RetroAchievements (Configurações → Keys). Entrar na conta pelo emulador não liga o launcher.';

// Os campos começam vazios. A chave digitada fica mascarada e é descartada quando o editor fecha.
export function AccountEditor({ close, save }: { close: () => void; save: (account: RaAccount | null) => void }) {
  const [username, setUsername] = useState('');
  const [key, setKey] = useState('');
  const [pad, setPad] = useState<'username' | 'key'>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const badUser = !!username.trim() && !validRaUser(username.trim()), badKey = !!key.trim() && !validRaKey(key.trim());
  const ready = validRaUser(username.trim()) && validRaKey(key.trim());
  async function submit() {
    setBusy(true); setError(false);
    try {
      const suffix = await window.api.raCredentials({ username: username.trim(), key: key.trim() });
      save(suffix); close();
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  return <Modal initial={pad ? 'key-0' : 'ra-user-input'} close={busy ? () => {} : pad ? () => setPad(undefined) : close}>
    <h2 id="folder-title">Conta do RetroAchievements</h2>
    {pad ? <TextPad value={pad === 'username' ? username : key} masked={pad === 'key'}
      change={text => pad === 'username' ? setUsername(text.slice(0, 64)) : setKey(text.slice(0, 128))}
      pad={pad === 'key' ? 'secret' : 'name'} cancel={() => setPad(undefined)} /> : <>
      <p>{instructions}</p>
      <KeyLink provider="retro" k="ra-link" />
      <label className="ss-field"><span>Usuário</span>
        <input {...nav('ra-user-input')} autoComplete="off" value={username} maxLength={64} onChange={e => setUsername(e.target.value)} />
        <button type="button" {...nav('ra-user-pad')} onClick={() => setPad('username')}>Teclado</button>
      </label>
      <label className="ss-field"><span>Chave da Web API</span>
        <input {...nav('ra-key-input')} type="password" autoComplete="off" value={key} maxLength={128} onChange={e => setKey(e.target.value)} />
        <button type="button" {...nav('ra-key-pad')} onClick={() => setPad('key')}>Teclado</button>
      </label>
      {badUser && <p role="status">O usuário é o nome do seu perfil no site, só com letras e números. Não é o e-mail.</p>}
      {badKey && <p role="status">A chave tem 32 letras e números (você digitou {key.trim().length}). Ela não é a sua senha.</p>}
      {error && <p role="alert">Não foi possível proteger ou salvar as credenciais.</p>}
      <footer>
        <button {...nav('ra-account-back')} disabled={busy} onClick={close}>Voltar</button>
        <button {...nav('ra-account-save')} disabled={!ready || busy} onClick={submit}>Salvar conta</button>
      </footer>
    </>}
  </Modal>;
}

export function RetroAchievementSettings() {
  const [account, setAccount] = useState<RaAccount | null>();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const load = () => window.api.raUsername().then(value => {
      if (active) { setAccount(value); setError(''); }
    }).catch(() => { if (active) setError('Não foi possível acessar a conta protegida.'); });
    void load();
    const off = window.api.onRaChanged(load);
    return () => { active = false; off(); };
  }, []);
  const close = () => { setOpen(false); requestAnimationFrame(() => focusByKey('ra-edit', false)); };
  async function remove() {
    setBusy(true);
    try { setAccount(await window.api.raCredentials(null)); setError(''); }
    catch { setError('Não foi possível remover a conta.'); }
    finally { setBusy(false); requestAnimationFrame(() => focusByKey('ra-edit', false)); }
  }
  return <section className="glass panel">
    <h2>RetroAchievements</h2>
    <p>{instructions}</p>
    <p role="status">{account === undefined ? 'Verificando conta…' : !account ? 'Nenhuma conta configurada.' :
      (account.wrong === 'key' ? 'A chave precisa ser corrigida · ' : account.wrong ? 'O usuário precisa ser corrigido · ' : 'Conta configurada · ') + account.mask}</p>
    {account?.wrong && <p>{raProblems[account.wrong]}</p>}
    {error && <p role="alert">{error}</p>}
    <div className="rs-actions">
      <button {...nav('ra-edit')} disabled={busy || catalogReadOnly} onClick={() => setOpen(true)}>{account?.wrong ? 'Arrumar minha conta' : 'Editar conta'}</button>
      {account && <button {...nav('ra-remove')} disabled={busy || catalogReadOnly} onClick={remove}>Remover conta</button>}
    </div>
    {open && <AccountEditor close={close} save={setAccount} />}
  </section>;
}

const messages = {
  'no-key': 'Configure sua conta do RetroAchievements para consultar as conquistas.',
  disc: 'Conquistas para jogos em disco chegam numa próxima versão.',
  unsupported: 'Este tipo de jogo ainda não tem identificação pelo RetroAchievements no launcher.',
  'no-match': 'Sem conquistas para este arquivo (hash diferente).',
  missing: 'O arquivo do jogo está indisponível.',
  empty: 'Este jogo não tem conquistas publicadas.',
  error: 'Não foi possível consultar o RetroAchievements agora.',
};

export function RetroAchievementsPanel({ game, retroarch }: { game: RetroGame; retroarch: boolean }) {
  const [result, setResult] = useState<RaResult>();
  const [open, setOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => window.api.onRaChanged(() => { setResult(undefined); setRevision(value => value + 1); }), []);
  useEffect(() => {
    let active = true;
    async function load() {
      const saved = await window.api.retroAchievements(game.id);
      if (!active) return;
      setResult(saved);
      if (saved.status === 'ok' && saved.stale) {
        const fresh = await window.api.retroAchievements(game.id, true);
        if (active) setResult(fresh);
      }
    }
    void load().catch(() => { if (active) setResult({ status: 'error' }); });
    return () => { active = false; };
  }, [game.id, game.missing, game.mtime, revision]);
  const close = () => { setOpen(false); requestAnimationFrame(() => {
    if (!focusByKey('ra-game-edit', false)) focusByKey('rg-tab-2', false);
  }); };
  return <div className="ra-panel">
    {result?.status === 'ok' ? <AchievementList items={result.items} hardcore={result.hardcore} previous="rg-tab-2"
      prefix="ra-achievement" stale={result.stale ? 'Exibindo o último progresso salvo.' + (result.reason ? ' ' + raProblems[result.reason] : '') : undefined} /> :
      <section className="glass panel">
        <h2>Conquistas · RetroAchievements</h2>
        <p role="status">{result ? result.status === 'error' && result.reason ? raProblems[result.reason] : messages[result.status] : 'Verificando o jogo e consultando conquistas…'}</p>
        {(result?.status === 'no-key' || result?.status === 'error' && raAccountProblem(result.reason)) && <button {...nav('ra-game-edit')} data-nav-up="rg-tab-2" disabled={catalogReadOnly}
          onClick={() => setOpen(true)}>Configurar RetroAchievements</button>}
        {result?.status === 'error' && <button {...nav('ra-retry')} data-nav-up="rg-tab-2"
          onClick={() => {
            // O botão some durante a nova consulta; o foco volta para a aba antes, senão o controle fica sem alvo.
            focusByKey('rg-tab-2', false); setResult(undefined); setRevision(value => value + 1);
          }}>Tentar novamente</button>}
      </section>}
    {retroarch && <p>Ative as conquistas no RetroArch com a sua conta.</p>}
    {open && <AccountEditor close={close} save={() => {}} />}
  </div>;
}
