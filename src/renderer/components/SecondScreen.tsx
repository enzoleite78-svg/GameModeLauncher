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
  const wrong = !!chosen && !!stream?.open && !!stream.screen && stream.screen !== chosen.name;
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
        {state && !others.length && <p className="play-note">Só achei a sua tela principal. Ligue outro monitor no PC ou crie uma tela virtual, logo abaixo.</p>}
        {state && others.length > 0 && !chosen && <p className="play-note">Nenhuma escolhida ainda. Sem isso, o jogo não abre em duas telas.</p>}
        {state && <button {...nav('second-light')} className="setup-line" role="switch" aria-checked={state.light} onClick={() => run(window.api.lightSecond(!state.light))}>
          <div className="row-text">Acender só durante o jogo<small>Se ela estiver apagada no Windows, o launcher acende ao abrir o jogo e apaga ao fechar.</small></div> <i /></button>}
      </section>
      <section className="set-group" aria-label="Celular, tablet ou Switch como segunda tela">
        <h3>Celular, tablet ou Switch como segunda tela</h3>
        <p className="setting-note">O Sunshine, no PC, manda a imagem da segunda tela para o aplicativo Moonlight no outro aparelho.</p>
        {stream && <p className="setting-note second-stream" role="status">{!stream.program ? 'O Sunshine não está instalado.' : !stream.open ? `O ${stream.program} está fechado.`
          : `O ${stream.program} está aberto${stream.screen ? ' e transmite ' + stream.screen : ''}. ${stream.connected ? 'Há um aparelho conectado.' : 'Nenhum aparelho conectado agora.'}`}</p>}
        {wrong && <p className="play-note">Ele está transmitindo outra tela, e não {chosen.name}. {stream.code ? 'Copie o código abaixo, abra as configurações dele e cole em Audio/Video → Display Device Id.' : 'Troque em Audio/Video, nas configurações dele.'}</p>}
        {stream && !stream.program && <button {...nav('second-get-sunshine')} className="setup-line" onClick={() => void window.api.secondLink('sunshine').catch(err => toast(failed(err), 'warn'))}>
          <div className="row-text">Baixar o Sunshine<small>Abre a página oficial. Você instala e cria a senha dele.</small></div> <span>›</span></button>}
        {stream?.code && chosen && <button {...nav('second-code')} className="setup-line" onClick={() => void window.api.copySecondCode().then(() => { sfx.accept(); toast('Código copiado.', 'ok'); }).catch(err => toast(failed(err), 'warn'))}>
          <div className="row-text">Copiar o código de {chosen.name}<small>É o que o {stream.program} usa para saber qual tela transmitir.</small></div> <span>›</span></button>}
        {stream?.open && <button {...nav('second-open-sunshine')} className="setup-line" onClick={() => void window.api.secondLink('panel').catch(err => toast(failed(err), 'warn'))}>
          <div className="row-text">Abrir as configurações do {stream.program}<small>Abre no navegador e pede a senha dele.</small></div> <span>›</span></button>}
        {state && !others.some(s => s.virtual) && <button {...nav('second-virtual')} className="setup-line" onClick={() => void window.api.secondLink('virtual').catch(err => toast(failed(err), 'warn'))}>
          <div className="row-text">Criar uma tela virtual<small>Para quem não tem outro monitor. Abre a página do Virtual Display Driver, um programa gratuito que você instala. Depois, a tela aparece na lista acima.</small></div> <span>›</span></button>}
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
