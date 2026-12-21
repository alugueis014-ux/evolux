"use client";
import {useEffect,useState,type FormEvent} from "react";
import {fetchGuia} from "@/lib/sessao-guia-client";
import CabecalhoModalCaixa from "../pdv/CabecalhoModalCaixa";

type Regras={permitir_sem_estoque:boolean;desconto_maximo:number;vendedores_remocao:string[];vendedores_sem_estoque:string[];vendedores:{id:string;nome:string}[]};
export default function ConfiguracoesVendas({token,fechar}:{token:()=>Promise<string>;fechar:()=>void}){
  const [regras,setRegras]=useState<Regras|null>(null);
  const [limite,setLimite]=useState("");
  const [erro,setErro]=useState("");
  const [aviso,setAviso]=useState("");
  const [salvando,setSalvando]=useState(false);
  const [salvas,setSalvas]=useState("");
  const assinatura=regras?JSON.stringify([regras.permitir_sem_estoque,Number(limite),
    [...regras.vendedores_sem_estoque].sort(),[...regras.vendedores_remocao].sort()]):"";
  const alterado=assinatura!==salvas;
  useEffect(()=>{
    const controller=new AbortController();
    async function carregar(){
      try{
        const r=await fetchGuia("/api/configuracoes-vendas",{signal:controller.signal,headers:{Authorization:"Bearer "+await token()}});
        const dados=await r.json();
        if(!r.ok)throw Error(dados.error);
        if(!controller.signal.aborted){
          setRegras(dados);setLimite(String(dados.desconto_maximo));
          setSalvas(JSON.stringify([dados.permitir_sem_estoque,Number(dados.desconto_maximo),
            [...dados.vendedores_sem_estoque].sort(),[...dados.vendedores_remocao].sort()]));
        }
      }catch(e){if(!controller.signal.aborted)setErro(e instanceof Error?e.message:"Falha ao consultar configurações.");}
    }
    void carregar();
    return ()=>controller.abort();
  },[token]);
  useEffect(()=>{
    const salvarF12=(e:KeyboardEvent)=>{
      if(e.key!=="F12"||!regras||!alterado||salvando)return;
      e.preventDefault();e.stopPropagation();
      (document.getElementById("ev-regras-vendas-form") as HTMLFormElement|null)?.requestSubmit();
    };
    window.addEventListener("keydown",salvarF12,true);
    return()=>window.removeEventListener("keydown",salvarF12,true);
  },[regras,alterado,salvando]);
  async function salvar(e:FormEvent){
    e.preventDefault();
    if(!regras||salvando||!alterado)return;
    setSalvando(true);setErro("");setAviso("");
    try{
      const r=await fetchGuia("/api/configuracoes-vendas",{method:"PUT",
        headers:{Authorization:"Bearer "+await token(),"Content-Type":"application/json"},
        body:JSON.stringify({...regras,desconto_maximo:Number(limite)})});
      if(!r.ok)throw Error((await r.json()).error);
      setSalvas(assinatura);
      setAviso("Configurações salvas.");
    }catch(e){setErro(e instanceof Error?e.message:"Falha ao salvar configurações.");}
    finally{setSalvando(false);}
  }
  return <div className="ev-product-overlay"><section className="ev-caixa-modal ev-regras-vendas" role="dialog" aria-modal="true"
    aria-labelledby="ev-regras-titulo" onKeyDown={e=>{if(e.key==="Escape"&&!salvando)fechar();}}>
    <CabecalhoModalCaixa id="ev-regras-titulo" titulo="Configurações do sistema" fechar={fechar} desabilitado={salvando} atalhoEsc focarAcao/>
    <form id="ev-regras-vendas-form" onSubmit={salvar}>
      {erro&&<p className="ev-regras-erro" role="alert">{erro}</p>}
      <div className="ev-regras-titulo"><h3>Vendas e PDV</h3></div>
      {!regras&&!erro&&<p role="status">Carregando configurações…</p>}
      {regras&&<fieldset disabled={salvando}>
        <div className="ev-regra">
          <div><strong>Venda sem estoque</strong><p>{regras.permitir_sem_estoque?"Vendedores liberados abaixo podem concluir sem PIN. Os demais precisam de autorização.":"A venda com estoque insuficiente está bloqueada para todos."}</p></div>
          <label className="ev-regra-switch"><input type="checkbox" role="switch" aria-label="Permitir venda sem estoque" checked={regras.permitir_sem_estoque}
            onChange={e=>setRegras({...regras,permitir_sem_estoque:e.target.checked})}/> {regras.permitir_sem_estoque?"Ativada":"Bloqueada"}</label>
        </div>
        <label className="ev-regra"><strong>Desconto máximo por venda</strong><span className="ev-regra-porcentagem"><input type="number" required min="0" max="100" step="0.01" value={limite} onChange={e=>setLimite(e.target.value)}/> %</span></label>
        <div className="ev-permissoes">
          <table><caption>Permissões por vendedor sem PIN</caption>
            <thead><tr><th scope="col">Vendedor</th><th scope="col">Vender sem estoque</th><th scope="col">Remover item</th></tr></thead>
            <tbody>{regras.vendedores.map(v=><tr key={v.id}><th scope="row">{v.nome}</th>
              {(["vendedores_sem_estoque","vendedores_remocao"] as const).map(campo=><td key={campo}><label className="ev-permissao">
                <input type="checkbox"
                aria-label={(campo==="vendedores_sem_estoque"?"Vender sem estoque":"Remover item da venda")+" · "+v.nome}
                disabled={campo==="vendedores_sem_estoque"&&!regras.permitir_sem_estoque} checked={regras[campo].includes(v.id)}
                onChange={e=>setRegras({...regras,[campo]:e.target.checked?[...regras[campo],v.id]:regras[campo].filter(id=>id!==v.id)})}/>
                <span>{campo==="vendedores_sem_estoque"&&!regras.permitir_sem_estoque?"Bloqueado":regras[campo].includes(v.id)?"Liberado":"Exige PIN"}</span>
              </label></td>)}
            </tr>)}
            {!regras.vendedores.length&&<tr><td colSpan={3}>Nenhum vendedor ativo.</td></tr>}</tbody>
          </table>
        </div>
        <div className="ev-regras-rodape">
          <div role="status" className={alterado?"ev-regras-pendente":"ev-regras-salvas"}>
            {salvando?"Salvando…":alterado?"Alterações não salvas":aviso}
          </div>
          <button type="submit" disabled={!alterado||salvando}>{salvando?"Salvando…":"Salvar configurações (F12)"}</button>
        </div>
      </fieldset>}
    </form>
    <style jsx>{`
      section.ev-regras-vendas{width:min(860px,96vw);max-height:92dvh}
      form{padding:clamp(14px,2.2vw,26px);overflow:auto}
      h3{margin:0 0 14px;font-size:1.1em;font-weight:700}
      fieldset{display:grid;gap:14px;border:0;padding:0;margin:0}
      .ev-regra{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px;border:1px solid #dbe4f1;border-radius:10px;background:#f4f7fc}.ev-regra p{margin:5px 0 0;color:#405678;font-size:.85em}.ev-regra-switch{white-space:nowrap}.ev-regra-switch input{appearance:none;width:38px;height:22px;vertical-align:middle;border-radius:14px;background:#65758d;cursor:pointer}.ev-regra-switch input:checked{background:#14633e}.ev-regra-switch input:before{content:"";display:block;width:16px;height:16px;margin:3px;border-radius:50%;background:white}.ev-regra-switch input:checked:before{transform:translateX(16px)}.ev-regra-switch input:focus-visible{outline:2px solid #1765d5;outline-offset:2px}
      .ev-permissoes{overflow:auto;border:1px solid #dbe4f1;border-radius:10px}.ev-permissoes table{width:100%;border-collapse:collapse}.ev-permissoes caption{text-align:left;font-weight:700;padding:12px}.ev-permissoes th,.ev-permissoes td{padding:10px;border-top:1px solid #dbe4f1}.ev-permissoes thead{background:#edf3fa}.ev-permissoes td{text-align:center}.ev-permissoes th:first-child{text-align:left}
      legend{font-weight:600} input[type=number]{max-width:90px;border:1px solid #becde4;border-radius:7px;padding:7px}
      button{justify-self:end;background:#10264c;color:white;border:0;border-radius:8px;padding:10px 14px;cursor:pointer}
      button:disabled{background:#e8edf5;color:#52647e;cursor:default}
      .ev-regra-porcentagem{white-space:nowrap}
      .ev-permissao{display:inline-flex;align-items:center;gap:7px;min-height:32px;color:#405678;font-size:.86em;white-space:nowrap}
      .ev-permissao input{accent-color:#147447}
      .ev-permissao input:checked:not(:disabled)+span{color:#14633e;font-weight:700}
      .ev-regras-rodape{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding-top:14px;border-top:1px solid #dbe4f1}
      .ev-regras-rodape button{margin-left:auto}
      .ev-regras-salvas,.ev-regras-pendente,.ev-regras-erro{padding:9px 12px;border-radius:8px;font-weight:700}
      .ev-regras-salvas{background:#e7f6ed;color:#14633e}
      .ev-regras-pendente{background:#fff1d7;color:#795000}
      .ev-regras-erro{background:#fff0f0;color:#a1262d;margin:0 0 14px}
      @media(max-width:540px){.ev-regra{align-items:flex-start;flex-wrap:wrap}.ev-permissoes th,.ev-permissoes td{padding:8px 6px}.ev-permissao{white-space:normal;flex-wrap:wrap;justify-content:center}}
    `}</style>
  </section></div>;
}
