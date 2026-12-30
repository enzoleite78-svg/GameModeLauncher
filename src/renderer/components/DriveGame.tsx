// Um jogo do Google Drive: o selo na capa, a ficha com Instalar, a escolha do disco, a do console e a desinstalação.
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { familyOf, safeName, type DriveDisk, type DriveJob, type DriveNeed, type DriveRemoval, type DriveRom } from '../../shared/driveRoms';
import { systemById, type RetroGame } from '../../shared/retro';
import { count, doing, isPacked, percent, SHORT, stepOf, useDrive, useDriveAct, useDriveCover, useDriveJob, type DriveStep } from '../lib/driveRoms';
import { focusByKey } from '../lib/nav';
import { ipcMessage } from '../lib/retro';
import { lacksEmulator } from '../lib/retroPlay';
import { sfx } from '../lib/sound';
import { size } from './CloudSaves';
import { EmulatorAsk } from './EmulatorStore';
import { Modal, nav } from './Modal';
import './drive.css';

type Toast = (text: string, tone?: 'info' | 'ok' | 'warn') => void;
const Arrow = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7.500 10.500l4.500 4.500 4.500-4.500M5 19.500h14" /></svg>;

/** Selo discreto na capa: ainda não está neste PC. Baixando, mostra quanto falta. */
export function DriveBadge({ id }: { id: string }) {
  const job = useDriveJob(id);
  return <span className={'drive-badge' + (job ? ' is-' + job.phase : '')}><Arrow /><b>{!job ? 'Para instalar' : job.phase === 'downloading' ? percent(job) + '%' : job.phase === 'extracting' ? SHORT.extracting : doing(job)}</b></span>;
}

export function DriveCover({ rom, title, system }: { rom: string; title: string; system: string | null }) {
  const [bad, setBad] = useState(false), cover = useDriveCover('gameimg://drive/' + rom), sys = systemById(system ?? '');
  return <span className="drive-cover" style={{ '--hue': sys?.hue ?? 210 } as CSSProperties}>
    {bad || !cover ? <b>{title}</b> : <img src={cover} alt="" draggable={false} onError={() => setBad(true)} />}</span>;
}
export const Bar = ({ value, label }: { value: number; label: string }) => <span className="drive-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}>
  <i style={{ transform: `scaleX(${Math.max(0, Math.min(1, value))})` }} /></span>;

const STEPS: [DriveStep, string][] = [['get', 'Baixando'], ['unpack', 'Descompactando'], ['check', 'Conferindo'], ['ready', 'Pronto para jogar']];
/** Etapas da instalação, com a barra da etapa atual. Cada etapa tem a sua barra: ela não volta de 100% para 0%. */
export function DriveStages({ job: j, packed }: { job: DriveJob; packed: boolean }) {
  const now = stepOf(j, packed), list = STEPS.filter(([id]) => packed || id !== 'unpack'), at = list.findIndex(([id]) => id === now);
  const stuck = j.phase === 'error' || j.phase === 'question', still = stuck || ['paused', 'queued', 'waiting', 'playing'].includes(j.phase);
  const label = list[at][1], measured = now === 'get' && j.phase !== 'checking' || j.phase === 'extracting';
  return <>
    <ol className={'drive-stages' + (stuck ? ' is-stuck' : still ? ' is-still' : '')} aria-label="Etapas">{list.map(([id, name], i) => <li key={id} className={i < at ? 'is-past' : ''} aria-label={i < at ? name + ', feito' : undefined} aria-current={i === at ? 'step' : undefined}>
      <i aria-hidden="true">{i < at ? <svg viewBox="0 0 24 24"><path d="M5 12.500l4.500 4.500L19 7.500" /></svg> : i === at && stuck ? '!' : i + 1}</i><span>{name}</span></li>)}</ol>
    {measured ? <Bar key={now} value={j.total ? j.received / j.total : 0} label={label} /> : !still && <span key="busy" className="drive-bar is-busy" role="progressbar" aria-label={label}><i /></span>}
  </>;
}

/** Onde o jogo vai ficar, em palavras. */
export const placeOf = (disk: string, system: string) => [disk, 'GameModeLauncher', 'roms', familyOf(system), safeName(systemById(system)?.name ?? system)].join(' › ');

export function DriveSheet({ rom, emulator, toast, close, own, downloads }: {
  rom: DriveRom; /** Já há um emulador para este console. */ emulator: boolean; toast: Toast; close: () => void;
  /** Abre o jogo parecido que já está na biblioteca. */
  own: (id: string) => void; downloads: () => void;
}) {
  const [step, setStep] = useState<'info' | 'disk' | 'console'>('info');
  const [from, setFrom] = useState('dg-main');
  const need = useNeed(rom), job = useDriveJob(rom.id), sys = systemById(rom.system ?? '');
  const back = (key: string) => { sfx.back(); setFrom(key); setStep('info'); };
  if (step === 'console') return <ConsolePicker roms={[rom]} auto toast={toast} close={() => back(rom.status === 'question' ? 'dg-main' : 'dg-console')} />;
  if (step === 'disk') return <DiskPicker rom={rom} toast={toast} back={() => back('dg-main')} done={close} />;
  return <Modal initial={from} close={close} className="folder-dialog drive-dialog">
    <div className="drive-game" style={{ '--hue': sys?.hue ?? 210 } as CSSProperties}>
      <DriveCover key={rom.system} rom={rom.id} title={rom.title} system={rom.system} />
      <div>
        <h2 id="folder-title">{rom.title}</h2>
        <p className="drive-sub">{[sys?.name, ...rom.tags].filter(Boolean).join(' · ')}</p>
        <dl>
          <dt>Baixa</dt><dd><b>{size(rom.size)}</b></dd>
          {rom.status === 'new' && !job && !need.error && <><dt>Precisa de</dt><dd><b>{need.free}</b>{need.hint && <small>{need.hint}</small>}</dd></>}
          {rom.files > 1 && <><dt>Arquivos</dt><dd>{count(rom.files, 'arquivo', 'arquivos')}, todos baixados juntos</dd></>}
          <dt>No Drive</dt><dd>{rom.folders.map(f => f.name).reverse().join(' › ')}</dd>
        </dl>
        {job ? <div className="drive-note" role="status"><DriveStages job={job} packed={isPacked(job)} /><p>{doing(job)}</p>{job.message && <p>{job.message}</p>}</div>
          : rom.status === 'question' ? <p className="drive-note" role="status">Falta dizer de qual console é este jogo. Depois disso, dá para instalar.</p>
          : rom.status !== 'new' ? <p className="drive-note" role="status">{rom.note ?? 'Este jogo já está na sua biblioteca.'}</p>
            : <>{need.error ? <p className="drive-note" role="status">{need.error}</p> : rom.packed && <p className="drive-note">O zip baixado é apagado quando o jogo ficar pronto. O do Drive não muda.</p>}
              {rom.match && <p className="drive-note" role="status">Pode ser repetido: você já tem “{rom.match.title}”{rom.match.tags.length ? ` (${rom.match.tags.join(', ')})` : ''}. Dá para ficar com os dois.</p>}
              {rom.maybe && <p className="drive-note" role="status">O nome fala em atualização ou DLC. Se for só isso, o jogo não abre sozinho.</p>}
              {!emulator && !need.error && <p className="drive-note">Falta o emulador deste console. Depois de escolher o disco, o launcher pergunta se é para baixar junto.</p>}</>}
      </div>
    </div>
    <footer>
      {rom.options.length > 1 && !job && rom.status !== 'question' && <button {...nav('dg-console')} onClick={() => setStep('console')}>Trocar o console</button>}
      {rom.match && <button {...nav('dg-own')} onClick={() => own(rom.match!.id)}>Ver o que já tenho</button>}
      {!(need.error && rom.status === 'new' && !job) && <button {...nav('dg-close')} onClick={close}>Fechar</button>}
      {job ? <button {...nav('dg-main')} className="folder-primary" onClick={downloads}>Ver downloads</button>
        : rom.status === 'new' ? <button {...nav('dg-main')} className="folder-primary" onClick={() => need.error ? close() : setStep('disk')}>{need.error ? 'Entendi' : 'Instalar'}</button>
          : rom.status === 'question' ? <button {...nav('dg-main')} className="folder-primary" onClick={() => setStep('console')}>Escolher o console</button>
          : <button {...nav('dg-main')} className="folder-primary" onClick={() => rom.match ? own(rom.match.id) : close()}>{rom.match ? 'Abrir o jogo' : 'Entendi'}</button>}
    </footer>
  </Modal>;
}

/** Espaço de que a instalação precisa. Num compactado, quem sabe é o main, que lê o índice no Drive. */
function useNeed(rom: DriveRom) {
  const [state, set] = useState<{ need?: DriveNeed; error?: string }>({}), ask = !!rom.packed && rom.status === 'new';
  useEffect(() => {
    let on = true;
    set({});
    if (ask) window.api.driveRomsNeed(rom.id).then(need => { if (on) set({ need }); }, err => { if (on) set({ error: ipcMessage(err, 'Não deu para ver o espaço necessário.') }); });
    return () => { on = false; };
  }, [rom.id, rom.system, ask]);
  const { need, error } = state;
  return { error, free: !rom.packed ? `${size(rom.size)} livres` : !need ? 'Calculando…' : `${need.sure ? '' : 'pelo menos '}${size(need.need)} livres`,
    hint: !need ? '' : need.sure ? `Depois de pronto, o jogo ocupa ${size(need.need - need.download)}.` : 'O total certo só aparece depois de baixar.' };
}

function DiskPicker({ rom, toast, back, done }: { rom: DriveRom; toast: Toast; back: () => void; done: () => void }) {
  const [disks, setDisks] = useState<DriveDisk[]>(), [at, setAt] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState('');
  // Cada leitura dos discos vale só para a escolha feita logo depois dela.
  const read = () => window.api.driveRomsDisks(rom.id).then(list => { setDisks(list); setAt(list.find(d => d.suggested)?.label ?? ''); }, err => { setDisks([]); setError(ipcMessage(err, 'Não foi possível ver os discos.')); });
  useEffect(() => { void read(); }, []);
  const need = useNeed(rom), fits = disks?.some(d => !d.problem);
  const [ask, setAsk] = useState<{ disk: DriveDisk } | null>(null);
  /** Sem emulador, pergunta se é para baixar junto. Quem já tem um nunca espera pela internet. */
  async function pick(d: DriveDisk) {
    if (busy) return;
    setBusy(d.label); setError('');
    if (rom.system && await lacksEmulator({ system: rom.system })) { setAsk({ disk: d }); return; }
    await install(d);
  }
  async function install(d: DriveDisk) {
    setBusy(d.label); setError('');
    try {
      await window.api.driveRomsInstall(rom.id, d.token);
      sfx.accept(); toast(`“${rom.title}” entrou nos downloads.`, 'ok'); done();
    } catch (err) { sfx.error(); setError(ipcMessage(err, 'Não foi possível começar.')); setBusy(''); void read(); }
  }
  const first = disks?.find(d => d.suggested) ?? disks?.find(d => !d.problem);
  if (ask) return <EmulatorAsk target={{ system: rom.system! }} mode="install" title={rom.title} toast={toast} finish={go => { const { disk } = ask; setAsk(null); if (go) void install(disk); else setBusy(''); }} />;
  return <Modal initial={first ? 'dd-' + first.label : 'dd-back'} close={() => { if (!busy) back(); }} className="folder-dialog drive-dialog">
    <h2 id="folder-title">Instalar em qual disco?</h2>
    <p>{rom.title} · baixa {size(rom.size)}{!need.error && <> e precisa de <b>{need.free}</b></>}. Escolha o disco e o download começa.</p>
    {error && <p role="alert">{error}</p>}
    {!disks && <p className="drive-dim" role="status">Vendo os discos…</p>}
    {disks && !fits && !error && <p role="alert">Nenhum disco tem espaço para este jogo. Libere espaço e tente de novo.</p>}
    <div className="drive-disks">{disks?.map(d => <button key={d.label} {...nav('dd-' + d.label)} disabled={!!d.problem} aria-busy={busy === d.label} onFocus={() => setAt(d.label)} onClick={() => void pick(d)}>
      <span><b>Disco {d.label}</b>{d.suggested && <em>Sugerido</em>}<span>{busy === d.label ? 'Preparando…' : `${size(d.free)} livres de ${size(d.total)}`}</span></span>
      <Bar value={d.total ? 1 - d.free / d.total : 0} label="Espaço usado" />
      {(d.problem ?? d.warning) && <small className={d.problem ? 'is-bad' : ''}>{d.problem ?? d.warning}</small>}
    </button>)}</div>
    {at && rom.system && <p className="drive-dim">Vai ficar em: <b>{placeOf(at, rom.system)}</b></p>}
    <footer><button {...nav('dd-back')} aria-disabled={!!busy} onClick={() => { if (!busy) back(); }}>Voltar</button></footer>
  </Modal>;
}

/** "Qual é o console?": a mesma resposta pode valer para um jogo ou para a pasta inteira. */
export function ConsolePicker({ roms, folder, auto, toast, close }: { roms: DriveRom[]; /** Pasta sugerida. */ folder?: string; /** Oferece desfazer a escolha. */ auto?: boolean; toast: Toast; close: () => void }) {
  const all = useDrive().view?.roms ?? roms, { busy, act } = useDriveAct(toast);
  const targets = useMemo(() => {
    const one = roms[0], open = all.filter(r => r.options.length > 1);
    const folders = one.folders.map(f => ({ kind: 'folder' as const, id: f.id, name: f.name, roms: open.filter(r => r.folders.some(x => x.id === f.id)) })).filter(f => f.roms.length > 1);
    return [{ kind: 'game' as const, id: one.id, name: one.title, roms: [one] }, ...folders];
  }, [roms, all]);
  const [pick, setPick] = useState(folder);
  const to = targets.find(t => t.kind === 'folder' && t.id === pick) ?? targets[0];
  const choices = useMemo(() => {
    const n = new Map<string, number>();
    for (const r of to.roms) for (const [i, id] of r.options.entries()) n.set(id, (n.get(id) ?? 0) + 1 - i / 1000);
    return [...n].sort((a, b) => b[1] - a[1]).map(([id]) => ({ id, name: systemById(id)!.name, fits: to.roms.filter(r => r.options.includes(id)).length }));
  }, [to]);
  const names = to.roms.slice(0, 3).map(r => r.title).join(', '), many = to.roms.length;
  async function choose(id: string | null) {
    const name = id && systemById(id)!.name;
    if (await act(id ?? 'auto', () => window.api.driveRomsConsole(to.kind, to.id, id), !name ? 'O launcher volta a escolher o console sozinho.' : many === 1 ? `Certo: ${name}.` : `Certo: ${count(many, 'jogo', 'jogos')} de ${name}.`)) close();
  }
  return <Modal initial={'dc-' + choices[0]?.id} close={close} className="folder-dialog drive-dialog">
    <h2 id="folder-title">Qual é o console?</h2>
    <p>{many === 1 ? to.name : `${names}${many > 3 ? ` e mais ${many - 3}` : ''}`}</p>
    {targets.length > 1 && <button {...nav('dc-target')} className="drive-cycle" onClick={() => { const next = targets[(targets.indexOf(to) + 1) % targets.length]; setPick(next.kind === 'folder' ? next.id : undefined); }}>
      <span>A resposta vale para</span><b>‹ {to.kind === 'game' ? 'Só este jogo' : `Pasta “${to.name}” · ${count(many, 'jogo', 'jogos')}`} ›</b></button>}
    <div className="drive-consoles">{choices.map(c => <button key={c.id} {...nav('dc-' + c.id)} aria-busy={busy === c.id} style={{ '--hue': systemById(c.id)!.hue } as CSSProperties} onClick={() => void choose(c.id)}>
      <b>{c.name}</b>{c.fits < many && <small>abre {c.fits} de {many}</small>}</button>)}</div>
    <footer>{auto && <button {...nav('dc-auto')} onClick={() => void choose(null)}>Deixar o launcher escolher</button>}<button {...nav('dc-close')} onClick={close}>Voltar</button></footer>
  </Modal>;
}

/** Botão da ficha de um jogo que veio do Drive. Some nos outros. */
export function DriveUninstall({ game, toast, close }: { game: RetroGame; toast: Toast; close: () => void }) {
  // Vale também com a conta desligada ou o jogo fora do Drive: o registro do que foi instalado fica neste PC.
  const mine = useDrive().view?.installed.find(i => i.game === game.id);
  const [review, setReview] = useState<DriveRemoval>(), { busy, act } = useDriveAct(toast);
  if (!mine) return null;
  const leave = () => { setReview(undefined); requestAnimationFrame(() => focusByKey('sheet-uninstall', false)); };
  return <>
    <button {...nav('sheet-uninstall')} aria-busy={!!busy} onClick={() => void act('review', async () => setReview(await window.api.driveRomsReview(mine.rom)))}>{busy === 'review' ? 'Conferindo…' : 'Desinstalar'}</button>
    {review && <Modal initial="du-no" close={() => { if (!busy) leave(); }}>
      <h2 id="folder-title">Desinstalar “{review.title}”?</h2>
      <p>{review.files ? `${count(review.files, 'arquivo vai', 'arquivos vão')} para a Lixeira: ${size(review.bytes)}.` : 'Os arquivos deste jogo já não estão mais no disco. Ele só sai da lista de instalados.'}</p>
      {review.kept > 0 && <p>{count(review.kept, 'arquivo mudou', 'arquivos mudaram')} depois da instalação e {review.kept === 1 ? 'fica onde está' : 'ficam onde estão'}.</p>}
      <p>Seus saves ficam guardados. {mine.again ? 'O jogo continua no seu Drive, e você pode instalar de novo quando quiser.' : 'Este jogo não está mais na lista do Google Drive. Para instalar de novo, ele precisa voltar para uma pasta escolhida.'}</p>
      <footer><button {...nav('du-no')} onClick={() => { if (!busy) leave(); }}>Cancelar</button>
        <button {...nav('du-yes')} aria-busy={!!busy} className="drive-danger" onClick={() => void act('remove', () => window.api.driveRomsUninstall(review.token), 'Jogo desinstalado. Os arquivos estão na Lixeira.').then(ok => ok ? close() : leave())}>{busy === 'remove' ? 'Desinstalando…' : 'Desinstalar'}</button></footer>
    </Modal>}
  </>;
}
