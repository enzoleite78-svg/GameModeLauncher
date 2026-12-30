import { useLayoutEffect,useRef,useState } from 'react';
import { nav } from './Modal';
import { activate,focusByKey,move } from '../lib/nav';
import { useSettings } from '../lib/settings';
import { frontOpen,onNativeAction,type Action } from '../lib/input';
import './keyboard.css';

type Props={value:string;change:(s:string)=>void;cancel:()=>void;pad?:'hex'|'name'|'secret'|'note'|'args'|'url';masked?:boolean;native?:boolean;external?:(token:string)=>void;theme?:string};
const accents:Record<string,string>={'´':'\u0301','~':'\u0303','^':'\u0302','`':'\u0300'};

// O cursor usa caracteres Unicode inteiros. Em campos secretos o visor só recebe pontos.
export function Keyboard({value,change,cancel,pad='name',masked,native,external,theme}:Props){
 const settings=useSettings();
 const [upper,shift]=useState(!['args','url','secret'].includes(pad));
 const [symbols,page]=useState(false),[accent,dead]=useState('');
 const [pos,cursor]=useState([...value].length);
 const chars=[...value], at=Math.min(pos,chars.length);
 function insert(text:string){
   if(accent){text=text===' '?accent:(text+accents[accent]).normalize('NFC');dead('');}
   if(external){for(const c of text)external(c);return;}
   chars.splice(at,0,text);change(chars.join(''));cursor(at+[...text].length);
 }
 function erase(){if(accent){dead('');return;}if(external){external('Backspace');return;}
   if(at){chars.splice(at-1,1);change(chars.join(''));cursor(at-1);}}
 function arrow(n:number){if(external)external(n<0?'Left':'Right');else cursor(Math.max(0,Math.min(chars.length,at+n)));}
 function action(a:Action){
   if(a==='back'||a==='start')cancel();else if(a==='x')erase();else if(a==='y')insert(' ');
   else if(a==='lb'||a==='rb')arrow(a==='lb'?-1:1);else if(a==='accept')activate();
   else if(['up','down','left','right'].includes(a))move(a as 'up');
 }
 useLayoutEffect(()=>{
   const handler=(e:Event)=>{e.preventDefault();action((e as CustomEvent<Action>).detail);};
   window.addEventListener('keyboard-action',handler);
   const off=(external||native)?onNativeAction(action):undefined;
   return ()=>{window.removeEventListener('keyboard-action',handler);off?.();};
 });
 useLayoutEffect(()=>{focusByKey('key-0',false);},[]);
 // Teclado do PC: escreve direto. As setas continuam andando pelas teclas da tela e, depois delas, Enter aperta a escolhida.
 const typed=useRef(false);
 useLayoutEffect(()=>{
   if(external||native)return;
   const down=(e:KeyboardEvent)=>{
     // Com um aviso na frente, as letras não são para este campo.
     if(frontOpen())return;
     if(e.ctrlKey&&!e.altKey&&e.key.toLowerCase()==='v'){
       e.preventDefault();e.stopImmediatePropagation();
       void navigator.clipboard?.readText().then(t=>{const text=t.replace(/[\x00-\x1f]+/g,' ').trim();if(text)insert(text);}).catch(()=>{});return;
     }
     if(e.metaKey||e.ctrlKey!==e.altKey)return;
     if(e.key.startsWith('Arrow')){typed.current=false;return;}
     if([...e.key].length===1){if(pad==='hex'&&!/^[0-9a-f]$/i.test(e.key))return;insert(pad==='hex'?e.key.toUpperCase():e.key);}
     else if(e.key==='Backspace')erase();
     else if(e.key==='Enter'&&typed.current){e.preventDefault();e.stopImmediatePropagation();cancel();return;}
     else return;
     typed.current=true;e.preventDefault();e.stopImmediatePropagation();
   };
   window.addEventListener('keydown',down,true);return()=>window.removeEventListener('keydown',down,true);
 });
 const rows=pad==='hex'?['0123456789','ABCDEF']:symbols?['!@#$%&*()','[]{}<>/\\|','.,:;?_=+-','´~^`"\'']:['1234567890','QWERTYUIOP','ASDFGHJKLÇ','ZXCVBNM´~^`.'];
 const button=(id:string,label:string,click:()=>void)=><button key={id} {...nav(id)} onClick={click}>{label}</button>;
 return <section className="wide-keys" data-theme={theme??settings.keyboardTheme}>
 {!external && <output>{masked?'•'.repeat(at):chars.slice(0,at).join('')}<i>│</i>{masked?'•'.repeat(chars.length-at):chars.slice(at).join('')}{accent}</output>}
 {rows.map((row,r)=><div className="folder-keys" key={r}>{[...row].map((c,i)=>{
 const label=upper?c:c.toLowerCase();
 const id=pad==='hex'?r*10+i:/^[A-Z]$/.test(c)&&!symbols?c.charCodeAt(0)-65:100+r*20+i;
 return button('key-'+id,label,()=>Object.hasOwn(accents,c)?dead(c):insert(label));
 })}</div>)}
 <div>{pad!=='hex'&&<>{button('shift','Shift',()=>shift(!upper))}{button('symbols',symbols?'ABC':'Símbolos',()=>{page(!symbols);dead('');focusByKey('symbols',false);})}{button('space','Espaço',()=>insert(' '))}</>}
 {button('left','←',()=>arrow(-1))}{button('right','→',()=>arrow(1))}{button('erase','Apagar',erase)}
 {external?button('enter','Enter',()=>external('Enter')):button('clear','Limpar',()=>{change('');cursor(0);dead('');})}
 {button('done',external?'Pronto':'Enter · Pronto',cancel)}</div>
 {external&&<div>{['Tab','Up','Down','Escape'].map((k,i)=>button(k,['Tab','↑','↓','Esc'][i],()=>external(k)))}</div>}
 </section>;
}

// Abre com A ou clique no campo; só passar o foco não abre. Quem tem teclado próprio usa preventDefault no clique.
// Campos HTML existentes continuam usando seus eventos input e validações React.
export function AutoKeyboard(){
 const [preview,setPreview]=useState('');
 useLayoutEffect(()=>{
   const show=(e:Event)=>{change('');setPreview((e as CustomEvent<string>).detail);};
   window.addEventListener('preview-keys',show);return()=>window.removeEventListener('preview-keys',show);
 },[]);
 const [field,set]=useState<HTMLInputElement|HTMLTextAreaElement>();
 const [value,change]=useState('');
 useLayoutEffect(()=>{
 const click=(e:MouseEvent)=>{
 const el=e.target;
 if(e.defaultPrevented||!(el instanceof HTMLTextAreaElement||el instanceof HTMLInputElement&&['text','password','search','url'].includes(el.type))||el.readOnly||el.disabled)return;
 change(el.value);set(el);
 };
 document.addEventListener('click',click);return()=>document.removeEventListener('click',click);
 },[]);
 const dialog=useRef<HTMLDialogElement>(null);
 useLayoutEffect(()=>{if(field){dialog.current?.showModal();focusByKey('key-0',false);}},[field]);
 if(preview)return <dialog open data-nav-layer className="folder-dialog keyboard-preview"><Keyboard key={preview} theme={preview==='keyboard-neon'?'Neon':undefined} value={value} change={change} cancel={()=>setPreview('')}/></dialog>;
 return field?<dialog data-nav-layer ref={dialog} className="folder-dialog" onCancel={e=>e.preventDefault()}>
 <Keyboard value={value} masked={field.type==='password'} change={s=>{
 const proto=field instanceof HTMLInputElement?HTMLInputElement.prototype:HTMLTextAreaElement.prototype;
 Object.getOwnPropertyDescriptor(proto,'value')?.set?.call(field,field.maxLength>=0?s.slice(0,field.maxLength):s);
 field.dispatchEvent(new Event('input',{bubbles:true}));change(field.value);
 }} cancel={()=>{dialog.current?.close();set(undefined);change('');field.focus();}}/></dialog>:null;
}
