import { useEffect,useState } from 'react';
import { modNames,type BackupReview,type BackupSummary,type ModApp,type ModStatus } from '../../shared/backup';
import { catalogReadOnly } from '../lib/store';
import { focusByKey } from '../lib/nav';
import { updateSettings,useSettings } from '../lib/settings';
import { Modal,nav } from './Modal';
import './backup.css';

const mods=Object.keys(modNames) as ModApp[];
const formatDate=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short'});
const readable=(value:number)=>new Intl.NumberFormat('pt-BR',{maximumFractionDigits:2}).format(value/1024**2)+' MiB';

export function BackupControls(){
  const [include,setInclude]=useState(false);
  const [review,setReview]=useState<BackupReview>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [exported,setExported]=useState<BackupSummary>();
  // O diálogo do Windows escolhe a pasta no processo principal. Aqui só existe a opção de capturas.
  const [hubBackup,setHubBackup]=useState(false);
  useEffect(()=>{void window.api.backupHubSuggested().then(setHubBackup).catch(()=>{});},[]);
  async function run(action:'export'|'review'|'hub'|'confirm'){
    if(busy)return;
    setBusy(true);setError('');
    try{
      if(action==='export'){
        const value=await window.api.backupExport(include);
        if(value)setExported(value);
      }else if(action==='review'||action==='hub'){
        const value=await window.api.backupReview(action==='hub');
        if(value)setReview(value);
      }else if(review){
        await window.api.backupConfirm(review.token);
        return;
      }
    }catch{
      setError(action==='export'?'Falha ao exportar. Confira os arquivos e a pasta de destino.':
        action==='review'?'Selecione um backup íntegro do launcher.':
        action==='hub'?'O backup indicado na instalação não está acessível ou está incompleto.':'A importação foi interrompida. Feche os jogos e revise o backup novamente.');
      if(action==='confirm'){
        setReview(undefined);
        requestAnimationFrame(()=>focusByKey('backup-import',false));
      }
    }
    setBusy(false);
  }
  function cancel(){
    if(busy)return;
    setReview(undefined);
    void window.api.backupCancel().catch(()=>{});
    requestAnimationFrame(()=>focusByKey('backup-import',false));
  }
  return <section className="backup-card" aria-label="Backup">
    <h2>Backup e portabilidade</h2>
    <p>A pasta .launcher-backup guarda o catálogo, configurações, avatar, sons, artes do Retrô e manuais escolhidos.</p>
    <button className="setup-line" {...nav('backup-captures')} role="switch" aria-checked={include}
      onClick={()=>setInclude(v=>!v)}>Incluir capturas <i/></button>
    <div className="backup-actions">
      <button className="system-row" {...nav('backup-export')} onClick={()=>void run('export')}>Exportar backup</button>
      <button className="system-row" {...nav('backup-import')} disabled={catalogReadOnly} onClick={()=>void run('review')}>Importar backup</button>
    </div>
    {hubBackup&&<button className="system-row" {...nav('backup-hub')} disabled={catalogReadOnly} onClick={()=>void run('hub')}>
      Revisar o backup indicado na instalação</button>}
    <p className="backup-help">Chaves, ROMs, BIOS e saves ficam fora da cópia. Os vínculos locais de executáveis são preservados ao importar.</p>
    {busy&&!review&&<p role="status">Processando o backup…</p>}
    {exported&&<p role="status">Backup criado na pasta escolhida · {exported.files} arquivos</p>}
    {error&&<p role="alert">{error}</p>}
    {review&&<Modal close={cancel} initial="backup-cancel">
      <div className="backup-review">
        <h2 id="folder-title">Importar backup?</h2>
        <p>Cópia criada em {formatDate.format(review.created)}</p>
        <dl>
          <div><dt>Jogos Steam no catálogo</dt><dd>{review.games}</dd></div>
          <div><dt>Manuais</dt><dd>{review.manuals}</dd></div>
          <div><dt>Capturas</dt><dd>{review.captures}</dd></div>
          <div><dt>Arquivos de mídia</dt><dd>{review.files} · {readable(review.bytes)}</dd></div>
        </dl>
        <p>O launcher fará uma cópia dos dados atuais antes de aplicar o backup e reiniciar.</p>
        {busy&&<p role="status">Salvando a cópia de segurança e aplicando o backup…</p>}
        <footer><button {...nav('backup-cancel')} disabled={busy} onClick={cancel}>Cancelar</button>
          <button className="folder-primary" {...nav('backup-confirm')} disabled={busy} onClick={()=>void run('confirm')}>Importar e reiniciar</button></footer>
      </div>
    </Modal>}
  </section>;
}

function useMods(){
  const [status,setStatus]=useState<ModStatus>();
  useEffect(()=>{
    let active=true;
    void window.api.modStatus().then(value=>{if(active)setStatus(value);}).catch(()=>{});
    return ()=>{active=false;};
  },[]);
  return {status,setStatus};
}

export function ModSettings(){
  const {status,setStatus}=useMods();
  const {syncStart}=useSettings();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  async function choose(id:ModApp,remove=false){
    if(busy)return;
    setBusy(true);setError('');
    try{
      setStatus(await (remove?window.api.forgetMod(id):window.api.chooseMod(id)));
      if(remove)requestAnimationFrame(()=>focusByKey('mod-choose-'+id,false));
    }catch{setError('Não foi possível salvar o aplicativo. Escolha um executável válido.');}
    finally{setBusy(false);}
  }
  return <section className="backup-card" aria-label="Integrações">
    <h2>Integrações</h2>
    <p>Os atalhos abrem os aplicativos escolhidos no PC.</p>
    {mods.map(id=><div key={id} className="mod-setting">
      <button className="system-row" {...nav('mod-choose-'+id)} disabled={catalogReadOnly}
        onClick={()=>void choose(id)}>{modNames[id]}<b>{status?.[id]==='ready'?'Disponível':status?.[id]==='missing'?'Arquivo ausente':'Escolher'}</b></button>
      {status?.[id]&&status[id]!=='unset'&&<button className="system-row mod-forget" {...nav('mod-forget-'+id)}
        disabled={catalogReadOnly} onClick={()=>void choose(id,true)}>Remover</button>}
    </div>)}
    {status?.sync==='ready'&&<button className="system-row" {...nav('sync-start')} disabled={catalogReadOnly} role="switch" aria-checked={syncStart}
      onClick={()=>void updateSettings({syncStart:!syncStart}).catch(()=>setError('Não foi possível salvar a preferência.'))}>Abrir o GameModeSync com o launcher<b>{syncStart?'Ligado':'Desligado'}</b></button>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}

export function ModButtons({ scope }: {scope:'game'|'retro'|'quick'}){
  const {status}=useMods();
  const [error,setError]=useState(false);
  const active=mods.filter(id=>status?.[id]==='ready');
  if(!active.length)return null;
  return <div className="mod-buttons">
    {active.map(id=><button className="btn-ghost" key={id} {...nav(scope+'-mod-'+id)} onClick={()=>{
      setError(false);
      void window.api.openMod(id).catch(()=>setError(true));
    }}>Abrir {modNames[id]}</button>)}
    {error&&<p role="alert">Não foi possível abrir o aplicativo. Confira a seleção nas Configurações.</p>}
  </div>;
}
