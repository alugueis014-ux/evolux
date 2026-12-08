"use client";
import {useEffect,useState} from 'react';
import {fetchGuia} from '@/lib/sessao-guia-client';
import {clienteEmpresa} from '@/lib/supabase-browser';
import CabecalhoModalCaixa from '../pdv/CabecalhoModalCaixa';

type Unidade={sigla:string;descricao:string;fator:number};
const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY||process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const db=url&&key?clienteEmpresa(url,key):null;

export default function UnidadesMedida({empresaId,fechar,token}:{empresaId:string;fechar:()=>void;token:()=>Promise<string>}){
 const [itens,I]=useState<Unidade[]>([]);
 const [sigla,S]=useState(''),[descricao,D]=useState(''),[fator,F]=useState(''),[editando,ED]=useState(false);
 const [erro,E]=useState(''),[aviso,A]=useState(''),[salvando,B]=useState(false),[revisao,R]=useState(0);
 useEffect(()=>{
  if(!db)return;
  const ctrl=new AbortController();
  void db.from('evolux_unidades_medida').select('sigla,descricao,fator').eq('empresa_id',empresaId).order('sigla').abortSignal(ctrl.signal).then(r=>{
   if(ctrl.signal.aborted)return;
   if(r.error)E(['PGRST205','42P01'].includes(r.error.code)?'Aplique a migração Cadastros - Unidades de medida.':r.error.message);
   else I(r.data||[]);
  });
  return()=>ctrl.abort();
 },[empresaId,revisao]);
 useEffect(()=>{
  const tecla=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!salvando){e.preventDefault();fechar();}};
  window.addEventListener('keydown',tecla);
  return()=>window.removeEventListener('keydown',tecla);
 },[fechar,salvando]);
 async function salvar(e:React.FormEvent){
  e.preventDefault();if(salvando)return;
  if(!editando&&itens.some(i=>i.sigla===sigla.trim())){E('Esta sigla já está cadastrada. Use Editar.');return;}
  B(true);E('');A('');
  try{
   const r=await fetchGuia('/api/unidades-medida',{method:'POST',headers:{Authorization:'Bearer '+await token(),'Content-Type':'application/json'},body:JSON.stringify({sigla,descricao,fator:Number(fator)})});
   const j=await r.json();if(!r.ok)throw Error(j.error);
   S('');D('');F('');ED(false);A('Unidade salva.');R(n=>n+1);
  }catch(e){E(e instanceof Error?e.message:'Não foi possível salvar.');}finally{B(false);}
 }
 return <div className="ev-product-overlay"><section className="ev-caixa-modal" role="dialog" aria-modal="true" aria-labelledby="ev-unidades-titulo" style={{width:"min(760px,96vw)"}}>
  <CabecalhoModalCaixa id="ev-unidades-titulo" titulo="Unidades de medida" fechar={fechar} desabilitado={salvando}/>
  <div className="ev-caixa-modal-corpo ev-unidades-medida">
   <form onSubmit={salvar}>
    <label>Sigla<input placeholder="CX21" value={sigla} required maxLength={12} pattern="[A-Z0-9]{1,12}" readOnly={editando} disabled={salvando} onChange={e=>S(e.target.value.toUpperCase())}/></label>
    <label>Descrição<input placeholder="Caixa com 21 unidades" value={descricao} required maxLength={80} disabled={salvando} onChange={e=>D(e.target.value)}/></label>
    <label>Unidades por embalagem<input type="number" inputMode="numeric" min={1} max={100000} step={1} value={fator} required disabled={salvando} onChange={e=>F(e.target.value)}/></label>
    <button type="submit" className="ev-caixa-modal-principal" disabled={salvando}>{salvando?'Salvando…':'Salvar'}</button>
    {editando&&<button type="button" className="ev-caixa-modal-secundario" disabled={salvando} onClick={()=>{S('');D('');F('');ED(false);}}>Cancelar edição</button>}
   </form>
   {erro&&<p role="alert">{erro}</p>}{aviso&&<p role="status">{aviso}</p>}
   {itens.length?<table><thead><tr><th>Sigla</th><th>Descrição</th><th>Unidades</th><th>Ação</th></tr></thead><tbody>
    {itens.map(i=><tr key={i.sigla}><td>{i.sigla}</td><td>{i.descricao}</td><td>{i.fator}</td><td><button type="button" disabled={salvando} onClick={()=>{S(i.sigla);D(i.descricao);F(String(i.fator));ED(true);E('');A('');}}>Editar</button></td></tr>)}
   </tbody></table>:<p>Nenhuma unidade personalizada cadastrada.</p>}
  </div>
 </section><style jsx global>{`
  .ev-unidades-medida form{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,160px),1fr));gap:12px;align-items:end}
  .ev-unidades-medida table{width:100%;border-collapse:collapse;margin-top:14px;text-align:left}
  .ev-unidades-medida :is(th,td){padding:8px;border-bottom:1px solid #dbe4ef}
 `}</style></div>;
}
