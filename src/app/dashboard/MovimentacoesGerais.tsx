"use client";

import {useEffect,useState} from "react";
import {imprimirLivro} from "@/lib/exportar-livro-caixa";
import {fetchGuia} from "@/lib/sessao-guia-client";
import CabecalhoModalCaixa from "../pdv/CabecalhoModalCaixa";

type Evento={id:string;tipo:string;titulo:string;descricao:string;data:string;valor?:number;operador?:string|null};
type Dados={eventos:Evento[];pendencias:string[];limite:number};
const formatoData=new Intl.DateTimeFormat("pt-BR",{timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"short"});
const moeda=new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"});

export default function MovimentacoesGerais({token,onAbrir,fechar}:{token:()=>Promise<string>;onAbrir:(tipo:string)=>void;fechar:()=>void}){
 const [de,setDe]=useState(""),[ate,setAte]=useState("");
 const [tipo,setTipo]=useState(""),[operador,setOperador]=useState("");
 const [dados,setDados]=useState<Dados|null>(null),[erro,setErro]=useState(""),[carregando,setCarregando]=useState(true);
 useEffect(()=>{
  const controle=new AbortController();
  async function carregar(){
   setCarregando(true);setErro("");
   try{
    const query=new URLSearchParams();
    if(de)query.set("de",de);
    if(ate)query.set("ate",ate);
    const r=await fetchGuia("/api/movimentacoes?"+query,{headers:{Authorization:`Bearer ${await token()}`},signal:controle.signal});
    const resposta=await r.json();
    if(!r.ok)throw Error(resposta.error);
    if(!controle.signal.aborted)setDados(resposta);
   }catch(e){if(!controle.signal.aborted){setDados(null);setErro(e instanceof Error?e.message:"Falha na consulta.");}}
   finally{if(!controle.signal.aborted)setCarregando(false);}
  }
  void carregar();
  return()=>controle.abort();
 },[token,de,ate]);
 useEffect(()=>{
  const tecla=(e:KeyboardEvent)=>{if(e.key==="Escape"){e.stopImmediatePropagation();fechar();}};
  window.addEventListener("keydown",tecla,true);
  return()=>window.removeEventListener("keydown",tecla,true);
 },[fechar]);
 const eventos=dados?.eventos??[];
 const operadores=[...new Set(eventos.map(e=>e.operador).filter((n):n is string=>!!n))].sort((a,b)=>a.localeCompare(b,"pt-BR"));
 function lista(linhas:Evento[]){
  if(carregando)return <p role="status">Consultando movimentações…</p>;
  if(erro)return <p role="alert">{erro}</p>;
  if(!linhas.length)return <p>Nenhuma movimentação encontrada.</p>;
  return <ol className="ev-linha-tempo">{linhas.map(e=><li key={e.id}><time dateTime={e.data}>{formatoData.format(new Date(e.data))}</time><strong>{e.titulo}{e.valor==null?"":" · "+moeda.format(e.valor)}</strong><span>{[e.descricao,e.operador].filter(Boolean).join(" · ")}</span><button type="button" onClick={()=>onAbrir(e.tipo)}>Abrir {e.tipo.toLocaleLowerCase("pt-BR")}</button></li>)}</ol>;
 }
 const filtrados=eventos.filter(e=>(!tipo||e.tipo===tipo)&&(!operador||e.operador===operador));
 return <div className="ev-product-overlay"><section className="ev-caixa-modal" role="dialog" aria-modal="true" aria-labelledby="ev-movimentacoes-titulo">
   <CabecalhoModalCaixa id="ev-movimentacoes-titulo" titulo="Movimentações gerais" fechar={fechar} focarAcao/>
   <div className="ev-caixa-modal-corpo">
    <div className="ev-movimentacoes-filtros">
     <label>Data inicial<input type="date" value={de} onChange={e=>setDe(e.target.value)}/></label>
     <label>Data final<input type="date" value={ate} onChange={e=>setAte(e.target.value)}/></label>
     <label>Tipo<select value={tipo} onChange={e=>setTipo(e.target.value)}><option value="">Todos</option>{["Bancos","Caixa","Crediário","Estoque","Financeiro","Vendas"].map(t=><option key={t}>{t}</option>)}</select></label>
     <label>Operador<select value={operador} onChange={e=>setOperador(e.target.value)}><option value="">Todos</option>{operadores.map(n=><option key={n}>{n}</option>)}</select></label>
    </div>
    {dados?.pendencias.length ? <p role="status">Fontes indisponíveis: {dados.pendencias.join(", ")}.</p> : null}
    <p className="ev-movimentacoes-limite">Até {dados?.limite??100} registros recentes por fonte no período selecionado.</p>
    {lista(filtrados)}
    <button className="ev-caixa-modal-principal" type="button" disabled={carregando||!filtrados.length} onClick={()=>{
     try{
      imprimirLivro([
       {tipo:"cabecalho",celulas:["Movimentações gerais"]},
       {tipo:"cabecalho",celulas:["Data", "Tipo", "Evento", "Operador", "Valor"]},
       ...filtrados.map(e=>({tipo:"turno" as const,celulas:[formatoData.format(new Date(e.data)),e.tipo,[e.titulo,e.descricao].filter(Boolean).join(" · "),e.operador||"—",e.valor==null?"—":moeda.format(e.valor)]}))
      ],de||new Date().toLocaleDateString("sv-SE"),false,"Movimentações gerais");
     }catch(e){setErro(e instanceof Error?e.message:"Falha ao abrir a prévia.");}
    }}>Abrir prévia</button>
   </div>
  </section></div>;
}
