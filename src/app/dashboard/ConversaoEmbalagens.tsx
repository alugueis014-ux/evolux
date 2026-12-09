'use client';

import {useRef,useState,type FormEvent} from 'react';
import {fetchGuia} from '@/lib/sessao-guia-client';
import {diasValidade,type DadosEstoque,type ProdutoEstoque} from './EstoqueGestao';
import ValidadeProduto from './ValidadeProduto';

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
 const [loteId,setLote]=useState('');
 const [caixas,setCaixas]=useState('1');
 const [fator,setFator]=useState('');
 const [conferido,setConferido]=useState(false);
 const [ocupado,setOcupado]=useState(false);
 const [falha,setFalha]=useState('');
 const [sucesso,setSucesso]=useState('');
 const [cadastrarLote,setCadastrarLote]=useState(false);
 const operacao=useRef<{dados:string;id:string}|null>(null);
 const emEnvio=useRef(false);
 const produtos=dados?.produtos??[];
 const caixa=produtos.find(p=>p.id===origem);
 const cartela=produtos.find(p=>p.id===destino);
 const lotes=dados?.lotes.filter(l=>l.produto_id===origem && l.lote.trim().toLowerCase()!=='sem lote informado'
  && diasValidade(l.validade)>=0 && Number(l.quantidade)>=1)??[];
 const lote=lotes.find(l=>l.id===loteId);
 const quantidade=Number(caixas);
 const unidades=Number(fator);
 const quantidadesValidas=Number.isInteger(quantidade)&&quantidade>=1&&quantidade<=10000
  && Number.isInteger(unidades)&&unidades>=1&&unidades<=1000;
 const cabeNoEstoque=!!caixa&&!!lote&&quantidade<=Number(caixa.estoque_atual)&&quantidade<=Number(lote.quantidade);
 const podeSalvar=!!caixa&&!!cartela&&quantidadesValidas&&cabeNoEstoque&&conferido&&!erro&&!dados?.erroLotes;

 async function converter(e:FormEvent<HTMLFormElement>) {
  e.preventDefault();
  if (!podeSalvar || emEnvio.current || sucesso) return;
  emEnvio.current=true;
  setOcupado(true);
  setFalha('');
  try {
   const carga={acao:'converter_embalagem',caixa:origem,cartela:destino,lote:loteId,caixas:quantidade,fator:unidades,conferido};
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

 return <div className="ev-product-overlay">
  <section className="ev-product-window ev-conversao" role="dialog" aria-modal="true" aria-labelledby="titulo-conversao"
   onKeyDown={e=>{if(e.key==='Escape'&&!ocupado){e.stopPropagation();fechar();}}}>
   <header className="ev-product-heading"><h2 id="titulo-conversao">Conversão de embalagens</h2>
    <button type="button" aria-label="Fechar" onClick={fechar} disabled={ocupado}>×</button></header>
   {cadastrarLote&&caixa ? <div className="ev-conversao-corpo">
    <h3>Registrar lote · {caixa.descricao}</h3>
    <ValidadeProduto produtoId={caixa.id} token={token} atualizar={atualizar} exigirLote/>
    <button type="button" onClick={()=>setCadastrarLote(false)}>Voltar à conversão</button>
   </div> : <form onSubmit={converter}>
    <div className="ev-conversao-corpo">
     {(erro||dados?.erroLotes)&&<p role="alert">{erro||dados?.erroLotes}</p>}
     {!dados&&!erro&&<p role="status">Carregando estoque…</p>}
     {sucesso ? <p role="status">{sucesso}</p> : <fieldset disabled={ocupado||!dados}>
      <div className="ev-conversao-grade">
       <SelecionarProduto titulo="Caixa que sai" produtos={produtos.filter(p=>p.id!==destino)} selecionado={caixa}
        disabled={ocupado} selecionar={id=>{setOrigem(id);setLote('');setConferido(false);}}/>
       <SelecionarProduto titulo="Cartela que entra" produtos={produtos.filter(p=>p.id!==origem)} selecionado={cartela}
        disabled={ocupado} selecionar={id=>{setDestino(id);setConferido(false);}}/>
       <label>Lote da caixa<select value={loteId} disabled={!caixa} onChange={e=>{setLote(e.target.value);setConferido(false);}}>
        <option value="">Selecione o lote</option>
        {lotes.map(l=><option key={l.id} value={l.id}>{l.lote} · {l.validade.split('-').reverse().join('/')} · {l.quantidade} disponível(is)</option>)}
       </select></label>
       <div className="ev-conversao-grade">
        <label>Caixas a abrir<input type="number" min="1" max="10000" step="1" value={caixas} onChange={e=>{setCaixas(e.target.value);setConferido(false);}}/></label>
        <label>Cartelas por caixa<input type="number" min="1" max="1000" step="1" value={fator} onChange={e=>{setFator(e.target.value);setConferido(false);}}/></label>
       </div>
      </div>
      {caixa&&<button type="button" className="ev-conversao-lote" onClick={()=>setCadastrarLote(true)}>Registrar lote da caixa</button>}
      {lote&&quantidadesValidas&&!cabeNoEstoque&&<p role="alert">A quantidade informada excede o estoque da caixa ou do lote.</p>}
      {caixa&&cartela&&quantidadesValidas&&<div className="ev-conversao-resumo">
       <span>Saída <strong>{quantidade} caixa(s)</strong></span>
       <span>Entrada <strong>{quantidade*unidades} cartela(s)</strong></span>
      </div>}
      <label className="ev-conversao-confirmacao"><input type="checkbox" checked={conferido} onChange={e=>setConferido(e.target.checked)}/>
       Conferi que é o mesmo medicamento e que a embalagem é própria para fracionamento.</label>
     </fieldset>}
     {falha&&<p role="alert">{falha}</p>}
    </div>
    <footer className="ev-product-actions"><button type="button" onClick={fechar} disabled={ocupado}>Fechar</button>
     {!sucesso&&<button type="submit" className="ev-product-primary" disabled={!podeSalvar||ocupado}>{ocupado?'Registrando…':'Confirmar conversão'}</button>}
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
    .ev-conversao-lote{margin-top:12px}
    .ev-conversao button:disabled{opacity:.55;cursor:not-allowed}
    @media(max-width:650px){.ev-conversao-corpo>fieldset>.ev-conversao-grade{grid-template-columns:1fr}}
   `}</style>
  </section>
 </div>;
}
