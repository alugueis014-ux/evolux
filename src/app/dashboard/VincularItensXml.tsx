"use client";
import { createPortal } from "react-dom";
import NumericInput from "../NumericInput";

import React, { useEffect, useState } from "react";
import {clienteEmpresa as createClient} from "@/lib/supabase-browser";
const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const db=url&&key?createClient(url,key):null;
type Item={numero:string;codigo:string;descricao:string;ean:string;quantidade:string;unidade?:string;valorUnitario?:string;total?:string;outrasDespesas?:number};
type Destino={id:string;produto_id:string;variacao_id:string|null;nome:string;ean:string;eans?:string[]};
const embalagensPadrao=[2,3,4,5,6,10,12,15,20,21,24,25,30,36,48,50,60,100];
type Vinculo={codigo_fornecedor:string;produto_id:string;variacao_id:string|null;ean_embalagem?:string|null;fator_embalagem?:number|null};
type Escolha={valor:string;origem:"vinculo"|"ean"|"manual"|"pendente"};
const norm=(v:string)=>v.trim().replace(/\s+/g,"");
const eanValido=(v:string)=>/^\d{8,14}$/.test(norm(v))&&!/^0+$/.test(norm(v));
const possuiEan=(d:Destino,ean:string)=>[d.ean,...(d.eans||[])].some(x=>norm(x)===norm(ean));
const compararEan=(i:Item,d?:Destino)=>!d?"pendente":!eanValido(i.ean)?"sem":possuiEan(d,i.ean)?"igual":!eanValido(d.ean)?"sem":"divergente";
function ConferenciaEan({item,destino,embalagem=false}:{item:Item;destino?:Destino;embalagem?:boolean}){
 if(embalagem)return <span title={item.ean} style={{color:"#15803d",fontWeight:700}}>✓ Vinculado</span>;
 const estado=compararEan(item,destino);
 const label=estado==="igual"?"EAN igual":estado==="divergente"?"EAN divergente":"EAN não verificável";
 return <span role="img" aria-label={label} title={`${label} | XML: ${item.ean||"—"} | Sistema: ${destino?.ean||"—"}`} style={{display:"block",textAlign:"center",fontSize:22,fontWeight:800,color:estado==="igual"?"#15803d":estado==="divergente"?"#b91c1c":"#a16207"}}>{estado==="igual"?"✓":estado==="divergente"?"×":"⚠"}</span>;
}
const diverge=(i:Item,d:Destino,ds:Destino[])=>eanValido(i.ean)&&((eanValido(d.ean)&&!possuiEan(d,i.ean))||ds.some(x=>x.id!==d.id&&possuiEan(x,i.ean)));

export default function VincularItensXml({empresaId,fornecedorId,itens,itensConsulta,onStatusChange,fatores,onFatorChange,onIgnorar,renderCustos,controleST,onCadastrar,revisao=0}:{empresaId:string;fornecedorId:string;revisao?:number;itens:Item[];itensConsulta?:Item[];onStatusChange?:(ready:boolean)=>void;fatores:Record<string,string>;onFatorChange:(numero:string,valor:string)=>void;onIgnorar?:(numero:string)=>void;onCadastrar?:(numero:string)=>void;controleST?:React.ReactNode;renderCustos?:(numero:string,com:boolean)=>React.ReactNode}){
 const itensBase=itensConsulta??itens;
 const [unidades,setUnidades]=useState<{sigla:string;descricao:string;fator:number}[]>([]);
 useEffect(()=>{
  if(!db||!empresaId)return;
  const ctrl=new AbortController();
  void db.from("evolux_unidades_medida").select("sigla,descricao,fator").eq("empresa_id",empresaId).order("sigla").limit(1000).abortSignal(ctrl.signal).then(r=>{
   if(!ctrl.signal.aborted)setUnidades(r.data||[]);
  });
  return()=>ctrl.abort();
 },[empresaId]);
 const embalagens=new Map(embalagensPadrao.map(n=>[n,"CX"+n]));
 for(const u of unidades){const nome=embalagens.get(u.fator);embalagens.set(u.fator,nome&&nome!==u.sigla?nome+" / "+u.sigla:u.sigla);}
 const opcoesEmbalagem=[...embalagens].filter(([n])=>n>1).sort(([a],[b])=>a-b);
 const [destinos,setDestinos]=useState<Destino[]>([]);
 const [escolhas,setEscolhas]=useState<Record<string,Escolha>>({});
 const [vinculos,setVinculos]=useState<Vinculo[]>([]);
 const [carregando,setCarregando]=useState(true);
 const [salvando,setSalvando]=useState<string|null>(null);
 const [erro,setErro]=useState("");
 const [mensagem,setMensagem]=useState("");
 const [novoItem,setNovoItem]=useState<string|null>(null);
 const [novoForm,setNovoForm]=useState({descricao:"",ean:"",unidade:"UN",custo:"0"});
 const [criando,setCriando]=useState(false);
 const [mostrarEdicao,setMostrarEdicao]=useState<string|null>(null);
 const [filtro,setFiltro]=useState("todos");

 const [busca,setBusca]=useState("");
 const [resultados,setResultados]=useState<Destino[]>([]);
 const [buscando,setBuscando]=useState(false);
 async function consultar(termo:string, ids:string[]=[], exato=false):Promise<Destino[]>{
  if(!db)return [];
  const campos="id,codigo,descricao,codigo_barras";
  const base=()=>db!.from("produtos").select(campos).eq("empresa_id",empresaId);
  const vb=()=>db!.from("produto_variacoes").select("id,produto_id,descricao,atributos,codigo_barras").eq("empresa_id",empresaId);
  const t=termo.trim();
  const literal=t.replace(/[%_\\]/g,c=>"\\"+c);
  const aliases=ids.length?await db.from("produto_eans_adicionais").select("produto_id,codigo_barras").eq("empresa_id",empresaId).in("produto_id",ids):eanValido(t)?await db.from("produto_eans_adicionais").select("produto_id,codigo_barras").eq("empresa_id",empresaId).eq("codigo_barras",t):{data:[],error:null};
  if(aliases.error&&!["42P01","PGRST205"].includes(aliases.error.code))throw Error(aliases.error.message);
  const [p,v]=await Promise.all([
   ids.length?base().in("id",ids):exato?base().eq("codigo_barras",t):/^\d+$/.test(t)?base().eq("codigo_barras",t):base().ilike("descricao","%"+literal+"%").order("descricao").limit(50),
   ids.length?vb().in("produto_id",ids):exato||/^\d+$/.test(t)?vb().eq("codigo_barras",t):vb().ilike("descricao","%"+literal+"%").order("descricao").limit(50)
  ]);
  if(p.error||v.error)throw Error((p.error||v.error)?.message);
  const pais=[...new Set([...(v.data||[]),...(aliases.data||[])].map(x=>x.produto_id))];
  const extras=pais.length?await base().in("id",pais):{data:[],error:null};
  if(extras.error)throw Error(extras.error.message);
  const mapa=new Map([...(p.data||[]),...(extras.data||[])].map(x=>[x.id,x]));
  const todosIds=[...mapa.keys()];
  const [grades,eansCompletos]=await Promise.all([
   todosIds.length?vb().in("produto_id",todosIds):{data:[],error:null},
   todosIds.length&&!aliases.error?db.from("produto_eans_adicionais").select("produto_id,codigo_barras").eq("empresa_id",empresaId).in("produto_id",todosIds):{data:[],error:null}
  ]);
  if(eansCompletos.error)throw Error(eansCompletos.error.message);
  if(grades.error)throw Error(grades.error.message);
  const gs=new Set((grades.data||[]).map(x=>x.produto_id));
  return [...[...mapa.values()].filter(x=>!gs.has(x.id)).map(x=>({id:`p:${x.id}`,produto_id:x.id,variacao_id:null,nome:x.descricao,ean:x.codigo_barras||"",eans:(eansCompletos.data||[]).filter(a=>a.produto_id===x.id).map(a=>a.codigo_barras)})),...(grades.data||[]).filter(x=>mapa.has(x.produto_id)).map(x=>({id:`v:${x.id}`,produto_id:x.produto_id,variacao_id:x.id,nome:`${mapa.get(x.produto_id)?.descricao} · ${x.descricao ?? Object.entries(x.atributos||{}).map(([a,b])=>`${a}: ${b}`).join(" · ")}`,ean:x.codigo_barras||""}))];
 }
 useEffect(()=>{
  let ativo=true;
  async function carregar(){
   if(revisao===0){setCarregando(true);setEscolhas({});setDestinos([]);setVinculos([]);}setErro("");
   try{
    if(!db)throw Error("Supabase não configurado.");
    const codigos=[...new Set(itensBase.map(i=>i.codigo))];
    const links:Vinculo[]=[];
    for(let i=0;i<codigos.length;i+=50){const consulta=(campos:string)=>db!.from("produto_fornecedor_vinculos").select(campos).eq("empresa_id",empresaId).eq("fornecedor_id",fornecedorId).in("codigo_fornecedor",codigos.slice(i,i+50));let r=await consulta("codigo_fornecedor,produto_id,variacao_id,ean_embalagem,fator_embalagem");if(r.error?.code==="42703")r=await consulta("codigo_fornecedor,produto_id,variacao_id");if(r.error)throw Error(r.error.message);links.push(...((r.data||[]) as unknown as Vinculo[]));}
    const ds:Destino[]=[];const ids=[...new Set(links.map(x=>x.produto_id))];
    for(let i=0;i<ids.length;i+=50)ds.push(...await consultar("",ids.slice(i,i+50)));
    const eans=[...new Set(itensBase.map(i=>norm(i.ean)).filter(e=>/^\d{8,14}$/.test(e)&&!/^0+$/.test(e)))];
    for(let i=0;i<eans.length;i+=8){const lote=await Promise.all(eans.slice(i,i+8).map(e=>consultar(e,[],true)));ds.push(...lote.flat());}
    if(!ativo)return;
    const unicos=[...new Map(ds.map(d=>[d.id,d])).values()];
    const choices:Record<string,Escolha>={};
    for(const item of itensBase){const link=links.find(x=>x.codigo_fornecedor===item.codigo);const found=link&&unicos.find(d=>d.produto_id===link.produto_id&&d.variacao_id===link.variacao_id);const candidatos=unicos.filter(d=>possuiEan(d,item.ean)&&/^\d{8,14}$/.test(norm(item.ean))&&!/^0+$/.test(norm(item.ean)));choices[item.numero]=found?{valor:found.id,origem:"vinculo"}:!link&&candidatos.length===1?{valor:candidatos[0].id,origem:"ean"}:{valor:"",origem:"pendente"};}
    setDestinos(unicos);setVinculos(links);setEscolhas(choices);
   }catch(e){if(ativo)setErro(e instanceof Error?e.message:"Falha na consulta");}finally{if(ativo)setCarregando(false);}
  }
  void carregar();return()=>{ativo=false;};
 },[empresaId,fornecedorId,itensBase,revisao]);
 useEffect(()=>{let ativo=true;setResultados([]);setBuscando(false);if(!mostrarEdicao||!busca.trim())return;setBuscando(true);const timer=setTimeout(()=>{void consultar(busca).then(r=>{if(ativo){setResultados(r);setDestinos(old=>[...new Map([...old,...r].map(d=>[d.id,d])).values()]);}}).catch(e=>{if(ativo)setErro(String(e));}).finally(()=>{if(ativo)setBuscando(false);});},300);return()=>{ativo=false;clearTimeout(timer);};},[busca,mostrarEdicao,empresaId]);
  function abrirNovo(item:Item){
   if(onCadastrar){setMostrarEdicao(null);setNovoItem(null);onCadastrar(item.numero);return;}
   setErro("");setMensagem("");setNovoItem(item.numero);
   const ean=norm(item.ean);
   setNovoForm({descricao:item.descricao,ean:/^(SEMGTIN|SEM GTIN|0*)$/i.test(ean)?"":ean,
    unidade:item.unidade||"UN",custo:item.valorUnitario||"0"});
  }
  async function criarProduto(item:Item){
   if(!db||criando)return;
   const desc=novoForm.descricao.trim(),cod=item.codigo.trim(),ean=novoForm.ean.trim();
   const custo=Number(novoForm.custo.replace(",","."));
   if(vinculos.some(v=>v.codigo_fornecedor===cod)||destinos.some(d=>eanValido(ean)&&possuiEan(d,ean))){setErro("Já existe vínculo ou produto com este EAN. Confira o cadastro antes de criar outro.");return;}
   if(!desc||!cod){setErro("Informe a descrição e confira o código do fornecedor.");return;}
   if(!Number.isFinite(custo)||custo<0){setErro("Informe preços válidos e não negativos.");return;}
   if(ean&&!/^\d{8,14}$/.test(ean)){setErro("O código de barras deve conter de 8 a 14 dígitos ou ficar vazio.");return;}
   setCriando(true);setErro("");setMensagem("");
   const {data,error}=await db.rpc("evolux_criar_produto_xml_vinculado",{
    p_empresa_id:empresaId,p_fornecedor_id:fornecedorId,p_codigo_fornecedor:cod,
    p_descricao:desc,p_codigo_barras:ean||null,p_unidade:novoForm.unidade.trim()||"UN",
    p_preco_custo:custo,p_preco_venda:0
   });
   setCriando(false);
   if(error){setErro("Não foi possível cadastrar o produto: "+error.message);return;}
   const id=String(data);
   const destino:Destino={id:`p:${id}`,produto_id:id,variacao_id:null,nome:desc,ean};
   setDestinos(old=>[...old,destino]);
   setVinculos(old=>[...old.filter(v=>v.codigo_fornecedor!==cod),{codigo_fornecedor:cod,produto_id:id,variacao_id:null}]);
   setEscolhas(old=>({...old,...Object.fromEntries(itensBase.filter(i=>i.codigo===item.codigo).map(i=>[i.numero,{valor:destino.id,origem:"vinculo" as const}]))}));
   setNovoItem(null);setMostrarEdicao(null);
   setMensagem(`Produto ${desc} cadastrado e vinculado ao fornecedor. Estoque permanece zero até confirmar a nota.`);
  }
 useEffect(()=>{
  for(const item of itensBase){
   if(fatores[item.numero]!==undefined)continue;
   const vinculo=vinculos.find(v=>v.codigo_fornecedor===item.codigo&&v.ean_embalagem===norm(item.ean));
   if(vinculo?.fator_embalagem)onFatorChange(item.numero,String(vinculo.fator_embalagem));
  }
 },[itensBase,vinculos,fatores,onFatorChange]);
 const embalagemVinculada=(i:Item,d:Destino)=>vinculos.some(v=>v.codigo_fornecedor===i.codigo&&v.produto_id===d.produto_id&&v.variacao_id===d.variacao_id&&v.ean_embalagem===norm(i.ean)&&v.fator_embalagem===Number(fatores[i.numero]));
 const conflita=(i:Item,d:Destino)=>!embalagemVinculada(i,d)&&diverge(i,d,destinos);
 async function salvar(item:Item){
  const fator=Number(fatores[item.numero]??1);
  const escolhido=escolhas[item.numero];const destino=destinos.find(d=>d.id===escolhido?.valor);
  if(!db||!destino){setErro("Selecione um produto ou variação antes de vincular.");return;}
  const guardarEan=eanValido(item.ean)&&(fator>1||!possuiEan(destino,item.ean)||diverge(item,destino,destinos));
  if(!item.codigo.trim()){setErro("Item sem código do fornecedor. Não é possível guardar vínculo automático.");return;}
  setSalvando(item.numero);setErro("");setMensagem("");
  const {error}=guardarEan
   ? await db.rpc("evolux_vincular_embalagem_xml",{p_empresa_id:empresaId,p_fornecedor_id:fornecedorId,p_codigo_fornecedor:item.codigo.trim(),p_produto_id:destino.produto_id,p_variacao_id:destino.variacao_id,p_ean:norm(item.ean),p_fator:fator})
   : await db.rpc("evolux_vincular_item_fornecedor",{
   p_empresa_id:empresaId,p_fornecedor_id:fornecedorId,p_codigo_fornecedor:item.codigo.trim(),
   p_produto_id:destino.produto_id,p_variacao_id:destino.variacao_id
  });
  setSalvando(null);
  if(error){setErro(error.code==="PGRST202"&&guardarEan?"Aplique o SQL atualizado Estoque - EAN de embalagem na NF-e.":"Falha ao vincular: "+error.message);return;}
  setVinculos(old=>[...old.filter(v=>v.codigo_fornecedor!==item.codigo),{codigo_fornecedor:item.codigo,produto_id:destino.produto_id,variacao_id:destino.variacao_id,...(guardarEan?{ean_embalagem:norm(item.ean),fator_embalagem:fator}:old.find(v=>v.codigo_fornecedor===item.codigo&&v.produto_id===destino.produto_id&&v.variacao_id===destino.variacao_id))}]);
  setEscolhas(old=>({...old,...Object.fromEntries(itensBase.filter(i=>i.codigo===item.codigo).map(i=>[i.numero,{valor:destino.id,origem:"vinculo" as const}]))}));
  setMostrarEdicao(null);setMensagem(`Vínculo do item ${item.numero} salvo. O estoque não foi alterado.`);
 }
 async function desvincular(item:Item,vinculo?:Vinculo){
  if(salvando||criando)return;
  if(vinculo){
   if(!db||!window.confirm("Remover o vínculo com o fornecedor? Os códigos de barras serão preservados."))return;
   setSalvando(item.numero);
   const {data,error}=await db.rpc("evolux_desvincular_item_fornecedor",{
    p_empresa_id:empresaId,p_fornecedor_id:fornecedorId,p_codigo_fornecedor:vinculo.codigo_fornecedor,
    p_produto_id:vinculo.produto_id,p_variacao_id:vinculo.variacao_id
   });
   setSalvando(null);
   if(error||!data){
    setErro(error?.code==="PGRST202"?"Aplique a migração Estoque - Desvincular produto do fornecedor.":error?.message||"O vínculo mudou. Reabra a nota.");
    return;
   }
   setVinculos(old=>old.filter(v=>v.codigo_fornecedor!==item.codigo));
  }
  setEscolhas(old=>({...old,...Object.fromEntries(itensBase.filter(i=>i.codigo===item.codigo).map(i=>[i.numero,{valor:"",origem:"pendente" as const}]))}));
  setFiltro("todos");setMostrarEdicao(null);setNovoItem(null);setErro("");
  setMensagem("Produto desvinculado. Escolha o produto correto para continuar.");
 }
 const registradoItem=(item:Item)=>{const e=escolhas[item.numero];const d=destinos.find(x=>x.id===e?.valor);return !!d&&!conflita(item,d)&&vinculos.some(v=>v.codigo_fornecedor===item.codigo&&v.produto_id===d.produto_id&&v.variacao_id===d.variacao_id);};
 const prontos=itens.filter(registradoItem).length;
 const filtrados=itens.filter(i=>filtro==="todos"||(filtro==="ok"?registradoItem(i):!registradoItem(i)));
 useEffect(()=>{onStatusChange?.(!carregando&&!erro&&prontos===itens.length&&itens.length>0);},[carregando,erro,prontos,itens.length,onStatusChange]);
 const largurasColunas=renderCustos?[3,6,14,13,4,6,3,6,12,5,6,5,17]:[3,9,21,19,4,6,4,7,5,5,17];
 const formatMoney=(n:string|undefined)=>{const v=Number(n??0);return Number.isFinite(v)?v.toLocaleString("pt-BR",{style:"currency",currency:"BRL"}):"—";};
 return <section className="ev-link-section">
  <div className="ev-link-heading" style={{background:"transparent",color:"#10234b"}}><strong>Conferência dos produtos</strong><span className={prontos===itens.length?"ev-count-ok":"ev-count-pending"}>{prontos} de {itens.length} produtos vinculados</span></div>
  <div className="ev-summary">{[["todos","Itens",itens.length],["ok","Vinculados",prontos],["pendente","Pendentes",itens.length-prontos]].map(([k,l,n])=><button type="button" key={k} className={filtro===k?"active":""} disabled={!!salvando||criando} onClick={()=>{setFiltro(String(k));setMostrarEdicao(null);setNovoItem(null);}}>{l} <strong>{n}</strong></button>)}</div>
  {carregando?<p>Consultando produtos e vínculos...</p>:<div className="ev-link-table-wrap"><table className={`ev-link-table ev-nfe-grid ${renderCustos?"ev-nfe-grid-st":""}`}><colgroup>{largurasColunas.map((w,i)=><col key={i} style={{width:`${w}%`}}/>)}</colgroup><thead><tr><th>Item</th><th>Cód. forn.</th><th>Descrição XML</th><th>Descrição no sistema</th><th style={{width:60,textAlign:"center"}}>EAN</th><th>Un.</th><th>Qtd.</th><th style={{textAlign:"right"}}>Custo (UN)</th>{renderCustos&&<th className="ev-st-header"><div className="ev-st-linha ev-st-linha-titulo"><span title="Inclui ICMS-ST e outras despesas do item, divididos pela quantidade.">Custo com ST (UN)</span>{controleST}</div></th>}{renderCustos&&<th>Outras despesas</th>}<th>Total produtos</th><th>Vínculo</th><th>Ação</th></tr></thead><tbody>
   {filtrados.map(item=>{
    const esc=escolhas[item.numero];
    const registrado=registradoItem(item);
    const destino=destinos.find(d=>d.id===esc?.valor);
    const bloqueado=!!destino&&itens.some(i=>i.codigo===item.codigo&&conflita(i,destino));
    const anterior=vinculos.find(v=>v.codigo_fornecedor===item.codigo);
    const conflito=bloqueado||!!anterior&&(!esc?.valor||destinos.some(d=>d.id===esc.valor&&conflita(item,d)));
    const editando=mostrarEdicao===item.numero||novoItem===item.numero;
    return <React.Fragment key={item.numero}>
      <tr><td>{item.numero}</td><td><span className="ev-supplier-code" title={item.codigo}>{item.codigo||"—"}</span><small className="ev-unit-xml">{anterior?(destino&&anterior.produto_id===destino.produto_id&&anterior.variacao_id===destino.variacao_id?"✓ Vínculo anterior":"! Conferir vínculo"):"Sem vínculo anterior"}</small></td><td className="ev-link-description">{item.descricao}</td><td className="ev-link-description">{destinos.find(d=>d.id===esc?.valor)?.nome||"Não localizado"}</td><td><ConferenciaEan item={item} destino={destino} embalagem={!!destino&&embalagemVinculada(item,destino)}/></td><td><select className="ev-unit-select" aria-label={`Apresentação de compra do item ${item.numero}`} value={fatores[item.numero]??"1"} onChange={e=>onFatorChange(item.numero,e.target.value)}>
        <option value="1">{[...new Set([item.unidade&&item.unidade!=="CX"?item.unidade:"UN",...unidades.filter(u=>u.fator===1).map(u=>u.sigla)])].join(" / ")} (1)</option>
        {opcoesEmbalagem.map(([n,nome])=><option key={n} value={String(n)}>{nome}</option>)}
        {fatores[item.numero]&&fatores[item.numero]!=="1"&&!embalagens.has(Number(fatores[item.numero]))&&<option value={fatores[item.numero]}>CX{fatores[item.numero]}</option>}
        </select><small className="ev-unit-xml">XML: {item.unidade||"—"}</small></td><td className="ev-num">{Number(item.quantidade).toLocaleString("pt-BR",{maximumFractionDigits:4})}</td><td className="ev-num">{renderCustos?renderCustos(item.numero,false):formatMoney(item.valorUnitario)}</td>{renderCustos&&<td className="ev-num">{renderCustos(item.numero,true)}</td>}{renderCustos&&<td className="ev-num">{formatMoney(String(item.outrasDespesas??0))}</td>}<td className="ev-num">{formatMoney(item.total)}</td><td><span className={registrado?"ev-status-ok":"ev-status-pending"}>{registrado?"✓ Vinculado":conflito?"Conferir EAN":"Pendente"}</span></td><td><div className="ev-row-actions">{!registrado&&esc?.valor&&!bloqueado&&<button type="button" className="ev-edit-btn ev-direct" disabled={!!salvando||criando||bloqueado} onClick={()=>void salvar(item)}>Confirmar</button>}<button type="button" className="ev-edit-btn" disabled={!!salvando||criando} onClick={()=>{setMostrarEdicao(item.numero);setNovoItem(null);setBusca("");setErro("");}}>{bloqueado?"Conferir EAN":registrado||esc?.valor?"Alterar":"Vincular"}</button>{(anterior||esc?.valor)&&<button type="button" className="ev-edit-btn" style={{color:"#b91c1c",borderColor:"#fecaca"}} disabled={!!salvando||criando} onClick={()=>void desvincular(item,anterior)}>Desvincular</button>}{!destino&&!anterior&&<button type="button" className="ev-new-btn" disabled={!!salvando||criando} onClick={()=>{setMostrarEdicao(item.numero);setBusca("");abrirNovo(item);}}>+ Cadastrar</button>}{onIgnorar&&<button type="button" disabled={!!salvando||criando} style={{color:"#b91c1c",border:"1px solid #fecaca",borderRadius:6,padding:"6px 8px",cursor:"pointer"}} onClick={()=>onIgnorar(item.numero)}>Excluir</button>}</div></td></tr>
      {editando&&createPortal(<div className="ev-link-overlay" data-xml-link-dialog="true"><div className="ev-link-dialog ev-link-dialog-review" role="dialog" aria-modal="true" aria-label="Vincular produto"><div className="ev-dialog-head"><strong>Vincular produto</strong><button type="button" disabled={criando||!!salvando} aria-label="Fechar" onClick={()=>{setMostrarEdicao(null);setNovoItem(null);}}>×</button></div><div className="ev-dialog-body"><div className="ev-link-comparison">
       <div><small>Item da nota (XML)</small><strong>{item.descricao}</strong><span>EAN {item.ean||"—"}</span></div>
       <div><small>Produto selecionado</small><strong>{destino?.nome||"Selecione um produto abaixo"}</strong><span>EAN de venda {destino?.ean||"—"}</span></div>
      </div>
      {destino&&eanValido(item.ean)&&<p className="ev-link-note">O EAN da nota será salvo no vínculo de compra deste produto. Conversão selecionada: {fatores[item.numero]??"1"} unidade(s) por embalagem.</p>}<div className="ev-link-editor">
       <label>Pesquisar produto<input placeholder="Descrição ou código de barras" value={busca} onChange={e=>setBusca(e.target.value)}/>{buscando&&<small>Pesquisando...</small>}<div className="ev-link-results" role="group" aria-label="Resultados da pesquisa">{destinos.filter(d=>d.id===esc?.valor||resultados.some(r=>r.id===d.id)).slice(0,8).map(d=><button type="button" key={d.id} aria-pressed={esc?.valor===d.id} onClick={()=>setEscolhas(old=>({...old,[item.numero]:{valor:d.id,origem:"manual"}}))}><span>{d.nome}</span><small>{d.ean||"Sem EAN"}</small></button>)}</div></label>
       <div className="ev-link-confirm-actions">
       <button type="button" className="ev-new-btn" disabled={criando||salvando!==null} onClick={()=>abrirNovo(item)}>+ Novo Produto</button>
       <button type="button" className="ev-confirm-btn" disabled={!esc?.valor||criando||salvando!==null} onClick={()=>void salvar(item)}>{salvando===item.numero?"Salvando...":"Confirmar vínculo"}</button></div>
      </div>
      {novoItem===item.numero&&<div className="ev-link-new-form"><strong>Cadastrar produto do XML</strong><div className="ev-link-new-grid">
       <label>Descrição *<input value={novoForm.descricao} onChange={e=>setNovoForm(v=>({...v,descricao:e.target.value}))}/></label>
       <label>Código de barras (EAN)<input value={novoForm.ean} onChange={e=>setNovoForm(v=>({...v,ean:e.target.value}))}/></label>
       <label>Unidade<input value={novoForm.unidade} onChange={e=>setNovoForm(v=>({...v,unidade:e.target.value}))}/></label>
       <label>Preço de custo (XML)<NumericInput decimalSeparator="." type="number" min="0" step="0.01" value={novoForm.custo} onChange={e=>setNovoForm(v=>({...v,custo:e.target.value}))}/></label>
       <label>Código do fornecedor<input value={item.codigo} readOnly/></label></div>
       <small>O estoque será atualizado somente ao finalizar a entrada da NF-e.</small><div className="ev-link-new-actions"><button type="button" disabled={criando} onClick={()=>void criarProduto(item)}>{criando?"Cadastrando...":"Salvar e vincular"}</button><button type="button" disabled={criando} onClick={()=>setNovoItem(null)}>Cancelar</button></div>
      </div>}
      {erro&&<p className="ev-link-error">{erro}</p>}</div></div></div>,document.body)}
     </React.Fragment>;
   })}
  </tbody></table>{!filtrados.length&&<p>Nenhum item neste filtro.</p>}</div>}
  {erro&&<p className="ev-link-error" role="alert">{erro}</p>}{mensagem&&<p className="ev-link-ok" role="status">{mensagem}</p>}
  <p className="ev-link-hint">Clique na coluna Un. para selecionar a apresentação (ex.: CX12). A conversão será aplicada na próxima etapa. Use Desvincular para corrigir um vínculo incorreto.</p>
  <style jsx>{`
   .ev-link-dialog-review{width:min(840px,100%)}
   .ev-link-comparison{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-bottom:12px}
   .ev-link-comparison>div{display:grid;align-content:start;gap:6px;padding:14px;border:1px solid #d7e2f0;border-radius:8px;background:#f5f8fd;overflow-wrap:anywhere}
   .ev-link-comparison small,.ev-link-comparison span{color:#526984}
   .ev-link-note{padding:10px 12px;background:#edf3fb;border-radius:7px}
   .ev-link-dialog-review .ev-link-editor{display:grid;grid-template-columns:minmax(0,1fr)}
   .ev-link-dialog-review .ev-link-editor label{min-width:0}
   .ev-link-dialog-review .ev-link-results{max-height:240px;overflow:auto}
   .ev-link-confirm-actions{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap}
   @media(max-width:540px){.ev-link-comparison{grid-template-columns:1fr}}

   .ev-ean-check{display:flex;flex-direction:column;gap:3px;font-size:11px;white-space:nowrap;font-variant-numeric:tabular-nums}.ev-ean-igual{color:#166534}.ev-ean-divergente{color:#b91c1c}.ev-ean-sem{color:#986c10}.ev-ean-pendente{color:#64748b}.ev-edit-btn:disabled{opacity:.5;cursor:not-allowed}.ev-link-overlay{position:fixed;inset:0;z-index:9999;background:#07162fa8;display:flex;align-items:center;justify-content:center;padding:16px}.ev-link-dialog{background:white;color:#10234b;border-radius:12px;width:min(720px,100%);max-height:90dvh;overflow:auto;box-shadow:0 20px 60px #0004}.ev-dialog-head{background:#102653;color:white;padding:12px 16px;display:flex;justify-content:space-between;align-items:center}.ev-dialog-head button{color:white;background:transparent;border:0;font-size:24px;cursor:pointer}.ev-dialog-body{padding:16px}.ev-dialog-body p{margin:0 0 12px}.ev-row-actions{display:flex;gap:3px;flex-wrap:nowrap;align-items:center}.ev-row-actions button{font-size:11px!important;padding:6px 5px!important;height:32px;white-space:nowrap}.ev-cost-field{display:flex;align-items:center;gap:2px;justify-content:flex-end}.ev-cost-field input{width:100%;min-width:0;max-width:96px;border:1px solid #b7c9e0!important;border-radius:6px!important;padding:6px 4px!important;background:white!important;text-align:right;font-size:12px!important;box-sizing:border-box}.ev-cost-field button{border:1px solid #cbd8e8;border-radius:5px;background:white;cursor:pointer}.ev-link-table td:nth-child(2){overflow-wrap:anywhere}.ev-link-table td:nth-child(3),.ev-link-table td:nth-child(4){overflow-wrap:anywhere}.ev-link-table th:nth-child(7),.ev-link-table th:nth-child(10){text-align:right}.ev-direct{background:#08783e!important;color:white!important}.ev-link-table th{white-space:normal!important}.ev-link-description{overflow-wrap:anywhere}.ev-summary{display:flex;gap:10px;margin-bottom:12px}.ev-summary button,.ev-pages button{border:1px solid #cbd8e8;border-radius:8px;padding:9px 14px;background:#f1f5fb;color:#10234b;cursor:pointer}.ev-summary button.active{background:#10234b;color:white}.ev-summary strong{margin-left:8px}.ev-pages{display:flex;justify-content:flex-end;align-items:center;gap:10px;margin-top:8px}.ev-pages button:disabled{opacity:.45;cursor:not-allowed}.ev-link-editor input{border:1px solid #cbd8e8;border-radius:7px;padding:9px}.ev-unit-select{min-width:65px;width:100%;padding:7px 5px;border:1px solid #c5d6ed;border-radius:7px;background:#fff;color:#10234b;font-size:12px;cursor:pointer}.ev-unit-xml{display:block;margin-top:4px;color:#64748b;font-size:10px;white-space:nowrap}.ev-link-section{margin:18px 0;padding:0;border:0;color:#10234b}.ev-link-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}.ev-link-heading h3{font-size:19px;margin:0}.ev-count-ok,.ev-count-pending{padding:8px 12px;border-radius:24px;font-size:12px;font-weight:700}.ev-count-ok{background:#e5f7e9;color:#166b38}.ev-count-pending{background:#fff2d7;color:#986c10}.ev-link-table-wrap{overflow-x:auto!important;height:auto!important;max-height:none!important;border:1px solid #d9e4f2;border-radius:10px}.ev-link-table{border-collapse:collapse;width:100%;min-width:0;font-size:12px}.ev-link-table th{position:sticky;top:0;z-index:1;background:#edf3fb;color:#1c3357;text-align:left;white-space:nowrap;padding:12px 9px}.ev-link-table td{border-top:1px solid #e2eaf4;padding:7px 6px;vertical-align:middle}.ev-link-description{min-width:85px;font-weight:600}.ev-num{text-align:right;white-space:nowrap}.ev-status-ok,.ev-status-pending{font-size:11px;white-space:nowrap;border-radius:20px;padding:6px 9px;font-weight:700}.ev-status-ok{color:#176b3d;background:#e1f5e7}.ev-status-pending{color:#9a6809;background:#fff1d3}.ev-edit-btn{background:white;border:1px solid #c5d6ed;border-radius:7px;color:#173866;cursor:pointer;padding:8px 9px;white-space:nowrap}.ev-editor-row td{background:#f5f8fd!important}.ev-link-editor{display:flex;gap:10px;align-items:end;flex-wrap:wrap}.ev-link-editor label{display:flex;flex-direction:column;gap:6px;font-weight:700;flex:1;min-width:250px}.ev-link-editor select{border:1px solid #cbd8e8;border-radius:7px;padding:10px;background:white;width:100%}.ev-link-editor button,.ev-link-new-actions button{border:1px solid #cbd8e8;border-radius:7px;padding:10px 13px;font-weight:700;cursor:pointer}.ev-new-btn{background:#e7f5eb;color:#17633b;border:1px solid #b8d9c4;border-radius:7px;padding:8px 9px;white-space:nowrap;cursor:pointer;font-weight:600}.ev-link-results{display:grid;gap:4px;width:100%}.ev-link-results button{display:flex;justify-content:space-between;gap:8px;text-align:left;background:#fff;color:#10234b}.ev-link-results button[aria-pressed=true]{background:#e5efff;border-color:#2563eb}.ev-link-results small{white-space:nowrap}.ev-link-table th:last-child{min-width:145px}.ev-confirm-btn,.ev-link-new-actions button:first-child{background:#0b2454;color:white}.ev-link-editor button:disabled,.ev-link-new-actions button:disabled{opacity:.5;cursor:not-allowed}.ev-link-new-form{margin-top:12px;border:1px solid #cbd8e8;border-radius:8px;padding:14px;background:#fff;display:flex;flex-direction:column;gap:12px}.ev-link-new-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.ev-link-new-grid label{display:flex;flex-direction:column;gap:6px;font-weight:700}.ev-link-new-grid input{border:1px solid #cbd8e8;border-radius:7px;padding:10px;min-width:0}.ev-link-new-actions{display:flex;gap:9px}.ev-link-hint{font-size:12px;color:#60728a;margin:13px 0}.ev-link-error{color:#a32626;background:#fff0ee;padding:10px;border-radius:7px}.ev-link-ok{color:#166b38;font-size:12px}@media(max-width:650px){.ev-link-new-grid{grid-template-columns:1fr}}

.ev-link-section .ev-nfe-grid{table-layout:fixed!important;width:100%!important;min-width:1320px!important;font-size:12px!important}
.ev-link-section .ev-nfe-grid th,.ev-link-section .ev-nfe-grid td{padding:8px 5px!important;vertical-align:middle!important;box-sizing:border-box;text-align:left!important;min-width:0!important}
.ev-link-section .ev-nfe-grid th{font-size:11px!important;line-height:1.3;background:#edf3fb!important}
.ev-link-section .ev-nfe-grid :is(th,td):nth-child(1),.ev-link-section .ev-nfe-grid :is(th,td):nth-child(5),.ev-link-section .ev-nfe-grid :is(th,td):nth-child(6),.ev-link-section .ev-nfe-grid :is(th,td):nth-child(7){text-align:center!important}
.ev-link-section .ev-nfe-grid :is(th,td):nth-child(8),.ev-link-section .ev-nfe-grid :is(th,td):nth-child(9),.ev-link-section .ev-nfe-grid-st :is(th,td):nth-child(10){text-align:right!important}
.ev-link-section .ev-nfe-grid .ev-supplier-code{display:block;white-space:nowrap;font-size:10px;font-variant-numeric:tabular-nums;letter-spacing:-.25px;overflow:hidden;text-overflow:ellipsis}
.ev-link-section .ev-nfe-grid .ev-link-description{min-width:0!important;overflow-wrap:anywhere;line-height:1.35;font-size:14px}
.ev-link-section .ev-nfe-grid .ev-cost-field{display:flex!important;justify-content:flex-end;align-items:center;gap:2px;width:100%;min-width:0}
.ev-link-section .ev-nfe-grid .ev-cost-field input{appearance:none!important;display:block!important;width:100%!important;min-width:0!important;max-width:none!important;height:34px!important;border:1px solid #9fb5d2!important;border-radius:6px!important;background:#fff!important;padding:4px 6px!important;text-align:right!important;font-size:12px!important;box-shadow:none!important;box-sizing:border-box!important;font-variant-numeric:tabular-nums}
.ev-link-section .ev-nfe-grid .ev-cost-field input:focus{outline:2px solid #2563eb!important;outline-offset:0}
.ev-link-section .ev-nfe-grid .ev-row-actions{display:flex!important;justify-content:center;gap:4px;flex-wrap:nowrap!important}
.ev-link-section .ev-nfe-grid .ev-row-actions button{height:32px!important;padding:0 5px!important;font-size:10px!important;line-height:1!important;border-radius:6px!important;flex-shrink:0}
.ev-link-section .ev-nfe-grid .ev-unit-select{min-width:0!important;height:34px!important;padding:4px!important}
.ev-link-section .ev-nfe-grid .ev-status-ok,.ev-link-section .ev-nfe-grid .ev-status-pending{font-size:10px!important;padding:4px!important;white-space:normal!important;display:inline-block;text-align:center}
.ev-link-section .ev-nfe-grid tbody tr:nth-child(even){background:#f8faff}
  `}
</style>
<style jsx global>{`
.ev-link-section .ev-nfe-grid td.ev-num .ev-cost-field {
  display: flex !important; align-items: center !important; justify-content: flex-end !important;
  position: relative; width: 100%; min-width: 0; box-sizing: border-box;
}
.ev-link-section .ev-nfe-grid td.ev-num .ev-cost-field input {
  display: block !important; width: 100% !important; min-width: 0 !important; max-width: none !important;
  height: 34px !important; box-sizing: border-box !important; margin: 0 !important;
  border: 1px solid #9fb5d2 !important; border-radius: 6px !important; background: #fff !important;
  padding: 4px 8px !important; text-align: right !important; font-variant-numeric: tabular-nums;
  font-size: 12px !important;
}
.ev-link-section .ev-nfe-grid td.ev-num .ev-cost-field:has(button) input { padding-left: 25px !important; }
.ev-link-section .ev-nfe-grid td.ev-num .ev-cost-field button {
  position: absolute; left: 3px; top: 5px; width: 22px; height: 24px; padding: 0;
  border: 0; background: transparent; color: #173866; cursor: pointer;
}
.ev-link-section .ev-nfe-grid td.ev-num .ev-cost-field input:focus { outline: 2px solid #2563eb; outline-offset: 0; }
.ev-link-section .ev-nfe-grid th:nth-child(8),
.ev-link-section .ev-nfe-grid-st th:nth-child(9) { padding-right: 13px !important; text-align: right !important; }
.ev-link-section .ev-nfe-grid-st th.ev-st-header {text-align:center!important;padding:6px 5px!important;white-space:normal!important;}
.ev-nfe-grid .ev-st-linha{display:flex;align-items:center;gap:6px;width:100%;min-width:0}
.ev-nfe-grid .ev-st-linha-titulo{justify-content:center}
.ev-nfe-grid .ev-st-linha-titulo span:first-child{font-size:11px;white-space:normal}
.ev-nfe-grid .ev-st-linha>.ev-cost-field{flex:1;min-width:0}
.ev-link-section .ev-nfe-grid button.ev-st-switch:not(.ev-pmc-toggle){
  display:inline-flex;flex:none;align-items:center;justify-content:center;min-height:30px;
  padding:2px;border:1px solid #92a6bf;border-radius:20px;background:#fff;
  color:#10264c;font:700 10px Arial;white-space:nowrap;cursor:pointer
}
.ev-link-section .ev-nfe-grid button.ev-st-switch:not(.ev-pmc-toggle)[aria-checked=true]{background:#e1f3e9;border-color:#187549;color:#105a37}
.ev-link-section .ev-nfe-grid button.ev-st-switch:hover:not(:disabled){box-shadow:inset 0 0 0 1px currentColor}
.ev-link-section .ev-nfe-grid button.ev-st-switch:focus-visible{outline:2px solid #2563eb;outline-offset:2px}
.ev-link-section .ev-nfe-grid button.ev-st-switch:disabled{opacity:.55;cursor:not-allowed}
`}</style>
 </section>;
}
