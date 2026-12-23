// Configurações → Segunda tela (v1.8): qual monitor recebe a tela de baixo do Wii U, 3DS e DS, e a tela virtual do Moonlight.
import { useCallback, useEffect, useState } from 'react';
import type { ScreenKind, SecondScreenState } from '../../shared/gameplay';
import { ipcMessage } from '../lib/retro';
import { useSettings } from '../lib/settings';
import { sfx } from '../lib/sound';
import { ModeOnNote } from './Gameplay';
import { nav } from './Modal';
import { Toggle } from './SettingRows';

type Toast = (text: string, tone?: 'info' | 'ok' | 'warn') => void;
const failed = (err: unknown) => ipcMessage(err, 'Não foi possível concluir.');
/** Abre esta página de qualquer lugar do launcher. */
export const showSecondScreen = () => { window.dispatchEvent(new Event('show-second-screen')); };

export function SecondScreenSettings({ toast }: { toast: Toast }) {
  const { twoScreens } = useSettings();
  const [state, setState] = useState<SecondScreenState>();
  const load = useCallback(() => void window.api.secondScreen().then(setState).catch(() => {}), []);
  useEffect(() => { load(); const timer = setInterval(load, 4000); return () => clearInterval(timer); }, [load]);
  if (window.api.safeMode) return <p className="setting-note">A segunda tela fica desligada no modo seguro.</p>;
  const run = (work: Promise<SecondScreenState>) => void work.then(s => { setState(s); sfx.accept(); }).catch(err => { sfx.error(); toast(failed(err), 'warn'); });
  const others = state?.screens.filter(s => !s.primary) ?? [], chosen = others.find(s => s.chosen), stream = state?.stream;
  const link = (id: 'sunshine' | 'moonlight' | 'panel' | 'virtual') => void window.api.secondLink(id).catch(err => toast(failed(err), 'warn'));
  const wrong = !!chosen && !!stream?.open && !!stream.code && !stream.right, program = stream?.program || 'Sunshine';
  const copy = () => void window.api.copySecondCode().then(() => { sfx.accept(); toast('Código copiado. Agora cole no ' + program + '.', 'ok'); }).catch(err => toast(failed(err), 'warn'));
  return <>
    <section className="set-group">
      <Toggle k="twoScreens" label="Jogar com duas telas no Wii U, 3DS e DS" hint="Antes do jogo, pergunta se você quer uma ou duas telas. Funciona com Cemu, Azahar, Lime3DS, Citra e melonDS (1.0 ou mais novo)." toast={toast} />
      {twoScreens && <ModeOnNote what="a Segunda Tela" />}
    </section>
    {twoScreens && <>
      <section className="set-group" role="radiogroup" aria-label="Qual é a segunda tela">
        <h3>Qual é a segunda tela</h3>
        <p className="setting-note">A TV ou monitor principal mostra o jogo. A que você escolher aqui mostra o GamePad do Wii U ou a tela de baixo do 3DS e do DS, já em tela cheia.</p>
        {others.map((s, i) => <button key={s.id} {...nav('second-' + i)} className="setup-line" role="radio" aria-checked={s.chosen} onClick={() => run(window.api.chooseSecond(s.id))}>
          <div className="row-text">{s.name}<small>{s.virtual ? 'Tela virtual, para usar com o Moonlight' : s.active ? 'Ligada agora' : 'Apagada agora'}</small></div> <span>{s.chosen ? '✓' : ''}</span></button>)}
        {state && !others.length && <p className="play-note">Só achei a sua tela principal. Ligue outro monitor no PC ou crie uma tela virtual, no fim desta página.</p>}
        {state && others.length > 0 && !chosen && <p className="play-note">Nenhuma escolhida ainda. Sem isso, o jogo não abre em duas telas.</p>}
        {state && <button {...nav('second-light')} className="setup-line" role="switch" aria-checked={state.light} onClick={() => run(window.api.lightSecond(!state.light))}>
          <div className="row-text">Acender só durante o jogo<small>Se ela estiver apagada no Windows, o launcher acende ao abrir o jogo e apaga ao fechar.</small></div> <i /></button>}
      </section>
      <section className="set-group" aria-label="Usar outro aparelho como segunda tela">
        <h3>Usar outro aparelho como segunda tela</h3>
        <p className="setting-note">Celular, tablet, Switch ou PC portátil (como o Steam Deck) podem mostrar a segunda tela. Para isso você precisa de dois programas gratuitos: o Sunshine no PC e o Moonlight no aparelho.</p>
        <ol className="second-steps">
          <li>Escolha a segunda tela na lista acima. Não tem outro monitor? Crie uma tela virtual, mais abaixo.</li>
          <li>Instale o Sunshine neste PC. Copie o código da segunda tela, logo abaixo, e cole nas configurações dele.</li>
          <li>Instale o Moonlight no aparelho, na mesma rede do PC. No Switch, ele só funciona em console desbloqueado.</li>
          <li>No Moonlight, escolha este PC. Ele mostra um PIN: digite esse PIN nas configurações do Sunshine.</li>
          <li>Conecte pelo Moonlight, deixe a imagem aberta no aparelho e abra o jogo aqui em duas telas.</li>
        </ol>
        {stream && <p className="setting-note second-stream" role="status">{!stream.program ? 'O Sunshine não está instalado.' : !stream.open ? `O ${stream.program} está fechado.`
          : `O ${stream.program} está aberto${stream.screen ? ' e transmite ' + stream.screen : ''}. ${stream.connected ? 'Há um aparelho conectado.' : 'Nenhum aparelho conectado agora.'}`}</p>}
        {wrong && <p className="play-note">Ele ainda não transmite {chosen.name}. Copie o código abaixo e cole nas configurações dele.</p>}
        {stream?.right && chosen && <p className="setting-note">Tudo certo: ele já está configurado para transmitir {chosen.name}.</p>}
        {stream?.code && chosen && <button {...nav('second-code')} className="setup-line" onClick={copy}>
          <div className="row-text">Copiar o código de {chosen.name}<small className="second-code">{stream.code}</small><small>No {program}, cole em Audio/Video → Display Device Id. Depois clique em Save e em Apply.</small></div> <span>Copiar</span></button>}
        {state && !chosen && <p className="setting-note">Escolha a segunda tela na lista acima, e o código dela para o {program} aparece aqui.</p>}
        {chosen && stream && !stream.code && <p className="setting-note">Não consegui achar o código de {chosen.name}. Ele também aparece nas configurações do {program}, em Audio/Video.</p>}
        {stream && !stream.program && <button {...nav('second-get-sunshine')} className="setup-line" onClick={() => link('sunshine')}>
          <div className="row-text">Baixar o Sunshine<small>Abre a página oficial. Você instala e cria a senha dele.</small></div> <span>›</span></button>}
        <button {...nav('second-moonlight')} className="setup-line" onClick={() => link('moonlight')}>
          <div className="row-text">Baixar o Moonlight<small>Abre a página oficial, com as versões de cada aparelho.</small></div> <span>›</span></button>
        {stream?.open && <button {...nav('second-open-sunshine')} className="setup-line" onClick={() => link('panel')}>
          <div className="row-text">Abrir as configurações do {stream.program}<small>Abre no navegador e pede a senha dele.</small></div> <span>›</span></button>}
      </section>
      <section className="set-group" aria-label="Não tem outro monitor">
        <h3>Não tem outro monitor?</h3>
        <p className="setting-note">{others.some(s => s.virtual) ? 'Você já tem uma tela virtual. Escolha ela na lista lá de cima.' : 'Crie uma tela virtual: o Windows passa a achar que existe mais um monitor, e o Sunshine manda essa tela para o outro aparelho. Depois de instalar, ela aparece na lista lá de cima.'}</p>
        <button {...nav('second-virtual')} className="setup-line" onClick={() => link('virtual')}>
          <div className="row-text">Baixar o Virtual Display Driver<small>Programa gratuito que cria a tela virtual. Abre a página oficial, e você instala.</small></div> <span>›</span></button>
      </section>
      <Walls toast={toast} />
    </>}
  </>;
}

const names: Record<ScreenKind, string> = { wiiu: 'Wii U', '3ds': '3DS', ds: 'DS' };
/** Imagem de fundo da escolha de telas e, no Wii U e no 3DS, do Menu HOME. */
function Walls({ toast }: { toast: Toast }) {
  const [walls, setWalls] = useState<Record<ScreenKind, string>>();
  useEffect(() => { void window.api.screenWalls().then(setWalls).catch(() => {}); }, []);
  const run = (work: Promise<Record<ScreenKind, string>>) => void work.then(setWalls).catch(err => toast(failed(err), 'warn'));
  return <section className="set-group" aria-label="Fundo da escolha de telas">
    <h3>Fundo da escolha de telas</h3>
    {(Object.keys(names) as ScreenKind[]).map(kind => <div key={kind}>
      <button {...nav('set-wall-' + kind)} className="setup-line cycle" onClick={() => run(window.api.chooseWall(kind))}>
        <div className="row-text">{names[kind]}{kind !== 'ds' && <small>Aparece também no Menu HOME.</small>}</div> <span>{walls?.[kind] ? 'Sua imagem' : 'Padrão'} ›</span></button>
      {walls?.[kind] && <button {...nav('set-wall-clear-' + kind)} className="setup-line" onClick={() => run(window.api.clearWall(kind))}>Voltar ao fundo padrão do {names[kind]}</button>}
    </div>)}
  </section>;
}
