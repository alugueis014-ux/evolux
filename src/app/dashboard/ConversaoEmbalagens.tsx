'use client';

import {useEffect,useRef,useState,type FormEvent} from 'react';
import {fetchGuia} from '@/lib/sessao-guia-client';
import {type DadosEstoque,type ProdutoEstoque} from './EstoqueGestao';
type Conversao = {id:string;caixa?:string;cartela?:string;caixas:number;cartelas_por_caixa:number;criado_em:string;estornado_em:string|null};

function SelecionarProduto({titulo,produtos,selecionado,selecionar,disabled}:{
 titulo:string;produtos:ProdutoEstoque[];selecionado?:ProdutoEstoque;
 selecionar:(id:string)=>void;disabled:boolean;
}) {
 const [busca,setBusca]=useState('');
 const termo=busca.trim().toLocaleLowerCase('pt-BR');
 const resultados=termo ? produtos.filter(p=>
  [p.descricao,p.codigo,p.codigo_barras].some(v=>String(v??'').toLocaleLowerCase('pt-BR').includes(termo))
 ).slice(0,8) : [];
 return <div className="ev-conversao-produto">
  <label>{titulo}<input value={selecionado?.descricao??busca} disabled={disabled}
   placeholder="Nome, código ou EAN" onChange={e=>{selecionar('');setBusca(e.target.value);}}/></label>
  {selecionado ? <small>Cód. {selecionado.codigo} · Estoque atual {selecionado.estoque_atual}</small>
   : termo && <div className="ev-conversao-resultados">
    {resultados.length ? resultados.map(p=><button key={p.id} type="button" disabled={disabled}
     onClick={()=>{setBusca('');selecionar(p.id);}}><strong>{p.descricao}</strong><small>Cód. {p.codigo} · Estoque {p.estoque_atual}</small></button>)
     : <small>Nenhum produto encontrado.</small>}
   </div>}
 </div>;
}

export default function ConversaoEmbalagens({dados,erro,token,fechar,atualizar}:{
 dados:DadosEstoque|null;erro:string;token:()=>Promise<string>;fechar:()=>void;atualizar:()=>Promise<void>;
}) {
 const [origem,setOrigem]=useState('');
 const [destino,setDestino]=useState('');
 const [caixas,setCaixas]=useState('1');
 const [fator,setFator]=useState('');
 const [ocupado,setOcupado]=useState(false);
 const [falha,setFalha]=useState('');
 const [sucesso,setSucesso]=useState('');
 const [historico,setHistorico]=useState<Conversao[]|null>(null);
 const formulario=useRef<HTMLFormElement>(null);
 const operacao=useRef<{dados:string;id:string}|null>(null);
 const emEnvio=useRef(false);
 const produtos=dados?.produtos??[];
 const caixa=produtos.find(p=>p.id===origem);
 const cartela=produtos.find(p=>p.id===destino);
 const quantidade=Number(caixas);
 const unidades=Number(fator);
 const quantidadesValidas=Number.isInteger(quantidade)&&quantidade>=1&&quantidade<=10000
  && Number.isInteger(unidades)&&unidades>=1&&unidades<=1000;
 const cabeNoEstoque=!!caixa&&quantidade<=Number(caixa.estoque_atual);
 const podeSalvar=!!caixa&&!!cartela&&quantidadesValidas&&cabeNoEstoque&&!erro&&!dados?.erroLotes;

 async function converter(e:FormEvent<HTMLFormElement>) {
  e.preventDefault();
  if (!podeSalvar || emEnvio.current || sucesso) return;
  emEnvio.current=true;
  setOcupado(true);
  setFalha('');
  try {
   const carga={acao:'converter_embalagem',caixa:origem,cartela:destino,caixas:quantidade,fator:unidades};
   const chave=JSON.stringify(carga);
   if (operacao.current?.dados!==chave) operacao.current={dados:chave,id:crypto.randomUUID()};
   const acesso=await token();
   const resposta=await fetchGuia('/api/estoque',{
    method:'POST',headers:{Authorization:`Bearer ${acesso}`,'Content-Type':'application/json'},
    body:JSON.stringify({...carga,id:operacao.current.id})
   });
   const resultado=await resposta.json();
   if (!resposta.ok) throw Error(resultado.error||'Falha ao registrar a conversão.');
   setSucesso(`Conversão registrada. Saíram ${quantidade} caixa(s) e entraram ${quantidade*unidades} cartela(s).`);
   void atualizar();
  } catch (erro) {
   setFalha(erro instanceof Error?erro.message:'Falha ao registrar a conversão.');
  } finally {
   emEnvio.current=false;
   setOcupado(false);
  }
 }

 async function consultarHistorico(id?:string){
  if(emEnvio.current)return;
  emEnvio.current=true;
  setOcupado(true);
  setFalha('');
  try{
   const acesso=await token();
   const headers={Authorization:'Bearer '+acesso,'Content-Type':'application/json'};
   if(id){
    const estorno=await fetchGuia('/api/estoque',{method:'POST',headers,body:JSON.stringify({acao:'estornar_conversao',id})});
    const resultado=await estorno.json();
    if(!estorno.ok)throw Error(resultado.error);
    setHistorico(atual=>atual?.map(item=>item.id===id?{...item,estornado_em:new Date().toISOString()}:item)??null);
    setSucesso('Conversão desfeita e estoque atualizado.');
    void atualizar();
   }
   const resposta=await fetchGuia('/api/estoque?conversoes=1',{headers,cache:'no-store'});
   const resultado=await resposta.json();
   if(!resposta.ok)throw Error(resultado.error);
   setHistorico(resultado.conversoes);
  }catch(erro){setFalha(erro instanceof Error?erro.message:'Falha ao consultar conversões.');}
  finally{emEnvio.current=false;setOcupado(false);}
 }
 useEffect(()=>{
  function atalho(e:KeyboardEvent){
   if(e.key!=='F12'||e.repeat||e.defaultPrevented)return;
   e.preventDefault();
   if(podeSalvar&&!ocupado&&!sucesso&&historico===null)formulario.current?.requestSubmit();
  }
  window.addEventListener('keydown',atalho);
  return ()=>window.removeEventListener('keydown',atalho);
 },[podeSalvar,ocupado,sucesso,historico]);

 return <div className="ev-product-overlay">
  <section className="ev-product-window ev-conversao" role="dialog" aria-modal="true" aria-labelledby="titulo-conversao"
   onKeyDown={e=>{if(e.key==='Escape'&&!ocupado){e.stopPropagation();fechar();}}}>
   <header className="ev-product-heading"><h2 id="titulo-conversao">Conversão de embalagens</h2>
    <button type="button" aria-label="Fechar" onClick={fechar} disabled={ocupado}>×</button></header>
   {historico!==null ? <div className="ev-conversao-corpo">
    <h3>Histórico de conversões</h3>
    {falha&&<p role="alert">{falha}</p>}
    {sucesso&&<p role="status">{sucesso}</p>}
    {!historico.length&&<p>Nenhuma conversão registrada.</p>}
    <ul className="ev-conversao-historico">{historico.map(item=><li key={item.id}>
     <div><strong>{item.caixa||'Caixa'} → {item.cartela||'Cartela'}</strong>
      <small>{new Date(item.criado_em).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})} · {item.caixas} caixa(s) → {item.caixas*item.cartelas_por_caixa} cartela(s)</small></div>
     {item.estornado_em?<strong>Desfeita</strong>:<button type="button" className="ev-conversao-estornar" disabled={ocupado}
      onClick={()=>{if(window.confirm('Desfazer esta conversão e reverter os estoques?'))void consultarHistorico(item.id);}}>Desfazer conversão</button>}
    </li>)}</ul>
    <button type="button" disabled={ocupado} onClick={()=>{setHistorico(null);setFalha('');setSucesso('');operacao.current=null;}}>Voltar à conversão</button>
   </div> : <form ref={formulario} onSubmit={converter}>
    <div className="ev-conversao-corpo">
     {(erro||dados?.erroLotes)&&<p role="alert">{erro||dados?.erroLotes}</p>}
     {!dados&&!erro&&<p role="status">Carregando estoque…</p>}
     {sucesso ? <p role="status">{sucesso}</p> : <fieldset disabled={ocupado||!dados}>
      <div className="ev-conversao-grade">
       <SelecionarProduto titulo="Caixa que sai" produtos={produtos.filter(p=>p.id!==destino)} selecionado={caixa}
        disabled={ocupado} selecionar={id=>{setOrigem(id);}}/>
       <SelecionarProduto titulo="Cartela que entra" produtos={produtos.filter(p=>p.id!==origem)} selecionado={cartela}
        disabled={ocupado} selecionar={id=>{setDestino(id);}}/>
       <div className="ev-conversao-grade">
        <label>Caixas a abrir<input type="number" min="1" max="10000" step="1" value={caixas} onChange={e=>{setCaixas(e.target.value);}}/></label>
        <label>Cartelas por caixa<input type="number" min="1" max="1000" step="1" value={fator} onChange={e=>{setFator(e.target.value);}}/></label>
       </div>
      </div>
      {caixa&&quantidadesValidas&&!cabeNoEstoque&&<p role="alert">A quantidade informada excede o estoque da caixa.</p>}
      {caixa&&cartela&&quantidadesValidas&&<div className="ev-conversao-resumo">
       <span>Saída <strong>{quantidade} caixa(s)</strong></span>
       <span>Entrada <strong>{quantidade*unidades} cartela(s)</strong></span>
      </div>}
     </fieldset>}
     {falha&&<p role="alert">{falha}</p>}
    </div>
    <footer className="ev-product-actions"><button type="button" onClick={()=>void consultarHistorico()} disabled={ocupado}>Histórico</button><button type="button" onClick={fechar} disabled={ocupado}>Fechar</button>
     {!sucesso&&<button type="submit" aria-keyshortcuts="F12" className="ev-product-primary" disabled={!podeSalvar||ocupado}>{ocupado?'Registrando…':'Confirmar conversão (F12)'}</button>}
    </footer>
   </form>}
   <style>{`
    .ev-conversao{width:min(1040px,96vw);max-height:92dvh;background:white;color:#10264c}
    .ev-conversao form{display:flex;flex-direction:column;min-height:0}
    .ev-conversao-corpo{padding:20px;overflow:auto}
    .ev-conversao fieldset{border:0;margin:0;padding:0;min-width:0}
    .ev-conversao-grade{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
    .ev-conversao label{display:grid;gap:6px;font-weight:650;min-width:0}
    .ev-conversao input:not([type=checkbox]),.ev-conversao select{width:100%;height:42px;box-sizing:border-box;border:1px solid #becde4;border-radius:8px;padding:0 10px;background:white;color:inherit;font:inherit;font-weight:400}
    .ev-conversao small{display:block;margin-top:4px;color:#52647e}
    .ev-conversao-resultados{display:grid;gap:4px;margin-top:6px}
    .ev-conversao-resultados button{text-align:left;border:1px solid #d8e3f4;background:#f3f7fc;color:inherit;border-radius:6px;padding:7px 10px;cursor:pointer}
    .ev-conversao-resumo{display:flex;flex-wrap:wrap;gap:24px;background:#edf3fc;border-radius:8px;padding:12px;margin-top:16px}
    .ev-conversao label.ev-conversao-confirmacao{display:flex;align-items:center;margin-top:16px;font-weight:400}
    .ev-conversao [role=alert]{color:#ad2018}
    .ev-conversao [role=status]{color:#086338}
    .ev-conversao footer{display:flex;justify-content:flex-end;gap:8px;padding:12px 20px;border-top:1px solid #d8e3f4}
    .ev-conversao footer button{padding:9px 15px;border:1px solid #becde4;border-radius:8px;background:white;color:inherit;cursor:pointer}
    .ev-conversao footer button[type=submit]{background:#10264c;color:white}
    .ev-conversao-grade>.ev-conversao-grade{grid-column:1/-1}
    .ev-conversao-historico{list-style:none;padding:0}
    .ev-conversao-historico li{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 0;border-bottom:1px solid #d8e3f4}
    .ev-conversao-estornar{background:#b42318;color:white;border:0;border-radius:8px;padding:8px 12px;cursor:pointer}
    .ev-conversao button:disabled{opacity:.55;cursor:not-allowed}
    @media(max-width:650px){.ev-conversao-corpo>fieldset>.ev-conversao-grade{grid-template-columns:1fr}}
   `}</style>
  </section>
 </div>;
}
