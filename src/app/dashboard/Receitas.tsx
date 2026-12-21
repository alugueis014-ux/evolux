'use client';
import {useState,useEffect,useCallback} from 'react';
import NumericInput from '../NumericInput';
import {fetchGuia} from '@/lib/sessao-guia-client';
import {supabase} from '@/lib/supabase';
const hoje=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date());
const brl=(n:number)=>n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
type R={id:string;data:string;descricao:string;categoria:string;forma:string;valor:number;natureza:string;cancelado_em:string|null};
export default function Receitas({empresaId,fechar,token,iniciarNovo=false}:{iniciarNovo?:boolean;empresaId:string;fechar:()=>void;token:()=>Promise<string>}){
 const [mes,M]=useState(hoje().slice(0,7)),[rows,S]=useState<R[]>([]),[erro,E]=useState(''),[busy,B]=useState(false),[novo,N]=useState(iniciarNovo);
 const [categorias,setCategorias]=useState<{id:string;nome:string}[]>([]);
 const [carregandoCategorias,setCarregandoCategorias]=useState(true);
 const [erroCategorias,setErroCategorias]=useState('');
 const carregarCategorias=useCallback(async()=>{
   setCarregandoCategorias(true);
   try{
     const {data,error}=await supabase.from('receita_categorias').select('id,nome').eq('empresa_id',empresaId).eq('ativo',true).order('nome');
     if(error)throw error;
     setCategorias(data??[]);setErroCategorias('');
   }catch{
     setCategorias([]);setErroCategorias('Não foi possível carregar as categorias cadastradas. Tente atualizar a lista.');
   }finally{
     setCarregandoCategorias(false);
   }
 },[empresaId]);
 useEffect(()=>{void carregarCategorias();},[carregarCategorias]);
 const [form,F]=useState({id:iniciarNovo?crypto.randomUUID():'',descricao:'',categoria:'',data:hoje(),forma:'dinheiro',valor:'',natureza:'conciliar',observacoes:''});
 const api=useCallback(async(body?:object)=>{const t=await token();const r=await fetchGuia('/api/receitas?mes='+mes,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${t}`,'Content-Type':'application/json'},cache:'no-store',...(body?{body:JSON.stringify(body)}:{})});const d=await r.json();if(!r.ok)throw Error(d.error);return d;},[token,mes]);
 const carregar=useCallback(async()=>{B(true);E('');try{S((await api()).rows);}catch(e){S([]);E(String(e));}finally{B(false);}},[api]);
 useEffect(()=>{void carregar();},[carregar]);
 useEffect(()=>{
   if(!novo)return;
   const tecla=(event:KeyboardEvent)=>{
     if(event.key!=='F12')return;
     event.preventDefault();event.stopImmediatePropagation();
     if(!busy)(document.getElementById('ev-receita-form') as HTMLFormElement | null)?.requestSubmit();
   };
   window.addEventListener('keydown',tecla,true);
   return()=>window.removeEventListener('keydown',tecla,true);
 },[novo,busy]);
 async function salvar(body:object){B(true);E('');try{await api(body);N(false);await carregar();}catch(e){E(String(e));}finally{B(false);}}
 const total=(natureza:string)=>rows.filter(r=>!r.cancelado_em&&r.natureza===natureza).reduce((s,r)=>s+Math.round(Number(r.valor)*100),0)/100;
 return <div className="ev-product-overlay">
   <section className="ev-product-window" role="dialog" aria-modal="true" style={{width:'min(1000px,96vw)',maxHeight:'92vh',background:'white',borderRadius:14,display:'flex',flexDirection:'column',overflow:'hidden'}}>
     <div className="ev-product-heading">
       <h2>Receitas</h2>
       <button type="button" className="ev-rec-fechar" aria-label="Fechar receitas" onClick={fechar}>×</button>
     </div>
     <main className="ev-rec" style={{padding:16,overflow:'auto'}}>
       <p>Entradas fora do turno de caixa. Valores a conciliar não são receitas próprias.</p>
       <div className="ev-rec-bar">
         <strong>Receitas: {brl(total('receita'))}</strong>
         <strong>A conciliar: {brl(total('conciliar'))}</strong>
         <input type="month" value={mes} onChange={e=>M(e.target.value)}/>
         <button disabled={busy} onClick={()=>{void carregarCategorias();F({...form,id:crypto.randomUUID(),descricao:'',categoria:'',valor:'',data:hoje(),observacoes:'',natureza:'conciliar'});N(true)}}>+ Nova receita</button>
       </div>
       {erro&&<p role="alert">{erro}</p>}
       {novo?<form id="ev-receita-form" onSubmit={e=>{e.preventDefault();void salvar({...form,valor:Number(form.valor.replace(',','.'))})}}>
         <div className="ev-rec-fields">
           <label>Descrição<input required type="text" value={form.descricao} onChange={e=>F({...form,descricao:e.target.value})}/></label>
           <label>Categoria<select required disabled={carregandoCategorias||!!erroCategorias} value={form.categoria} onChange={e=>F({...form,categoria:e.target.value})}><option value="">{carregandoCategorias?'Carregando categorias...':'Selecione uma categoria'}</option>{categorias.map(c=><option key={c.id} value={c.nome}>{c.nome}</option>)}</select></label>
           <label>Data<input required type="date" value={form.data} onChange={e=>F({...form,data:e.target.value})}/></label>
           <label>Valor (R$)<NumericInput required aria-label="Valor em reais" decimalSeparator="," inputMode="decimal" value={form.valor} onChange={e=>F({...form,valor:e.target.value})}/></label>
           <label>Observações<input type="text" value={form.observacoes} onChange={e=>F({...form,observacoes:e.target.value})}/></label>
           <label>Forma<select value={form.forma} onChange={e=>F({...form,forma:e.target.value})}><option value="dinheiro">Dinheiro</option><option value="pix">PIX</option><option value="transferencia">Transferência</option></select></label>
           <label>Natureza<select value={form.natureza} onChange={e=>F({...form,natureza:e.target.value})}><option value="conciliar">Valores a conciliar</option><option value="receita">Receita própria confirmada</option></select></label>
         </div>
         {erroCategorias&&<p role="alert">{erroCategorias}</p>}
         {!carregandoCategorias&&!categorias.length&&!erroCategorias&&<p className="ev-rec-hint">Nenhuma categoria ativa cadastrada. Cadastre ou ative categorias em Cadastros → Despesas e Receitas → Receitas.</p>}
         <div className="ev-rec-form-acoes"><button type="submit" disabled={busy} aria-keyshortcuts="F12">{busy?'Salvando...':'Salvar (F12)'}</button><button className="ev-rec-cancelar" type="button" onClick={()=>N(false)}>Voltar</button></div>
       </form>:<table><thead><tr>{['Data','Descrição','Categoria','Forma','Valor','Situação','Ações'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.id}><td>{r.data.split('-').reverse().join('/')}</td><td>{r.descricao}</td><td>{r.categoria}</td><td>{r.forma}</td><td>{brl(Number(r.valor))}</td><td>{r.cancelado_em?'Cancelado':r.natureza==='conciliar'?'A conciliar':'Receita'}</td><td>{!r.cancelado_em&&<button disabled={busy} onClick={()=>{const motivo=prompt('Motivo do cancelamento');if(motivo?.trim())void salvar({acao:'cancelar',id:r.id,motivo})}}>Cancelar</button>}</td></tr>)}</tbody></table>}
       {!novo&&!rows.length&&!busy&&<p>Nenhum lançamento.</p>}
     </main>
     <style jsx>{`.ev-rec-bar{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:16px}.ev-rec-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-bottom:12px}.ev-rec label{display:grid;gap:5px}.ev-rec input,.ev-rec select{padding:8px;border:1px solid #cbd5e1;border-radius:7px;min-width:0}.ev-rec button{background:#10264c;color:white;border:0;border-radius:7px;padding:8px;cursor:pointer}.ev-rec button.ev-rec-cancelar{background:#b42318!important;color:white!important;border:1px solid #991b1b!important}.ev-product-heading .ev-rec-fechar{background:#b42318!important;color:white!important;border:1px solid #991b1b!important}.ev-rec-form-acoes{display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-top:12px}.ev-rec-form-acoes button{min-height:40px;min-width:104px;font-weight:700}.ev-rec-hint{font-size:12px;color:#64748b}.ev-rec button:disabled{opacity:.5;cursor:not-allowed}.ev-rec table{width:100%;border-collapse:collapse;font-size:13px}.ev-rec td,.ev-rec th{text-align:left;padding:8px;border-bottom:1px solid #e2e8f0}.ev-rec td:nth-child(5),.ev-rec th:nth-child(5){text-align:right}`}</style>
   </section>
 </div>;
}
