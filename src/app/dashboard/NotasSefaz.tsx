"use client";

import {useCallback,useEffect,useRef,useState} from "react";
import {fetchGuia} from "@/lib/sessao-guia-client";
import CabecalhoModalCaixa from "../pdv/CabecalhoModalCaixa";

type Nota = {chave:string;fornecedor:string;emissao:string|null;valor:number|null;xml_disponivel:boolean};
type Lista = {notas:Nota[];configurada:boolean;estado:{ultima_consulta:string|null;proxima_consulta:string|null;situacao:string|null}|null};

export default function NotasSefaz({fechar,abrir,token}:{
  fechar:()=>void;
  abrir:(arquivo:File)=>void;
  token:()=>Promise<string>;
}) {
  const [lista,setLista]=useState<Lista|null>(null);
  const [ocupado,setOcupado]=useState(false);
  const [mensagem,setMensagem]=useState("");
  const [agora,setAgora]=useState(()=>Date.now());
  const proximaConsulta=Date.parse(lista?.estado?.proxima_consulta??"");
  const aguardando=proximaConsulta>agora;
  const emCurso=useRef(false);
  const consultar=useCallback(async (metodo="GET",chave?:string)=>{
    const acesso=await token();
    const r=await fetchGuia("/api/sefaz"+(chave?"?chave="+encodeURIComponent(chave):""),{
      method:metodo,headers:{Authorization:"Bearer "+acesso},cache:"no-store"
    });
    const dados=await r.json();
    if(!r.ok)throw Error(dados.error || "Falha na consulta.");
    return dados;
  },[token]);
  const atualizar=useCallback(async (sincronizar:boolean)=>{
    if(emCurso.current)return;
    emCurso.current=true;
    setOcupado(true);
    setMensagem("");
    try{
      const r=sincronizar?await consultar("POST"):null;
      setLista(await consultar());
      setAgora(Date.now());
      if(r)setMensagem(r.aguardando?"O próximo horário de consulta é definido pelo intervalo da SEFAZ."
        : r.status==="656"?"":r.status==="137"?"Nenhum documento novo.":r.status==="138"?`${r.quantidade} NF-e neste lote.`:`A SEFAZ retornou o código ${r.status}.`);
    }catch(e){setMensagem(e instanceof Error?e.message:"Falha na consulta.");}
    finally{emCurso.current=false;setOcupado(false);}
  },[consultar]);
  useEffect(()=>{void atualizar(false);},[atualizar]);
  useEffect(()=>{
    if(!aguardando)return;
    const timer=window.setTimeout(()=>setAgora(Date.now()),Math.min(proximaConsulta-Date.now()+100,2147483647));
    return ()=>window.clearTimeout(timer);
  },[aguardando,proximaConsulta]);
  async function darEntrada(nota:Nota){
    if(emCurso.current)return;
    emCurso.current=true;
    setOcupado(true);
    try{
      const {xml}=await consultar("GET",nota.chave);
      abrir(new File([xml],nota.chave+".xml",{type:"application/xml"}));
    }catch(e){setMensagem(e instanceof Error?e.message:"Falha ao abrir XML.");}
    finally{emCurso.current=false;setOcupado(false);}
  }
  return <div className="ev-product-overlay"><section className="ev-caixa-modal ev-sefaz" role="dialog" aria-modal="true"
    aria-labelledby="ev-sefaz-titulo" onKeyDown={e=>{if(e.key==="Escape"&&!ocupado)fechar();}}>
    <CabecalhoModalCaixa id="ev-sefaz-titulo" titulo="Notas recebidas da SEFAZ" fechar={fechar} focarAcao atalhoEsc desabilitado={ocupado}/>
    <div className="ev-sefaz-corpo">
      <button type="button" disabled={ocupado||aguardando||lista?.configurada===false} onClick={()=>void atualizar(true)}>Consultar SEFAZ</button>
      <button type="button" disabled={ocupado} onClick={()=>void atualizar(false)}>Atualizar lista</button>
      {lista?.configurada===false&&<p>Cadastre o certificado A1 em Gestão → Certificado digital para consultar novas notas.</p>}
      {ocupado&&<p role="status">Consultando…</p>}
      {mensagem&&<p role="status">{mensagem}</p>}
      {lista?.estado?.situacao==="656"&&<p role="status">A SEFAZ aplicou um bloqueio temporário de consultas para este CNPJ (código 656).</p>}
      {aguardando&&<p>Próxima tentativa a partir de {new Date(proximaConsulta).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"short"})}.</p>}
      {lista?.notas.length===0&&<p>Nenhuma NF-e disponível na lista.</p>}
      {!!lista?.notas.length&&<table><thead><tr>{["Fornecedor e chave","Emissão","Valor","Situação","Ação"].map(t=><th key={t} scope="col">{t}</th>)}</tr></thead>
        <tbody>{lista.notas.map(nota=><tr key={nota.chave}>
          <td>{nota.fornecedor}<small>{nota.chave}</small></td>
          <td>{nota.emissao?.slice(0,10).split("-").reverse().join("/")||"—"}</td>
          <td>{nota.valor==null?"—":Number(nota.valor).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>
          <td>{nota.xml_disponivel?"XML disponível":"Resumo · aguarda XML completo"}</td>
          <td>{nota.xml_disponivel&&<button type="button" disabled={ocupado} onClick={()=>void darEntrada(nota)}>Dar entrada</button>}</td>
        </tr>)}</tbody></table>}
    </div>
    <style jsx>{`
      .ev-sefaz{width:min(1080px,96vw);max-height:92dvh}
      .ev-sefaz-corpo{padding:18px;overflow:auto}
      button{background:#10264c;color:white;border:0;border-radius:8px;padding:9px 12px;margin-right:8px;cursor:pointer}
      button:disabled{opacity:.5;cursor:default}
      table{width:100%;border-collapse:collapse;margin-top:14px}
      th,td{text-align:left;padding:10px;border-bottom:1px solid #dbe4f1}
      th{background:#edf3fc} small{display:block;overflow-wrap:anywhere;color:#52647e}
    `}</style>
  </section></div>;
}
