"use client";
import {calcularCustoXml} from "@/lib/custo-nfe";
import NumericInput from "../NumericInput";
import {mascaraCNPJ as formatarDocumento,mascaraCEP as formatarCep,mascaraTelefone as formatarTelefone} from "@/lib/mascaras";


import { useEffect, useState, useMemo, useRef, useLayoutEffect } from "react";
import {clienteEmpresa as createClient} from "@/lib/supabase-browser";
import VincularItensXml from "./VincularItensXml";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;
type FornecedorDados = { razao_social:string; nome_fantasia:string; cnpj:string; inscricao_estadual:string; telefone:string; email:string; cep:string; logradouro:string; numero:string; complemento:string; bairro:string; cidade:string; uf:string };
type FornecedorStatus = "consultando" | "existente" | "nao_cadastrado" | "salvando" | "indisponivel";
const vazio: FornecedorDados = {razao_social:"",nome_fantasia:"",cnpj:"",inscricao_estadual:"",telefone:"",email:"",cep:"",logradouro:"",numero:"",complemento:"",bairro:"",cidade:"",uf:""};
const camposComplementares = [
  ["nome_fantasia","Nome fantasia"],["inscricao_estadual","Inscrição estadual"],["telefone","Telefone"],
  ["email","E-mail"],["cep","CEP"],["logradouro","Logradouro"],["numero","Número"],
  ["complemento","Complemento"],["bairro","Bairro"],["cidade","Cidade"],["uf","UF"]
] as const satisfies readonly (readonly [keyof FornecedorDados,string])[];
const colunasFornecedor = "id,"+camposComplementares.map(([campo])=>campo).join(",");
type DadosComplementares=Partial<Record<typeof camposComplementares[number][0],string|null>>;
function dadosParaCompletar(cadastro:DadosComplementares,xml:FornecedorDados){
  return camposComplementares.flatMap(([campo,rotulo])=>
    !cadastro[campo]?.trim()&&xml[campo].trim()?[{campo,rotulo,valor:xml[campo].trim()}]:[]
  );
}
type LoteNfe = {lote:string;validade:string;quantidade:number};
type ItemNfe = { numero: string; codigo: string; descricao: string; ean: string; unidade: string; quantidade: string; valorUnitario: string; total: string; ncm: string; pmc?: string; outrasDespesas?: number; st?: number;lotes?:LoteNfe[] };
type NotaNfe = { chave: string; numero: string; serie: string; emissao: string; cnpj: string; fornecedor: string; valorTotal: string; itens: ItemNfe[]; modelo: string; tipo: string; fornecedorDados: FornecedorDados; duplicatas?: {parcela:string;vencimento:string;valor:number}[] };
const texto = (no: Element | null, nome: string) => Array.from(no?.children ?? []).find(el => el.localName === nome)?.textContent?.trim() ?? "";
const filho = (no: Element | null, nome: string) => Array.from(no?.children ?? []).find(el => el.localName === nome) ?? null;
// PMC do XML é por apresentação comercial, nunca pelo total da linha.
const pmcUnitario = (item: ItemNfe, fator: number): number | null => {
  const raw = item.pmc?.trim() ?? "";
  if (!/^\d+(?:\.\d{1,2})?$/.test(raw) || !Number.isSafeInteger(fator) || fator < 1) return null;
  const centavos = Math.round(Number(raw) * 100);
  if (!Number.isSafeInteger(centavos) || centavos <= 0) return null;
  const unitario = Math.floor(centavos / fator) / 100;
  return unitario > 0 ? unitario : null;
};
const reais = (v: string) => { const n=Number(v); return Number.isFinite(n) ? n.toLocaleString("pt-BR",{style:"currency",currency:"BRL"}) : "—"; };

export type CadastroXml = {fornecedorId:string;codigo:string;descricao:string;ean:string;unidade:string;custo:string;custoSt:string};
export default function ImportarXmlModal({onClose,onCadastrar,arquivoInicial}:{arquivoInicial?:File;onClose:()=>void;onCadastrar?:(dados:CadastroXml,onSaved:(custo:number,st:number|null)=>void,onCancel:()=>void)=>void}) {
  const [nota,setNota]=useState<NotaNfe|null>(null);
  const [ignorados,setIgnorados]=useState<string[]>([]);
  const [mostrarIgnorados,setMostrarIgnorados]=useState(false);
  const conteudoRef=useRef<HTMLDivElement>(null);
  const posicaoRef=useRef<number|null>(null);
  function guardarPosicao(){posicaoRef.current=conteudoRef.current?.scrollTop??null;}
  useLayoutEffect(()=>{if(posicaoRef.current!==null&&conteudoRef.current){conteudoRef.current.scrollTop=posicaoRef.current;posicaoRef.current=null;}},[ignorados]);
  function restaurarPosicao(pos:number){requestAnimationFrame(()=>{if(conteudoRef.current)conteudoRef.current.scrollTop=pos;});}
  function restaurarItens(numero?:string){guardarPosicao();setItensProntos(false);setIgnorados(old=>numero===undefined?[]:old.filter(n=>n!==numero));}

  const ativos=useMemo(()=>nota?.itens.filter(i=>!ignorados.includes(i.numero)).sort((a,b)=>Number(a.numero)-Number(b.numero))??[],[nota,ignorados]);
  const [erro,setErro]=useState("");
  const [nomeArquivo,setNomeArquivo]=useState("");
  const [lendo,setLendo]=useState(false);
  const [empresaId,setEmpresaId]=useState("");
  const [statusFornecedor,setStatusFornecedor]=useState<FornecedorStatus>("indisponivel");
  const [fornecedorDados,setFornecedorDados]=useState<FornecedorDados>({...vazio});
  const [fornecedorErro,setFornecedorErro]=useState("");
  const [fornecedorId,setFornecedorId]=useState("");
  const [editandoFornecedor,setEditandoFornecedor]=useState(false);
  const [dadosPendentesFornecedor,setDadosPendentesFornecedor]=useState<ReturnType<typeof dadosParaCompletar>>([]);
  const [completandoFornecedor,setCompletandoFornecedor]=useState(false);
  const [fornecedorCompletado,setFornecedorCompletado]=useState(false);
  const [itensProntos,setItensProntos]=useState(false);
  const [finalizando,setFinalizando]=useState(false);
  const [finalizado,setFinalizado]=useState(false);
  const [resultado,setResultado]=useState("");
  const [etapa,setEtapa]=useState<1|2|3|4>(1);
  const [validadeDecisao,setValidadeDecisao]=useState<"sim"|"nao"|null>(null);
  const [lotesEditados,setLotesEditados]=useState<Record<string,LoteNfe[]>>({});

  const [pmcAtivo,setPmcAtivo]=useState<Record<string,boolean>>({});
  const [filtroPmc,setFiltroPmc]=useState("todos");
  const [fracionamentoConfirmado,setFracionamentoConfirmado]=useState(false);
  const [precos,setPrecos]=useState<Record<string,{produto_id:string;variacao_id:string|null;descricao:string;anterior:number;novo:string}>>({});
  const [carregandoPrecos,setCarregandoPrecos]=useState(false);
  const [erroPrecos,setErroPrecos]=useState("");
  const [checandoDuplicidade,setChecandoDuplicidade]=useState(false);
  const [duplicidadeVerificada,setDuplicidadeVerificada]=useState(false);
  const [notaDuplicada,setNotaDuplicada]=useState<{numero:string;serie:string;created_at:string}|null>(null);
  const [erroConsultaNota,setErroConsultaNota]=useState("");
  const [revisaoVinculos,setRevisaoVinculos]=useState(0);
  const [custos,setCustos]=useState<Record<string,{sem?:string;com?:string;ignorarST?:boolean}>>({});
  const [fatores,setFatores]=useState<Record<string,string>>({});
  

  // Bloqueia a rolagem da página enquanto a entrada estiver montada.
  useEffect(() => {
    const elements = [document.documentElement, document.body];
    const previous = elements.map(el => ({ value: el.style.getPropertyValue("overflow"), priority: el.style.getPropertyPriority("overflow") }));
    elements.forEach(el => el.style.setProperty("overflow", "hidden", "important"));
    return () => elements.forEach((el, i) => {
      if (previous[i].value) el.style.setProperty("overflow", previous[i].value, previous[i].priority);
      else el.style.removeProperty("overflow");
    });
  }, []);

  const [rascunhoKey,setRascunhoKey]=useState("");
  const [rascunhos,setRascunhos]=useState<Array<{nota:NotaNfe;nomeArquivo:string;fatores:Record<string,string>;precos:typeof precos;custos?:typeof custos;ignorados?:string[];motivoFinanceiro?:string;validadeDecisao?:"sim"|"nao"|null;lotesEditados?:Record<string,LoteNfe[]>;xml:string}>>([]);
  const [xmlOriginal,setXmlOriginal]=useState("");
  const [motivoFinanceiro,setMotivoFinanceiro]=useState("");
  const [financeiroConfirmado,setFinanceiroConfirmado]=useState(false);
  useEffect(()=>{setFinanceiroConfirmado(false); if(etapa!==1) conteudoRef.current?.scrollTo({top:0});},[etapa]);
  const [sair,setSair]=useState(false);
  useEffect(()=>{let ativo=true;void (async()=>{try{if(!supabase)return;const {data:{user}}=await supabase.auth.getUser();if(!user)return;const {data}=await supabase.from("empresa_usuarios").select("empresa_id").eq("usuario_id",user.id).limit(1);if(!ativo||!data?.length)return;const k=`evolux:nfe:rascunhos:${user.id}:${data[0].empresa_id}`;setRascunhoKey(k);setRascunhos(JSON.parse(localStorage.getItem(k)||"[]"));}catch{if(ativo)setErro("Não foi possível consultar os rascunhos locais.");}})();return()=>{ativo=false;};},[]);
  function salvarRascunho(){if(!nota||!rascunhoKey)return false;try{const atuais=JSON.parse(localStorage.getItem(rascunhoKey)||"[]") as typeof rascunhos;const lista=[...atuais.filter(r=>r.nota.chave!==nota.chave),{nota,nomeArquivo,fatores,precos,custos,ignorados,motivoFinanceiro,validadeDecisao,lotesEditados,xml:xmlOriginal}];localStorage.setItem(rascunhoKey,JSON.stringify(lista));setRascunhos(lista);return true;}catch{setErro("Não foi possível salvar o rascunho neste navegador.");return false;}}
  function removerRascunho(){if(!nota||!rascunhoKey)return;try{const atuais=JSON.parse(localStorage.getItem(rascunhoKey)||"[]") as typeof rascunhos;localStorage.setItem(rascunhoKey,JSON.stringify(atuais.filter(r=>r.nota.chave!==nota.chave)));}catch{}}
  function retomar(r:typeof rascunhos[number]){setMostrarIgnorados(false);setNota(r.nota);setMotivoFinanceiro(r.motivoFinanceiro??"");setIgnorados(r.ignorados??[]);setNomeArquivo(r.nomeArquivo);setFornecedorDados(r.nota.fornecedorDados);setFatores(r.fatores);setCustos(r.custos??{});setPrecos(r.precos);setValidadeDecisao(r.validadeDecisao??null);setLotesEditados(r.lotesEditados??{});setXmlOriginal(r.xml);setEtapa(1);setItensProntos(false);setDuplicidadeVerificada(false);setErro("");}
  function pedirSaida(){if(lendo||finalizando||carregandoPrecos||statusFornecedor==="salvando")return;if(!nota||finalizado){onClose();return;}setSair(true);}

  async function continuarPrecos(){
    if(!supabase||!nota||!empresaId||!fornecedorId||!ativos.length||!itensProntos||finalizado||checandoDuplicidade||!duplicidadeVerificada||notaDuplicada||erroConsultaNota||!conversoesValidas)return;
    setCarregandoPrecos(true);setErroPrecos("");
    const codigos=ativos.map(i=>i.codigo);
    const {data:links,error:le}=await supabase.from("produto_fornecedor_vinculos")
      .select("codigo_fornecedor,produto_id,variacao_id")
      .eq("empresa_id",empresaId).eq("fornecedor_id",fornecedorId).in("codigo_fornecedor",codigos);
    if(le){setErroPrecos(le.message);setCarregandoPrecos(false);return;}
    const porCodigo=new Map((links||[]).map(l=>[l.codigo_fornecedor,l]));
    const ids=[...new Set((links||[]).map(l=>l.produto_id))];
    const p = await supabase.from("produtos").select("id,preco_venda").eq("empresa_id",empresaId).in("id",ids);
    setCarregandoPrecos(false);
    if(p.error){setErroPrecos(p.error.message);return;}
    const pm=new Map((p.data||[]).map(x=>[x.id,x]));
    const registros:Record<string,{produto_id:string;variacao_id:string|null;descricao:string;anterior:number;novo:string}>={};
    for(const item of ativos){
      const link=porCodigo.get(item.codigo);const prod=link&&pm.get(link.produto_id);
      if(!link||!prod){setErroPrecos(`Vínculo do item ${item.numero} não encontrado. Volte à etapa anterior.`);return;}
      const anterior=Number(prod.preco_venda??0);
      registros[item.numero]={produto_id:link.produto_id,variacao_id:link.variacao_id,descricao:item.descricao,anterior,novo:precos[item.numero]?.produto_id===link.produto_id&&precos[item.numero]?.variacao_id===link.variacao_id?precos[item.numero].novo:anterior>0?String(anterior):""};
    }
    const porProduto = new Map<string, string>();
    for (const registro of Object.values(registros)) {
      if (!porProduto.has(registro.produto_id)) porProduto.set(registro.produto_id, registro.novo);
      registro.novo = porProduto.get(registro.produto_id) ?? registro.novo;
    }
    setPrecos(registros);setFracionamentoConfirmado(false);setEtapa(2);
  }
  function alterarPrecoProduto(numero: string, novo: string) {
    setPrecos(atuais => {
      const produto = atuais[numero]?.produto_id;
      return Object.fromEntries(Object.entries(atuais).map(([id, preco]) =>
        [id, preco.produto_id === produto ? { ...preco, novo } : preco]));
    });
  }

  function iniciarValidades(){
    if(!nota)return;
    setLotesEditados(atuais=>Object.fromEntries(ativos.map(item=>{
      if(atuais[item.numero])return [item.numero,atuais[item.numero]];
      const fator=Number(fatores[item.numero]??"1");
      const doXml=(item.lotes??[]).map(l=>({...l,quantidade:l.quantidade*fator}));
      return [item.numero,doXml.length?doXml:[{lote:"",validade:"",quantidade:Number(item.quantidade)*fator}]];
    })));
    setValidadeDecisao(null);setEtapa(3);
  }

  const validadesValidas=validadeDecisao==="nao"||validadeDecisao==="sim"&&ativos.every(item=>{
    if(precos[item.numero]?.variacao_id)return true;
    const lotes=lotesEditados[item.numero]??[];
    const esperado=Number(item.quantidade)*Number(fatores[item.numero]??"1");
    const soma=lotes.reduce((total,l)=>total+Number(l.quantidade||0),0);
    return lotes.length>0&&lotes.every(l=>l.lote.trim()&&/^\d{4}-\d{2}-\d{2}$/.test(l.validade)&&Number.isFinite(Date.parse(l.validade))&&Number(l.quantidade)>0)&&Math.abs(soma-esperado)<0.000001;
  });

  const conversoesValidas=ativos.every(i=>{
    const n=Number(fatores[i.numero]??"1");
    return Number.isSafeInteger(n)&&n>=1&&n<=100000;
  })??false;

  function custoOriginal(i:ItemNfe,com:boolean){return calcularCustoXml(i.valorUnitario,i.quantidade,fatores[i.numero]??1,com?(i.st??0)+(i.outrasDespesas??0):0);}
  function temST(i:ItemNfe){return (i.st??0)>0&&!custos[i.numero]?.ignorarST;}
  function custoFinal(i:ItemNfe,com:boolean){if(com&&!temST(i))return custoFinal(i,false);const raw=custos[i.numero]?.[com?"com":"sem"];return raw===undefined?custoOriginal(i,com):raw.trim()===""?null:Number(raw.replace(",","."));}
  const temPmcNaNota=ativos.some(i=>pmcUnitario(i,Number(fatores[i.numero]??1))!==null);
  const mostrarColunasPmc=temPmcNaNota&&filtroPmc!=="sem";
  const itensPmc=ativos.flatMap(i=>{
    const fator=Number(fatores[i.numero]??1), valor=pmcUnitario(i,fator);
    return valor!==null&&precos[i.numero]&&(fator===1||fracionamentoConfirmado)?[{numero:i.numero,valor}]:[];
  });
  const usaPmc=(numero:string,valor:number)=>!!pmcAtivo[numero]&&Number(precos[numero]?.novo)===valor;
  const todosPmc=itensPmc.length>0&&itensPmc.every(i=>usaPmc(i.numero,i.valor));
  function alternarPmc(todos:boolean){
    setPmcAtivo(old=>({...old,...Object.fromEntries(itensPmc.map(i=>[i.numero,todos]))}));
    if(todos)setPrecos(old=>{
      const novo={...old};
      for(const i of itensPmc)novo[i.numero]={...novo[i.numero],novo:i.valor.toFixed(2)};
      return novo;
    });
  }
  const custosValidos=ativos.every(i=>{const a=custoFinal(i,false),b=custoFinal(i,true);return a!==null&&b!==null&&Number.isFinite(a)&&Number.isFinite(b)&&a>=0&&b>=a&&custoOriginal(i,false)!==null;})??false;
  const parcelas=nota?.duplicatas??[];
  const totalCentavos=parcelas.reduce((a,d)=>a+Math.round(d.valor*100),0);
  const diferenca=totalCentavos-Math.round(Number(nota?.valorTotal??0)*100);
  function dataParcelaValida(v:string){if(!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;const d=new Date(v+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;}
  const financeiroValido=parcelas.every(d=>d.parcela.trim()&&dataParcelaValida(d.vencimento)&&Number.isFinite(d.valor)&&d.valor>0&&Math.abs(d.valor*100-Math.round(d.valor*100))<0.00001)&&new Set(parcelas.map(d=>d.parcela.trim())).size===parcelas.length;
  function alterarParcelas(novas:typeof parcelas){setFinanceiroConfirmado(false);setNota(old=>old?{...old,duplicatas:novas}:old);}
  const valoresValidos=ativos.every(i=>{
    const valor=Number(precos[i.numero]?.novo?.replace(",","."));
    return Number.isFinite(valor)&&valor>0;
  })??false;

  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(document.querySelector("[data-xml-link-dialog]"))return;
      if(sair){if(e.key==="F12"||e.key==="Escape"){e.preventDefault();e.stopImmediatePropagation();}return;}
      if(e.key==="F12" && nota && itensProntos && statusFornecedor === "existente" && !finalizado && !finalizando && !checandoDuplicidade && duplicidadeVerificada && !notaDuplicada && !erroConsultaNota){e.preventDefault();document.getElementById("ev-xml-finalizar")?.click();}
      if(e.key==="Escape"){e.preventDefault();e.stopImmediatePropagation();}
    };
    window.addEventListener("keydown",key,true);return()=>window.removeEventListener("keydown",key,true);
  },[sair,onClose,lendo,nota,itensProntos,statusFornecedor,finalizado,finalizando,checandoDuplicidade,duplicidadeVerificada,notaDuplicada,erroConsultaNota]);

  async function abrirArquivo(file:File|undefined) {
    setMostrarIgnorados(false);setNota(null);setIgnorados([]);setErro("");setNomeArquivo(file?.name??"");
    setFornecedorErro("");setFornecedorId("");setEmpresaId("");setEditandoFornecedor(false);
    setDadosPendentesFornecedor([]);setFornecedorCompletado(false);
    setMotivoFinanceiro("");setEtapa(1);setValidadeDecisao(null);setLotesEditados({});setFiltroPmc("todos");setFracionamentoConfirmado(false);setPrecos({});setFatores({});setCustos({});setErroPrecos("");setNotaDuplicada(null);setErroConsultaNota("");setChecandoDuplicidade(false);setDuplicidadeVerificada(false);setStatusFornecedor("indisponivel");setItensProntos(false);setFinalizando(false);setFinalizado(false);setResultado("");
    if(!file)return;
    if(!file.name.toLowerCase().endsWith(".xml")){setErro("Selecione um arquivo .xml de NF-e.");return;}
    if(file.size>12*1024*1024){setErro("O arquivo excede o limite de 12 MB.");return;}
    setLendo(true);
    try {
      const original=await file.text();setXmlOriginal(original);const xml=new DOMParser().parseFromString(original,"application/xml");
      if(xml.getElementsByTagName("parsererror").length){throw new Error("O arquivo XML não pôde ser interpretado.");}
      const nfe=Array.from(xml.getElementsByTagName("*")).find(el=>el.localName==="NFe");
      if(!nfe)throw new Error("Não foi encontrada uma NF-e no XML. Envie o XML completo da nota, não um evento ou DANFE.");
      const inf=filho(nfe,"infNFe");
      const ide=filho(inf,"ide"),emit=filho(inf,"emit"),total=filho(filho(inf,"total"),"ICMSTot");
      if(!inf || !ide || !emit)throw new Error("O XML não contém os dados essenciais da NF-e.");
      const itens=Array.from(inf.children).filter(el=>el.localName==="det").map((det,i)=>{
        const prod=filho(det,"prod");const imp=filho(det,"imposto");const icms=filho(imp,"ICMS")?.children[0]??null;const n=(el:Element|null,k:string)=>Number(texto(el,k)||0);const lotes=Array.from(prod?.children??[]).filter(el=>el.localName==="rastro").map(el=>({lote:texto(el,"nLote"),validade:texto(el,"dVal"),quantidade:n(el,"qLote")})).filter(l=>l.lote&&l.validade&&l.quantidade>0);return {
          outrasDespesas:n(prod,"vOutro"),st:n(icms,"vICMSST"),
          numero:det.getAttribute("nItem")??String(i+1),codigo:texto(prod,"cProd"),descricao:texto(prod,"xProd"),ean:texto(prod,"cEAN"),unidade:texto(prod,"uCom"),quantidade:texto(prod,"qCom"),valorUnitario:texto(prod,"vUnCom"),total:texto(prod,"vProd"),ncm:texto(prod,"NCM"),pmc:texto(filho(prod,"med"),"vPMC"),lotes
        };
      });
      if(!itens.length)throw new Error("A NF-e não possui itens de produto.");
      const chave=(inf.getAttribute("Id")??"").replace(/^NFe/,"");
      const endereco=filho(emit,"enderEmit");
      const dados: FornecedorDados = {
        razao_social:texto(emit,"xNome"),
        nome_fantasia:texto(emit,"xFant"),
        cnpj:texto(emit,"CNPJ").replace(/\D/g,""),
        inscricao_estadual:texto(emit,"IE"),
        telefone:texto(endereco,"fone"),
        email:texto(emit,"email"),
        cep:texto(endereco,"CEP"),
        logradouro:texto(endereco,"xLgr"),
        numero:texto(endereco,"nro"),
        complemento:texto(endereco,"xCpl"),
        bairro:texto(endereco,"xBairro"),
        cidade:texto(endereco,"xMun"),
        uf:texto(endereco,"UF")
      };
      setFornecedorDados(dados);
      const duplicatas=Array.from(filho(inf,"cobr")?.children??[]).filter(el=>el.localName==="dup").map((el,i)=>({parcela:texto(el,"nDup")||String(i+1),vencimento:texto(el,"dVenc"),valor:Number(texto(el,"vDup"))}));
      setNota({duplicatas,chave,numero:texto(ide,"nNF"),serie:texto(ide,"serie"),emissao:texto(ide,"dhEmi")||texto(ide,"dEmi"),cnpj:texto(emit,"CNPJ")||texto(emit,"CPF"),fornecedor:texto(emit,"xNome"),valorTotal:texto(total,"vNF"),itens,modelo:texto(ide,"mod"),tipo:texto(ide,"tpNF"),fornecedorDados:dados});
    } catch(e) {setErro(e instanceof Error?e.message:"Erro ao ler o XML.");}
    finally{setLendo(false);}
  }
  useEffect(()=>{
    if(!nota)return;
    const dadosEmitente = nota.fornecedorDados;
    let cancelled=false;
    async function consultar(){
      setStatusFornecedor("consultando");setFornecedorErro("");setFornecedorId("");
      if(!supabase){setStatusFornecedor("indisponivel");setFornecedorErro("Supabase não configurado.");return;}
      if(!/^\d{14}$/.test(dadosEmitente?.cnpj ?? "")){
        setStatusFornecedor("indisponivel");setFornecedorErro("O emitente não possui CNPJ válido para cadastro automático.");return;
      }
      const {data:{user},error:authError}=await supabase.auth.getUser();
      if(cancelled)return;
      if(authError||!user){setStatusFornecedor("indisponivel");setFornecedorErro("Sessão não autenticada.");return;}
      const {data:vinculos,error:vinculoErro}=await supabase.from("empresa_usuarios")
        .select("empresa_id").eq("usuario_id",user.id).limit(1);
      if(cancelled)return;
      if(vinculoErro||!vinculos?.length){setStatusFornecedor("indisponivel");setFornecedorErro("Empresa não identificada.");return;}
      const id=vinculos[0].empresa_id as string;
      setEmpresaId(id);
      const {data,error}=await supabase.from("fornecedores")
        .select(colunasFornecedor).eq("empresa_id",id)
        .eq("cnpj",dadosEmitente.cnpj).maybeSingle();
      if(cancelled)return;
      if(error){setStatusFornecedor("indisponivel");setFornecedorErro("Não foi possível consultar o fornecedor: "+error.message);return;}
      if(data){
        const fornecedor=data as unknown as DadosComplementares&{id:string};
        setFornecedorId(fornecedor.id);setStatusFornecedor("existente");setEditandoFornecedor(false);
        setDadosPendentesFornecedor(dadosParaCompletar(fornecedor,dadosEmitente));
      }
      else {setStatusFornecedor("nao_cadastrado");setEditandoFornecedor(true);}
    }
    void consultar();return()=>{cancelled=true;};
  },[nota?.chave,nota?.fornecedorDados]);

  async function completarFornecedor(){
    if(!supabase||!nota||!fornecedorId||!dadosPendentesFornecedor.length||completandoFornecedor)return;
    setCompletandoFornecedor(true);
    setFornecedorErro("");
    try{
      const {error}=await supabase.rpc("evolux_completar_fornecedor_xml",{
        p_empresa_id:empresaId,p_fornecedor_id:fornecedorId,p_cnpj:nota.fornecedorDados.cnpj,
        p_dados:Object.fromEntries(dadosPendentesFornecedor.map(({campo,valor})=>[campo,valor]))
      });
      if(error)throw new Error(error.code==="PGRST202"
        ?"Aplique o SQL Compras - Completar fornecedor pelo XML."
        :error.message);
      setDadosPendentesFornecedor([]);
      setFornecedorCompletado(true);
    }catch(e){
      setFornecedorErro(e instanceof Error?e.message:"Não foi possível completar o cadastro.");
    }finally{
      setCompletandoFornecedor(false);
    }
  }

  useEffect(()=>{
    if(!nota||!empresaId||!supabase)return;
    let cancelado=false;
    async function verificar(){
      setChecandoDuplicidade(true);setDuplicidadeVerificada(false);setNotaDuplicada(null);setErroConsultaNota("");
      const {data,error}=await supabase!.from("nfe_entradas")
        .select("numero,serie,created_at").eq("empresa_id",empresaId)
        .eq("chave_acesso",nota!.chave).maybeSingle();
      if(cancelado)return;
      if(error)setErroConsultaNota("Não foi possível verificar se a nota já foi importada: "+error.message);
      else if(data)setNotaDuplicada(data);
      else setDuplicidadeVerificada(true);
      setChecandoDuplicidade(false);
    }
    void verificar();return()=>{cancelado=true};
  },[nota?.chave,empresaId]);

  async function cadastrarFornecedor(){
    if(!supabase||!empresaId||statusFornecedor!=="nao_cadastrado")return;
    if(!/^\d{14}$/.test(fornecedorDados.cnpj)||!fornecedorDados.razao_social.trim()){
      setFornecedorErro("Informe razão social e CNPJ de 14 dígitos.");return;
    }
    if(fornecedorDados.cnpj!==nota?.fornecedorDados.cnpj){
      setFornecedorErro("O CNPJ deve corresponder ao emitente do XML.");return;
    }
    setStatusFornecedor("salvando");setFornecedorErro("");
    const campos={...fornecedorDados,razao_social:fornecedorDados.razao_social.trim(),empresa_id:empresaId};
    const {data,error}=await supabase.from("fornecedores").insert(campos).select("id").single();
    if(error){
      if(error.code==="23505"){
        const {data:existente}=await supabase.from("fornecedores").select("id")
          .eq("empresa_id",empresaId).eq("cnpj",fornecedorDados.cnpj).maybeSingle();
        if(existente){setFornecedorId(existente.id);setStatusFornecedor("existente");setEditandoFornecedor(false);return;}
      }
      setStatusFornecedor("nao_cadastrado");setFornecedorErro("Não foi possível cadastrar: "+error.message);return;
    }
    setFornecedorId(data.id);setStatusFornecedor("existente");setEditandoFornecedor(false);
  }

  async function finalizarEntrada(){
    if(!supabase||!nota||!empresaId||!fornecedorId||!ativos.length||!itensProntos||finalizando||finalizado||etapa!==4||!financeiroConfirmado||!custosValidos||!financeiroValido||!valoresValidos||checandoDuplicidade||!duplicidadeVerificada||notaDuplicada||erroConsultaNota||!conversoesValidas)return;
    if(nota.modelo!=="55"||!/^[0-9]{44}$/.test(nota.chave)){setErro("NF-e modelo 55 com chave de 44 dígitos é obrigatória.");return;}
    if(!window.confirm(`Finalizar a entrada da NF-e nº ${nota.numero} com os preços de venda e boletos conferidos?\n\nEsta operação atualizará o estoque e o custo dos ${ativos.length} itens. Não poderá ser repetida.`))return;
    setFinalizando(true);setErro("");setResultado("");
    const lotesParaSalvar=validadeDecisao==="sim"?ativos.filter(i=>!precos[i.numero]?.variacao_id).flatMap(i=>(lotesEditados[i.numero]??[]).map(l=>({numero:i.numero,lote:l.lote.trim(),validade:l.validade,quantidade:Number(l.quantidade)}))):[];
    const argumentos={
      p_motivo_financeiro:motivoFinanceiro.trim() || (parcelas.length && diferenca!==0 ? "Diferença financeira aceita na conferência das parcelas" : ""),
      p_ignorados:nota.itens.filter(i=>ignorados.includes(i.numero)),
      p_xml:xmlOriginal,p_duplicatas:nota.duplicatas??[],
      p_empresa_id:empresaId,p_fornecedor_id:fornecedorId,p_chave:nota.chave,
      p_numero:nota.numero,p_serie:nota.serie,p_emissao:nota.emissao||null,
      p_valor_total:Number(nota.valorTotal),p_modelo:nota.modelo,
       p_precos:ativos.map(i=>({codigo:i.codigo,preco:Number(precos[i.numero].novo.replace(",","."))})),
      p_itens:ativos.map(i=>({numero:i.numero,codigo:i.codigo,descricao:i.descricao,
        quantidade:Number(i.quantidade),custo_unitario:Number(i.valorUnitario),
        valor_total:Number(i.total),unidade:i.unidade,ean:i.ean,custo_sem_st:custoFinal(i,false),custo_com_st:custoFinal(i,true),custo_sem_st_original:custoOriginal(i,false),custo_com_st_original:custoOriginal(i,true),
         fator_conversao:Number(fatores[i.numero]??"1")}))
    };
    const {data,error}=lotesParaSalvar.length
      ?await supabase.rpc("evolux_finalizar_entrada_xml_seletiva_v184",{...argumentos,p_lotes:lotesParaSalvar})
      :await supabase.rpc("evolux_finalizar_entrada_xml_seletiva_v183",argumentos);
    setFinalizando(false);
    if(error){setErro(error.code==="PGRST202"&&lotesParaSalvar.length?"Aplique o SQL Compras - Validade na entrada da NFe para registrar os lotes e validades informados.":"A entrada não foi finalizada: "+error.message);return;}
    setFinalizado(true);setResultado(`NF-e ${nota.numero} registrada com sucesso. Entrada nº ${data}. Estoques e custos atualizados.`);
    removerRascunho();onClose();
  }

  const arquivoInicialAberto=useRef<File>(undefined);
  useEffect(()=>{
    if(!arquivoInicial||arquivoInicialAberto.current===arquivoInicial)return;
    arquivoInicialAberto.current=arquivoInicial;
    void abrirArquivo(arquivoInicial);
  },[arquivoInicial]);

  return <div className="ev-xml-overlay" role="presentation">
    <section className="ev-xml-modal" role="dialog" aria-modal="true" aria-labelledby="ev-xml-title">
      <header className="ev-xml-head"><div><h2 id="ev-xml-title">Entrada de Nota Fiscal</h2><p>Etapa {etapa} de 4 · {etapa===1?"Cadastro e vínculo dos produtos":etapa===2?"Conferência dos preços de venda":etapa===3?"Validade dos produtos":"Conferência financeira"}</p></div><button type="button" onClick={pedirSaida} aria-label="Fechar importação">×</button></header>
      <div className="ev-xml-content" ref={conteudoRef}>
        {!nota&&rascunhos.length>0&&<section className="ev-xml-notice ev-resume-list"><strong>Notas em andamento neste navegador</strong>{rascunhos.map(r=><button type="button" className="ev-resume-row" key={r.nota.chave} onClick={()=>retomar(r)}><span>NF-e {r.nota.numero} — {r.nota.fornecedor}</span><span aria-hidden="true">›</span></button>)}</section>}
        {sair&&<div role="presentation" className="ev-draft-overlay"><section role="dialog" aria-modal="true" aria-labelledby="ev-draft-title" className="ev-draft-dialog"><header className="ev-draft-head"><h3 id="ev-draft-title">Salvar progresso da nota fiscal</h3><button type="button" aria-label="Continuar conferência" onClick={()=>setSair(false)}>×</button></header><div className="ev-draft-body"><strong>Deseja salvar o progresso desta nota?</strong><p>Você poderá continuar neste navegador. Vínculos já confirmados permanecem cadastrados.</p><div className="ev-draft-actions"><button className="ev-draft-discard" type="button" onClick={()=>{removerRascunho();onClose();}}>Descartar rascunho</button><button className="ev-draft-save" type="button" disabled={!rascunhoKey} onClick={()=>{if(salvarRascunho())onClose();else setSair(false);}}>Salvar e sair</button></div><button className="ev-draft-continue" type="button" onClick={()=>setSair(false)}>Continuar conferência</button></div></section></div>}

        <label className="ev-xml-file" style={{display:etapa!==1?"none":undefined}}>Selecionar ou trocar arquivo XML<input type="file" accept=".xml,text/xml,application/xml" disabled={completandoFornecedor} onChange={e=>void abrirArquivo(e.target.files?.[0])}/></label>
        {nomeArquivo&&etapa!==4&&<p className="ev-xml-small">Arquivo: {nomeArquivo}</p>}
        {lendo&&<p>Lendo arquivo...</p>}
        {erro&&<p className="ev-xml-error" role="alert">{erro}</p>}
         {nota&&checandoDuplicidade&&<p className="ev-xml-notice" role="status">Verificando se esta nota fiscal já foi importada...</p>}
         {nota&&notaDuplicada&&<p className="ev-xml-error" role="alert"><strong>XML importado ou nota fiscal já importada.</strong> NF-e nº {notaDuplicada.numero}, série {notaDuplicada.serie}. Selecione outra nota.</p>}
         {nota&&erroConsultaNota&&<p className="ev-xml-error" role="alert">{erroConsultaNota} A importação está bloqueada por segurança.</p>}
        {nota&&duplicidadeVerificada&&!notaDuplicada&&!erroConsultaNota&&<>
          
          {nota.modelo!=="55"&&<p className="ev-xml-error">Atenção: modelo {nota.modelo||"não identificado"}. A importação de entrada será destinada à NF-e modelo 55.</p>}
          {etapa!==4&&<div className="ev-xml-details"><div><small>Fornecedor</small><strong>{nota.fornecedor||"Não informado"}</strong><span>Documento: {nota.cnpj||"—"}</span></div><div><small>Nota fiscal</small><strong>Nº {nota.numero||"—"} · Série {nota.serie||"—"}</strong><span>Emissão: {nota.emissao?new Date(nota.emissao).toLocaleString("pt-BR"):"—"}</span></div><div><small>Valor total da NF-e</small><strong>{reais(nota.valorTotal)}</strong><span>{nota.itens.length} item(ns)</span></div></div>}
           <div className="ev-xml-supplier" style={{display:etapa!==1?"none":undefined}}>
             <h3>Fornecedor da NF-e</h3>
             {statusFornecedor==="consultando"&&<p>Consultando CNPJ no Supabase...</p>}
             {statusFornecedor==="existente"&&<>
               <p className="ev-xml-success" role="status">{fornecedorCompletado?"Cadastro do fornecedor complementado com os dados do XML.":"Fornecedor encontrado e vinculado para esta conferência."}</p>
               {dadosPendentesFornecedor.length>0&&<>
                 <details>
                   <summary>Ver campos que serão preenchidos ({dadosPendentesFornecedor.length})</summary>
                   <ul>{dadosPendentesFornecedor.map(({campo,rotulo,valor})=><li key={campo}><strong>{rotulo}</strong> · {valor}</li>)}</ul>
                 </details>
                 <button type="button" className="ev-xml-confirm-supplier" disabled={completandoFornecedor}
                   onClick={()=>void completarFornecedor()}>{completandoFornecedor?"Salvando…":"Completar cadastro pelo XML"}</button>
               </>}
             </>}
             {statusFornecedor==="nao_cadastrado"&&<>
               <p>Fornecedor não cadastrado. Confira os dados extraídos do XML antes de salvar.</p>
               {editandoFornecedor&&<div className="ev-xml-supplier-grid">
                 {([ ["razao_social","Razão social *"],["nome_fantasia","Nome fantasia"],["cnpj","CNPJ *"],["inscricao_estadual","Inscrição estadual"],["telefone","Telefone"],["email","E-mail"],["cep","CEP"],["logradouro","Logradouro"],["numero","Número"],["complemento","Complemento"],["bairro","Bairro"],["cidade","Cidade"],["uf","UF"] ] as [keyof FornecedorDados,string][]).map(([campo,label])=><label key={campo}>{label}<input
                    value={campo==="cnpj" ? formatarDocumento(fornecedorDados[campo]) : campo==="cep" ? formatarCep(fornecedorDados[campo]) : campo==="telefone" ? formatarTelefone(fornecedorDados[campo]) : fornecedorDados[campo]}
                    readOnly={campo==="cnpj"}
                    inputMode={campo==="cnpj" || campo==="cep" || campo==="telefone" ? "numeric" : "text"}
                    maxLength={campo==="uf"?2:200}
                    onChange={e=>setFornecedorDados(v=>({...v,[campo]:campo==="cep"?e.target.value.replace(/\D/g,"").slice(0,8):campo==="telefone"?e.target.value.replace(/\D/g,"").slice(0,11):campo==="uf"?e.target.value.toUpperCase():e.target.value}))}
                  /></label>)}
               </div>}
               <button type="button" className="ev-xml-confirm-supplier" disabled={!empresaId} onClick={()=>void cadastrarFornecedor()}>Confirmar cadastro do fornecedor</button>
             </>}
             {statusFornecedor==="salvando"&&<p>Salvando fornecedor...</p>}
             {fornecedorErro&&<p className="ev-xml-error" role="alert">{fornecedorErro}</p>}
           </div>
           {etapa===1&&ignorados.length>0&&<section className="ev-ignored-panel"><button type="button" className="ev-ignored-toggle" aria-expanded={mostrarIgnorados} onClick={()=>setMostrarIgnorados(v=>!v)}><strong>Itens ignorados ({ignorados.length})</strong><span>{mostrarIgnorados?"Recolher ▴":"Exibir ▾"}</span></button>{mostrarIgnorados&&<><table className="ev-ignored-table"><thead><tr><th>Item</th><th>Descrição do produto</th><th>Ação</th></tr></thead><tbody>{nota.itens.filter(i=>ignorados.includes(i.numero)).map(i=><tr key={i.numero}><td>{i.numero}</td><td>{i.descricao}</td><td><button type="button" className="ev-restore-item" onClick={()=>restaurarItens(i.numero)}>↶ Restaurar</button></td></tr>)}</tbody></table><div className="ev-ignored-footer"><button type="button" className="ev-restore-item" onClick={()=>{if(window.confirm("Restaurar todos os itens ignorados?"))restaurarItens();}}>Restaurar todos</button></div></>}</section>}
                     {statusFornecedor==="existente" && empresaId && fornecedorId && etapa===1 && <VincularItensXml
             empresaId={empresaId} fornecedorId={fornecedorId}
             key={nota.chave} revisao={revisaoVinculos} itens={ativos} itensConsulta={nota.itens} onStatusChange={setItensProntos}
             onCadastrar={onCadastrar?(numero=>{const i=ativos.find(x=>x.numero===numero);if(!i)return;const fator=Number(fatores[numero]??1);const pos=conteudoRef.current?.scrollTop??0;onCadastrar({fornecedorId,codigo:i.codigo,descricao:i.descricao,ean:/^\d{8,14}$/.test(i.ean)?i.ean:"",unidade:fator>1?"UN":i.unidade||"UN",custo:String(custoFinal(i,false)??0),custoSt:temST(i)?String(custoFinal(i,true)??""):""},(custo,st)=>{setCustos(old=>({...old,[numero]:{sem:String(custo),com:st===null?undefined:String(st),ignorarST:st===null}}));setItensProntos(false);setRevisaoVinculos(x=>x+1);restaurarPosicao(pos);},()=>restaurarPosicao(pos));}):undefined}
             onIgnorar={numero=>{guardarPosicao();setItensProntos(false);setIgnorados(old=>[...new Set([...old,numero])]);}}
             controleST={(()=>{
               const elegiveis=ativos.filter(x=>(x.st??0)>0);
               if(!elegiveis.length)return null;
               const todos=elegiveis.every(temST);
               const algum=elegiveis.some(temST);
               return <button type="button" className="ev-pmc-toggle ev-st-switch" role="switch" aria-checked={todos} data-misto={algum&&!todos||undefined} aria-label="Considerar ST em todos os itens elegíveis" title={todos?"Desativar ST de todos":"Ativar ST de todos"} onClick={()=>{guardarPosicao();setCustos(old=>{const next={...old};for(const item of elegiveis)next[item.numero]={...old[item.numero],ignorarST:todos};return next;});}}><span aria-hidden="true"/></button>;
             })()}
             renderCustos={(numero,com)=>{
               const i=ativos.find(x=>x.numero===numero);if(!i)return null;
               const possuiST=(i.st??0)>0, ligado=temST(i), k=com?"com":"sem";
               const campo=<div className="ev-cost-field"><NumericInput decimalSeparator="." type="number" min="0" step="0.0001" aria-label={`${com?"Custo com ST":"Custo sem ST"} item ${i.numero}`} value={custos[i.numero]?.[k]??custoOriginal(i,com)?.toFixed(4)??""} onChange={e=>setCustos(old=>({...old,[i.numero]:{...old[i.numero],[k]:e.target.value}}))}/>{custos[i.numero]?.[k]!==undefined&&<button type="button" title="Restaurar custo XML" onClick={()=>setCustos(old=>{const next={...old[i.numero]};delete next[k];return {...old,[i.numero]:next};})}>↶</button>}</div>;
               return <div className="ev-st-linha">
                 {com&&!ligado?<div style={{height:34,display:"flex",alignItems:"center",justifyContent:"center",color:"#64748b"}}>—</div>:campo}
                 {com&&possuiST&&<button type="button" className="ev-pmc-toggle ev-st-switch" role="switch" aria-checked={ligado} aria-label={`Considerar ST no item ${i.numero}`} title="Considerar ST no custo gerencial" onClick={()=>setCustos(old=>({...old,[numero]:{...old[numero],ignorarST:ligado}}))} ><span aria-hidden="true"/></button>}
               </div>;
             }}
              fatores={fatores} onFatorChange={(numero,valor)=>{setFatores(old=>({...old,[numero]:valor}));setCustos(old=>{const next={...old};delete next[numero];return next;});}}/>
           }
           {etapa===2&&<section className="ev-price-stage">
             <h3>Conferir preços de venda</h3>
             <p>Confira a conversão das embalagens antes de finalizar. O estoque será movimentado em unidades de venda.</p>
             <div style={{display:"flex",gap:12,alignItems:"center",flexWrap:"wrap",marginBottom:10}}>
               {temPmcNaNota&&<label>Produtos: <select value={filtroPmc} onChange={e=>setFiltroPmc(e.target.value)}><option value="todos">Todos</option><option value="com">Com PMC</option><option value="sem">Sem PMC</option></select></label>}
               <label><input type="checkbox" checked={fracionamentoConfirmado} onChange={e=>setFracionamentoConfirmado(e.target.checked)}/> Conferi a apresentação e a permissão de fracionamento</label>
             </div>
             {mostrarColunasPmc&&<p>Ative Usar PMC para aplicar o valor do XML. Com a opção desligada, informe o preço de venda e confira o limite na tabela CMED vigente.</p>}
             <div className="ev-price-scroll" data-pmc={mostrarColunasPmc}><table>
               <colgroup><col className="ev-preco-item"/><col/><col className="ev-preco-coluna"/><col className="ev-preco-apresentacao"/><col className="ev-preco-coluna"/><col className="ev-preco-coluna"/><col className="ev-preco-coluna"/><col className="ev-preco-coluna"/>{mostrarColunasPmc&&<><col className="ev-preco-coluna"/><col className="ev-preco-pmc"/></>}<col className="ev-preco-venda"/></colgroup>
               <thead><tr><th>Item</th><th>Produto</th><th>Qtd. XML</th><th>Apresentação</th><th>Entrada (UN)</th><th>Custo/UN</th><th>Custo com ST/UN</th><th>Venda anterior</th>{mostrarColunasPmc&&<><th>PMC/UN</th><th><div className="ev-pmc-cabecalho">Usar PMC<button type="button" role="switch" aria-checked={todosPmc} aria-label="Usar PMC em todos os itens elegíveis" title={todosPmc?"Desligar PMC de todos":"Usar PMC em todos os itens elegíveis"} className="ev-pmc-toggle" disabled={!itensPmc.length} onClick={()=>alternarPmc(!todosPmc)}><span aria-hidden="true"/></button></div></th></>}<th>Venda/UN *</th></tr></thead><tbody>
               {ativos.filter(i=>!temPmcNaNota||filtroPmc==="todos"||(filtroPmc==="com") === (pmcUnitario(i,Number(fatores[i.numero]??"1"))!==null)).map(i=>{const fator=Number(fatores[i.numero]??"1");const pmc=pmcUnitario(i,fator);const ligado=pmc!==null&&usaPmc(i.numero,pmc);return <tr key={i.numero}><td>{i.numero}</td><td>{i.descricao}<small style={{display:"block",color:"#64748b"}}>XML: {i.unidade||"UN"} · Custo embalagem: {reais(i.valorUnitario)}</small></td><td>{i.quantidade} {i.unidade}</td><td><strong>{fator===1?(i.unidade||"UN"):`CX${fator}`}</strong><small style={{display:"block",color:"#64748b"}}>Definida na etapa 1</small></td><td>{Number.isSafeInteger(fator)&&fator>0?(Number(i.quantidade)*fator).toLocaleString("pt-BR"):"—"}</td><td>{reais(String(custoFinal(i,false)??""))}</td><td>{temST(i)?reais(String(custoFinal(i,true)??"")):"—"}</td><td>{reais(String(precos[i.numero]?.anterior??0))}</td>{mostrarColunasPmc&&<><td>{pmc===null?null:reais(String(pmc))}{pmc!==null&&fator>1&&<small style={{display:"block"}}>XML: {reais(i.pmc??"")}</small>}{pmc!==null&&pmc<Number(i.valorUnitario)/fator&&<small style={{display:"block",color:"#b45309"}}>Abaixo do custo XML</small>}</td><td>{pmc!==null?<button type="button" role="switch" aria-label={`Usar PMC ${i.descricao}`} aria-checked={ligado} className="ev-pmc-toggle" disabled={fator>1&&!fracionamentoConfirmado} onClick={()=>{setPmcAtivo(old=>({...old,[i.numero]:!ligado}));if(!ligado)alterarPrecoProduto(i.numero,pmc.toFixed(2));}}><span/></button>:null}</td></>}<td><NumericInput decimalSeparator="." aria-label={`Preço de venda por unidade do item ${i.numero}`} type="number" min="0.01" step="0.01" readOnly={ligado} value={precos[i.numero]?.novo??""} onChange={e=>{setPmcAtivo(old=>({...old,[i.numero]:false}));alterarPrecoProduto(i.numero,e.target.value);}}/></td></tr>})}
             </tbody></table></div>
             <p className="ev-conversion-hint">Exemplo: selecione CX12 na coluna Un. da etapa 1 para converter cada caixa em 12 unidades. Se o XML já estiver em unidades, mantenha UN. O custo unitário é calculado automaticamente. Preço de venda nesta etapa é por unidade.</p>
              {!custosValidos&&<p className="ev-xml-error">Confira os custos: valores não negativos e custo com ST igual ou superior ao custo sem ST. Rascunhos sem custos originais devem ser reimportados.</p>}
              {!valoresValidos&&<p className="ev-xml-error">Informe um preço de venda positivo para cada item.</p>}
              {!conversoesValidas&&<p className="ev-xml-error">Informe um número inteiro de unidades por embalagem (mínimo 1).</p>}
              {erroPrecos&&<p className="ev-xml-error" role="alert">{erroPrecos}</p>}
           </section>}
           {etapa===3&&<section className="ev-price-stage ev-validade-stage"><h3>Deseja informar a validade dos produtos?</h3><p>Quando o XML contém lote e validade, os dados são preenchidos automaticamente. Você também pode completar ou informar os dados manualmente.</p><div className="ev-validade-escolha"><button type="button" data-selecionado={validadeDecisao==="sim"} onClick={()=>setValidadeDecisao("sim")}>Sim, informar validade</button><button type="button" data-nao="true" data-selecionado={validadeDecisao==="nao"} onClick={()=>setValidadeDecisao("nao")}>Não, deixar sem validade</button></div>{validadeDecisao==="sim"&&<><p className="ev-validade-resumo">Confira os lotes importados. Complete os campos vazios e distribua a quantidade entre os lotes, quando houver mais de um.</p><div className="ev-validade-lista">{ativos.map(item=>{const variacao=precos[item.numero]?.variacao_id;const lotes=lotesEditados[item.numero]??[];const esperado=Number(item.quantidade)*Number(fatores[item.numero]??"1");return <article key={item.numero}><header><strong>{item.descricao}</strong><span>Item {item.numero} · {esperado.toLocaleString("pt-BR")} unidade(s)</span></header>{variacao?<p className="ev-validade-aviso">Este item está vinculado a uma variação de grade. O cadastro atual de lotes não separa validade por variação; esta etapa não gravará o lote deste item.</p>:<><div className="ev-validade-titulos"><span>Lote</span><span>Validade</span><span>Quantidade (un.)</span><span/></div>{lotes.map((lote,index)=><div className="ev-validade-linha" key={index}><input aria-label={`Lote do item ${item.numero}`} placeholder="Número do lote" value={lote.lote} onChange={e=>setLotesEditados(old=>({...old,[item.numero]:(old[item.numero]??[]).map((x,j)=>j===index?{...x,lote:e.target.value}:x)}))}/><input aria-label={`Validade do item ${item.numero}`} type="date" value={lote.validade} onChange={e=>setLotesEditados(old=>({...old,[item.numero]:(old[item.numero]??[]).map((x,j)=>j===index?{...x,validade:e.target.value}:x)}))}/><input aria-label={`Quantidade do lote do item ${item.numero}`} type="number" min="0" step="0.001" value={lote.quantidade||""} onChange={e=>setLotesEditados(old=>({...old,[item.numero]:(old[item.numero]??[]).map((x,j)=>j===index?{...x,quantidade:Number(e.target.value)}:x)}))}/><button type="button" className="ev-validade-remover" onClick={()=>setLotesEditados(old=>({...old,[item.numero]:(old[item.numero]??[]).filter((_,j)=>j!==index)}))}>Remover</button></div>)}<button type="button" className="ev-validade-adicionar" onClick={()=>setLotesEditados(old=>({...old,[item.numero]:[...(old[item.numero]??[]),{lote:"",validade:"",quantidade:0}]}))}>+ Adicionar lote</button><small>Quantidade da nota: {esperado.toLocaleString("pt-BR")} · Informada: {lotes.reduce((s,l)=>s+Number(l.quantidade||0),0).toLocaleString("pt-BR")}</small></>}</article>})}</div>{!validadesValidas&&<p className="ev-xml-error">Informe lote, validade e quantidades positivas. A soma de cada produto precisa corresponder à quantidade recebida.</p>}</>}{validadeDecisao==="nao"&&<p className="ev-validade-nao">A nota será importada sem registrar lotes ou validades.</p>}</section>}
           {etapa===4&&<section className="ev-price-stage ev-finance-stage"><div className="ev-fin-identificacao"><h3>Contas a pagar</h3><span>NF-e {nota.numero||"—"} · Série {nota.serie||"—"} · {nota.fornecedor||"Fornecedor não informado"}</span></div><div className="ev-fin-totais"><div>Valor fiscal<strong>{reais(nota.valorTotal)}</strong></div><div>Total dos boletos<strong>{reais(String(totalCentavos/100))}</strong></div><div>Diferença (informativa)<strong>{reais(String(diferenca/100))}</strong></div></div><table><thead><tr><th>Parcela</th><th>Vencimento</th><th>Valor (R$)</th><th>Ação</th></tr></thead><tbody>{parcelas.map((d,i)=><tr key={i}><td><input aria-label="Parcela" value={d.parcela} onChange={e=>alterarParcelas(parcelas.map((x,j)=>j===i?{...x,parcela:e.target.value}:x))}/></td><td><input aria-label="Vencimento" aria-invalid={!dataParcelaValida(d.vencimento)} type="date" value={d.vencimento} onChange={e=>alterarParcelas(parcelas.map((x,j)=>j===i?{...x,vencimento:e.target.value}:x))}/></td><td><NumericInput aria-label="Valor da parcela" decimalSeparator="." inputMode="decimal" value={d.valor||""} onChange={e=>alterarParcelas(parcelas.map((x,j)=>j===i?{...x,valor:Number(e.target.value)}:x))}/></td><td><button type="button" onClick={()=>alterarParcelas(parcelas.filter((_,j)=>j!==i))}>Excluir</button></td></tr>)}</tbody></table><div className="ev-fin-acoes"><button type="button" onClick={()=>{let n=1;while(parcelas.some(d=>d.parcela===String(n).padStart(3,"0")))n++;alterarParcelas([...parcelas,{parcela:String(n).padStart(3,"0"),vencimento:"",valor:0}]);}}>+ Adicionar parcela</button>{diferenca!==0&&parcelas.length>0&&<label className="ev-fin-observacao">Observação financeira (opcional)<input style={{width:"100%"}} value={motivoFinanceiro} onChange={e=>{setFinanceiroConfirmado(false);setMotivoFinanceiro(e.target.value);}}/></label>}</div>{!financeiroValido&&<p className="ev-xml-error">Confira as parcelas: números únicos, valores positivos e datas válidas. {parcelas.filter(d=>!dataParcelaValida(d.vencimento)).map(d=>`Vencimento inválido na parcela ${d.parcela}.`).join(" ")}</p>}<label className="ev-fin-confirmar"><input type="checkbox" style={{width:18,height:18}} checked={financeiroConfirmado} onChange={e=>setFinanceiroConfirmado(e.target.checked)}/>{parcelas.length?"Confirmo os valores e vencimentos das parcelas":"Confirmo que não há parcelas a lançar no Contas a Pagar"}</label></section>}
           {etapa!==4&&<p className="ev-xml-key"><strong>Chave de acesso:</strong> {nota.chave||"Não identificada"}</p>}
        </>}
      </div>
      <footer className="ev-xml-footer">
        <div className="ev-xml-footer-info">{etapa===1&&<div style={{display:"flex",gap:14,flexWrap:"wrap",fontSize:12}}><span style={{color:"#15803d"}}>✓ EAN igual</span><span style={{color:"#b91c1c"}}>× EAN divergente</span><span style={{color:"#a16207"}}>⚠ EAN não verificável</span></div>}
          <strong>{finalizado ? "Entrada finalizada" : etapa===4 ? "Etapa 4 — conferência financeira" : etapa===3 ? "Etapa 3 — validade dos produtos" : etapa===2 ? "Etapa 2 — preços de venda" : itensProntos && statusFornecedor === "existente" ? "Todos os itens vinculados" : "Etapa 1 — vincule todos os produtos"}</strong>
          <small>{finalizado ? resultado : etapa===1?"Salve os vínculos e continue para os preços. O estoque ainda não será alterado.":etapa===2?"Confira os preços e escolha como informar lotes e validades.":etapa===3?"Escolha Sim ou Não. O estoque ainda não será alterado.":"Confirme o financeiro para registrar a entrada."}</small>
        </div>
        <div className="ev-xml-footer-buttons">{nota&&!custosValidos&&<small style={{color:"#b91c1c"}}>Confira os custos: ajuste o custo com ST ou desligue o ST.</small>}
          {etapa!==1&&!finalizado&&<button type="button" className="ev-xml-close" onClick={()=>setEtapa(etapa===4?3:etapa===3?2:1)} disabled={finalizando}>Voltar</button>}
          <button type="button" id="ev-xml-finalizar" className="ev-xml-save"
            disabled={!nota || !empresaId || statusFornecedor !== "existente" || !fornecedorId || !ativos.length || !itensProntos || finalizando || finalizado || carregandoPrecos || !custosValidos || !conversoesValidas || (etapa!==1&&!valoresValidos) || (etapa===3&&(!validadesValidas||validadeDecisao===null)) || (etapa===4&&(!financeiroValido||!financeiroConfirmado)) || nota.modelo !== "55" || !/^[0-9]{44}$/.test(nota.chave) || checandoDuplicidade || !duplicidadeVerificada || Boolean(notaDuplicada) || Boolean(erroConsultaNota)}
            onClick={() => etapa===1?void continuarPrecos():etapa===2?iniciarValidades():etapa===3?setEtapa(4):void finalizarEntrada()}>
            {finalizando ? "Finalizando..." : finalizado ? "Entrada registrada" : carregandoPrecos?"Carregando preços...":etapa!==4?"Salvar e continuar (F12)":"Finalizar entrada (F12)"}
          </button>
        </div>
      </footer>
    </section>
    <style jsx global>{`
      .ev-xml-overlay .ev-resume-list{padding:12px 16px!important}.ev-xml-overlay .ev-resume-row{display:flex;align-items:center;justify-content:space-between;gap:16px;width:100%;text-align:left;padding:12px 8px;border:0;border-bottom:1px solid #d4dfed;background:transparent;color:#102653;cursor:pointer;font:inherit}.ev-xml-overlay .ev-resume-row:last-child{border-bottom:0}.ev-xml-overlay .ev-resume-row:hover{background:#e0eafa}.ev-xml-overlay .ev-resume-row:focus-visible{outline:2px solid #2563eb}.ev-resume-row span:last-child{font-size:22px}
      .ev-ignored-panel{border:1px solid #d4dfed;border-radius:9px;margin:12px 0;overflow:hidden;color:#102653}.ev-ignored-toggle{display:flex;align-items:center;justify-content:space-between;width:100%;padding:12px 16px;background:#edf3fb;border:0;color:#102653;cursor:pointer;font:inherit}.ev-ignored-table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:13px}.ev-ignored-table th,.ev-ignored-table td{padding:8px 12px;border-bottom:1px solid #e1e8f0;text-align:left;vertical-align:middle;overflow-wrap:anywhere}.ev-ignored-table th{background:#f5f8fc}.ev-ignored-table th:first-child{width:70px}.ev-ignored-table th:last-child{width:145px}.ev-ignored-table td:last-child,.ev-ignored-table th:last-child{text-align:right}.ev-restore-item{background:#e7f5ed;color:#166534;border:1px solid #b9ddc7;border-radius:7px;padding:7px 10px;cursor:pointer;font-weight:600;white-space:nowrap}.ev-restore-item:hover{background:#d5eddf}.ev-ignored-footer{display:flex;justify-content:flex-end;padding:10px 12px}

      .ev-xml-overlay { box-sizing:border-box!important; overflow:hidden!important; padding:10px!important; }
      .ev-xml-overlay > .ev-xml-modal { box-sizing:border-box!important; height:calc(100dvh - 20px)!important; max-height:calc(100dvh - 20px)!important; min-height:0!important; display:flex!important; flex-direction:column!important; overflow:hidden!important; margin:0!important; }
      .ev-xml-overlay .ev-xml-head, .ev-xml-overlay .ev-xml-footer { flex:0 0 auto!important; }
      .ev-xml-overlay .ev-xml-content { flex:1 1 0!important; min-height:0!important; max-height:none!important; overflow-y:auto!important; overflow-x:hidden!important; overscroll-behavior:contain; }
      .ev-xml-overlay .ev-xml-content :is(.ev-link-section,.ev-price-stage,.ev-price-scroll,.ev-xml-table) { overflow:visible!important; height:auto!important; max-height:none!important; min-height:0!important; }

      .ev-xml-overlay :is(.ev-link-table,.ev-price-scroll table) th { position:sticky!important; top:0!important; z-index:2; }
      .ev-xml-overlay .ev-xml-footer { background:#fff!important; }
      .ev-xml-overlay .ev-xml-content {padding-top:0!important;}
      .ev-xml-overlay .ev-price-scroll {overflow-x:auto!important}
      .ev-xml-overlay .ev-price-scroll table {table-layout:fixed!important;width:100%!important;min-width:820px!important;}
      .ev-xml-overlay .ev-price-scroll[data-pmc=true] table {min-width:1020px!important;}
      .ev-preco-item{width:52px}.ev-preco-coluna{width:8%}.ev-preco-apresentacao{width:9%}.ev-preco-pmc{width:9%}.ev-preco-venda{width:13%}
      .ev-xml-overlay .ev-price-scroll th {width:auto!important;}
      .ev-xml-overlay .ev-price-scroll :is(th,td) {text-align:center!important;vertical-align:middle!important;overflow-wrap:anywhere;padding:8px 6px!important;box-sizing:border-box;}
      .ev-xml-overlay .ev-price-scroll :is(th,td):nth-child(2) {text-align:left!important;}
      .ev-xml-overlay .ev-price-scroll :is(th,td):is(:nth-child(6),:nth-child(7),:nth-child(8),:last-child),.ev-xml-overlay .ev-price-scroll[data-pmc=true] :is(th,td):nth-child(9) {text-align:right!important;font-variant-numeric:tabular-nums;}
      .ev-xml-overlay .ev-price-scroll td:last-child input {display:block!important;width:100%!important;min-width:0!important;height:36px!important;box-sizing:border-box!important;padding:6px 10px!important;border:1px solid #aebed0!important;border-radius:7px!important;background:#fff!important;color:#10234b!important;text-align:right!important;font:inherit!important;font-variant-numeric:tabular-nums;}
      .ev-xml-overlay .ev-price-scroll td:last-child input:focus {outline:2px solid #86b6fa!important;outline-offset:0;}
      .ev-pmc-toggle {display:inline-flex!important;flex:none;align-items:center!important;width:42px!important;height:24px!important;padding:3px!important;border:0!important;border-radius:20px!important;background:#94a3b8!important;cursor:pointer;}
      .ev-pmc-toggle[aria-checked=true] {background:#087b42!important;justify-content:flex-end!important;}
      .ev-pmc-toggle span {flex:none;width:18px;height:18px;background:white;border-radius:50%;}
.ev-pmc-toggle[data-misto=true]{background:#98600e!important;justify-content:center!important}
.ev-pmc-cabecalho{display:flex;align-items:center;justify-content:center;gap:7px;white-space:nowrap}
.ev-pmc-toggle:focus-visible{outline:2px solid #2563eb;outline-offset:2px}
      .ev-finance-stage{max-width:1100px;margin:12px auto!important;padding:14px!important;box-sizing:border-box}
      .ev-fin-identificacao{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 14px}
      .ev-fin-identificacao h3{margin:0!important}
      .ev-fin-identificacao span{font-size:13px;color:#52647e;overflow-wrap:anywhere}
      .ev-fin-acoes{display:flex;flex-wrap:wrap;align-items:end;gap:8px 12px}
      .ev-fin-observacao{display:grid;gap:4px;flex:1 1 230px;min-width:0}
      .ev-fin-confirmar{display:flex;align-items:center;gap:8px;margin-top:12px}
      .ev-fin-totais{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:12px 0;color:#52647e;font-size:13px}
      .ev-fin-totais>div{padding:8px 10px;background:#f1f5fa;border:1px solid #dce5f0;border-radius:8px}
      .ev-fin-totais strong{display:block;font-size:20px;color:#102653;margin-top:4px}
      .ev-finance-stage table{width:100%;table-layout:fixed;border-collapse:collapse;margin:8px 0}
      .ev-finance-stage th{background:#edf3fb;color:#102653;padding:8px;text-align:center}
      .ev-finance-stage td{padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:center}
      .ev-finance-stage th:first-child{width:20%}.ev-finance-stage th:last-child{width:20%}
      .ev-finance-stage input:not([type=checkbox]){width:100%!important;min-width:0;box-sizing:border-box;border:1px solid #b9c9dc!important;border-radius:7px;padding:8px!important;background:white!important;color:#102653;height:36px;font:inherit}
      .ev-finance-stage input[type=number]{text-align:right}.ev-finance-stage input[aria-invalid=true]{border-color:#b91c1c!important}
      .ev-finance-stage button{border:1px solid #cbd8e8;border-radius:7px;padding:8px 12px;background:#edf3fb;color:#102653;cursor:pointer;font:inherit}
      .ev-finance-stage td button{color:#a52323;background:#fff1f1;border-color:#f0caca}
      .ev-pmc-toggle:disabled {opacity:.5;cursor:not-allowed;}

    `}</style>
    <style jsx>{`
             
        .ev-conversion-hint{font-size:12px;color:#50637c;background:#eef4fc;padding:11px;border-radius:8px;margin-top:12px}
        .ev-price-stage{margin:10px 0;padding:10px;border:1px solid #dce5f0;border-radius:12px;background:#fff}
        .ev-price-stage h3{margin:0 0 7px;font-size:18px;font-weight:700;color:#10234b}
        .ev-price-stage>p{margin:0 0 16px;font-size:13px;color:#60728a;line-height:1.5}
        .ev-price-pages{display:flex;justify-content:flex-end;align-items:center;gap:10px;margin-top:10px}.ev-price-pages button{border:1px solid #cbd8e8;border-radius:8px;padding:8px 12px;background:#edf3fb;color:#10234b;cursor:pointer}.ev-price-pages button:disabled{opacity:.45;cursor:not-allowed}.ev-price-scroll{overflow:visible;max-height:none;border:1px solid #dce5f0;border-radius:9px;background:#fff}
        .ev-price-scroll table{width:100%;min-width:0;border-collapse:separate;border-spacing:0;table-layout:fixed;font-size:13px;color:#10234b}
        .ev-price-scroll th{position:sticky;top:0;z-index:1;background:#edf3fb;color:#243c5c;font-size:12px;font-weight:700;text-align:left;padding:9px 5px;border-bottom:1px solid #d8e3f1;white-space:normal}
        .ev-price-scroll td{padding:8px 5px;border-bottom:1px solid #e6edf6;vertical-align:middle;line-height:1.4}
        .ev-price-scroll tbody tr:last-child td{border-bottom:0}
        .ev-price-scroll tbody tr:nth-child(even){background:#f8fafd}
        .ev-price-scroll th:nth-child(2),.ev-price-scroll th:nth-child(4),.ev-price-scroll th:nth-child(5),.ev-price-scroll th:nth-child(6),.ev-price-scroll td:nth-child(2),.ev-price-scroll td:nth-child(4),.ev-price-scroll td:nth-child(5),.ev-price-scroll td:nth-child(6){text-align:right;white-space:normal;font-variant-numeric:tabular-nums}
        .ev-price-scroll td:nth-child(2){font-weight:600;overflow-wrap:anywhere}
        .ev-price-scroll td:last-child,.ev-price-scroll td:nth-child(3){padding:7px 9px}
        .ev-price-scroll input{display:block;width:100%;min-width:0;min-height:36px;box-sizing:border-box;padding:9px 11px;border:1px solid #c4d5ea;border-radius:8px;background:#fff;color:#10234b;font:600 14px Arial,Helvetica,sans-serif;font-variant-numeric:tabular-nums;text-align:right;outline:none}
        .ev-price-scroll input:focus{border-color:#1765d5;box-shadow:0 0 0 3px #1765d522}
        .ev-price-scroll input::-webkit-inner-spin-button,.ev-price-scroll input::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}
        .ev-price-scroll input[type=number]{-moz-appearance:textfield;appearance:textfield}
        @media(max-width:650px){.ev-price-stage{padding:12px}.ev-price-scroll{max-height:50dvh}}
        .ev-xml-footer-info{display:flex;flex-direction:column;gap:5px}.ev-xml-footer-info strong{font-size:14px}.ev-xml-footer-info small{font-size:11px;color:#60728a}.ev-xml-footer-buttons{display:flex;gap:9px;flex-wrap:wrap}.ev-xml-footer .ev-xml-close{background:white;color:#0b2454;border:1px solid #cbd8e8}.ev-xml-footer .ev-xml-save{background:#0b2454;color:white}.ev-xml-footer button:disabled{opacity:.5;cursor:not-allowed}
        .ev-xml-supplier{margin:18px 0;padding:18px;border:1px solid #dce5f0;border-radius:10px;background:#fff}
       .ev-xml-supplier h3{font-size:16px;margin:0 0 10px;color:#10234b}
       .ev-xml-supplier>p{font-size:13px;color:#536783;line-height:1.5;margin:0 0 14px}
       .ev-xml-supplier-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 16px;margin:16px 0 18px}
       .ev-xml-supplier-grid label{min-width:0;display:flex;flex-direction:column;gap:7px;color:#344761;font-size:12px;font-weight:700}
       .ev-xml-supplier-grid input{display:block;width:100%;min-width:0;border:1px solid #cbd8e8;border-radius:8px;background:#fff;color:#10234b;padding:8px 5px;font-size:14px;font-weight:400;line-height:1.4}
       .ev-xml-supplier-grid input:focus{outline:2px solid #a3c9fa;outline-offset:0}
       .ev-xml-supplier-grid input[readonly]{background:#f3f6fb;color:#4d607a;cursor:default}
       .ev-xml-confirm-supplier{background:#0b2454;border:1px solid #0b2454;border-radius:8px;padding:12px 18px;color:#fff;font-size:13px;font-weight:700;cursor:pointer}
       .ev-xml-confirm-supplier:hover:not(:disabled){background:#143773}
       .ev-xml-confirm-supplier:disabled{opacity:.55;cursor:not-allowed}
       .ev-xml-success{background:#eaf8ef;color:#17633b!important;border-radius:8px;padding:12px}
       @media(max-width:650px){.ev-xml-supplier{padding:14px}.ev-xml-supplier-grid{grid-template-columns:1fr}}
.ev-xml-modal{width:min(1760px,100%)!important}.ev-xml-head{padding:12px 20px!important}.ev-xml-head h2{font-weight:750!important;font-size:21px!important}.ev-xml-file input{background:#f8fbff}.ev-xml-details>div{background:#f3f7fd!important;border:1px solid #e0e9f6}.ev-xml-supplier{padding:13px 17px!important}.ev-xml-supplier h3{font-size:14px!important}.ev-xml-footer{background:#fff;box-shadow:0 -5px 18px #0b24540a}.ev-xml-footer .ev-xml-save{padding:13px 18px!important;font-size:14px}.ev-xml-overlay{position:fixed;inset:0;z-index:1200;background:#07162fa8;display:flex;align-items:center;justify-content:center;padding:18px}.ev-xml-modal{background:#fff;border-radius:15px;width:min(1080px,100%);max-height:calc(100dvh - 36px);display:flex;flex-direction:column;overflow:hidden;color:#10234b;box-shadow:0 24px 70px #06152c66}.ev-xml-head{padding:20px 23px;border-bottom:1px solid #dce5f0;display:flex;align-items:flex-start;justify-content:space-between;gap:16px}.ev-xml-head h2{font-size:21px;margin:0}.ev-xml-head p{font-size:13px;color:#60728a;margin:7px 0 0}.ev-xml-head button{border:0;background:#edf3fa;color:#18365f;border-radius:8px;width:34px;height:34px;font-size:24px;cursor:pointer}.ev-xml-content{padding:20px 23px;overflow:auto;min-height:180px}.ev-xml-file{display:flex;flex-direction:column;gap:10px;font-size:13px;font-weight:700}.ev-xml-file input{border:1px dashed #9bb4d8;padding:17px;border-radius:9px;max-width:100%;font-weight:400}.ev-xml-small{font-size:12px;color:#64748b}.ev-xml-error{background:#fff0ee;color:#9c2f21;padding:12px;border-radius:8px}.ev-xml-notice{background:#eff5fd;padding:12px;border-radius:8px;font-size:12px;margin:18px 0}.ev-xml-details{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.ev-xml-details>div{display:flex;flex-direction:column;gap:6px;padding:13px;background:#f3f6fb;border-radius:9px;min-width:0;overflow-wrap:anywhere}.ev-xml-details small,.ev-xml-details span{font-size:12px;color:#60728a}.ev-xml-details strong{font-size:14px}.ev-xml-key{font-size:12px;overflow-wrap:anywhere}.ev-xml-table{overflow:auto;border:1px solid #dce5f0;border-radius:8px}.ev-xml-table table{border-collapse:collapse;width:100%;min-width:790px;font-size:12px}.ev-xml-table th,.ev-xml-table td{padding:10px;border-bottom:1px solid #e5ebf3;text-align:left}.ev-xml-table th{background:#f1f5fb}.ev-xml-footer{padding:15px 23px;border-top:1px solid #dce5f0;display:flex;justify-content:space-between;align-items:center;gap:12px}.ev-xml-footer span{font-size:12px;color:#64748b}.ev-xml-footer button{border:0;border-radius:8px;background:#0b2454;color:#fff;font-weight:700;padding:11px 18px;cursor:pointer}@media(max-width:650px){.ev-xml-overlay{padding:7px}.ev-xml-modal{max-height:calc(100dvh - 14px)}.ev-xml-details{grid-template-columns:1fr}.ev-xml-content{padding:14px}}
 .ev-xml-content{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain}.ev-xml-head,.ev-xml-footer{flex-shrink:0}.ev-price-scroll th{position:sticky;top:0;z-index:1}.ev-draft-overlay{position:fixed;inset:0;z-index:9999;background:#07162fa8;display:grid;place-items:center;padding:16px}.ev-draft-dialog{width:min(480px,100%);background:#fff;color:#10234b;border-radius:14px;overflow:hidden;box-shadow:0 20px 60px #0005}.ev-draft-head{display:flex;align-items:center;justify-content:space-between;background:#102653;color:white;padding:14px 18px;gap:12px}.ev-draft-head h3{margin:0;font-size:16px;font-weight:700}.ev-draft-head button{color:white;background:transparent;border:1px solid #ffffff40;border-radius:7px;width:32px;height:32px;font-size:22px;cursor:pointer}.ev-draft-body{padding:20px}.ev-draft-body p{font-size:13px;color:#64748b;margin:8px 0 18px;line-height:1.5}.ev-draft-actions{display:grid;grid-template-columns:1fr 1fr;gap:10px}.ev-draft-body button{padding:11px 8px;border-radius:8px;font-size:13px;font-weight:700;cursor:pointer;border:1px solid transparent}.ev-draft-body button:disabled{opacity:.5;cursor:not-allowed}.ev-draft-discard{background:#fde8e8;color:#991b1b}.ev-draft-save{background:#087b42;color:white}.ev-draft-continue{width:100%;margin-top:10px;background:white;color:#102653;border-color:#cbd8e8!important}.ev-xml-file,.ev-xml-file input{cursor:pointer}.ev-xml-file:hover input{border-color:#1765d5;background:#eef5ff}.ev-validade-escolha{display:flex;gap:10px;flex-wrap:wrap;margin:18px 0}.ev-validade-escolha button,.ev-validade-adicionar,.ev-validade-remover{border:1px solid #087b42;border-radius:8px;padding:10px 14px;background:#e8f6ed;color:#12643a;font:inherit;font-weight:700;cursor:pointer}.ev-validade-escolha button[data-nao=true],.ev-validade-remover{border-color:#b42318;background:#fff0ee;color:#a12620}.ev-validade-escolha button[data-selecionado=true]{box-shadow:0 0 0 3px #1765d533}.ev-validade-resumo{margin-block:16px}.ev-validade-lista{display:grid;gap:10px}.ev-validade-lista article{border:1px solid #d9e3f0;border-radius:10px;padding:12px;background:#f8fafd}.ev-validade-lista article>header{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px}.ev-validade-lista article>header span,.ev-validade-lista article>small{font-size:12px;color:#526783}.ev-validade-titulos,.ev-validade-linha{display:grid;grid-template-columns:minmax(110px,1.2fr) minmax(140px,1fr) minmax(110px,.8fr) auto;align-items:center;gap:8px}.ev-validade-titulos{font-size:11px;font-weight:700;color:#526783;margin:4px 0}.ev-validade-linha{margin-bottom:7px}.ev-validade-linha input{min-width:0;width:100%;box-sizing:border-box;padding:8px;border:1px solid #cbd8e8;border-radius:7px;background:#fff;color:#10234b;font:inherit}.ev-validade-adicionar{margin:4px 0 8px;padding:7px 11px}.ev-validade-aviso{padding:10px;border-radius:8px;background:#fff6e5;color:#85520a;font-size:12px}.ev-validade-nao{padding:12px;border-radius:8px;background:#fff0ee;color:#a12620}@media(max-width:650px){.ev-validade-titulos{display:none}.ev-validade-linha{grid-template-columns:1fr 1fr}.ev-validade-linha input:first-child{grid-column:1/-1}.ev-validade-remover{justify-self:start}.ev-validade-lista article>header{align-items:flex-start;flex-direction:column}}
    `}</style>
  </div>;
}
