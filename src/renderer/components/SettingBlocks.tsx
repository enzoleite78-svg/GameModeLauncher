// Blocos das Configurações que gravam direto no catálogo ou abrem diálogos do Windows.
import { useEffect, useRef, useState } from 'react';
import { cacheLimit, sectionNames, type HomeSection } from '../../shared/preferences';
import { builtinPacks, detailsURL, options, type SoundPack } from '../../shared/settings';
import { focusByKey } from '../lib/nav';
import { initSettings, updateSettings, useSettings } from '../lib/settings';
import { forgetPack, sfx } from '../lib/sound';
import { catalogReadOnly } from '../lib/store';
import { Modal, TextPad } from './Modal';
import { Cycle, Toggle } from './SettingRows';
import { hoverFocus, type ToastMsg } from './ui';

export type Toast = (text: string, tone?: ToastMsg['tone']) => void;
interface Props {
  toast: Toast; openStorage: () => void;
  motion: boolean; changeMotion: (enabled: boolean) => void;
  sections: HomeSection[]; changeSections: (sections: HomeSection[]) => void;
}

export function HomePreferences({ motion, changeMotion, sections, changeSections, toast }:
  Pick<Props, 'motion' | 'changeMotion' | 'sections' | 'changeSections' | 'toast'>) {
  const pending = useRef(false);
  async function edit(index: number, direction: -1 | 0 | 1) {
    const next = [...sections];
    const other = index + direction;
    if (pending.current || !next[other]) return;
    if (direction) [next[index], next[other]] = [next[other], next[index]];
    else next[index] = { ...next[index], enabled: !next[index].enabled };
    pending.current = true;
    try {
      await window.api.saveSections(next);
      changeSections(next);
      if (direction) {
        const key = `order-${sections[index].id}-${direction}`;
        requestAnimationFrame(() => focusByKey(key, false));
      }
    } catch {
      toast('Não foi possível salvar as seções do Início.', 'warn');
    } finally {
      pending.current = false;
    }
  }

  return (
    <div className="preferences section-settings">
      {sections.map(({ id, enabled }, i) => (
        <div key={id} className="section-setting">
          <button data-nav disabled={catalogReadOnly} data-nav-key={`section-${id}`} role="switch" aria-checked={enabled}
            className="setup-line" onClick={() => edit(i, 0)} onMouseEnter={hoverFocus}>
            {sectionNames[id]} <i />
          </button>
          {([-1, 1] as const).map((dir) => (
            <button key={dir} data-nav disabled={catalogReadOnly} data-nav-key={`order-${id}-${dir}`} aria-disabled={!sections[i + dir]}
              aria-label={`${dir < 0 ? 'Subir' : 'Descer'} ${sectionNames[id]}`}
              onClick={() => edit(i, dir)} onMouseEnter={hoverFocus}>{dir < 0 ? '↑' : '↓'}</button>
          ))}
        </div>
      ))}
      <button data-nav disabled={catalogReadOnly} data-nav-key="home-motion" className="setup-line" role="switch" aria-checked={motion}
        onMouseEnter={hoverFocus} onClick={() => {
          void window.api.saveHomeMotion(!motion).then(changeMotion)
            .catch(() => toast('Não foi possível salvar o movimento do Início.', 'warn'));
        }}>
        Animar fundo do Início após 2 s <i />
      </button>
    </div>
  );
}

export function DetailsSetting({ toast }: Pick<Props, 'toast'>) {
  const { detailsURL: saved } = useSettings();
  const [text, setText] = useState(saved ?? '');
  const [pad, setPad] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(value: string | null) {
    if (busy) return;
    const url = value === null ? null : detailsURL(value);
    if (value !== null && !url) { setError('Use um endereço completo começando com https://'); return; }
    setBusy(true);
    setError('');
    try {
      await updateSettings({ detailsURL: url });
      setText(url ?? '');
      toast(url ? 'Site da aba Detalhes salvo.' : 'Site da aba Detalhes removido.', 'ok');
    } catch {
      setError('Não foi possível salvar o endereço.');
    } finally { setBusy(false); }
  }
  return (
    <div className="key-box glass details-setting">
      <div className="setup-line"><strong>Site da aba Detalhes</strong><span>{saved ? new URL(saved).host : 'Nenhum'}</span></div>
      <p>Só endereços https://. Links para outros sites abrem no navegador.</p>
      <div className="setup-line">
        <input disabled={catalogReadOnly} data-nav data-nav-key="details-url" type="url" value={text} spellCheck={false} autoComplete="off"
          placeholder="https://" aria-label="Endereço do site" onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); void save(text); } }} />
        <button disabled={catalogReadOnly} data-nav data-nav-key="details-type" onMouseEnter={hoverFocus} onClick={() => setPad(true)}>Digitar</button>
        <button disabled={catalogReadOnly} data-nav data-nav-key="details-save" onMouseEnter={hoverFocus} onClick={() => save(text)}>{busy ? 'Salvando…' : 'Salvar'}</button>
        {saved && <button disabled={catalogReadOnly} data-nav data-nav-key="details-clear" onMouseEnter={hoverFocus} onClick={() => save(null)}>Remover</button>}
      </div>
      {error && <div role="alert">{error}</div>}
      {pad && <Modal initial="key-0" close={() => { setPad(false); focusByKey('details-save', false); }}>
        <h2 id="folder-title">Endereço do site</h2>
        <TextPad pad="url" value={text} change={v => { if (v.length <= 2048) setText(v); }}
          cancel={() => { setPad(false); focusByKey('details-save', false); }} />
      </Modal>}
    </div>
  );
}

export function Audio({ toast }: Pick<Props, 'toast'>) {
  const { soundPack } = useSettings();
  const [packs, setPacks] = useState<SoundPack[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void window.api.getCatalog().then(s => setPacks(s.soundPacks)).catch(() => {}); }, []);
  const names: Record<string, string> = { ...builtinPacks, ...Object.fromEntries(packs.map(p => [p.id, p.name])) };
  const user = packs.find(p => p.id === soundPack);
  async function add() {
    if (busy) return;
    setBusy(true);
    try {
      const pack = await window.api.importSoundPack();
      if (pack) {
        setPacks(list => [...list, pack]);
        await updateSettings({ soundPack: pack.id });
        sfx.accept();
        toast(`Pack "${pack.name}" importado com ${pack.sounds.length} de 7 sons.`, 'ok');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '';
      toast(message || 'Não foi possível importar o pack.', 'warn');
    } finally { setBusy(false); }
  }
  async function remove() {
    if (busy || !user) return;
    setBusy(true);
    try {
      initSettings(await window.api.removeSoundPack(user.id));
      forgetPack(user.id);
      setPacks(list => list.filter(p => p.id !== user.id));
      toast('Pack removido.', 'ok');
    } catch { toast('Não foi possível remover o pack.', 'warn'); }
    finally { setBusy(false); }
  }
  return (
    <div className="preferences">
      <Cycle k="volume" label="Volume dos efeitos" values={options.volume}
        names={Object.fromEntries(options.volume.map(v => [v, v ? v + '%' : 'Mudo']))} toast={toast} />
      <Cycle k="soundPack" label="Sound pack" values={Object.keys(names)} names={names} toast={toast} />
      <div className="setting-actions">
        <button data-nav data-nav-key="pack-test" onMouseEnter={hoverFocus} onClick={() => { sfx.tab(); setTimeout(() => sfx.accept(), 180); }}>Testar</button>
        <button data-nav disabled={catalogReadOnly} data-nav-key="pack-import" onMouseEnter={hoverFocus} onClick={add}>{busy ? 'Abrindo…' : 'Importar pasta'}</button>
        {user && <button data-nav disabled={catalogReadOnly} data-nav-key="pack-remove" onMouseEnter={hoverFocus} onClick={remove}>Remover pack</button>}
      </div>
      <p className="setting-note">Pasta com move, select, back, open, launch, capture e mode em .wav ou .ogg (até 1 MB cada). Som que faltar usa o pack Padrão.</p>
    </div>
  );
}

export function CaptureFolder({ toast }: Pick<Props, 'toast'>) {
  const [base, setBase] = useState<string>();
  const [custom, setCustom] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = () => window.api.capturesBase().then(setBase).catch(() => setBase(''));
  useEffect(() => {
    void load();
    void window.api.getCatalog().then(s => setCustom(!!s.capturesDir)).catch(() => {});
  }, []);
  async function run(reset: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      const dir = reset ? await window.api.resetCapturesDir() : await window.api.chooseCapturesDir();
      setCustom(!!dir);
      await load();
      if (reset) toast('Capturas voltaram para a pasta Imagens.', 'ok');
    } catch {
      toast('Não foi possível trocar a pasta das capturas.', 'warn');
    } finally { setBusy(false); }
  }
  return (
    <div className="capture-folder">
      <button className="setup-line" data-nav disabled={catalogReadOnly} data-nav-key="captures-dir" onMouseEnter={hoverFocus} onClick={() => run(false)}>
        Pasta das capturas (F11) <span title={base}>{base ? base : '—'}</span>
      </button>
      {custom && <button className="setup-line" data-nav disabled={catalogReadOnly} data-nav-key="captures-reset" onMouseEnter={hoverFocus}
        onClick={() => run(true)}>Voltar para a pasta Imagens</button>}
    </div>
  );
}

export function CacheSettings({ toast,openStorage }: Pick<Props, 'toast'|'openStorage'>) {
  const [bytes, setBytes] = useState<number>();
  useEffect(() => {
    void window.api.imageCacheSize().then(setBytes).catch(() => toast('Falha ao medir o cache.', 'warn'));
  }, [toast]);

  const mb = (value: number) => (value / 1024 ** 2).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  return (
    <button className="setup-line" data-nav data-nav-key="set-storage"
      onMouseEnter={hoverFocus} onClick={openStorage}>
      Armazenamento
      <span>Cache · {bytes === undefined ? '—' : mb(bytes)} de {mb(cacheLimit)} MB</span>
    </button>
  );
}

