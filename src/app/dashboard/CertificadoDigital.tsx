"use client";

import {useEffect,useRef,useState,type FormEvent} from "react";
import {fetchGuia} from "@/lib/sessao-guia-client";
import {dataValidadeCertificado} from "@/lib/validade-certificado";
import CabecalhoModalCaixa from "../pdv/CabecalhoModalCaixa";

type Dados = {cnpj:string;ufs:[string,string][];cadastro:{cnpj:string;uf:string;atualizado_em:string;validade:string|null}|null};

export default function CertificadoDigital({fechar,token}:{fechar:()=>void;token:()=>Promise<string>}) {
  const [dados,setDados]=useState<Dados|null>(null);
  const [erro,setErro]=useState("");
  const [aviso,setAviso]=useState("");
  const [salvando,setSalvando]=useState(false);
  const [substituindo,setSubstituindo]=useState(false);
  const emEnvio=useRef(false);
  useEffect(()=>{
    const cancelamento=new AbortController();
    async function carregar(){
      try{
        const acesso=await token();
        const resposta=await fetchGuia("/api/sefaz?certificado=1",{headers:{Authorization:"Bearer "+acesso},signal:cancelamento.signal,cache:"no-store"});
        const json=await resposta.json();
        if(!resposta.ok)throw Error(json.error);
        if(!cancelamento.signal.aborted)setDados(json);
      }catch(e){if(!cancelamento.signal.aborted)setErro(e instanceof Error?e.message:"Falha ao consultar cadastro.");}
    }
    void carregar();
    return ()=>cancelamento.abort();
  },[token]);

  async function salvar(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(emEnvio.current||!dados)return;
    const formulario=e.currentTarget;
    const corpo=new FormData(formulario);
    const arquivo=corpo.get("arquivo");
    if(!(arquivo instanceof File)||arquivo.size>2*1024*1024){setErro("Selecione um arquivo de até 2 MB.");return;}
    emEnvio.current=true;
    setSalvando(true);setErro("");setAviso("");
    try{
      const acesso=await token();
      const resposta=await fetchGuia("/api/sefaz?certificado=1",{method:"POST",headers:{Authorization:"Bearer "+acesso},body:corpo});
      const json=await resposta.json();
      if(!resposta.ok)throw Error(json.error);
      formulario.reset();
      setDados({...dados,cadastro:json.cadastro});
      setSubstituindo(false);
      setAviso("Certificado salvo. Teste a consulta em Notas Fiscais (F6) → Notas recebidas da SEFAZ.");
    }catch(e){setErro(e instanceof Error?e.message:"Falha ao salvar certificado.");}
    finally{emEnvio.current=false;setSalvando(false);}
  }

  return <div className="ev-product-overlay"><section className="ev-caixa-modal ev-certificado" role="dialog" aria-modal="true"
    aria-labelledby="ev-certificado-titulo" onKeyDown={e=>{if(e.key==="Escape"&&!salvando)fechar();}}>
    <CabecalhoModalCaixa id="ev-certificado-titulo" titulo="Certificado digital" fechar={fechar} desabilitado={salvando} focarAcao atalhoEsc/>
    <form onSubmit={salvar}>
      {erro&&<p role="alert">{erro}</p>}
      {aviso&&<p role="status">{aviso}</p>}
      {!dados&&!erro&&<p role="status">Carregando configuração…</p>}
      {dados&&<>
        <p>CNPJ da empresa <strong>{dados.cnpj||"Não informado"}</strong></p>
        {dados.cadastro&&!substituindo ? <>
          <div className="ev-certificado-cadastrado">
            <strong>Certificado A1 cadastrado</strong>
            <span>UF do estabelecimento · {dados.ufs.find(([,codigo])=>codigo===dados.cadastro?.uf)?.[0]??dados.cadastro.uf}</span>
            <span>Salvo em {new Date(dados.cadastro.atualizado_em).toLocaleDateString("pt-BR",{timeZone:"America/Sao_Paulo"})}</span>
            <span>Validade · <strong>{dados.cadastro.validade?dataValidadeCertificado(dados.cadastro.validade):"Indisponível"}</strong></span>
          </div>
          <div className="ev-certificado-acoes"><button type="button" onClick={()=>{setAviso("");setErro("");setSubstituindo(true);}}>Substituir certificado</button></div>
        </> : <fieldset disabled={salvando||dados.cnpj.length!==14}>
          <label>Arquivo A1 <input type="file" name="arquivo" accept=".pfx,.p12" required/></label>
          <label>Senha do certificado <input type="password" name="senha" autoComplete="off" maxLength={512}/></label>
          <label>UF do estabelecimento <select key={dados.cadastro?.uf} name="uf" defaultValue={dados.cadastro?.uf??""} required>
            <option value="">Selecione</option>
            {dados.ufs.map(([uf,codigo])=><option key={uf} value={codigo}>{uf}</option>)}
          </select></label>
          <div className="ev-certificado-acoes">
            {substituindo&&<button type="button" className="ev-certificado-cancelar" onClick={()=>{setErro("");setSubstituindo(false);}}>Cancelar</button>}
            <button type="submit">{salvando?"Salvando…":dados.cadastro?"Salvar substituição":"Salvar certificado"}</button>
          </div>
        </fieldset>}
      </>}
    </form>
    <style jsx>{`
      .ev-certificado{width:min(560px,96vw);max-height:92dvh}
      form{padding:20px;overflow:auto}
      fieldset{display:grid;gap:14px;border:0;padding:0;margin:0}
      .ev-certificado-cadastrado{display:grid;gap:6px;margin:12px 0;padding:14px;border:1px solid #b7dfc8;border-radius:8px;background:#edf8f1;color:#14633e}
      .ev-certificado-acoes{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap}
      .ev-certificado-acoes .ev-certificado-cancelar{background:#edf3fa;color:#10264c}
      label{display:grid;gap:6px;font-weight:600}
      input,select{padding:9px;border:1px solid #becde4;border-radius:8px;color:#10264c}
      button{justify-self:end;background:#10264c;color:#fff;border:0;border-radius:8px;padding:10px 14px;cursor:pointer}
      [role=alert]{color:#a1262d}
    `}</style>
  </section></div>;
}
