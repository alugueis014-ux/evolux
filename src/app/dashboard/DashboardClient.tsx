"use client";
import {avisoValidadeCertificado} from "@/lib/validade-certificado";
import type {FiltroInicialBoletos} from "./Boletos";
import {pesquisarProdutos} from "@/lib/produtos-client";

// Esta rota depende da sessão individual validada no navegador.
// Desativa somente a validação experimental de navegação instantânea.

import {totalLivroCaixa} from "@/lib/total-livro-caixa";
import {fetchGuia,limparSessaoGuia,validarOuRestaurarFuncionario} from "@/lib/sessao-guia-client";
import dynamic from "next/dynamic";
import NumericInput from "../NumericInput";
import CabecalhoModalCaixa from "../pdv/CabecalhoModalCaixa";

const VendasLancamento = dynamic(() => import("./VendasLancamento"));
import ConversaoEmbalagens from "./ConversaoEmbalagens";
import EstoqueGestao, {type DadosEstoque,diasValidade} from "./EstoqueGestao";
import CadernoEstoque from "./CadernoEstoque";
const VendasDia = dynamic(() => import("./VendasDia"));
const RelatoriosGerenciais = dynamic(() => import("./RelatoriosGerenciais"));
const RelatorioVendas = dynamic(() => import("./RelatorioVendas"));
import RecuperacoesPainel from "./RecuperacoesPainel";
const Bancos = dynamic(() => import("./Bancos"));
const Crediario = dynamic(() => import("./Crediario"));
const Receitas = dynamic(() => import("./Receitas"));
const Boletos = dynamic(() => import("./Boletos"));
const HistoricoAcessos = dynamic(() => import("./HistoricoAcessos"));
const FinanceiroModal = dynamic(() => import("./FinanceiroModal"));
const FormasPagamentoModal = dynamic(() => import("./FormasPagamentoModal"));

import { useEffect, useState, useCallback, useRef, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
const FornecedoresModal = dynamic(() => import("./FornecedoresModal"));
const ConfiguracoesVendas = dynamic(() => import("./ConfiguracoesVendas"));
const CertificadoDigital = dynamic(() => import("./CertificadoDigital"));
const NotasSefaz = dynamic(() => import("./NotasSefaz"));
const ImportarXmlModal = dynamic(() => import("./ImportarXmlModal"));
const NotasEntradaModal = dynamic(() => import("./NotasEntradaModal"));
const ClientesModal = dynamic(() => import("./ClientesModal"));
const DespesasModal = dynamic(() => import("./DespesasModal"));
const UsuariosModal = dynamic(() => import("./UsuariosModal"));
import CaixaGestao from "./caixa/page";
import {caixaIndividual} from "@/lib/caixa-individual-client";
import CompletarCadastro from "../completar-cadastro/page";
import GradeProduto from "./GradeProduto";
import MovimentacoesGerais from "./MovimentacoesGerais";
import UnidadesMedida from "./UnidadesMedida";
import ProdutoFornecedores from "./ProdutoFornecedores";
import {clienteEmpresa as createClient} from "@/lib/supabase-browser";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const supabase = url && key ? createClient(url, key) : null;

type Produto = { id: string; codigo: number; codigo_barras: string | null; descricao: string; preco_custo: number; preco_custo_st?: number | null; fornecedores_busca?:string[]; preco_venda: number; estoque_atual: number; ativo: boolean; arquivado_em?:string|null; tem_grade?:boolean; grade_variacao?:{id:string;descricao:string|null;atributos:Record<string,string>|null;codigo_barras:string|null;estoque_atual:number;ativo:boolean} };
type ProdutoForm = { descricao: string; codigo_barras: string; unidade: string; preco_custo: string; preco_custo_st: string; preco_venda: string; ativo: boolean; estoque_atual: string };
type Movimento = { id: string; tipo: "entrada" | "saida"; quantidade: number; custo_unitario: number | null; custo_unitario_st?: number | null; numero_nota: string | null; motivo: string | null; created_at: string };
// Cada estorno consome somente entradas anteriores da mesma chave fiscal.
function classificarHistorico(movimentos: Movimento[]) {
  const estornadas = new Set<string>();
  const pendentes = new Map<string, Movimento[]>();
  const chave = (m: Movimento, prefixo: string) => m.motivo?.startsWith(prefixo) ? m.motivo.slice(prefixo.length).trim() : undefined;
  const ordenados = [...movimentos].sort((a,b) => Date.parse(a.created_at)-Date.parse(b.created_at) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  for (const m of ordenados) {
    const entrada = chave(m, "Entrada NF-e ");
    const estorno = chave(m, "Estorno NF-e ");
    if (m.tipo === "entrada" && entrada) {
      const lista = pendentes.get(entrada) ?? []; lista.push(m); pendentes.set(entrada, lista);
    } else if (m.tipo === "saida" && estorno) {
      const lista = pendentes.get(estorno) ?? [];
      const total = lista.reduce((n,item)=>n+Number(item.quantidade),0);
      if (lista.length && Math.abs(total-Number(m.quantidade)) < 0.000001) {
        lista.forEach(item=>estornadas.add(item.id)); pendentes.delete(estorno);
      }
    }
  }
  return estornadas;
}
const formInicial: ProdutoForm = { descricao:"", codigo_barras:"", unidade:"UN", preco_custo:"0", preco_custo_st:"", preco_venda:"0", ativo:true, estoque_atual:"0" };
const moeda = (n: number) => Number(n).toLocaleString("pt-BR", { style:"currency", currency:"BRL" });

type IconName = "book" | "box" | "users" | "layers" | "cart" | "cash" | "wallet" | "truck" | "file" | "cloud" | "logout" | "home" | "bell" | "search" | "eye" | "eye-off";
function Icon({ name, size = 26 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, React.ReactNode> = {
    eye: <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></>,
    "eye-off": <><path d="m3 3 18 18M9 5.5c6-2 11 3 13 6.5a18 18 0 0 1-4 4.5M6 6.5A18 18 0 0 0 2 12s4 7 10 7c1 0 2-.2 3-.6"/></>,
    search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></>,
    book: <><path d="M4 3h15v18H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM6 3v18M9 8h7M9 12h7"/></>,
    box: <><path d="m3 7 9-4 9 4-9 4-9-4Z"/><path d="M3 7v10l9 4 9-4V7M12 11v10"/></>,
    users: <><circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2H3ZM17 5a3 3 0 0 1 0 6M17 14a5 5 0 0 1 4 5v1h-3"/></>,
    layers: <><path d="m3 9 9-5 9 5-9 5-9-5ZM3 14l9 5 9-5M3 19l9 4 9-4"/></>,
    cart: <><circle cx="9" cy="20" r="1"/><circle cx="19" cy="20" r="1"/><path d="M2 3h3l3 13h12l2-9H6"/></>,
    cash: <><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M7 7V4h10v3M3 11h18"/><circle cx="12" cy="15" r="2"/></>,
    wallet: <><rect x="3" y="6" width="18" height="15" rx="2"/><path d="M3 10h18M6 6V4h12"/><circle cx="16" cy="15" r="1"/></>,
    truck: <><path d="M2 6h12v11H2zM14 10h4l4 4v3h-8"/><circle cx="7" cy="18" r="2"/><circle cx="18" cy="18" r="2"/></>,
    file: <><path d="M6 2h8l5 5v15H6zM14 2v6h5M9 12h7M9 16h7"/></>,
    cloud: <><path d="M7 18H6a4 4 0 0 1 0-8 6 6 0 0 1 12-1 4.5 4.5 0 0 1 0 9h-1M12 11v10m-4-4 4 4 4-4"/></>,
    logout: <><path d="M11 4H4v16h7m3-13 5 5-5 5m-5-5h10"/></>,
    home: <><path d="m3 11 9-8 9 8M5 10v11h14V10M9 21v-7h6v7"/></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 8-3 8-3 10h18c0-2-3-2-3-10M10 21h4"/></>,
  };
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

const menu: { label: string; icon: IconName; detail: string }[] = [
  { label: "Produtos", icon: "box", detail: "Cadastro de produtos" },
  { label: "Vender (PDV)", icon: "cart", detail: "Frente de caixa" },
  { label: "Caixa", icon: "cash", detail: "Abertura e fechamento" },
  { label: "Financeiro", icon: "wallet", detail: "Gestão financeira" },
  { label: "Livro de Caixa", icon: "book", detail: "Fechamentos e movimentações de caixa" },
  { label: "Notas Fiscais", icon: "file", detail: "Documentos fiscais" },
  { label: "Clientes", icon: "users", detail: "Cadastro de clientes" },
];

type SolicitacaoRemota = {id:string;operador_id:string;operacao:string;referencia:string;expira_em:string;dados:{motivo?:string;pagamentos?:{forma:string;valor:number;modalidade?:string;bandeira?:string;parcelas?:number}[];itens?:{id:string;descricao:string;quantidade:number;preco:number;estoque?:number}[]}};
async function apiPush(body: object) {
 const token=(await supabase?.auth.getSession())?.data.session?.access_token;
 if(!token)throw Error('Sessão expirada.');
 if(!await validarOuRestaurarFuncionario(token))throw Error('Sessão individual expirada. Entre novamente como administrador.');
 const r=await fetchGuia('/api/push',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});
 const dados=await r.json();
 if(!r.ok)throw Error(dados.error || 'Falha ao configurar notificações.');
 return dados;
}

async function registrarPushDispositivo(){
 const registro=await navigator.serviceWorker.register('/sw.js',{scope:'/'});
 const pronto=registro.active ? registro : await Promise.race([
  navigator.serviceWorker.ready,
  new Promise<never>((_,rejeitar)=>setTimeout(()=>rejeitar(Error('O serviço demorou a iniciar. Tente novamente.')),8000)),
 ]);
 const {chave}=await apiPush({acao:'chave'});
 if(!chave)throw Error('Web Push ainda não está configurado.');
 const bytes=Uint8Array.from(atob(chave.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(chave.length/4)*4,'=')),c=>c.charCodeAt(0));
 const atual=await pronto.pushManager.getSubscription();
 if(atual){
  const antiga=atual.options.applicationServerKey ? new Uint8Array(atual.options.applicationServerKey) : null;
  if(antiga&&(antiga.length!==bytes.length||bytes.some((valor,i)=>valor!==antiga[i])))await atual.unsubscribe();
 }
 const inscricao=await pronto.pushManager.getSubscription()??await pronto.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});
 await apiPush({acao:'ativar',inscricao:inscricao.toJSON()});
}

function ControlePushDispositivo({onAviso,pronto}:{onAviso:(mensagem:string)=>void;pronto:boolean}){
 const [ativo,setAtivo]=useState<boolean|null>(null);
 const [ocupado,setOcupado]=useState(false);
 const [erroPush,setErroPush]=useState('');
 async function testar(){
  setOcupado(true);
  setErroPush('');
  try{
   await apiPush({acao:'teste'});
   onAviso('Notificação de teste enviada ao navegador.');
  }catch(e){
   setErroPush(e instanceof Error ? e.message : 'Falha no envio do teste.');
  }finally{setOcupado(false);}
 }
 useEffect(()=>{
  if(!pronto||ocupado)return;
  let vigente=true,consultando=false;
  async function consultar(){
   if(consultando||document.visibilityState==='hidden')return;
   consultando=true;
   try{
    if(!window.isSecureContext||!('serviceWorker' in navigator)||!('PushManager' in window)||
       !('Notification' in window)||Notification.permission!=='granted'){
     if(vigente)setAtivo(false);
     return;
    }
    const registro=await navigator.serviceWorker.getRegistration('/');
    const inscricao=await registro?.pushManager.getSubscription();
    const ligado=inscricao && (await apiPush({acao:'estado',endpoint:inscricao.endpoint})).ativo;
    if(!vigente)return;
    if(!ligado)await registrarPushDispositivo();
    if(vigente){setAtivo(true);setErroPush('');}
   }catch(e){if(vigente){setAtivo(false);setErroPush(e instanceof Error ? e.message : 'Falha ao verificar notificações.');}}
   finally{consultando=false;}
  }
  void consultar();
  const timer=window.setInterval(()=>void consultar(),60000);
  window.addEventListener('focus',consultar);
  window.addEventListener('online',consultar);
  document.addEventListener('visibilitychange',consultar);
  return()=>{vigente=false;window.clearInterval(timer);window.removeEventListener('focus',consultar);window.removeEventListener('online',consultar);document.removeEventListener('visibilitychange',consultar);};
 },[pronto,ocupado]);
 async function permitir(){
  if(ocupado||ativo)return;
  setOcupado(true);
  setErroPush('');
  try{
   if(!window.isSecureContext)throw Error('Abra o EVOLUX por HTTPS ou pelo localhost para permitir notificações.');
   if(!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window))throw Error('Este navegador não oferece notificações neste dispositivo.');
   if(!ativo){
    if(Notification.permission==='denied')throw Error('Notificações bloqueadas. No ícone ao lado do endereço do site, altere Notificações para Permitir.');
    if(await Notification.requestPermission()!=='granted')throw Error('Selecione Permitir no aviso do navegador e tente novamente.');
   }
   await registrarPushDispositivo();
   setAtivo(true);
   onAviso('Notificações ativadas neste dispositivo.');
  }catch(e){setErroPush(e instanceof Error?e.message:'Falha ao configurar notificações.');}
  finally{setOcupado(false);}
 }
 return <div className="ev-push-controle"><button type="button" className="ev-top-exit ev-push-status" data-ativo={ativo===null ? "indefinido" : String(ativo)}
  aria-label={ativo ? "Testar notificações neste dispositivo" : "Permitir notificações neste dispositivo"}
  title={ativo ? "Notificações ativadas · clique para testar" : "Permitir notificações neste dispositivo"} disabled={!pronto||ocupado} onClick={()=>void (ativo ? testar() : permitir())}>
  <Icon name="bell" size={20}/><span>{ocupado || ativo===null ? "…" : ativo ? "ON" : "Permitir"}</span>
 </button>{erroPush&&<p className="ev-push-erro" role="alert">{erroPush}</p>}</div>;
}
function CentralAutorizacoes({alertas,onBoletos,baixo,validade,onEstoque,onAviso,pronto}:{pronto:boolean;onAviso:(mensagem:string)=>void;alertas:number|null;onBoletos:()=>void;baixo:number|null;validade:number|null;onEstoque:(m:string)=>void}){
 const [lista,setLista]=useState<SolicitacaoRemota[]>([]);
 const [aberta,setAberta]=useState(false);
 const [erro,setErro]=useState("");
 const [ocupado,setOcupado]=useState(false);
 async function api(body?:object){
  const sessao=await supabase?.auth.getSession();const token=sessao?.data.session?.access_token;
  if(!token)throw new Error("Sessão expirada.");
  const r=await fetchGuia("/api/autorizacoes-remotas",{method:body?"POST":"GET",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},cache:"no-store",...(body?{body:JSON.stringify(body)}:{})});
  const d=await r.json();if(!r.ok)throw new Error(d.error||"Falha na consulta.");return d;
 }
 useEffect(()=>{let ativo=true;let consultando=false;async function consultar(){if(consultando||document.visibilityState!=="visible")return;consultando=true;try{const d=await api();if(ativo){setLista(d.solicitacoes||[]);setErro("");}}catch(e){if(ativo){setLista([]);setErro(e instanceof Error?e.message:"Falha na consulta.");}}finally{consultando=false;}}void consultar();const t=window.setInterval(()=>void consultar(),10000);document.addEventListener("visibilitychange",consultar);window.addEventListener("focus",consultar);return()=>{ativo=false;window.clearInterval(t);document.removeEventListener("visibilitychange",consultar);window.removeEventListener("focus",consultar);};},[]);
 async function decidir(id:string,decisao:"aprovar"|"recusar"){
  if(ocupado)return;if(!window.confirm(decisao==="aprovar"?"Autorizar esta operação?":"Recusar esta solicitação?"))return;
  setOcupado(true);setErro("");try{await api({acao:"decidir",id,decisao});setLista(a=>a.filter(x=>x.id!==id));}catch(e){setErro(e instanceof Error?e.message:"Falha na decisão.");}finally{setOcupado(false);}
 }
 return <><div className="ev-top-notificacoes"><ControlePushDispositivo pronto={pronto} onAviso={onAviso}/><button type="button" className="ev-top-exit ev-top-alertas" title="Central de notificações" aria-label={`Central de notificações: ${lista.length+(alertas??0)+(baixo??0)+(validade??0)} pendentes`} onClick={()=>setAberta(true)}><span>Alertas</span>{lista.length+(alertas??0)+(baixo??0)+(validade??0)>0&&<span style={{background:"#b91c1c",borderRadius:12,padding:"2px 7px"}}>{lista.length+(alertas??0)+(baixo??0)+(validade??0)}</span>}</button></div>
 {aberta&&<div role="presentation" style={{position:"fixed",inset:0,zIndex:3000,background:"#07162f99",display:"grid",placeItems:"center",padding:12}}><section role="dialog" aria-modal="true" aria-label="Central de notificações" style={{background:"white",color:"#10234b",width:"min(680px,100%)",maxHeight:"90dvh",borderRadius:16,overflow:"auto"}}>
 <div style={{background:"#10264C",color:"white",padding:"16px 20px",display:"flex",justifyContent:"space-between",alignItems:"center"}}><strong style={{display:"flex",alignItems:"center",gap:10}}><Icon name="bell" size={22}/>Central de Notificações</strong><button type="button" aria-label="Fechar" onClick={()=>setAberta(false)} style={{background:"transparent",border:0,color:"white",fontSize:24,cursor:"pointer"}}>×</button></div>
 <div className="ev-central-notificacoes-corpo">
 {([
 {icon:"cart",cor:"#A66300",bg:"#FFF4DF",titulo:"Reposição de mercadorias",desc:"Produtos com estoque de 2 unidades ou menos",n:baixo,acao:()=>{setAberta(false);onEstoque("reposicao")}},
 {icon:"bell",cor:"#D32232",bg:"#FEE9E9",titulo:"Controle de validade",desc:"Lotes vencidos ou vencendo em até 30 dias",n:validade,acao:()=>{setAberta(false);onEstoque("validade")}},
 {icon:"file",cor:"#0866D9",bg:"#E8F1FF",titulo:"Contas a pagar",desc:"Próximos do vencimento ou vencidos",n:alertas,acao:()=>{setAberta(false);onBoletos()}}
 ] as const).map(p=><button key={p.titulo} type="button" onClick={p.acao} style={{display:"flex",alignItems:"center",gap:12,textAlign:"left",width:"100%",background:"white",color:"#10264C",border:"1px solid #dbe4f1",borderRadius:12,padding:12,cursor:"pointer"}}><span style={{display:"grid",placeItems:"center",width:44,height:44,flexShrink:0,background:p.bg,color:p.cor,borderRadius:10}}><Icon name={p.icon} size={24}/></span><span style={{flex:1,minWidth:0}}><strong>{p.titulo}</strong><span style={{display:"block",fontSize:13,color:"#64748b",marginTop:4}}>{p.desc}</span></span><strong style={{color:p.n?p.cor:"#64748b",fontSize:20}}>{p.n===null?"—":p.n.toLocaleString("pt-BR")}</strong><span aria-hidden="true" style={{color:"#64748b",fontSize:22}}>›</span></button>)}
 <div style={{display:"flex",alignItems:"center",gap:12,border:"1px solid #dbe4f1",borderRadius:12,padding:12}}><span style={{display:"grid",placeItems:"center",width:44,height:44,background:"#F0EBFF",color:"#7654C4",borderRadius:10}}><Icon name="users" size={24}/></span><div style={{flex:1}}><strong>Autorizações remotas</strong><div style={{fontSize:13,color:"#64748b",marginTop:4}}>Solicitações aguardando aprovação</div></div><strong style={{fontSize:20,color:lista.length?"#7654C4":"#64748b"}}>{erro?"—":lista.length}</strong></div>{erro&&<p role="alert" style={{color:"#b91c1c"}}>{erro}</p>}{!lista.length&&!erro&&<p>Nenhuma solicitação pendente.</p>}{lista.map(a=><article key={a.id} style={{border:"1px solid #dbe4f1",borderRadius:9,padding:12,marginBottom:12}}><strong>{a.operacao==="vender_sem_estoque"?"Venda com estoque insuficiente":a.operacao==="apagar_item"?"Excluir produto lançado":a.operacao==="cancelar_venda"?"Cancelar venda":a.operacao==="corrigir_pagamento"?"Alterar pagamento":"Cancelar lançamento"}</strong><p>Operador: {a.operador_id}</p>{a.dados?.motivo&&<><p>Venda: {a.referencia}</p><p>Motivo: {a.dados.motivo}</p></>}{a.dados?.pagamentos?.map((p,i)=><p key={i}>{p.forma} {p.modalidade} {p.bandeira} {p.parcelas?`${p.parcelas}x`:""} — {moeda(p.valor)}</p>)}<p>Validade: {new Date(a.expira_em).toLocaleTimeString("pt-BR")}</p>{(Array.isArray(a.dados?.itens)?a.dados.itens:[]).filter(i=>a.operacao!=="apagar_item"||i.id===a.referencia).map((i,n)=><p key={n}>{i.descricao} — {i.quantidade} × {moeda(i.preco)}{a.operacao==="vender_sem_estoque"?` · Estoque: ${i.estoque}`:""}</p>)}<div style={{display:"flex",gap:8,justifyContent:"flex-end"}}>{(["recusar","aprovar"] as const).map(d=><button key={d} disabled={ocupado} onClick={()=>void decidir(a.id,d)} style={{background:d==="aprovar"?"#15803d":"#b91c1c",color:"white",border:0,borderRadius:7,padding:"10px 16px",cursor:ocupado?"not-allowed":"pointer"}}>{d==="aprovar"?"Autorizar":"Recusar"}</button>)}</div></article>)}<div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,borderTop:"1px solid #e2e8f0",paddingTop:12}}><span style={{fontSize:13,color:"#64748b"}}>Atualização automática</span><button type="button" onClick={()=>setAberta(false)} style={{background:"#10264C",color:"white",border:0,borderRadius:8,padding:"10px 18px",cursor:"pointer"}}>Fechar</button></div></div></section></div>}</>;
}

type MenuPrincipal="Cadastros"|"Estoque"|"Financeiro"|"Gestão"|"Vendas";
type OpcaoMenu=readonly [titulo:string,icone:IconName,abrir:()=>void];

const termosBuscaMenu:Record<string,string>={
  "Contas a pagar e a receber":"boleto boletos dar baixa pagamento pendente vencimento crediario",
  "Despesas":"gastos pagamentos compra mercadoria",
  "Despesas e Receitas":"cadastro categorias gastos água luz contador funcionário",
  "Formas e taxas de pagamento":"cadastro cartão crédito débito bandeira parcelas",
  "Receitas":"cadastro lançar nova receita entradas",
  "Produtos":"consulta de estoque cadastro produtos",
  "Caderno":"estoque conferência corrigir saldo produtos vendidos lista compras reposição",
  "Bancos e contas bancárias":"bradesco banco do brasil consulta de saldos saldo dinheiro bancos",
  "Importar XML de entrada":"nfe nota fiscal entrada compras",
  "Consultar notas de entrada":"nfe nota fiscal consulta compras",
  "Conversão de embalagens":"caixa cartela fracionamento",
  "Relatórios de estoque":"produtos mais vendidos menos vendidos sem movimentação reposição validade estoque negativo",
  "Relatórios de vendas":"relatorio geral de vendas vendas do dia por periodo dias com mais vendas vendedores ranking descontos lucratividade",
  "Vender no PDV":"frente de caixa",
  "Vender (PDV)":"frente de caixa",
};

const normalizarBuscaMenu=(texto:string)=>texto.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();

function BuscaSistema({menus,ativo,onAtivar}:{
  menus:ReadonlyArray<readonly [MenuPrincipal,readonly OpcaoMenu[]]>;
  ativo:boolean;
  onAtivar:()=>void;
}){
  const [busca,setBusca]=useState("");
  const [foco,setFoco]=useState(false);
  const termo=normalizarBuscaMenu(busca.trim());
  const palavras=termo.split(/\s+/);
  const resultados=termo?menus.flatMap(([grupo,opcoes])=>opcoes.map(([titulo,icone,abrir])=>({grupo,titulo,icone,abrir})))
    .filter(({grupo,titulo})=>{
      const texto=normalizarBuscaMenu(`${titulo} ${grupo} ${termosBuscaMenu[titulo]??""}`);
      return palavras.every(palavra=>texto.includes(palavra));
    })
    .sort((a,b)=>Number(normalizarBuscaMenu(b.titulo).startsWith(termo))-Number(normalizarBuscaMenu(a.titulo).startsWith(termo))||a.titulo.localeCompare(b.titulo,"pt-BR")):[];

  function abrirResultado(abrir:()=>void){
    setBusca("");
    setFoco(false);
    abrir();
  }

  return <div className="ev-busca-sistema" role="search" aria-label="Buscar telas e funções"
    onFocus={()=>{setFoco(true);onAtivar();}}
    onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setFoco(false);}}
    onKeyDown={e=>{if(e.key==="Escape"&&foco){e.stopPropagation();setFoco(false);}}}>
    <label><Icon name="search" size={19}/><input type="search" placeholder="Pesquisar no sistema"
      aria-label="Pesquisar no sistema" autoComplete="off" value={busca} disabled={!ativo}
      onChange={e=>{setBusca(e.target.value);setFoco(true);}}
      onKeyDown={e=>{if(e.key==="Enter"&&foco&&resultados[0]){e.preventDefault();abrirResultado(resultados[0].abrir);}}}/></label>
    {foco&&termo&&<div className="ev-busca-sistema-resultados">
      <span className="ev-busca-sistema-status" role="status">{resultados.length?`${resultados.length} opção(ões) encontrada(s)`:"Nenhuma opção encontrada."}</span>
      {resultados.map(r=><button key={`${r.grupo}:${r.titulo}`} type="button" onClick={()=>abrirResultado(r.abrir)}>
        <Icon name={r.icone} size={18}/><span>{r.titulo}<small>{r.grupo}</small></span>
      </button>)}
    </div>}
  </div>;
}

export default function Dashboard() {
  const [vendasLancamento,setVendasLancamento]=useState("");
  const router = useRouter();
  const [nome, setNome] = useState("");
  const [usuario, setUsuario] = useState("");
  const [pendente, setPendente] = useState(false);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [menuSuperior,setMenuSuperior]=useState<MenuPrincipal|null>(null);
  const [relatorioAberto,setRelatorioAberto]=useState("");
  const [contasAba,setContasAba]=useState<"pagar"|"receber"|null>(null);
  const [relatorioDados,setRelatorioDados]=useState<Record<string,unknown>[]>([]);
  const [relatorioErro,setRelatorioErro]=useState("");
  const [relatorioCarregando,setRelatorioCarregando]=useState(false);
  const [receitasLancamentoDireto,setReceitasLancamentoDireto]=useState(false);
  const [lancamentosAberto,setLancamentosAberto]=useState(false);
  const [ocultarPainel,setOcultarPainel]=useState(false);
  const [kpis,setKpis]=useState<{vendas:number;recebimentos:number|null;pendentes:number|null;vencidos:number|null;venceHoje:number|null;alertas:number|null;recentes:{id:string;numero:number;total:number;criada_em:string}[]}|null>(null);
  const [erroKpis,setErroKpis]=useState("");
  const [clienteCrediario,setClienteCrediario]=useState<{id:string;nome:string}|null>(null);
  const [resumoCrediario,setResumoCrediario]=useState<{aberto:number;vencido:number}|null>(null);
  const [receitasAberto,setReceitasAberto]=useState(false);
  const [filtroBoletos,setFiltroBoletos]=useState<FiltroInicialBoletos>("todos");
  const [unidadesAbertas,setUnidadesAbertas]=useState(false);
  const [bancosAberto,setBancosAberto]=useState(false);
  const [backupAberto,setBackupAberto]=useState(false);
  const [backupUltimo,setBackupUltimo]=useState("");
  const tokenGestao=useCallback(async()=>{const s=await supabase?.auth.getSession();if(!s?.data.session)throw Error("Sessão expirada");return s.data.session.access_token;},[]);
  const [estoqueDados,setEstoqueDados]=useState<DadosEstoque|null>(null),[estoqueErro,setEstoqueErro]=useState("");
  const estoqueOcupado=useRef(false), estoqueFalhou=useRef(false);
  const atualizarEstoque=useCallback(async()=>{if(estoqueOcupado.current)return;estoqueOcupado.current=true;try{const t=await tokenGestao();const r=await fetchGuia('/api/estoque',{headers:{Authorization:`Bearer ${t}`},cache:'no-store'});const d=await r.json();if(!r.ok)throw Error(d.error);setEstoqueDados(d);setEstoqueErro('');estoqueFalhou.current=false;}catch(e){estoqueFalhou.current=true;setEstoqueErro(e instanceof Error?e.message:'Falha no estoque');}finally{estoqueOcupado.current=false;}},[tokenGestao]);
  const baixo=useMemo(()=>estoqueDados?.produtos.filter(p=>Number(p.estoque_atual)<=2).length??null,[estoqueDados]);
  const validadeAlertas=useMemo(()=>{if(!estoqueDados||estoqueDados.erroLotes)return null;const positivos=new Set(estoqueDados.produtos.filter(p=>Number(p.estoque_atual)>0).map(p=>p.id));return estoqueDados.lotes.filter(l=>diasValidade(l.validade)<=30&&Number(l.quantidade)>0&&positivos.has(l.produto_id)).length;},[estoqueDados]);

  const [backupOcupado,setBackupOcupado]=useState(false);
  const [backupMensagem,setBackupMensagem]=useState("");
  const [backupErro,setBackupErro]=useState(false);
  useEffect(()=>{if(!backupAberto)return;const fechar=(e:KeyboardEvent)=>{if(e.key==="Escape"&&!backupOcupado){e.preventDefault();setBackupAberto(false);}};window.addEventListener("keydown",fechar);return()=>window.removeEventListener("keydown",fechar);},[backupAberto,backupOcupado]);

  const [saindo, setSaindo] = useState(false);
  const [trocandoUsuario, setTrocandoUsuario] = useState(false);
  const [produtosAberto, setProdutosAberto] = useState(false);
  const [livroAberto, setLivroAberto] = useState(false);
  const [livroGeralAberto, setLivroGeralAberto] = useState(false);
  const [menuLivroAberto, setMenuLivroAberto] = useState(false);
  const [pagamentosAberto, setPagamentosAberto] = useState(false);
  const [clientesAberto,setClientesAberto] = useState(false);
  const [caixaAberto,setCaixaAberto] = useState(false);
  const [caixaNaSupervisao,setCaixaNaSupervisao]=useState(false);
  const [fechamentosPendentes,setFechamentosPendentes]=useState<number|null>(null);
  const [crediarioSoVencidos,setCrediarioSoVencidos]=useState(false);
  const [empresaAberta,setEmpresaAberta] = useState(false);
  const [fornecedoresAberto, setFornecedoresAberto] = useState(false);
  const [despesasAberto, setDespesasAberto] = useState(false);
  const [usuariosAberto, setUsuariosAberto] = useState(false);
  const [importacaoXmlAberta, setImportacaoXmlAberta] = useState(false);
  const [notasEntradaAbertas, setNotasEntradaAbertas] = useState(false);
  const [configuracoesAbertas,setConfiguracoesAbertas]=useState(false);
  const [certificadoAberto,setCertificadoAberto]=useState(false);
  const [notasSefazAberto,setNotasSefazAberto]=useState(false);
  const [xmlSefaz,setXmlSefaz]=useState<File>();
  const [menuNotasAberto,setMenuNotasAberto]=useState(false);
  const [pesquisaProduto, setPesquisaProduto] = useState("");
   const [ordenacaoProdutos, setOrdenacaoProdutos] = useState<{campo: "codigo" | "codigo_barras" | "descricao" | "preco_custo" | "preco_venda" | "estoque_atual"; direcao: "asc" | "desc"} | null>(null);
   const alternarOrdenacao = (campo: "codigo" | "codigo_barras" | "descricao" | "preco_custo" | "preco_venda" | "estoque_atual") => setOrdenacaoProdutos(atual => atual?.campo === campo ? {campo, direcao: atual.direcao === "asc" ? "desc" : "asc"} : {campo, direcao: "asc"});
   const tituloOrdenavel = (campo: "codigo" | "codigo_barras" | "descricao" | "preco_custo" | "preco_venda" | "estoque_atual", titulo: string) => <button type="button" className="ev-ean-sort" onClick={() => alternarOrdenacao(campo)} title={`Ordenar por ${titulo}`} aria-label={`Ordenar por ${titulo}${ordenacaoProdutos?.campo === campo ? `, ordem ${ordenacaoProdutos.direcao === "asc" ? "crescente" : "decrescente"}` : ""}`}>{titulo} <span aria-hidden="true">{ordenacaoProdutos?.campo === campo ? (ordenacaoProdutos.direcao === "asc" ? "↑" : "↓") : "↕"}</span></button>;
  const [empresaId, setEmpresaId] = useState("");
  const [validadeA1,setValidadeA1]=useState<string|null>(null);
  useEffect(()=>{
    if(!empresaId||certificadoAberto)return;
    const controller=new AbortController();
    async function consultar(){
      try{
        const acesso=await tokenGestao();
        const r=await fetchGuia("/api/sefaz?certificado=1",{headers:{Authorization:"Bearer "+acesso},signal:controller.signal,cache:"no-store"});
        const d=r.ok?await r.json():null;
        if(!controller.signal.aborted)setValidadeA1(d?.cadastro?.validade??null);
      }catch{}
    }
    void consultar();
    window.addEventListener("focus",consultar);
    return ()=>{controller.abort();window.removeEventListener("focus",consultar);};
  },[empresaId,certificadoAberto,tokenGestao]);
  const avisoA1=avisoValidadeCertificado(validadeA1);
  useEffect(()=>{
    if(!empresaId)return;
    let ativo=true,consultando=false;
    async function atualizarPendencias(){
      if(consultando||document.visibilityState!=="visible")return;
      consultando=true;
      try {
        const r=await caixaIndividual("pendentes");
        if(ativo)setFechamentosPendentes(Array.isArray(r.pendentes)?r.pendentes.length:null);
      }catch{if(ativo)setFechamentosPendentes(null);}
      finally{consultando=false;}
    }
    void atualizarPendencias();
    const timer=window.setInterval(atualizarPendencias,30000);
    window.addEventListener("focus",atualizarPendencias);
    return()=>{ativo=false;window.clearInterval(timer);window.removeEventListener("focus",atualizarPendencias);};
  },[empresaId,caixaAberto]);
  useEffect(()=>{
    if(!empresaId)return;
    let ativo=true;
    async function carregar(){try{const token=await tokenGestao();const r=await fetchGuia('/api/crediario?resumo=1',{headers:{Authorization:`Bearer ${token}`}});if(r.ok){const d=await r.json();if(ativo)setResumoCrediario(d.resumo);}}catch{}}
    void carregar();window.addEventListener('focus',carregar);return()=>{ativo=false;window.removeEventListener('focus',carregar);};
  },[empresaId,tokenGestao]);
  useEffect(()=>{if(!empresaId)return;estoqueFalhou.current=false;void atualizarEstoque();const t=window.setInterval(()=>{if(document.visibilityState==='visible')void atualizarEstoque();},30000);return()=>window.clearInterval(t);},[empresaId,atualizarEstoque]);
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [filtroProdutos,setFiltroProdutos]=useState<"todos"|"ativos"|"inativos"|"arquivados"|null>(null);
  const [contagemProdutos,setContagemProdutos]=useState<{todos:number|null;ativos:number|null;inativos:number|null;arquivados:number|null}>({todos:null,ativos:null,inativos:null,arquivados:null});
  const produtosOrdenados = useMemo(()=>produtosAberto ? [...produtos].sort((a,b) => {
    if (!ordenacaoProdutos) return 0;
    const campo=ordenacaoProdutos.campo, multiplicador=ordenacaoProdutos.direcao === "asc" ? 1 : -1;
    const valor=(p:Produto)=>campo==="descricao"?`${p.descricao} ${p.grade_variacao?.descricao||Object.entries(p.grade_variacao?.atributos||{}).map(([k,v])=>`${k} ${v}`).join(" ")}`:campo==="codigo_barras"?(p.grade_variacao?.codigo_barras??p.codigo_barras):campo==="estoque_atual"?(p.grade_variacao?.estoque_atual??p.estoque_atual):p[campo];
    if (campo === "descricao" || campo === "codigo_barras") return multiplicador * String(valor(a) ?? "").localeCompare(String(valor(b) ?? ""), "pt-BR", {numeric:campo === "codigo_barras", sensitivity:"base"});
    return multiplicador * (Number(valor(a)) - Number(valor(b)));
  }) : [],[produtos, pesquisaProduto, ordenacaoProdutos, produtosAberto]);
  const produtosEncontrados = produtosOrdenados.length;
  const descricaoVariacao=(p:Produto)=>p.grade_variacao?.descricao||Object.entries(p.grade_variacao?.atributos||{}).map(([chave,valor])=>`${chave}: ${valor}`).join(" · ");
  const eanProdutoBusca=(p:Produto)=>p.grade_variacao?p.grade_variacao.codigo_barras:p.codigo_barras;
  const estoqueProdutoBusca=(p:Produto)=>p.grade_variacao?.estoque_atual??p.estoque_atual;
  const [carregandoProdutos, setCarregandoProdutos] = useState(false);
  const [erroProdutos, setErroProdutos] = useState("");
  const [cadastroAberto, setCadastroAberto] = useState(false);
  const [salvandoProduto, setSalvandoProduto] = useState(false);
  const [formErro, setFormErro] = useState("");
  const [vencimento,setVencimento]=useState("");
  const [origemXml,setOrigemXml]=useState<{fornecedorId:string;codigo:string;onSaved:(custo:number,st:number|null)=>void;onCancel:()=>void}|null>(null);
  const [formProduto, setFormProduto] = useState<ProdutoForm>({ ...formInicial });
  const [selecionado, setSelecionado] = useState<Produto | null>(null);
  const [movimentos, setMovimentos] = useState<Movimento[]>([]);
  const [historicoAberto, setHistoricoAberto] = useState(false);
  const [abaHistorico, setAbaHistorico] = useState<"entrada" | "saida" | "estorno">("entrada");
  const [movErro, setMovErro] = useState("");
  const [exibirEstornadas,setExibirEstornadas] = useState(false);
  const [carregandoHistorico,setCarregandoHistorico] = useState(false);
  const historicoSeq = useRef(0);
  const estornadas = useMemo(()=>classificarHistorico(movimentos),[movimentos]);
  const ultimaCompra = movimentos.find(m=>m.tipo==="entrada" && !estornadas.has(m.id));
  const linhasHistorico = movimentos.filter(m=>abaHistorico==="entrada" ? m.tipo==="entrada" && (exibirEstornadas || !estornadas.has(m.id)) : m.tipo==="saida" && (abaHistorico==="estorno" ? m.motivo?.startsWith("Estorno NF-e ") : !m.motivo?.startsWith("Estorno NF-e ")));

  const [abaProduto, setAbaProduto] = useState<"dados" | "grade" | "fornecedores">("dados");
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const atualizarCodigoDaGrade=useCallback((codigo:string)=>{
    setFormProduto(atual=>atual.codigo_barras ? atual : {...atual,codigo_barras:codigo});
    setProdutos(atuais=>atuais.map(p=>p.id===editandoId&&p.codigo_barras!==codigo?{...p,codigo_barras:codigo}:p));
  },[editandoId]);
  useEffect(()=>{
    if(!cadastroAberto||abaProduto!=="dados"||!editandoId||!empresaId||!supabase)return;
    let ativo=true;
    void supabase.from('produtos').select('codigo_barras').eq('empresa_id',empresaId).eq('id',editandoId).maybeSingle().then(({data})=>{
      if(ativo&&data?.codigo_barras)atualizarCodigoDaGrade(data.codigo_barras);
    });
    return()=>{ativo=false;};
  },[cadastroAberto,abaProduto,editandoId,empresaId,atualizarCodigoDaGrade]);
  const [apagando, setApagando] = useState(false);

  // Apenas um cadastro principal por vez; preserva sub-janelas do cadastro ativo.
  const [novaDespesaDireta,setNovaDespesaDireta]=useState(false);
  function abrirContasPagar(filtro:FiltroInicialBoletos="todos",nova=false){
    setNovaDespesaDireta(nova);
    setFiltroBoletos(filtro);
    setContasAba("pagar");
  }
  function fecharContas(){
    setContasAba(null);
    setClienteCrediario(null);
    setCrediarioSoVencidos(false);
  }
  function abrirJanela(tipo: "produtos"|"clientes"|"fornecedores"|"empresa"|"caixa"|"notas"|"xml"|"entradas"|"despesas"|"usuarios"|"pagamentos"|"livro"|"menu-livro"|"financeiro") {
    if (cadastroAberto || historicoAberto) {
      if (!window.confirm("Existe uma janela de produto em edição ou consulta. Deseja fechá-la para abrir outra função? Alterações não salvas poderão ser perdidas.")) return;
    }
    setMenuSuperior(null);
    setAviso("");
    setProdutosAberto(false);
    setLivroAberto(false);
    setLivroGeralAberto(false);
    setMenuLivroAberto(false);
    setPagamentosAberto(false);
    setClientesAberto(false);
    setFornecedoresAberto(false);
    setDespesasAberto(false);
    setUsuariosAberto(false);
    setEmpresaAberta(false);
    setCaixaAberto(false);
    setMenuNotasAberto(false);
    setImportacaoXmlAberta(false);
    setNotasEntradaAbertas(false);
    setCadastroAberto(false);
    setHistoricoAberto(false);
    if (tipo === "produtos") { setPesquisaProduto(""); setFiltroProdutos(null); setProdutos([]); setSelecionado(null); setErroProdutos(""); setProdutosAberto(true); }
    else if (tipo === "livro") setLivroAberto(true);
    else if (tipo === "menu-livro") setMenuLivroAberto(true);
    else if (tipo === "financeiro") abrirContasPagar();
    else if (tipo === "pagamentos") setPagamentosAberto(true);
    else if (tipo === "clientes") setClientesAberto(true);
    else if (tipo === "fornecedores") setFornecedoresAberto(true);
    else if (tipo === "despesas") setDespesasAberto(true);
    else if (tipo === "usuarios") setUsuariosAberto(true);
    else if (tipo === "empresa") setEmpresaAberta(true);
    else if (tipo === "caixa") {setCaixaNaSupervisao(false);setCaixaAberto(true);}
    else if (tipo === "notas") setMenuNotasAberto(true);
    else if (tipo === "xml") setImportacaoXmlAberta(true);
    else if (tipo === "entradas") setNotasEntradaAbertas(true);
  }
  const [arquivoBackup,setArquivoBackup]=useState<File|null>(null);
  const [previaBackup,setPreviaBackup]=useState<Record<string,{novos:number;existentes:number}>|null>(null);
  async function importarBackup(aplicar:boolean){
    if(!supabase||!arquivoBackup||backupOcupado)return;
    if(aplicar&&!window.confirm("Restaurar somente clientes e fornecedores ausentes? Os registros existentes não serão alterados."))return;
    setBackupOcupado(true);setBackupMensagem("");setBackupErro(false);setPreviaBackup(null);
    try{if(arquivoBackup.size>9000000)throw new Error("Arquivo excede 9 MB.");const arquivo=JSON.parse(await arquivoBackup.text());const {data:{session}}=await supabase.auth.getSession();if(!session)throw new Error("Sessão expirada.");const r=await fetchGuia("/api/backup",{method:"POST",headers:{Authorization:`Bearer ${session.access_token}`,"Content-Type":"application/json"},body:JSON.stringify({acao:aplicar?"restaurar":"validar",arquivo,confirmacao:aplicar?"RESTAURAR":""})});const d=await r.json();if(!r.ok)throw new Error(d.error);if(!aplicar)setPreviaBackup(d);setBackupMensagem(aplicar?"Restauração de cadastros concluída.":"Arquivo validado. Confira a prévia.");}catch(e){setBackupErro(true);setBackupMensagem(e instanceof Error?e.message:"Falha na importação.");}finally{setBackupOcupado(false);}
  }
  async function exportarBackup(){
    if(!supabase||!empresaId||backupOcupado)return;
    setBackupOcupado(true);setAviso("");setBackupMensagem("");setBackupErro(false);
    try{
      const {data:{session}}=await supabase.auth.getSession();
      if(!session)throw new Error("Sessão expirada.");
      const res=await fetchGuia("/api/backup",{headers:{Authorization:`Bearer ${session.access_token}`},cache:"no-store"});
      if(!res.ok){const d=await res.json();throw new Error(d.error||"Falha no backup.");}
      const blob=await res.blob();
      const url=URL.createObjectURL(blob);
      const a=document.createElement("a");a.href=url;a.download=`evolux-backup-${new Date().toISOString().slice(0,10)}.json`;a.click();
      URL.revokeObjectURL(url);
      setBackupUltimo(new Date().toLocaleString("pt-BR")+" — "+Math.ceil(blob.size/1024)+" KB");
      setBackupMensagem("Arquivo gerado. Confira o download no navegador.");
    }catch(e){setBackupErro(true);setBackupMensagem(e instanceof Error?e.message:"Não foi possível exportar.");}
    finally{setBackupOcupado(false);}
  }
  async function abrirRelatorio(tipo:string){
    setMenuSuperior(null);if(tipo==="pendentes"){abrirContasPagar("alertas");return;}setRelatorioAberto(tipo);if(tipo==="conciliacao-caixa"||tipo==="movimentacoes"||tipo==="vendas"||tipo==="acessos"||tipo.startsWith("gerencial:"))return;setRelatorioDados([]);setRelatorioErro("");setRelatorioCarregando(true);
    try{
      if(!supabase)throw new Error("Conexão indisponível.");
      const {data:{session}}=await supabase.auth.getSession();
      if(!session)throw new Error("Sessão expirada.");
      const res=await fetchGuia("/api/relatorios?tipo="+encodeURIComponent(tipo),{headers:{Authorization:`Bearer ${session.access_token}`},cache:"no-store"});
      const d=await res.json();if(!res.ok)throw new Error(d.error||"Falha ao consultar relatório.");
      setRelatorioDados(d.registros||[]);
    }catch(e){setRelatorioErro(e instanceof Error?e.message:"Erro na consulta.");}
    finally{setRelatorioCarregando(false);}
  }
  useEffect(()=>{
    if(!supabase||!empresaId)return;
    let ativo=true, ocupado=false;
    setKpis(null);setErroKpis("");
    async function atualizar(){
      if(!supabase||ocupado||document.visibilityState!=="visible")return;ocupado=true;
      const db=supabase;
      try{
      const hoje=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
      const mes=hoje.slice(0,7);
      const inicioHoje=new Date(hoje+"T00:00:00-03:00").toISOString();
      const fimHoje=new Date(new Date(inicioHoje).getTime()+86400000).toISOString();
      const prazo=new Date(new Date(inicioHoje).getTime()+3*86400000).toISOString().slice(0,10);
      async function recebimentosMes(){try{const token=await tokenGestao();const r=await fetchGuia(`/api/financeiro?mes=${encodeURIComponent(mes)}`,{headers:{Authorization:`Bearer ${token}`},cache:"no-store"});const d=await r.json();if(!r.ok||!Array.isArray(d.fechamentos)||d.pendencias?.length)throw Error(d.error||"Livro de Caixa indisponível");return totalLivroCaixa(d.fechamentos);}catch{return null;}}
      async function boletos(){try{const token=await tokenGestao();const r=await fetchGuia("/api/boletos",{headers:{Authorization:`Bearer ${token}`},cache:"no-store"});if(!r.ok)throw Error();const d=await r.json();const rows=(d.rows as {situacao:string;valor:number;vencimento:string}[]).filter(x=>x.situacao==="pendente");return {pendentes:rows.reduce((a,x)=>a+Number(x.valor),0),vencidos:rows.filter(x=>x.vencimento<hoje).reduce((a,x)=>a+Number(x.valor),0),venceHoje:rows.filter(x=>x.vencimento===hoje).reduce((a,x)=>a+Number(x.valor),0),alertas:rows.filter(x=>x.vencimento<=prazo).length};}catch{return {pendentes:null,vencidos:null,venceHoje:null,alertas:null};}}
      const [dia,mesTotal,rec,b]=await Promise.all([db.from("vendas").select("id",{count:"exact",head:true}).eq("empresa_id",empresaId).eq("situacao","concluida").gte("criada_em",inicioHoje).lt("criada_em",fimHoje),recebimentosMes(),db.from("vendas").select("id,numero,total,criada_em").eq("empresa_id",empresaId).eq("situacao","concluida").order("criada_em",{ascending:false}).limit(6),boletos()]);
      if(dia.error||rec.error)throw dia.error||rec.error;
      if(ativo){setKpis({vendas:dia.count||0,recebimentos:mesTotal,recentes:rec.data||[],...b});setErroKpis("");}
      }catch{if(ativo)setErroKpis("Não foi possível atualizar os indicadores. Tentaremos novamente automaticamente.");}finally{ocupado=false;}
    }
    void atualizar();const timer=window.setInterval(()=>void atualizar(),30000);window.addEventListener("focus",atualizar);return()=>{ativo=false;window.clearInterval(timer);window.removeEventListener("focus",atualizar);};
  },[empresaId]);
  useEffect(() => {
    if (!menuSuperior) return;
    const click = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest(".ev-tabs")) setMenuSuperior(null);
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuSuperior(null); };
    document.addEventListener("mousedown", click);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", click); document.removeEventListener("keydown", key); };
  }, [menuSuperior]);

  // Atalhos do painel: F1 Produtos, F2 Venda, F3 Caixa, F4 Financeiro,
  // F5 Livro de Caixa, F6 Notas Fiscais, F8 Clientes.
  // Não interceptar teclas quando houver janelas abertas ou campos em edição.
  useEffect(() => {
    function atalhosPainel(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (loading || !empresaId || erro || saindo || trocandoUsuario || document.querySelector('[role="dialog"], [aria-modal="true"], .ev-product-overlay')) return;
      if (vendasLancamento || empresaAberta || menuSuperior || produtosAberto || clientesAberto || fornecedoresAberto || despesasAberto || usuariosAberto || importacaoXmlAberta ||
          notasEntradaAbertas || menuNotasAberto || cadastroAberto || historicoAberto || caixaAberto || livroAberto || contasAba || unidadesAbertas || bancosAberto || backupAberto || relatorioAberto || pagamentosAberto) return;
      const alvo = event.target as HTMLElement | null;
      if (alvo?.closest("input, textarea, select, [contenteditable='true']")) return;

      if(event.key==="F1"){event.preventDefault();abrirJanela("produtos");return;}
      if(event.key==="F2"){event.preventDefault();router.push("/pdv");return;}
      if(event.key==="F8"){event.preventDefault();abrirJanela("clientes");return;}
      if (event.key === "F3") {
        event.preventDefault(); abrirJanela("caixa");
      } else if (event.key === "F4") {
        event.preventDefault(); abrirJanela("financeiro");
      } else if (event.key === "F5") {
        event.preventDefault(); abrirJanela("menu-livro");
      } else if (event.key === "F6") {
        event.preventDefault(); abrirJanela("notas");
      }
    }
    window.addEventListener("keydown", atalhosPainel);
    return () => window.removeEventListener("keydown", atalhosPainel);
  }, [vendasLancamento, empresaAberta, menuSuperior, produtosAberto, clientesAberto, fornecedoresAberto, despesasAberto, importacaoXmlAberta,
      notasEntradaAbertas, menuNotasAberto, cadastroAberto, historicoAberto, caixaAberto, livroAberto, contasAba, unidadesAbertas, bancosAberto, backupAberto, relatorioAberto, pagamentosAberto, usuariosAberto, loading, empresaId, erro, saindo, trocandoUsuario, router]);

  useEffect(()=>{
    if(!caixaAberto)return;
    const onEsc=(event:KeyboardEvent)=>{if(event.key==="Escape"){event.preventDefault();setCaixaAberto(false)}};
    window.addEventListener("keydown",onEsc);
    return ()=>window.removeEventListener("keydown",onEsc);
  },[caixaAberto]);

  useEffect(()=>{
    if(loading||!empresaId||erro)return;
    async function renovarSessao(){
      if(document.visibilityState!=="visible"||!navigator.onLine)return;
      try{
        const token=(await supabase?.auth.getSession())?.data.session?.access_token;
        if(token)await validarOuRestaurarFuncionario(token);
      }catch{
        // Uma falha de rede não encerra a sessão. A próxima consulta tenta novamente.
      }
    }
    const temporizador=window.setInterval(renovarSessao,30*60*1000);
    window.addEventListener("online",renovarSessao);
    document.addEventListener("visibilitychange",renovarSessao);
    return ()=>{
      window.clearInterval(temporizador);
      window.removeEventListener("online",renovarSessao);
      document.removeEventListener("visibilitychange",renovarSessao);
    };
  },[loading,empresaId,erro]);

  useEffect(() => {
    let ativo = true;
    async function carregar() {
      if (!supabase) { setErro("Conexão não configurada."); setLoading(false); return; }
      const {data:{session},error:erroAuth}=await supabase.auth.getSession();
      if(erroAuth&&(!erroAuth.status||erroAuth.status===429||erroAuth.status>=500))throw Error('Falha temporária ao verificar a sessão.');
      if(!session){window.location.replace('/');return;}
      const identidade=await validarOuRestaurarFuncionario(session.access_token);
      if(!ativo)return;
      if(!identidade){window.location.replace('/selecionar-usuario');return;}
      if(identidade.papel!=='administrador'){window.location.replace('/pdv');return;}
      const user = session.user;
      const {data: acesso}=await supabase.from("empresa_usuarios").select("papel").eq("usuario_id",user.id).eq("empresa_id",identidade.empresaId).maybeSingle();
      if(acesso?.papel!=="administrador") {window.location.replace("/pdv");return;}
      const {data: perfil}=await supabase.from("evolux_usuarios_acesso").select("ativo").eq("usuario_id",user.id).maybeSingle();
      if(perfil?.ativo===false){await supabase.auth.signOut({scope:"local"});window.location.replace("/");return;}
      setUsuario(String(identidade.nome));
      const { data: vinculos, error: ve } = await supabase.from("empresa_usuarios").select("empresa_id").eq("usuario_id", user.id).eq("empresa_id",identidade.empresaId).limit(1);
      if (!ativo) return;
      if (ve || !vinculos?.length) { setErro("Nenhuma empresa vinculada."); setLoading(false); return; }
      const { data: empresa, error: ee } = await supabase.from("empresas").select("razao_social,nome_fantasia,cep,logradouro,numero,bairro,cidade,uf").eq("id", vinculos[0].empresa_id).single();
      if (!ativo) return;
      if (ee || !empresa) { setErro("Não foi possível carregar a empresa."); setLoading(false); return; }
      setEmpresaId(vinculos[0].empresa_id);
      setNome(empresa.nome_fantasia || empresa.razao_social);
      setPendente(![empresa.nome_fantasia, empresa.cep, empresa.logradouro, empresa.numero, empresa.bairro, empresa.cidade, empresa.uf].every(Boolean));
      setLoading(false);
    }
    void carregar().catch(e=>{if(ativo){setErro(e instanceof Error?e.message:"Falha ao abrir painel.");setLoading(false);}});
    return () => { ativo = false; };
  }, []);

  useEffect(() => {
    if (!produtosAberto && !origemXml) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (cadastroAberto && !salvandoProduto) {origemXml?.onCancel();setCadastroAberto(false);setOrigemXml(null);}
        else if (historicoAberto) setHistoricoAberto(false);
        else if (!cadastroAberto && !historicoAberto) setProdutosAberto(false);
      }
      if (event.key === "F2" && produtosAberto && !cadastroAberto && !historicoAberto && empresaId) {
        event.preventDefault(); abrirNovo();
      }
      if (event.key === "F4" && produtosAberto && !cadastroAberto && !historicoAberto && selecionado && !apagando) {
        event.preventDefault(); abrirEdicao();
      }
      if (event.key === "Delete" && !cadastroAberto && !historicoAberto && selecionado && !apagando) {
        const alvo = event.target as HTMLElement | null;
        if (alvo?.closest("input,textarea,select,[contenteditable='true']")) return;
        event.preventDefault(); void alterarArquivoProduto();
      }
      if (event.key === "F12" && cadastroAberto && abaProduto === "dados" && !salvandoProduto) {
        event.preventDefault(); document.getElementById("ev-save-product-submit")?.click();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [produtosAberto, cadastroAberto, historicoAberto, empresaId, salvandoProduto, selecionado, apagando, abaProduto, origemXml]);

  function abrirNovo() {
    setOrigemXml(null);
    setVencimento(""); setAbaProduto("dados"); setEditandoId(null); setFormProduto({ ...formInicial }); setFormErro(""); setCadastroAberto(true);
  }

  function abrirEdicao(produto?: Produto) {
    const alvo = produto ?? selecionado;
    if (!alvo) return;
    setSelecionado(alvo);
    setVencimento(""); setAbaProduto("dados"); setEditandoId(alvo.id);
    setFormProduto({ descricao: alvo.descricao, codigo_barras: alvo.codigo_barras ?? "", unidade: "UN", preco_custo: String(alvo.preco_custo), preco_custo_st: alvo.preco_custo_st == null ? "" : String(alvo.preco_custo_st), preco_venda: String(alvo.preco_venda), ativo: alvo.ativo, estoque_atual: String(alvo.estoque_atual) });
    setFormErro(""); setCadastroAberto(true);
  }

  async function alterarArquivoProduto() {
    if (!supabase || !empresaId || !selecionado || apagando) return;
    const alvo = selecionado;
    const arquivado=Boolean(alvo.arquivado_em);
    const escopo=alvo.tem_grade?" O produto e suas variações serão tratados juntos.":"";
    const confirmacao=arquivado
      ? `Deseja restaurar ${alvo.codigo} — ${alvo.descricao} do arquivo?${escopo}\n\nO produto voltará à situação que tinha antes de ser arquivado.`
      : `Deseja arquivar ${alvo.codigo} — ${alvo.descricao}?${escopo}\n\nEle sairá das buscas e listas de trabalho. Vendas, notas e movimentações ficarão preservadas para o histórico e os relatórios financeiros. Você poderá restaurá-lo pelo filtro Arquivados.`;
    if (!window.confirm(confirmacao)) return;
    setApagando(true); setErroProdutos("");
    try {
      const token=await tokenGestao();
      const resposta=await fetchGuia("/api/produtos?id="+encodeURIComponent(alvo.id),{method:arquivado?"PATCH":"DELETE",headers:{Authorization:"Bearer "+token}});
      const json=await resposta.json();
      if(!resposta.ok)throw Error(json.error||`Não foi possível ${arquivado?"restaurar":"arquivar"} o produto.`);
      if(arquivado){
        const ativo=Boolean(json.ativo);
        setContagemProdutos(atual=>({...atual,arquivados:atual.arquivados===null?null:Math.max(0,atual.arquivados-1),ativos:atual.ativos===null?null:atual.ativos+(ativo?1:0),inativos:atual.inativos===null?null:atual.inativos+(ativo?0:1)}));
        setFiltroProdutos(ativo?"ativos":"inativos");
      }else{
        setContagemProdutos(atual=>({...atual,arquivados:atual.arquivados===null?null:atual.arquivados+1,ativos:atual.ativos===null?null:Math.max(0,atual.ativos-(alvo.ativo?1:0)),inativos:atual.inativos===null?null:Math.max(0,atual.inativos-(alvo.ativo?0:1))}));
      }
      setSelecionado(null); await carregarProdutos();
    } catch(e){window.alert(e instanceof Error?e.message:`Falha ao ${arquivado?"restaurar":"arquivar"} o produto.`);}
    finally {setApagando(false);}
  }

  async function abrirHistorico(produto: Produto) {
    setSelecionado(produto); setMovErro(""); setHistoricoAberto(true);
    setAbaHistorico("entrada"); setExibirEstornadas(false); setMovimentos([]);
    await carregarMovimentos(produto.id);
  }
  async function carregarMovimentos(produtoId: string) {
    if (!supabase || !empresaId) return;
    const seq = ++historicoSeq.current;
    setCarregandoHistorico(true);
    try {
      const todos: Movimento[] = [];
      for (let inicio=0;;inicio+=500) {
        const {data,error} = await supabase.from("produto_movimentacoes")
          .select("id,tipo,quantidade,custo_unitario,custo_unitario_st,numero_nota,motivo,created_at")
          .eq("empresa_id",empresaId).eq("produto_id",produtoId)
          .order("created_at",{ascending:false}).order("id",{ascending:false}).range(inicio,inicio+499);
        if(seq!==historicoSeq.current)return;
        if(error)throw error;
        todos.push(...((data ?? []) as Movimento[]));
        if(!data || data.length<500)break;
      }
      setMovimentos(todos);
    } catch(error) {
      if(seq===historicoSeq.current)setMovErro("Não foi possível carregar o histórico: "+(error instanceof Error ? error.message : "Falha na consulta"));
    } finally {if(seq===historicoSeq.current)setCarregandoHistorico(false);}

  }
  const consultaProdutosSeq=useRef(0);
  async function carregarProdutos() {
    if (!supabase || !empresaId) return;
    const seq=++consultaProdutosSeq.current;
    setCarregandoProdutos(true);
    setErroProdutos("");
    try {
      const termo=pesquisaProduto.trim();
      let todos:Produto[];
      if(termo){
        todos=await pesquisarProdutos(supabase,empresaId,termo,filtroProdutos==="ativos",null,true,filtroProdutos==="arquivados") as Produto[];
        todos=todos.filter(p=>filtroProdutos==="arquivados"?Boolean(p.arquivado_em):!p.arquivado_em&&(filtroProdutos==="ativos"?p.ativo:filtroProdutos==="inativos"?!p.ativo:true));
      }else{
        todos=[];
        const campos="id,codigo,codigo_barras,descricao,preco_custo,preco_custo_st,preco_venda,estoque_atual,ativo,arquivado_em";
        for(let inicio=0;;inicio+=500){
          let consulta=supabase.from("produtos").select(campos).eq("empresa_id",empresaId).order("descricao").order("id").range(inicio,inicio+499);
          if(filtroProdutos==="arquivados")consulta=consulta.not("arquivado_em","is",null);
          else{consulta=consulta.is("arquivado_em",null);if(filtroProdutos==="ativos")consulta=consulta.eq("ativo",true);if(filtroProdutos==="inativos")consulta=consulta.eq("ativo",false);}
          const pagina=await consulta;
          if(pagina.error)throw pagina.error;
          todos.push(...pagina.data as Produto[]);
          if(pagina.data.length<500)break;
        }
      }
      if(seq!==consultaProdutosSeq.current)return;
      const literal=termo.replace(/[%_\\]/g,c=>"\\"+c);
      const porCodigo=termo?await supabase.from("produto_variacoes").select("id,produto_id,descricao,atributos,codigo_barras,estoque_atual,ativo").eq("empresa_id",empresaId).eq("codigo_barras",termo).limit(100):{data:[],error:null};
      if(porCodigo.error)throw porCodigo.error;
      const porDescricao=!termo||/^\d+$/.test(termo)?{data:[],error:null}:await supabase.from("produto_variacoes").select("id,produto_id,descricao,atributos,codigo_barras,estoque_atual,ativo").eq("empresa_id",empresaId).ilike("descricao",`%${literal}%`).order("descricao").limit(100);
      if(porDescricao.error)throw porDescricao.error;
      const variacoesEncontradas=new Map<string,NonNullable<typeof porCodigo.data>[number]>();
      for(const v of [...porCodigo.data,...porDescricao.data])variacoesEncontradas.set(v.id,v);
      const variacoes=new Map(variacoesEncontradas);
      const pais=new Map<string,Produto>((todos as Produto[]).map(p=>[p.id,p]));
      const idsBase=[...new Set((todos as Produto[]).map(p=>p.id))];
      for(let inicioProdutos=0;inicioProdutos<idsBase.length;inicioProdutos+=100){
        const ids=idsBase.slice(inicioProdutos,inicioProdutos+100);
        for(let inicioVariacoes=0;;inicioVariacoes+=500){
          const grade=await supabase.from("produto_variacoes").select("id,produto_id,descricao,atributos,codigo_barras,estoque_atual,ativo").eq("empresa_id",empresaId).in("produto_id",ids).order("id").range(inicioVariacoes,inicioVariacoes+499);
          if(grade.error)throw grade.error;
          for(const variacao of grade.data)variacoes.set(variacao.id,variacao);
          if(grade.data.length<500)break;
        }
      }
      const idsPais=[...new Set([...variacoes.values()].map(v=>v.produto_id).filter(id=>!pais.has(id)))];
      for(let inicio=0;inicio<idsPais.length;inicio+=100){
        const consulta=await supabase.from("produtos").select("id,codigo,codigo_barras,descricao,preco_custo,preco_custo_st,preco_venda,estoque_atual,ativo,arquivado_em").eq("empresa_id",empresaId).in("id",idsPais.slice(inicio,inicio+100));
        if(consulta.error)throw consulta.error;
        for(const produto of consulta.data)pais.set(produto.id,produto as Produto);
      }
      const porProduto=new Map<string,typeof porCodigo.data>();
      for(const variacao of variacoes.values()){const itens=porProduto.get(variacao.produto_id)||[];itens.push(variacao);porProduto.set(variacao.produto_id,itens);}
      const resultados:Produto[]=[];
      for(const produto of todos as Produto[]){
        const grades=porProduto.get(produto.id);
        if(!grades?.length){resultados.push({...produto,tem_grade:false});continue;}
        const correspondentes=[...variacoesEncontradas.values()].filter(v=>v.produto_id===produto.id);
        for(const grade of correspondentes.length?correspondentes:grades)resultados.push({...produto,tem_grade:true,grade_variacao:grade});
      }
      for(const variacao of variacoesEncontradas.values()){
        const produto=pais.get(variacao.produto_id);
        const statusCompativel=filtroProdutos==="ativos"?Boolean(produto?.ativo&&!produto.arquivado_em):filtroProdutos==="inativos"?Boolean(produto&&!produto.ativo&&!produto.arquivado_em):filtroProdutos==="arquivados"?Boolean(produto?.arquivado_em):Boolean(produto&&!produto.arquivado_em);
        if(produto&&statusCompativel&&!idsBase.includes(produto.id))resultados.push({...produto,tem_grade:true,grade_variacao:variacao});
      }
      if(seq!==consultaProdutosSeq.current)return;
      setProdutos(resultados);
    } catch (error) {
      if(seq!==consultaProdutosSeq.current)return;
      setErroProdutos(`Não foi possível carregar os produtos: ${error instanceof Error ? error.message : "Erro na consulta"}`);
    } finally {
      if(seq===consultaProdutosSeq.current)setCarregandoProdutos(false);
    }
  }

  useEffect(()=>{
    if(!produtosAberto||!empresaId||!supabase)return;
    let ativo=true; const db=supabase;
    void (async()=>{
      const [todos,ativos,inativos,arquivados]=await Promise.all([
        db.from("produtos").select("id",{count:"exact",head:true}).eq("empresa_id",empresaId).is("arquivado_em",null),
        db.from("produtos").select("id",{count:"exact",head:true}).eq("empresa_id",empresaId).is("arquivado_em",null).eq("ativo",true),
        db.from("produtos").select("id",{count:"exact",head:true}).eq("empresa_id",empresaId).is("arquivado_em",null).eq("ativo",false),
        db.from("produtos").select("id",{count:"exact",head:true}).eq("empresa_id",empresaId).not("arquivado_em","is",null),
      ]);
      if(ativo)setContagemProdutos({todos:todos.error?null:todos.count,ativos:ativos.error?null:ativos.count,inativos:inativos.error?null:inativos.count,arquivados:arquivados.error?null:arquivados.count});
    })();
    return()=>{ativo=false;};
  },[produtosAberto,empresaId]);
  useEffect(()=>{
    ++consultaProdutosSeq.current;setProdutos([]);setSelecionado(null);setErroProdutos("");setCarregandoProdutos(false);
    if(!produtosAberto||!empresaId||(!pesquisaProduto.trim()&&!filtroProdutos))return;
    setCarregandoProdutos(true);
    const timer=setTimeout(()=>void carregarProdutos(),300);
    return()=>{clearTimeout(timer);++consultaProdutosSeq.current;};
  },[produtosAberto,empresaId,pesquisaProduto,filtroProdutos]);
  async function salvarProduto(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !empresaId || salvandoProduto) return;
    const descricao = formProduto.descricao.trim();
    if (!descricao) { setFormErro("Informe a descrição do produto."); return; }
    const numero = (valor: string) => Number(valor.replace(",", "."));
    const custo = numero(formProduto.preco_custo);
    const venda = numero(formProduto.preco_venda);
    const custoSt = formProduto.preco_custo_st.trim() ? numero(formProduto.preco_custo_st) : null;
    if(custoSt !== null && (!Number.isFinite(custoSt)||custoSt<custo)){setFormErro("Confira o custo com ST.");return;}

    if ([custo, venda].some(n => !Number.isFinite(n)) || custo < 0 || venda < 0) {
      setFormErro("Confira os valores: custo e venda não podem ser negativos."); return;
    }
    const estoqueNovo = numero(formProduto.estoque_atual);
    if (editandoId && (!Number.isFinite(estoqueNovo) || estoqueNovo < 0 || Math.round(estoqueNovo * 1000) !== estoqueNovo * 1000)) {
      setFormErro("Informe um estoque válido, não negativo, com até três casas decimais."); return;
    }
    let quantidadeValidade=0;
    if(vencimento){
      if(!editandoId){setFormErro("Registre a entrada de estoque antes de informar o vencimento.");return;}
      try{const t=await tokenGestao();const r=await fetchGuia('/api/estoque',{headers:{Authorization:`Bearer ${t}`},cache:'no-store'});const d=await r.json() as DadosEstoque & {error?:string};if(!r.ok||d.erroLotes)throw Error(d.error||d.erroLotes);quantidadeValidade=Math.round((estoqueNovo-d.lotes.filter(l=>l.produto_id===editandoId).reduce((a,l)=>a+Number(l.quantidade),0))*1000)/1000;if(quantidadeValidade<=0)throw Error('Não há unidades sem validade cadastrada. Os lotes existentes foram preservados.');}catch(e){setFormErro(e instanceof Error?e.message:'Falha ao consultar validade');return;}
    }
    setSalvandoProduto(true);
    setFormErro("");
    const campos = { descricao, codigo_barras: formProduto.codigo_barras.trim() || null,
      unidade: formProduto.unidade, preco_venda: venda, ativo: formProduto.ativo };
    if(origemXml){
      const {error}=await supabase.rpc("evolux_criar_produto_xml_vinculado_v182",{p_empresa_id:empresaId,p_fornecedor_id:origemXml.fornecedorId,p_codigo_fornecedor:origemXml.codigo,p_descricao:descricao,p_codigo_barras:campos.codigo_barras,p_unidade:campos.unidade,p_preco_custo:custo,p_preco_venda:venda,p_preco_custo_st:custoSt,p_ativo:campos.ativo});
      setSalvandoProduto(false);
      if(error){setFormErro(error.message);return;}
      origemXml.onSaved(custo,custoSt);setOrigemXml(null);setCadastroAberto(false);return;
    }
    const { error } = editandoId
      ? await supabase.from("produtos").update(campos).eq("empresa_id", empresaId).eq("id", editandoId)
      : await supabase.from("produtos").insert({ ...campos, empresa_id: empresaId,
          preco_custo: custo, preco_custo_st: custoSt, estoque_atual: 0, estoque_minimo: 0 });
    if (error) {
      setSalvandoProduto(false);
      setFormErro(error.details === "produto_descricao" ? error.message : error.code === "23505" && !error.message.includes("produto principal") ? "Este código de barras já está cadastrado nesta empresa." : `Não foi possível salvar: ${error.message}`);
      return;
    }
    if (editandoId) {
      const anterior = produtos.find(p => p.id === editandoId);
      if (anterior && Math.abs(Number(anterior.estoque_atual) - estoqueNovo) > 0.000001) {
        const { error: ajusteErro } = await supabase.rpc("evolux_ajustar_estoque_produto", {
          p_produto_id: editandoId, p_novo_estoque: estoqueNovo
        });
        if (ajusteErro) {
          setSalvandoProduto(false);
          setFormErro(`Os dados comerciais foram salvos, mas o estoque não foi ajustado: ${ajusteErro.message}. Verifique o SQL da Etapa 16.`);
          await carregarProdutos();
          return;
        }
      }
    }
    if(vencimento && editandoId){
      try{const t=await tokenGestao();const r=await fetchGuia('/api/estoque',{method:'POST',headers:{Authorization:`Bearer ${t}`,'Content-Type':'application/json'},body:JSON.stringify({produto_id:editandoId,lote:'Sem lote informado',validade:vencimento,quantidade:quantidadeValidade})});const d=await r.json();if(!r.ok)throw Error(d.error||'Falha ao registrar validade');setVencimento('');await atualizarEstoque();}catch(e){setSalvandoProduto(false);setFormErro('Dados do produto salvos, mas validade não registrada: '+(e instanceof Error?e.message:'Falha na consulta'));await carregarProdutos();return;}
    }
    setSalvandoProduto(false);
    setCadastroAberto(false); setEditandoId(null); setSelecionado(null);
    setFormProduto({ ...formInicial });
    await carregarProdutos();
  }

  async function trocarUsuario() {
    if (trocandoUsuario) return;
    setTrocandoUsuario(true);
    setAviso("");
    try {
      // A rota DELETE foi implementada em /api/funcionarios/validar.
      if (!supabase) throw new Error("Conexão com o Supabase indisponível.");
      const resposta = await fetchGuia("/api/funcionarios/validar", {
        method: "DELETE", headers:{Authorization:`Bearer ${(await supabase.auth.getSession()).data.session?.access_token||""}`},
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!resposta.ok) throw new Error("Não foi possível encerrar a sessão do funcionário.");
      limparSessaoGuia();
      window.location.replace("/selecionar-usuario");
    } catch (erro) {
      setAviso(erro instanceof Error ? erro.message : "Falha ao trocar usuário.");
      setTrocandoUsuario(false);
    }
  }

  async function sair() {
    if (saindo) return;
    setSaindo(true);
    try {
      if (!supabase) throw new Error("Conexão com o Supabase indisponível.");
      const resposta = await fetchGuia("/api/funcionarios/validar", {
        method: "DELETE", headers:{Authorization:`Bearer ${(await supabase.auth.getSession()).data.session?.access_token||""}`}, credentials: "same-origin", cache: "no-store",
      });
      if (!resposta.ok) throw new Error("Não foi possível encerrar a sessão do funcionário.");
    } catch {
      setAviso("Não foi possível encerrar a sessão individual. Tente novamente.");
      setSaindo(false);
      return;
    }
    limparSessaoGuia();
    window.location.replace("/selecionar-usuario");
  }

  const menusPrincipais:ReadonlyArray<readonly [MenuPrincipal,readonly OpcaoMenu[]]>=[
    ["Cadastros",[
      ["Bancos e contas bancárias","wallet",()=>setBancosAberto(true)],
      ["Despesas e Receitas","file",()=>abrirJanela("despesas")],
      ["Clientes","users",()=>abrirJanela("clientes")],
      ["Formas e taxas de pagamento","wallet",()=>abrirJanela("pagamentos")],
      ["Fornecedores","truck",()=>abrirJanela("fornecedores")],
      ["Produtos","box",()=>abrirJanela("produtos")],

      ["Unidades de medida","box",()=>setUnidadesAbertas(true)],
      ["Usuários","users",()=>abrirJanela("usuarios")],
    ]],
    ["Estoque",[
      ["Caderno","book",()=>setRelatorioAberto("caderno")],
      ["Conversão de embalagens","box",()=>{setRelatorioAberto("conversao-embalagens");void atualizarEstoque();}],
      ["Relatórios de estoque","file",()=>setRelatorioAberto("relatorios-estoque")],
    ]],
    ["Financeiro",[
      ["Conciliação - Movimentação de caixa","wallet",()=>void abrirRelatorio("conciliacao-caixa")],
      ["Balanço e balancete","book",()=>void abrirRelatorio("balancete")],
      ["Lançamento Despesas/Receitas","wallet",()=>setLancamentosAberto(true)],
      ["Contas a pagar e a receber","file",()=>abrirContasPagar()],

      ["Relatório de taxas de cartões","file",()=>void abrirRelatorio("gerencial:taxas")],
    ]],
    ["Gestão",[
      ["Configurações do sistema","file",()=>setConfiguracoesAbertas(true)],
      ["Certificado digital","file",()=>setCertificadoAberto(true)],
      ["Backup de cadastros","cloud",()=>setBackupAberto(true)],
      ["Dados da empresa","home",()=>abrirJanela("empresa")],
      ["Histórico de acessos","users",()=>void abrirRelatorio("acessos")],
      ["Informações gerais","file",()=>void abrirRelatorio("informacoes")],
      ["Movimentação da empresa","cash",()=>void abrirRelatorio("movimentacoes")],
    ]],
    ["Vendas",[
      ["Cancelar venda","logout",()=>setVendasLancamento("cancelamento")],
      ["Imprimir segunda via","file",()=>setVendasLancamento("segunda_via")],
      ["Relatórios de vendas","file",()=>setRelatorioAberto("vendas")],
      ["Vender no PDV","cart",()=>router.push("/pdv")],
    ]],
  ];

  const tiposRelatorioVendas=[
    ["vendas","Relatório geral"],["dia","Vendas do dia"],["gerencial:periodo","Vendas por período"],
    ["gerencial:dias","Dias com mais vendas"],["gerencial:vendedores","Vendedores com mais vendas"],
    ["gerencial:descontos","Descontos concedidos"],["gerencial:vendedor","Vendas por vendedor"],
    ["gerencial:abaixo","Vendas abaixo do custo"]
  ];
  const seletorRelatorioVenda=tiposRelatorioVendas.some(([id])=>id===relatorioAberto)?(
    <label className="ev-seletor-relatorio-vendas">Tipo de relatório
      <select value={relatorioAberto} onChange={e=>setRelatorioAberto(e.target.value)}>
        {tiposRelatorioVendas.map(([id,nome])=><option key={id} value={id}>{nome}</option>)}
      </select>
    </label>
  ):undefined;

  return <main className="ev-dashboard">
    <header className="ev-header">
      <div className="ev-header-inner">
        <div className="ev-brand ev-brand-modelo2"><strong>EVOLU<span>X</span></strong></div>
        <button type="button" className="ev-company ev-company-link" title="Abrir dados da empresa"
          disabled={loading||!empresaId} onClick={()=>abrirJanela("empresa")}>
          <Icon name="home" size={20}/><span>{loading ? "Carregando empresa..." : nome || "Empresa"}</span>
        </button>
        <div className="ev-user"><Icon name="users" size={20}/><span>{usuario || "Usuário"}<small>Conta autenticada</small></span></div>
        <CentralAutorizacoes pronto={!loading&&!!empresaId} onAviso={setAviso} baixo={estoqueErro?null:baixo} validade={estoqueErro?null:validadeAlertas} onEstoque={setRelatorioAberto} alertas={kpis?.alertas??null} onBoletos={()=>abrirContasPagar("alertas")}/>
        <button className="ev-top-exit ev-top-conta-acao" type="button" onClick={()=>void trocarUsuario()} disabled={trocandoUsuario}><Icon name="users" size={19}/>{trocandoUsuario?'Trocando...':'Trocar usuário'}</button>
        <button className="ev-top-exit ev-top-conta-acao ev-top-sair" type="button" onClick={sair} disabled={saindo}><Icon name="logout" size={19}/>{saindo ? "Saindo..." : "Sair"}</button>
      </div>
    </header>
    <nav className="ev-tabs" aria-label="Menu superior">
      {menusPrincipais.map(([nome,opcoes])=>{
        const aberto=menuSuperior===nome;
        return <div key={nome} className="ev-cadastros-anchor">
          <button type="button" className={aberto?"active":""} aria-expanded={aberto} aria-haspopup="menu" onClick={()=>{setAviso("");setMenuSuperior(aberto?null:nome);}}>{nome} <span aria-hidden="true">▾</span></button>
          {aberto&&<div className="ev-cadastros-menu" role="menu" aria-label={nome}>
            {[...opcoes].sort(([a],[b])=>a.localeCompare(b,"pt-BR")).map(([titulo,icone,abrir])=>
              <button key={titulo} type="button" role="menuitem" onClick={()=>{setMenuSuperior(null);abrir();}}>
                <span className="ev-cadastros-icone" aria-hidden="true"><Icon name={icone} size={19}/></span><span>{titulo}</span>
              </button>
            )}
          </div>}
        </div>;
      })}
      <BuscaSistema menus={menusPrincipais} ativo={!loading&&!!empresaId} onAtivar={()=>setMenuSuperior(null)}/>
      <div className="ev-cadastros-anchor" style={{padding:"6px 16px",display:"flex",alignItems:"center"}}><button type="button" style={{display:"inline-flex",alignItems:"center",justifyContent:"center",gap:8,background:"#102653",color:"#fff",border:"1px solid #102653",borderRadius:8,padding:"10px 16px",height:"auto",minHeight:38,cursor:"pointer",whiteSpace:"nowrap",fontWeight:600}} onClick={()=>{setMenuSuperior(null);setRelatorioAberto("vendas-rapido");}}><svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 17v-3m4 3v-6m4 6v-4"/></svg>Relatório de Vendas</button></div>
    </nav>
    <div className="ev-toolbar" role="navigation" aria-label="Acesso rápido">
      <div className="ev-toolbar-scroll">
        {[...menu].sort((a,b)=>a.label.localeCompare(b.label,"pt-BR")).map(item => <button type="button" key={item.label} title={item.detail} onClick={() => { if (item.label === "Produtos") { abrirJanela("produtos"); } else if (item.label === "Clientes") { abrirJanela("clientes"); } else if (item.label === "Vender (PDV)") { router.push("/pdv"); } else if (item.label === "Caixa") { abrirJanela("caixa"); } else if (item.label === "Livro de Caixa") { abrirJanela("menu-livro"); } else if (item.label === "Financeiro") { abrirJanela("financeiro"); } else if (item.label === "Notas Fiscais") { abrirJanela("notas"); } else setAviso(`${item.label}: módulo ainda em desenvolvimento.`); }}><Icon name={item.icon} size={30}/><span>{item.label}</span>{({"Produtos":"F1","Vender (PDV)":"F2","Clientes":"F8","Caixa":"F3","Financeiro":"F4","Livro de Caixa":"F5","Notas Fiscais":"F6"} as Record<string,string>)[item.label] && <small className="ev-toolbar-hotkey">{({"Produtos":"F1","Vender (PDV)":"F2","Clientes":"F8","Caixa":"F3","Financeiro":"F4","Livro de Caixa":"F5","Notas Fiscais":"F6"} as Record<string,string>)[item.label]}</small>}</button>)}
      </div>
    </div>
    <section className="ev-content">
      {erro ? <div className="ev-error" role="alert">{erro}</div> : <>
        <div className="ev-intro"><h1><Icon name="home" size={29}/> Painel de Gestão <button type="button" className="ev-painel-olho" aria-label={ocultarPainel?"Mostrar informações do painel":"Ocultar informações do painel"} title={ocultarPainel?"Mostrar informações":"Ocultar informações"} onClick={()=>setOcultarPainel(v=>!v)}><Icon name={ocultarPainel?"eye-off":"eye"} size={22}/></button></h1><p>{loading ? "Carregando dados da empresa..." : `Bem-vindo à ${nome}. Acompanhe os principais recursos da sua empresa.`}</p></div>
        {aviso && <div className="ev-info" role="status"><span>{aviso}</span><button type="button" onClick={() => setAviso("")} aria-label="Fechar aviso">×</button></div>}
        {pendente && <div className="ev-pending"><strong>Cadastro da empresa incompleto.</strong> Complete os dados quando puder. <Link href="/completar-cadastro">Completar cadastro →</Link></div>}
        {avisoA1&&<div className={avisoA1.vencido?"ev-error":"ev-pending"} role="status">
          <strong>{avisoA1.texto}</strong>{" "}
          <button type="button" onClick={()=>setCertificadoAberto(true)}>Abrir Certificado digital</button>
        </div>}
        {erroKpis&&<div className="ev-error" role="alert">{erroKpis}</div>}
        <div className="ev-kpis ev-kpis-real">
          {([
            ["cart","blue","Vendas (hoje)",kpis?.vendas,"Consultar vendas",()=>setRelatorioAberto("dia")],
            ["wallet","green","Recebimentos (mês)",kpis?.recebimentos!=null?moeda(kpis.recebimentos):null,"Abrir Livro de Caixa — fechamentos aprovados",()=>abrirJanela("livro")],
            ["wallet","green","Crediário",resumoCrediario?moeda(resumoCrediario.aberto):null,resumoCrediario?`${moeda(resumoCrediario.vencido)} vencidos`:"Contas a receber",()=>setContasAba("receber")],
            ["bell","amber","Boletos que vencem hoje",kpis?.venceHoje!=null?moeda(kpis.venceHoje):null,"Ver boletos do dia",()=>abrirContasPagar("vence hoje")],
            ["file","purple","Contas a pagar",kpis?.pendentes!=null?moeda(kpis.pendentes):null,"Contas a pagar",()=>abrirContasPagar("pendente")],
            ["bell","amber","Contas vencidas",kpis?.vencidos!=null?moeda(kpis.vencidos):null,"Contas vencidas",()=>abrirContasPagar("vencido")]
          ] as [IconName,string,string,string|number|null|undefined,string,()=>void][]).sort((a,b)=>a[2].localeCompare(b[2],"pt-BR")).map(([icone,cor,titulo,valor,descricao,acao])=><button type="button" className="ev-kpi-action" key={titulo} onClick={acao}><span className={`ev-kpi-icon ${cor}`}><Icon name={icone}/></span><div><span>{titulo}</span><strong className={ocultarPainel?"ev-valor-oculto":""} aria-label={ocultarPainel?"Valor oculto":undefined}>{ocultarPainel?"••••••":valor??"—"}</strong><small>{ocultarPainel?descricao.replace(/R\$\s*[\d.,]+/g,"••••••"):descricao} →</small></div></button>)}
        </div>
        {relatorioAberto==="movimentacoes"&&<MovimentacoesGerais token={tokenGestao} fechar={()=>setRelatorioAberto("")} onAbrir={tipo=>{
          setRelatorioAberto("");
          if(tipo==="Caixa")abrirJanela("caixa");
          else if(tipo==="Crediário")setContasAba("receber");
          else if(tipo==="Estoque")setRelatorioAberto("reposicao");
          else if(tipo==="Bancos"){setBancosAberto(true);}
          else if(tipo==="Financeiro")abrirContasPagar();
          else setRelatorioAberto("vendas-rapido");
        }}/>}
        <section className="ev-card ev-painel-pendencias" aria-labelledby="ev-pendencias-titulo" style={{marginBottom:16}}>
          <h2 id="ev-pendencias-titulo"><Icon name="bell" size={22}/> Painel de pendências</h2>
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,200px),1fr))",gap:10}}>
            {[
              {nome:"Boletos vencidos e próximos",valor:kpis?.alertas,abrir:()=>abrirContasPagar("alertas")},
              {nome:"Crediário vencido",valor:resumoCrediario?moeda(resumoCrediario.vencido):null,abrir:()=>{setClienteCrediario(null);setCrediarioSoVencidos(true);setContasAba("receber");}},
              {nome:"Fechamentos para aprovar",valor:fechamentosPendentes,abrir:()=>{setCaixaNaSupervisao(true);setCaixaAberto(true);}},
              {nome:"Lotes vencidos ou a vencer",valor:estoqueErro?null:validadeAlertas,abrir:()=>{setRelatorioAberto("validade");void atualizarEstoque();}}
            ].map(({nome,valor,abrir})=><button type="button" key={nome} onClick={abrir} style={{display:"grid",gap:6,textAlign:"left",padding:12,border:"1px solid #d5e2f2",borderRadius:10,background:"#f5f8fd",color:"#102653",cursor:"pointer"}}><span>{nome}</span><strong className={ocultarPainel?"ev-valor-oculto":""} aria-label={ocultarPainel?"Valor oculto":undefined}>{ocultarPainel?"••••••":valor??"—"}</strong></button>)}
          </div>
        </section>
        <div className="ev-bottom-grid"><article className="ev-card"><h2><Icon name="layers" size={22}/> Vendas recentes</h2><div className="ev-table"><div className="ev-table-head"><span>Data</span><span>Descrição</span><span>Valor</span></div>{kpis?.recentes.length?kpis.recentes.map(v=><div className="ev-recent-row" key={v.id}><span>{new Date(v.criada_em).toLocaleDateString("pt-BR",{timeZone:"America/Sao_Paulo"})}</span><span>Venda nº {v.numero}</span><span className={ocultarPainel?"ev-valor-oculto":""}>{ocultarPainel?"••••••":moeda(v.total)}</span></div>):<div className="ev-empty">{kpis?"Nenhuma venda concluída.":"Aguardando consulta."}</div>}</div></article><article className="ev-card"><h2><Icon name="bell" size={22}/> Avisos e pendências</h2><div className="ev-alert-body ev-alert-real">{pendente&&<Link href="/completar-cadastro">Completar cadastro da empresa →</Link>}<button type="button" onClick={()=>abrirContasPagar("alertas")}>{kpis?.alertas==null?"Consultar alertas de vencimento":`${ocultarPainel?"••••••":kpis.alertas} boleto(s) vencidos ou a vencer em até 3 dias`} →</button><button type="button" onClick={()=>abrirJanela("caixa")}>Consultar conferências de caixa →</button>{empresaId&&<RecuperacoesPainel empresaId={empresaId}/>}</div></article></div>
      </>}
    </section>
    {["relatorios-estoque","reposicao","validade"].includes(relatorioAberto)&&<RelatoriosGerenciais
      modoInicial={relatorioAberto==="reposicao"?"estoque-baixo":relatorioAberto==="validade"?"validade":"negativo"}
      token={tokenGestao} fechar={()=>setRelatorioAberto("")}
      painelEstoque={modo=><EstoqueGestao key={modo} modo={modo} token={tokenGestao} dados={estoqueDados}
        erro={estoqueErro} atualizar={()=>void atualizarEstoque()}/>}/>}
    {relatorioAberto==="caderno"&&<CadernoEstoque token={tokenGestao} fechar={()=>setRelatorioAberto("")} ajustarEstoque={async(produtoId,quantidade)=>{
      if(!supabase)throw new Error("Conexão com o estoque indisponível.");
      const {error}=await supabase.rpc("evolux_ajustar_estoque_produto",{p_produto_id:produtoId,p_novo_estoque:quantidade});
      if(error)throw new Error(error.code==="PGRST202"?"Ajuste indisponível. Confira se o SQL da Etapa 16 foi aplicado.":error.message);
      await atualizarEstoque();
    }}/>}
    {relatorioAberto==="conversao-embalagens"&&<ConversaoEmbalagens dados={estoqueDados} erro={estoqueErro} token={tokenGestao} fechar={()=>setRelatorioAberto("")} atualizar={atualizarEstoque}/>}
    {relatorioAberto.startsWith("gerencial:")&&<RelatoriosGerenciais key={relatorioAberto} seletor={seletorRelatorioVenda} modoInicial={relatorioAberto.split(":")[1]} token={tokenGestao} fechar={()=>setRelatorioAberto("")}/>}
    {relatorioAberto==="dia"&&<VendasDia seletor={seletorRelatorioVenda} fechar={()=>setRelatorioAberto("")} token={tokenGestao}/>}
    {(relatorioAberto==="vendas"||relatorioAberto==="vendas-rapido")&&<RelatorioVendas key={relatorioAberto} seletor={seletorRelatorioVenda} rapido={relatorioAberto==="vendas-rapido"} fechar={()=>setRelatorioAberto("")} token={async()=>{const s=await supabase?.auth.getSession();if(!s?.data.session)throw Error("Sessão expirada");return s.data.session.access_token;}}/>}
    {relatorioAberto==="acessos"&&<HistoricoAcessos fechar={()=>setRelatorioAberto("")} token={tokenGestao}/>}
    {relatorioAberto==="conciliacao-caixa"&&<Bancos conciliacao fechar={()=>setRelatorioAberto("")} token={tokenGestao}/>}
    {relatorioAberto&&relatorioAberto!=="relatorios-estoque"&&relatorioAberto!=="despesas-mensais"&&relatorioAberto!=="conversao-embalagens"&&relatorioAberto!=="caderno"&&relatorioAberto!=="conciliacao-caixa"&&relatorioAberto!=="movimentacoes"&&!relatorioAberto.startsWith("gerencial:")&&relatorioAberto!=="dia"&&relatorioAberto!=="vendas"&&relatorioAberto!=="vendas-rapido"&&relatorioAberto!=="acessos"&&relatorioAberto!=="estoque"&&relatorioAberto!=="reposicao"&&relatorioAberto!=="validade"&&<div className="ev-product-overlay" onMouseDown={e=>{if(e.target===e.currentTarget)setRelatorioAberto("")}}><section className="ev-product-window" style={{maxWidth:900,width:"95%",background:"#fff",borderRadius:14,overflow:"hidden"}} role="dialog" aria-modal="true"><div className="ev-product-heading"><h2>{({vendas:"Relatório geral de movimentação em vendas",pendentes:"Pagamentos pendentes da empresa",balancete:"Balanço e balancete financeiro",acessos:"Histórico de acesso ao sistema",informacoes:"Informações gerais"} as Record<string,string>)[relatorioAberto]}</h2><div style={{display:"flex",gap:8}}><button onClick={()=>setRelatorioAberto("")} aria-label="Fechar">×</button></div></div><div style={{padding:20,maxHeight:"65vh",overflow:"auto"}}>{relatorioAberto==="balancete"&&<p style={{color:"#9a3412",fontSize:13}}>Demonstrativo gerencial simplificado. Não substitui balanço patrimonial ou balancete contábil.</p>}{relatorioCarregando?<p>Carregando...</p>:relatorioErro?<p role="alert">{relatorioErro}</p>:relatorioDados.length?<table style={{width:"100%",fontSize:13}}><thead><tr>{Object.keys(relatorioDados[0]).map(k=><th key={k} style={{textAlign:"left",padding:8}}>{k}</th>)}</tr></thead><tbody>{relatorioDados.map((r,i)=><tr key={i}>{Object.values(r).map((v,j)=><td key={j} style={{padding:8,borderBottom:"1px solid #ddd"}}>{String(v??"—")}</td>)}</tr>)}</tbody></table>:<p>Nenhum registro encontrado.</p>}</div></section></div>}
        {pagamentosAberto && <FormasPagamentoModal onClose={() => setPagamentosAberto(false)} />}
    {vendasLancamento&&<VendasLancamento modo={vendasLancamento} fechar={()=>setVendasLancamento("")} token={tokenGestao} empresaId={empresaId||""}/>}
    {contasAba==="pagar"&&<Boletos iniciarNovo={novaDespesaDireta} key={filtroBoletos} filtroInicial={filtroBoletos} fechar={fecharContas} token={tokenGestao} abas={<AbasContas ativa={contasAba} selecionar={setContasAba}/>}/>}
    {contasAba==="receber"&&<Crediario fechar={fecharContas} token={tokenGestao} cliente={clienteCrediario} vencidosInicial={crediarioSoVencidos} abas={<AbasContas ativa={contasAba} selecionar={setContasAba}/>}/>}
    {unidadesAbertas&&empresaId&&<UnidadesMedida empresaId={empresaId} fechar={()=>setUnidadesAbertas(false)} token={tokenGestao}/>}
    {bancosAberto&&<Bancos fechar={()=>setBancosAberto(false)} token={tokenGestao} cadastro/>}
    {lancamentosAberto&&<div className="ev-product-overlay"><section className="ev-caixa-modal ev-caixa-modal-compacto" role="dialog" aria-modal="true" aria-labelledby="ev-lancamentos-titulo" onKeyDown={e=>{if(e.key==="Escape")setLancamentosAberto(false);}}>
      <CabecalhoModalCaixa id="ev-lancamentos-titulo" titulo="Lançamento Despesas/Receitas" fechar={()=>setLancamentosAberto(false)} atalhoEsc focarAcao/>
      <div className="ev-financeiro-opcoes ev-livro-opcoes">
        <button type="button" onClick={()=>{setLancamentosAberto(false);abrirContasPagar("todos",true);}}><Icon name="file"/>Lançar despesa</button>
        <button type="button" onClick={()=>{setLancamentosAberto(false);setReceitasLancamentoDireto(true);setReceitasAberto(true);}}><Icon name="wallet"/>Lançar receita</button>
      </div>
    </section></div>}
    {receitasAberto&&<Receitas iniciarNovo={receitasLancamentoDireto} empresaId={empresaId} fechar={()=>{setReceitasAberto(false);setReceitasLancamentoDireto(false);}} token={tokenGestao}/>}
    {backupAberto && <div className="ev-product-overlay" onMouseDown={e=>{if(e.target===e.currentTarget&&!backupOcupado)setBackupAberto(false)}}><section className="ev-backup-compact" role="dialog" aria-modal="true" aria-labelledby="ev-backup-title" style={{width:"min(740px,100%)",maxHeight:"90vh",overflowY:"auto",background:"#fff",borderRadius:16,boxShadow:"0 22px 65px #05143038",color:"#112c54"}}>
      <header style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,padding:"10px 16px",background:"#0b2454",color:"#fff"}}><h2 id="ev-backup-title" style={{margin:0,fontSize:20,fontWeight:600,display:"flex",alignItems:"center",gap:10}}><Icon name="cloud" size={24}/> Backup de cadastros</h2><button type="button" aria-label="Fechar" aria-keyshortcuts="Escape" title="Fechar (Esc)" disabled={backupOcupado} onClick={()=>setBackupAberto(false)} style={{width:34,height:34,border:"1px solid #ffffff44",borderRadius:8,background:"#ffffff1c",color:"#fff",fontSize:23,cursor:backupOcupado?"not-allowed":"pointer"}}>×</button></header>
      <div style={{padding:12,display:"grid",gap:8}}><div><strong style={{fontSize:16}}>Exportação de dados da empresa</strong><p style={{margin:"6px 0 0",fontSize:13,color:"#64748b"}}>Gere uma cópia dos dados disponíveis e guarde o arquivo em um local seguro.</p></div>
      <div style={{border:"1px solid #dbe4ef",borderRadius:10,padding:10,display:"grid",gap:6,background:"#f8fafc"}}><div style={{display:"flex",justifyContent:"space-between",gap:12,fontSize:14}}><span>Formato do arquivo</span><strong>JSON</strong></div><div style={{display:"flex",justifyContent:"space-between",gap:12,fontSize:14}}><span>Tipo de exportação</span><strong>Manual</strong></div><div style={{borderTop:"1px solid #dbe4ef",paddingTop:6}}><div style={{fontSize:12,color:"#64748b"}}>Última exportação nesta sessão · data, horário e tamanho</div><strong style={{display:"block",marginTop:5,fontSize:14}}>{backupUltimo||"Nenhuma exportação realizada"}</strong></div></div>
      <div style={{border:"1px solid #dbe4ef",borderRadius:10,padding:10,display:"grid",gap:6}}><strong>Importar e restaurar backup</strong><input type="file" accept=".json,application/json" disabled={backupOcupado} onChange={e=>{setArquivoBackup(e.target.files?.[0]??null);setPreviaBackup(null);}}/><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button type="button" disabled={!arquivoBackup||backupOcupado} onClick={()=>void importarBackup(false)} style={{padding:10,border:"1px solid #cbd5e1",borderRadius:8,cursor:!arquivoBackup||backupOcupado?"not-allowed":"pointer"}}>Validar arquivo</button><button type="button" disabled={!previaBackup||backupOcupado} onClick={()=>void importarBackup(true)} style={{padding:10,border:0,borderRadius:8,background:"#0b2454",color:"white",cursor:!previaBackup||backupOcupado?"not-allowed":"pointer"}}>Restaurar cadastros</button></div>{previaBackup&&Object.entries(previaBackup).map(([t,v])=><div key={t}>{t}: {v.novos} novos · {v.existentes} existentes</div>)}</div>
      {backupMensagem&&<div role="status" style={{fontSize:13,padding:10,borderRadius:8,background:backupErro?"#fef2f2":"#ecfdf5",color:backupErro?"#991b1b":"#166534"}}>{backupMensagem}</div>}
      <div style={{padding:12,border:"1px solid #e2e8f0",borderRadius:8,fontSize:12,color:"#64748b",lineHeight:1.5}}>A exportação é parcial. A restauração recupera somente clientes e fornecedores ausentes; não altera estoque, vendas ou financeiro.</div></div>
      <footer style={{display:"flex",justifyContent:"flex-end",flexWrap:"wrap",gap:10,padding:"8px 12px",background:"#f8fafc",borderTop:"1px solid #dbe4ef"}}><button type="button" disabled={backupOcupado} onClick={()=>void exportarBackup()} style={{display:"flex",alignItems:"center",gap:8,padding:"8px 12px",border:0,borderRadius:8,background:"#0b2454",color:"#fff",fontWeight:600,opacity:backupOcupado ? 0.65 : 1,cursor:backupOcupado?"not-allowed":"pointer"}}><Icon name="cloud" size={18}/>{backupOcupado?"Exportando…":"Gerar e baixar exportação"}</button></footer>
    </section></div>}
    {relatorioAberto==="despesas-mensais" && <FinanceiroModal relatorioDespesas onClose={()=>setRelatorioAberto("")} />}
    {livroAberto && <FinanceiroModal onClose={() => setLivroAberto(false)} />}
    {livroGeralAberto && <FinanceiroModal relatorioGeral onClose={()=>setLivroGeralAberto(false)} />}
    {menuLivroAberto && <div className="ev-product-overlay" onMouseDown={e=>{if(e.target===e.currentTarget)setMenuLivroAberto(false)}}>
      <section className="ev-caixa-modal ev-caixa-modal-compacto" role="dialog" aria-modal="true" aria-labelledby="ev-livro-menu-titulo"
        onKeyDown={e=>{if(e.key==="Escape"){e.preventDefault();setMenuLivroAberto(false);}}}>
        <CabecalhoModalCaixa id="ev-livro-menu-titulo" titulo="Livro de Caixa" fechar={()=>setMenuLivroAberto(false)} atalhoEsc/>
        <div className="ev-financeiro-opcoes ev-livro-opcoes">
          <button type="button" autoFocus onClick={()=>abrirJanela("livro")}><Icon name="wallet" size={28}/>Livro Caixa Receitas</button>
          <button type="button" onClick={()=>{setMenuLivroAberto(false);setRelatorioAberto("despesas-mensais");}}><Icon name="file" size={28}/>Livro Caixa Despesas</button>
          <button type="button" onClick={()=>{setMenuLivroAberto(false);setLivroGeralAberto(true);}}><Icon name="book" size={28}/>Livro Caixa Geral</button>
        </div>
      </section>
    </div>}
    {usuariosAberto && <UsuariosModal empresaId={empresaId} onClose={()=>setUsuariosAberto(false)}/>}
    {empresaAberta && <div className="ev-product-overlay ev-empresa-overlay" ><section className="ev-empresa-window" role="dialog" aria-modal="true" aria-label="Cadastro de Informações da Empresa"><CompletarCadastro embutido onClose={()=>setEmpresaAberta(false)}/></section></div>}
    {caixaAberto && <div className="ev-product-overlay ev-caixa-overlay" onMouseDown={e=>{if(e.target===e.currentTarget)setCaixaAberto(false)}}>
      <section className="ev-caixa-window" role="dialog" aria-modal="true" aria-labelledby="ev-caixa-title">
        <div className="ev-product-heading ev-caixa-heading"><div><h2 id="ev-caixa-title"><Icon name="cash" size={24}/> Gestão de Caixa — Abertura e Fechamento</h2><p>Confira o turno, registre a contagem e consulte fechamentos anteriores.</p></div><button type="button" className="ev-product-close" onClick={()=>setCaixaAberto(false)} aria-label="Fechar janela de caixa" aria-keyshortcuts="Escape" title="Fechar (Esc)">×</button></div>
        <div className="ev-caixa-window-body"><CaixaGestao embutido supervisaoInicial={caixaNaSupervisao} /></div>
        <div className="ev-product-actions ev-caixa-footer"><span className="ev-form-hint">Fechar esta janela não encerra o turno.</span></div>
      </section>
    </div>}
    {produtosAberto && <div className="ev-product-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !cadastroAberto && !historicoAberto) setProdutosAberto(false); }}>
      <section className="ev-product-modal" role="dialog" aria-modal="true" aria-labelledby="ev-product-title">
        <div className="ev-product-heading"><div><h2 id="ev-product-title"><Icon name="box" size={24}/> Cadastro de Produtos</h2><p>Consulte e gerencie os produtos da sua empresa.</p></div><button type="button" className="ev-product-close" onClick={() => {if (!cadastroAberto && !historicoAberto) setProdutosAberto(false);}} aria-label="Fechar janela de produtos">×</button></div>
        <div className="ev-product-search"><label htmlFor="ev-product-search-input">Pesquisar produtos</label><input autoComplete="off" id="ev-product-search-input" autoFocus value={pesquisaProduto} onChange={e => (consultaProdutosSeq.current++,setProdutos([]),setSelecionado(null),setPesquisaProduto(e.target.value))} placeholder="Descrição, código, código de barras ou código do fornecedor" /></div>
        <div className="ev-product-filter-cards" aria-label="Filtrar produtos por situação">
          <button type="button" className={`ev-product-filter-card total ${filtroProdutos==="todos"?"selected":""}`} aria-pressed={filtroProdutos==="todos"} onClick={()=>setFiltroProdutos("todos")}>
            <span>Total dos produtos</span><strong>{contagemProdutos.todos?.toLocaleString("pt-BR")??"—"}</strong><small>Pesquisar em todas as situações</small>
          </button>
          <button type="button" className={`ev-product-filter-card active ${filtroProdutos==="ativos"?"selected":""}`} aria-pressed={filtroProdutos==="ativos"} onClick={()=>setFiltroProdutos("ativos")}>
            <span>Produtos ativos</span><strong>{contagemProdutos.ativos?.toLocaleString("pt-BR")??"—"}</strong><small>Filtrar a busca por ativos</small>
          </button>
          <button type="button" className={`ev-product-filter-card inactive ${filtroProdutos==="inativos"?"selected":""}`} aria-pressed={filtroProdutos==="inativos"} onClick={()=>setFiltroProdutos("inativos")}>
            <span>Produtos inativos</span><strong>{contagemProdutos.inativos?.toLocaleString("pt-BR")??"—"}</strong><small>Filtrar a busca por inativos</small>
          </button>
          <button type="button" className={`ev-product-filter-card archived ${filtroProdutos==="arquivados"?"selected":""}`} aria-pressed={filtroProdutos==="arquivados"} onClick={()=>setFiltroProdutos("arquivados")}>
            <span>Produtos arquivados</span><strong>{contagemProdutos.arquivados?.toLocaleString("pt-BR")??"—"}</strong><small>Histórico preservado; restaurar se precisar</small>
          </button>
        </div>
        <div className="ev-product-results-count" role="status" aria-live="polite">
          <span>{filtroProdutos?`Filtro aplicado: ${filtroProdutos==="todos"?"produtos ativos e inativos":filtroProdutos==="ativos"?"produtos ativos":filtroProdutos==="inativos"?"produtos inativos":"produtos arquivados"}`:"Digite para pesquisar nos produtos não arquivados"}</span>
          <span>Resultados: <strong>{carregandoProdutos?"Carregando...":erroProdutos?"—":produtosEncontrados.toLocaleString("pt-BR")}</strong></span>
        </div>
        <div className="ev-product-table-wrap"><table className="ev-product-table"><thead><tr><th>{tituloOrdenavel("codigo", "Código")}</th><th>{tituloOrdenavel("codigo_barras", "EAN / Cód. Barras")}</th><th>{tituloOrdenavel("descricao", "Descrição do item")}</th><th>{tituloOrdenavel("preco_custo", "Custo")}</th><th>{tituloOrdenavel("preco_venda", "Venda")}</th><th>{tituloOrdenavel("estoque_atual", "Estoque")}</th><th>Ações</th></tr></thead><tbody>
          {carregandoProdutos ? <tr><td colSpan={7} className="ev-product-empty">Carregando produtos...</td></tr> : erroProdutos ? <tr><td colSpan={7} className="ev-product-empty" role="alert">{erroProdutos}</td></tr> : produtosOrdenados.map(p => {
            const ean=eanProdutoBusca(p), variacao=descricaoVariacao(p), arquivado=Boolean(p.arquivado_em), inativo=arquivado||!p.ativo||p.grade_variacao?.ativo===false;
            const selecionadoEstaLinha=selecionado?.id===p.id&&(!p.grade_variacao||selecionado.grade_variacao?.id===p.grade_variacao.id);
            return <tr key={p.grade_variacao?`grade:${p.grade_variacao.id}`:`produto:${p.id}`} className={`ev-product-row ${selecionadoEstaLinha ? "ev-product-selected" : ""}`} onClick={() => setSelecionado(p)} onDoubleClick={(event) => { if ((event.target as HTMLElement).closest("button")) return; abrirEdicao(p); }} title={p.grade_variacao?`Variação ${variacao||"da grade"} · dois cliques para editar o cadastro principal`:"Clique para selecionar; dois cliques para editar o produto"}>
              <td>{p.codigo}</td>
              <td className="ev-ean-cell">{ean ? <span className="ev-ean-actions"><button type="button" className="ev-ean-link" title="Abrir cadastro do produto" onClick={e=>{e.stopPropagation();abrirEdicao(p)}}>{ean}</button><button type="button" className="ev-ean-copy" title="Copiar código de barras" aria-label={`Copiar EAN ${ean}`} onClick={async e=>{e.stopPropagation();try{await navigator.clipboard.writeText(ean);setAviso("Código de barras copiado.")}catch{setAviso("Não foi possível copiar o código de barras.")}}}>Copiar</button></span> : <span className="ev-ean-empty">—</span>}</td>
              <td>{inativo ? <span className="ev-product-inactive">{p.descricao} ({arquivado?"Arquivado":"Inativo"})</span> : p.descricao}{p.tem_grade&&<small className="ev-product-grade-tag">(GRADE)</small>}{p.grade_variacao&&<small style={{display:"block",color:"#405674",fontWeight:600}}>{variacao||"Variação sem descrição"}</small>}{!!p.fornecedores_busca?.length&&<small style={{display:"block",color:"#526881"}}>{p.fornecedores_busca.join(" · ")}</small>}</td>
              <td>{moeda(p.preco_custo)}</td><td>{moeda(p.preco_venda)}</td><td className="ev-stock-cell">{estoqueProdutoBusca(p)}</td>
              <td className="ev-actions-cell"><button type="button" className="ev-history-link" onClick={() => void abrirHistorico(p)}>Histórico</button></td>
            </tr>;
          })}
          {!carregandoProdutos && !erroProdutos && !produtosOrdenados.length && <tr><td colSpan={7} className="ev-product-empty"><Icon name="box" size={32}/><strong>{pesquisaProduto.trim()?"Nenhum produto encontrado":"Informe um produto para pesquisar"}</strong><span>{pesquisaProduto.trim()?"Confira o texto ou a situação selecionada nos cartões.":"Os cartões filtram os resultados depois que você pesquisar."}</span></td></tr>}
        </tbody></table></div>
        <div className="ev-product-actions"><div className="ev-product-actions-left"><button type="button" className="ev-product-novo" onClick={abrirNovo} disabled={!empresaId}>+ Novo (F2)</button><button type="button" className="ev-product-editar" onClick={() => abrirEdicao()} disabled={!selecionado || apagando}>Editar (F4)</button><button type="button" className={selecionado?.arquivado_em?"ev-product-novo":"ev-saida-dinheiro"} title={selecionado?.arquivado_em?"Restaurar produto":"Arquivar produto e manter o histórico financeiro"} onClick={() => void alterarArquivoProduto()} disabled={!selecionado || apagando}>{apagando ? "Aguarde..." : selecionado?.arquivado_em?"Restaurar (Del)":"Arquivar (Del)"}</button></div><button type="button" className="ev-product-dismiss" onClick={() => setProdutosAberto(false)}>Fechar</button></div>
      </section>
    </div>}
    {(produtosAberto || origemXml) && cadastroAberto && <div data-xml-link-dialog={origemXml?"true":undefined} className="ev-product-overlay ev-form-overlay" style={origemXml?{zIndex:10001}:undefined}>
      <section className={abaProduto === "grade" ? "ev-form-modal ev-grade-modal" : "ev-form-modal"} role="dialog" aria-modal="true" aria-labelledby="ev-form-title">
        <div className="ev-product-heading"><div><h2 id="ev-form-title"><Icon name="box" size={23}/> {editandoId ? "Editar Produto" : "Novo Produto"}</h2><p>{editandoId ? "Altere os dados comerciais do produto." : "Preencha os dados do produto para cadastrar na empresa."}</p></div><button type="button" className="ev-product-close" onClick={() => {origemXml?.onCancel();setCadastroAberto(false);setOrigemXml(null);}} aria-label="Cancelar cadastro">×</button></div>
        <div className="ev-product-form-tabs"><button type="button" className={abaProduto === "dados" ? "active" : ""} onClick={() => setAbaProduto("dados")}>Dados básicos</button><button type="button" className={abaProduto === "grade" ? "active" : ""} onClick={() => setAbaProduto("grade")}>Grade Flexível</button><button type="button" className={abaProduto === "fornecedores" ? "active" : ""} onClick={() => setAbaProduto("fornecedores")}>Fornecedores</button></div>
        <div className="ev-form-content" style={{display:abaProduto === "fornecedores"?"block":"none"}}>{editandoId ? <ProdutoFornecedores empresaId={empresaId} produtoId={editandoId} /> : <div className="ev-grade-notice">{origemXml ? <>Fornecedor da NF-e vinculado ao salvar. Código: <strong>{origemXml.codigo}</strong></> : <>Salve primeiro o produto em <strong>Dados básicos</strong> (F12). Depois abra a edição para vincular os fornecedores.</>}</div>}</div><div className="ev-form-content" style={{display:abaProduto === "grade"?"block":"none"}}>{editandoId ? <GradeProduto key={editandoId} empresaId={empresaId} produtoId={editandoId} codigoProduto={produtos.find(p => p.id === editandoId)?.codigo_barras ?? null} onCodigoProduto={atualizarCodigoDaGrade} /> : <div className="ev-grade-notice">Salve primeiro o produto em <strong>Dados básicos</strong> (F12). Depois selecione-o, pressione F4 e abra a aba Grade flexível para adicionar as variações.</div>}</div><form hidden={abaProduto !== "dados"} style={{display:abaProduto === "dados"?undefined:"none"}} onSubmit={salvarProduto} className="ev-form-content" id="ev-new-product-form" onKeyDownCapture={e => { if (e.key !== "Enter") return; e.preventDefault(); e.stopPropagation(); if (e.target instanceof HTMLInputElement && e.target.name === "codigo_barras") e.currentTarget.querySelector<HTMLInputElement>('input[name="descricao"]')?.focus(); }}>
          <div className="ev-form-grid">
            <label className="ev-wide">Descrição do produto *<input required maxLength={200} name="descricao" value={formProduto.descricao} onChange={e => setFormProduto(f => ({...f, descricao:e.target.value}))} autoFocus /></label>
            <label>Código de barras (EAN/GTIN)<input maxLength={40} name="codigo_barras" value={formProduto.codigo_barras} onChange={e => setFormProduto(f => ({...f, codigo_barras:e.target.value}))} /></label>
            <label>Unidade<select value={formProduto.unidade} onChange={e => setFormProduto(f => ({...f, unidade:e.target.value}))}>{Array.from(new Set(["UN","CX","KG","G","LT","ML","PCT","PAR","M","M2",formProduto.unidade])).map(u => <option key={u}>{u}</option>)}</select></label>
            {origemXml&&<div className="ev-wide" style={{display:"flex",alignItems:"center",justifyContent:"flex-end",gap:8,minHeight:24}}><span style={{fontSize:13,fontWeight:600}}>Considerar ST no custo</span><button type="button" role="switch" aria-label="Considerar ST no custo gerencial" aria-checked={formProduto.preco_custo_st.trim()!==""} onClick={()=>{setFormErro("");setFormProduto(f=>({...f,preco_custo_st:f.preco_custo_st.trim()!==""?"":f.preco_custo}));}} style={{position:"relative",display:"inline-flex",alignItems:"center",width:42,minWidth:42,maxWidth:42,height:24,minHeight:24,padding:3,border:0,borderRadius:12,background:formProduto.preco_custo_st.trim()!==""?"#16834b":"#9ca3af",cursor:"pointer",boxSizing:"border-box"}}><span aria-hidden="true" style={{display:"block",width:18,height:18,borderRadius:"50%",background:"#fff",transform:formProduto.preco_custo_st.trim()!==""?"translateX(18px)":"translateX(0)",transition:"transform 150ms ease"}}/></button></div>}<div className="ev-wide" style={{display:"grid",gridTemplateColumns:origemXml&&!formProduto.preco_custo_st.trim()?"repeat(2,minmax(0,1fr))":"repeat(3,minmax(0,1fr))",gap:12}}><label>Custo (R$)<NumericInput decimalSeparator="." type="number" min="0" step="0.01" required value={formProduto.preco_custo} disabled={Boolean(editandoId)} onChange={e => setFormProduto(f => ({...f, preco_custo:e.target.value}))} /></label>
            {(!origemXml||formProduto.preco_custo_st.trim()!=="")&&<label>Custo com ST (R$)<NumericInput decimalSeparator="." type="number" min="0" step="0.01" placeholder="Não informado" disabled={Boolean(editandoId)} value={formProduto.preco_custo_st} onChange={e=>setFormProduto(f=>({...f,preco_custo_st:e.target.value}))}/></label>}<label>Valor de venda (R$)<NumericInput decimalSeparator="." type="number" min="0" step="0.01" required value={formProduto.preco_venda} onChange={e => setFormProduto(f => ({...f, preco_venda:e.target.value}))} /></label>
            </div><label>Estoque atual {editandoId ? "(editável)" : "(inicial: 0)"}<NumericInput scale={3} decimalSeparator="." type="number" min="0" step="0.001" value={formProduto.estoque_atual} disabled={!editandoId} onChange={e => setFormProduto(f => ({...f, estoque_atual:e.target.value}))} title={editandoId ? "Informe a quantidade real e pressione F12" : "No novo produto o estoque começa em zero"} /></label>
            <label>Vencimento<input type="date" value={vencimento} disabled={!editandoId} onChange={e=>setVencimento(e.target.value)} title="Informe a validade das unidades ainda sem lote cadastrado" />{editandoId && <small>{(estoqueDados?.lotes||[]).filter(l=>l.produto_id===editandoId).map(l=>`${l.validade.split('-').reverse().join('/')} (${l.quantidade} un.)`).join(' · ') || 'Opcional — unidades sem validade cadastrada'}</small>}</label>
            <label className="ev-active-label">Situação <span><input type="checkbox" checked={formProduto.ativo} onChange={e => setFormProduto(f => ({...f, ativo:e.target.checked}))} /> {formProduto.ativo ? "Ativo" : "Inativo"}</span></label>
          </div>
          {formErro && <div className="ev-error" role="alert">{formErro}</div>}
        </form>
        <div className="ev-product-actions"><span className="ev-form-hint">{abaProduto === "grade" ? "Custo e preço de venda definidos no produto principal" : "* Campo obrigatório · Código interno gerado automaticamente"}</span><div className="ev-product-actions-left"><button type="button" onClick={() => {origemXml?.onCancel();setCadastroAberto(false);setOrigemXml(null);}} disabled={salvandoProduto}>Cancelar</button>{abaProduto === "fornecedores" && editandoId&&<button type="submit" form="ev-fornecedor-produto-form" className="ev-save-product">Salvar</button>}{abaProduto === "grade" && editandoId && <button type="submit" form="ev-grade-form" className="ev-save-product">Salvar grade</button>}{abaProduto === "dados" && <button type="submit" form="ev-new-product-form" id="ev-save-product-submit" className="ev-save-product" disabled={salvandoProduto}>{salvandoProduto ? "Salvando..." : "Salvar (F12)"}</button>}</div></div>
      </section>
    </div>}
    {produtosAberto && historicoAberto && selecionado && <div className="ev-product-overlay ev-form-overlay">
      <section className="ev-form-modal ev-history-modal" role="dialog" aria-modal="true" aria-labelledby="ev-history-title">
        <div className="ev-product-heading"><div><h2 id="ev-history-title"><Icon name="box" size={23}/> Histórico — {selecionado.descricao}</h2><p>Entradas e saídas separadas. O custo da última compra aparece em destaque.</p></div><button type="button" className="ev-product-close" onClick={() => setHistoricoAberto(false)}>×</button></div>
        <div className="ev-history-body">
          <div className="ev-history-summary"><div><small>Último custo sem ST</small><strong>{ultimaCompra?.custo_unitario == null ? "—" : moeda(ultimaCompra.custo_unitario)}</strong></div><div><small>Último custo com ST</small><strong>{ultimaCompra?.custo_unitario_st == null ? "—" : moeda(ultimaCompra.custo_unitario_st)}</strong></div><div><small>Estoque atual</small><strong>{produtos.find(p=>p.id===selecionado.id)?.estoque_atual ?? selecionado.estoque_atual}</strong></div></div>
          <div className="ev-history-tabs">{([ ["entrada","Entradas"],["saida","Saídas"],["estorno","Estornos"] ] as const).map(([aba,titulo])=><button key={aba} type="button" className={abaHistorico===aba?"active":""} onClick={()=>setAbaHistorico(aba)}>{titulo}</button>)}{abaHistorico==="entrada" && <label style={{display:"flex",alignItems:"center",gap:6,marginLeft:"auto",fontSize:13,cursor:"pointer"}}><input type="checkbox" checked={exibirEstornadas} onChange={e=>setExibirEstornadas(e.target.checked)}/> Exibir movimentações estornadas</label>}</div>
          {movErro && <p role="alert" style={{color:"#a12626"}}>{movErro}</p>}
          <div className="ev-history-list"><table className="ev-product-table"><thead><tr><th>Data</th><th>Quantidade</th><th>{abaHistorico==="entrada"?"Custo unitário":"Motivo"}</th><th>Custo com ST</th><th>Nota fiscal</th><th>Situação</th></tr></thead><tbody>{linhasHistorico.map(m=><tr key={m.id} className="ev-product-row"><td>{new Date(m.created_at).toLocaleString("pt-BR")}</td><td>{m.quantidade}</td><td>{m.tipo==="entrada"?(m.custo_unitario==null?"—":moeda(m.custo_unitario)):(m.motivo??"Saída")}</td><td>{m.custo_unitario_st==null?"—":moeda(m.custo_unitario_st)}</td><td>{m.numero_nota||"—"}</td><td style={{color:estornadas.has(m.id)||abaHistorico==="estorno"?"#a12626":"#166534",fontWeight:600}}>{estornadas.has(m.id)?"Estornada":abaHistorico==="estorno"?"Estorno":m.tipo==="entrada"?"Válida":"Saída"}</td></tr>)}{!linhasHistorico.length&&<tr><td colSpan={6} className="ev-product-empty">{carregandoHistorico?"Carregando histórico...":movErro?"Consulta indisponível.":"Nenhuma movimentação registrada."}</td></tr>}</tbody></table></div>
          <p className="ev-history-readonly">Histórico somente para consulta. Entradas estornadas ficam ocultas por padrão e não compõem o último custo. Estornos são exibidos separadamente das saídas.</p>
        </div>
        <div className="ev-product-actions"><span className="ev-form-hint">O estoque é atualizado automaticamente após cada movimentação.</span><button type="button" onClick={() => setHistoricoAberto(false)}>Fechar</button></div>
      </section>
    </div>}
    {clientesAberto && <ClientesModal empresaId={empresaId} onClose={()=>setClientesAberto(false)} onCrediario={cliente=>{setClientesAberto(false);setClienteCrediario(cliente);setContasAba("receber");}} />}
    {fornecedoresAberto && <FornecedoresModal empresaId={empresaId} onClose={() => setFornecedoresAberto(false)} />}
    {despesasAberto && <DespesasModal empresaId={empresaId} onClose={() => setDespesasAberto(false)} />}
    {menuNotasAberto && <div className="ev-product-overlay" onMouseDown={e=>{if(e.target===e.currentTarget)setMenuNotasAberto(false)}}><section className="ev-caixa-modal ev-caixa-modal-compacto" role="dialog" aria-modal="true" aria-labelledby="ev-notas-menu-titulo">
      <CabecalhoModalCaixa id="ev-notas-menu-titulo" titulo="Notas Fiscais" fechar={()=>setMenuNotasAberto(false)} focarAcao/>
      <div className="ev-financeiro-opcoes">
        <button type="button" onClick={()=>abrirJanela("xml")}>Importar XML de entrada</button>
        <button type="button" onClick={()=>abrirJanela("entradas")}>Consultar notas de entrada</button>
        <button type="button" onClick={()=>{setMenuNotasAberto(false);setNotasSefazAberto(true);}}>Notas recebidas da SEFAZ</button>
      </div>
    </section></div>}
    {notasEntradaAbertas && <NotasEntradaModal empresaId={empresaId} onClose={()=>setNotasEntradaAbertas(false)} />}
    {configuracoesAbertas && <ConfiguracoesVendas token={tokenGestao} fechar={()=>setConfiguracoesAbertas(false)}/>}
    {certificadoAberto && <CertificadoDigital token={tokenGestao} fechar={()=>setCertificadoAberto(false)}/>}
    {notasSefazAberto && <NotasSefaz token={tokenGestao} fechar={()=>setNotasSefazAberto(false)} abrir={arquivo=>{setXmlSefaz(arquivo);setNotasSefazAberto(false);setImportacaoXmlAberta(true);}}/>}
    {importacaoXmlAberta && <ImportarXmlModal arquivoInicial={xmlSefaz} onCadastrar={(dados,onSaved,onCancel)=>{setOrigemXml({fornecedorId:dados.fornecedorId,codigo:dados.codigo,onSaved,onCancel});setEditandoId(null);setAbaProduto("dados");setVencimento("");setFormErro("");setFormProduto({...formInicial,descricao:dados.descricao,codigo_barras:dados.ean,unidade:dados.unidade,preco_custo:dados.custo,preco_custo_st:dados.custoSt});setCadastroAberto(true);}} onClose={() => {setImportacaoXmlAberta(false);setXmlSefaz(undefined);}} />}
    <style jsx global>{`
      .ev-kpis[hidden],.ev-bottom-grid[hidden],.ev-painel-pendencias[hidden]{display:none!important}.ev-painel-olho{display:grid;place-items:center;width:38px;height:36px;border:1px solid #cbd8e8;border-radius:8px;background:white;color:#10264c;cursor:pointer}.ev-valor-oculto{letter-spacing:.18em;white-space:nowrap}
      .ev-company.ev-company-link{color:inherit;font:inherit;cursor:pointer;text-align:left}
      .ev-company.ev-company-link:hover:not(:disabled){background:#ffffff26}
      .ev-company.ev-company-link:focus-visible{outline:2px solid #a3c9fa;outline-offset:3px}
      .ev-company.ev-company-link:disabled{cursor:default}
      .ev-livro-opcoes button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;min-height:96px}
      .ev-livro-opcoes button:focus-visible{outline:2px solid #1765d5;outline-offset:2px}
      /* A janela sempre acima do menu superior; mesmo enquadramento do Cadastro de Clientes. */
      .ev-dashboard .ev-product-overlay{z-index:2500!important}.ev-dashboard .ev-product-overlay[data-xml-link-dialog]{z-index:10001!important}
      .ev-dashboard .ev-product-overlay.ev-empresa-overlay{z-index:2550!important}
      .ev-dashboard .ev-empresa-window,.ev-dashboard .ev-product-modal,.ev-dashboard .ev-caixa-window{width:min(1100px,calc(100vw - 36px));height:min(700px,calc(100dvh - 40px));max-height:calc(100dvh - 40px);border-radius:16px!important;overflow:hidden!important;box-shadow:0 24px 65px #06152c55!important}
      .ev-dashboard .ev-product-heading{background:#0b2454!important;color:#fff!important;border-radius:16px 16px 0 0!important}
      .ev-dashboard .ev-product-heading h2,.ev-dashboard .ev-product-heading p{color:#fff!important}
      .ev-dashboard .ev-product-heading p{color:#dce7fa!important}
      .ev-dashboard .ev-empresa-window .screen-embedded{height:100%!important;min-height:0!important;padding:0!important;margin:0!important;background:#fff!important;display:flex!important;align-items:stretch!important}
      .ev-dashboard .ev-empresa-window .screen-embedded>.panel{width:100%!important;max-width:none!important;height:100%!important;min-height:0!important;margin:0!important;padding:0!important;display:flex!important;flex-direction:column!important;overflow:hidden!important;border-radius:16px!important;box-shadow:none!important}
      .ev-dashboard .ev-empresa-window .company-modal-head{height:auto!important;min-height:92px!important;flex-shrink:0!important;background:#0b2454!important;color:#fff!important;padding:18px 22px!important;display:flex!important;align-items:center!important;justify-content:space-between!important;border-radius:16px 16px 0 0!important}
      .ev-dashboard .ev-empresa-window .company-modal-head strong{font-size:21px!important;color:#fff!important}
      .ev-dashboard .ev-empresa-window .company-inner{min-height:0!important;flex:1!important;overflow:hidden!important;display:flex!important;flex-direction:column!important}
      .ev-dashboard .ev-empresa-window .company-content{min-height:0!important;flex:1!important;overflow-y:auto!important;padding:20px 24px!important}
      .ev-dashboard .ev-empresa-window .company-modal-footer{flex-shrink:0!important;background:#fff!important;border-top:1px solid #dce5f0!important;padding:15px 22px!important;display:flex!important;align-items:center!important;justify-content:space-between!important}
      @media(max-width:650px){.ev-dashboard .ev-empresa-window,.ev-dashboard .ev-product-modal,.ev-dashboard .ev-caixa-window{width:calc(100vw - 16px)!important;height:calc(100dvh - 16px)!important;max-height:calc(100dvh - 16px)!important}}
      .ev-empresa-overlay{z-index:1250}.ev-empresa-window{width:min(920px,100%);height:min(790px,calc(100dvh - 40px));max-height:calc(100dvh - 40px);background:#fff;border-radius:16px;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 25px 70px #06152c66;isolation:isolate}
      .ev-toolbar-scroll button{display:grid!important;grid-template-rows:30px 20px 16px;justify-items:center;align-content:center;gap:6px!important;min-height:100px!important}.ev-toolbar-scroll button>span{white-space:nowrap}.ev-toolbar-scroll button>small{align-self:center}
      .ev-kpis.ev-kpis-real{grid-template-columns:repeat(3,minmax(0,1fr))}.ev-kpi-action{display:flex;align-items:center;text-align:left;gap:14px;background:#fff;border:1px solid #dbe4f1;border-radius:14px;padding:18px;min-height:110px;color:#10234b;cursor:pointer;min-width:0}.ev-kpi-action>div{display:grid;gap:6px;min-width:0}.ev-kpi-action div>span{font-size:14px;font-weight:700}.ev-kpi-action:hover{border-color:#1765d5;background:#f8fbff}.ev-kpi-action:focus-visible{outline:2px solid #1765d5}.ev-kpi-action strong{overflow-wrap:anywhere}.ev-recent-row{display:grid;grid-template-columns:1fr 3fr 1fr;gap:10px;padding:12px 13px;border-top:1px solid #e0e7f0;font-size:13px}.ev-recent-row span:last-child{text-align:right;white-space:nowrap}.ev-alert-real{display:grid;gap:10px;padding-top:14px}.ev-alert-real>button{border:1px solid #dbe4f1;background:#f7faff;color:#10234b;border-radius:8px;padding:12px;text-align:left;cursor:pointer}.ev-alert-real>button:hover{border-color:#1765d5}@media(max-width:1100px){.ev-kpis.ev-kpis-real{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:650px){.ev-kpis.ev-kpis-real{grid-template-columns:1fr}}
      .ev-toolbar-hotkey{font-size:10px;color:#3865a1;background:#edf4ff;border-radius:5px;padding:2px 6px;line-height:1.2}.ev-toolbar-scroll button:hover .ev-toolbar-hotkey{background:#dcecff}
      .ev-caixa-overlay{z-index:1005}.ev-caixa-window{width:min(1020px,100%);height:min(790px,calc(100dvh - 36px));display:flex;flex-direction:column;background:#fff;border-radius:15px;overflow:hidden;box-shadow:0 30px 80px #06152c66}.ev-caixa-heading{flex-shrink:0;background:#fff}.ev-caixa-window-body{flex:1;min-height:0;overflow-y:auto;background:#f7f9fd}.ev-caixa-footer{flex-shrink:0;background:white}.ev-caixa-window button{cursor:pointer}.ev-caixa-window button:disabled{cursor:not-allowed}@media(max-width:650px){.ev-caixa-window{height:calc(100dvh - 16px)}.ev-caixa-heading h2{font-size:17px}}
      .ev-seletor-relatorio-vendas{display:grid;gap:5px;max-width:330px;margin-bottom:8px;font-size:13px;font-weight:700}.ev-seletor-relatorio-vendas select{padding:6px 10px;border:1px solid #c3d0e2;border-radius:8px;background:white;color:#10264c;font:inherit}
      .ev-tabs{overflow:visible!important;flex-wrap:wrap;position:relative;z-index:1100}
      .ev-tabs .ev-cadastros-menu{max-height:65dvh;overflow:auto}
      .ev-busca-sistema{position:relative;margin-inline-start:auto;flex:0 1 260px;min-width:210px;padding:6px 0}
      .ev-busca-sistema label{display:flex;align-items:center;gap:8px;min-height:38px;padding:0 10px;border:1px solid #becde4;border-radius:8px;background:#f5f8fc;color:#234979}
      .ev-busca-sistema label:focus-within{outline:2px solid #0866d9;outline-offset:2px}
      .ev-busca-sistema input{width:100%;min-width:0;border:0;outline:none!important;background:transparent;color:#10264c;font:inherit}
      .ev-busca-sistema-resultados{position:absolute;z-index:1250;top:100%;right:0;width:max(100%,300px);max-width:calc(100vw - 24px);max-height:min(420px,55dvh);overflow:auto;background:white;border:1px solid #cbd9ed;border-radius:10px;box-shadow:0 12px 28px #10264c26;padding:5px}
      .ev-busca-sistema-status{display:block;padding:7px 10px;font-size:12px;color:#526681}
      .ev-tabs .ev-busca-sistema-resultados button{display:flex;align-items:center;gap:10px;width:100%;text-align:left;padding:8px 10px;border:0;border-radius:6px;white-space:normal;color:#10264c}
      .ev-busca-sistema-resultados button:is(:hover,:focus-visible){background:#eaf2ff}
      .ev-busca-sistema-resultados small{display:block;margin-top:2px;font-weight:400;color:#526681}
      @media(max-width:700px){.ev-busca-sistema{order:-1;flex:1 0 100%;min-width:0;margin:0}.ev-busca-sistema-resultados{right:auto;left:0}}
      @media(max-width:1100px){.ev-tabs .ev-cadastros-anchor{position:static}.ev-tabs .ev-cadastros-menu{left:8px;right:8px;width:auto}}.ev-cadastros-anchor{position:relative;flex:0 0 auto}.ev-cadastros-menu{position:absolute;top:100%;left:0;z-index:1200;width:min(390px,calc(100vw - 20px));background:#fff;border:1px solid #cbd8e8;border-radius:0 0 12px 12px;box-shadow:0 18px 45px #071c3c36;padding:7px;display:flex;flex-direction:column}.ev-tabs .ev-cadastros-menu button{border:0!important;background:#fff!important;color:#1c3658!important;display:flex;align-items:center;gap:12px;width:100%;text-align:left;white-space:normal;padding:12px 11px;border-radius:7px;font-size:13px;font-weight:600;cursor:pointer}.ev-tabs .ev-cadastros-menu button:hover,.ev-tabs .ev-cadastros-menu button:focus-visible{background:#eaf2ff!important;color:#0b2454!important}.ev-cadastros-icone{width:24px;color:#1d518f;font-size:19px;text-align:center;flex-shrink:0}.ev-cadastros-menu small{font-size:10px;color:#8291a5;margin-left:auto;white-space:nowrap}@media(max-width:580px){.ev-cadastros-menu small{display:none}}
       .ev-product-count{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px 16px;margin:0 22px 10px;padding:9px 13px;border:1px solid #dce5f0;border-radius:9px;background:#f6f9fe;color:#344761;font-size:12px;font-weight:600}.ev-product-count strong{color:#0b2454;font-size:14px;font-variant-numeric:tabular-nums}
      .ev-product-filter-cards{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:0 22px 10px}.ev-product-filter-card{min-width:0;min-height:94px;display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:4px;padding:12px 16px;border:1px solid #dce5f0;border-left:5px solid #1d5fae;border-radius:10px;background:#f5f8fd;color:#17345b;text-align:left;cursor:pointer;transition:transform .15s ease,box-shadow .15s ease,border-color .15s ease}.ev-product-filter-card span{font-size:12px;font-weight:700;color:#536783}.ev-product-filter-card strong{font-size:25px;line-height:1.1;font-variant-numeric:tabular-nums}.ev-product-filter-card small{font-size:11px;color:#71819a}.ev-product-filter-card.active{border-left-color:#16834b;background:#f1faf4}.ev-product-filter-card.active strong{color:#16834b}.ev-product-filter-card.inactive{border-left-color:#c52b23;background:#fff5f4}.ev-product-filter-card.inactive strong{color:#b42318}.ev-product-filter-card.selected{border-color:#286fc1;box-shadow:0 0 0 3px #2875d51f,0 7px 18px #10234b12;transform:translateY(-1px)}.ev-product-filter-card.active.selected{border-color:#16834b}.ev-product-filter-card.inactive.selected{border-color:#c52b23}.ev-product-filter-card.archived{border-left-color:#7256ad;background:#f6f3ff}.ev-product-filter-card.archived strong{color:#7256ad}.ev-product-filter-card.archived.selected{border-color:#7256ad}.ev-product-filter-card:hover{box-shadow:0 5px 15px #10234b16}.ev-product-filter-card:focus-visible{outline:3px solid #6eafff;outline-offset:2px}.ev-product-results-count{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:0 22px 10px;color:#63758e;font-size:11px}.ev-product-results-count strong{color:#0b2454;font-size:13px;font-variant-numeric:tabular-nums}@media(max-width:900px){.ev-product-filter-cards{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:620px){.ev-product-filter-cards{grid-template-columns:1fr;gap:8px}.ev-product-filter-card{min-height:78px}.ev-product-search{padding-bottom:12px}}
      .ev-product-form-tabs{display:flex;gap:8px;padding:12px 22px 0;border-bottom:1px solid #e0e7f0}.ev-product-form-tabs button{border:0;background:transparent;padding:10px 14px;border-bottom:3px solid transparent;color:#344761;cursor:pointer;font-weight:700}.ev-product-form-tabs button.active{border-color:#1765d5;color:#0b2454}.ev-grade-notice{background:#eff5fd;border-radius:8px;padding:18px;line-height:1.7;font-size:13px;color:#344761}
      .ev-grade-modal{width:min(960px,100%)}.ev-grade-modal .ev-product-form-tabs{flex-wrap:wrap}
      .ev-product-table .ev-product-inactive{color:#b42318;font-weight:700}
      .ev-product-table th:nth-child(5){text-align:right}.ev-product-table th:nth-child(6){text-align:center!important}.ev-product-table-wrap>.ev-product-table thead th:last-child{text-align:center!important}.ev-product-table-wrap>.ev-product-table tbody td:last-child{text-align:center!important}.ev-stock-cell{text-align:right!important;white-space:nowrap}.ev-actions-cell{text-align:center!important;white-space:nowrap}.ev-actions-cell .ev-history-link{margin-left:0}.ev-product-selected{background:#e6f1ff!important;outline:1px solid #b5d3fc}.ev-product-row{cursor:pointer}.ev-history-readonly{font-size:12px;color:#60728a;background:#f3f7fd;padding:12px;border-radius:8px}.ev-history-link{margin-left:12px;padding:5px 8px;border:1px solid #bcd0ed;border-radius:6px;background:#eef5ff;color:#164d98;cursor:pointer;font-size:11px}.ev-active-label span{display:flex;align-items:center;gap:8px;font-size:14px}.ev-active-label input{width:auto!important}.ev-history-modal{width:min(850px,100%)}.ev-history-body{padding:18px;overflow:auto;display:flex;flex-direction:column;gap:14px}.ev-history-summary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:12px}.ev-history-tabs{flex-wrap:wrap}.ev-history-list td:nth-child(2),.ev-history-list th:nth-child(2){text-align:center}.ev-history-list td:last-child{white-space:nowrap;text-align:center}.ev-history-list td:nth-child(3){overflow-wrap:anywhere}.ev-history-list th{white-space:nowrap}.ev-history-summary>div{background:#f0f5fc;padding:15px;border-radius:10px;display:flex;flex-direction:column;gap:7px}.ev-history-summary small{color:#64748b}.ev-history-summary strong{font-size:23px}.ev-history-tabs{display:flex;gap:10px}.ev-history-tabs button{border:1px solid #cdd8e7;background:white;padding:10px 20px;border-radius:8px;cursor:pointer}.ev-history-tabs button.active{background:#0b2454;color:white}.ev-history-list{max-height:220px;overflow:auto;border:1px solid #dce5f0;border-radius:8px}.ev-history-list .ev-product-table td{padding:10px}.ev-movement-form{border-top:1px solid #dce5f0;padding-top:14px;display:flex;flex-direction:column;gap:13px}.ev-movement-form>button{align-self:flex-end;border:0;border-radius:8px;padding:11px 16px;cursor:pointer}.ev-product-overlay.ev-form-overlay{z-index:1010}.ev-form-modal{width:min(760px,100%);max-height:calc(100dvh - 35px);background:white;border-radius:15px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 30px 80px #06152c66}.ev-form-content{overflow:auto;padding:22px}.ev-form-grid{display:grid;grid-template-columns:1fr 1fr;gap:17px}.ev-form-grid label{font-size:12px;font-weight:700;color:#344761;display:flex;flex-direction:column;gap:7px}.ev-form-grid input,.ev-form-grid select{width:100%;border:1px solid #cbd8e8;border-radius:8px;padding:11px 12px;font-size:14px;color:#10234b;background:white}.ev-form-grid input:focus,.ev-form-grid select:focus{outline:2px solid #a3c9fa}.ev-form-modal{font-family:Arial,Helvetica,sans-serif;color:#111827}.ev-form-grid label{color:#111827;font-size:13px;font-weight:800}.ev-form-grid input,.ev-form-grid select{min-height:42px;font-size:14px;font-weight:600;color:#111827;border-color:#aabfdc}.ev-form-grid input:focus,.ev-form-grid select:focus{outline:2px solid #1765d5;outline-offset:1px}.ev-form-modal .ev-product-heading h2{color:#0b2454;font-weight:800}.ev-wide{grid-column:1/-1}.ev-save-product{background:#0b2454!important;color:white!important}.ev-form-hint{font-size:11px;color:#64748b}.ev-product-row td{padding:11px 12px;border-bottom:1px solid #e7edf5}.ev-product-row td:nth-child(n+4){text-align:right}@media(max-width:580px){.ev-form-grid{grid-template-columns:1fr}.ev-form-modal{max-height:calc(100dvh - 16px)}.ev-form-content{padding:14px}.ev-form-hint{display:none}}
      .ev-product-overlay{position:fixed;inset:0;z-index:1000;background:#07162f9c;display:flex;align-items:center;justify-content:center;padding:20px}.ev-product-modal{width:min(940px,100%);height:min(690px,calc(100dvh - 40px));background:#fff;border-radius:15px;box-shadow:0 30px 80px #06152c66;display:flex;flex-direction:column;overflow:hidden}.ev-product-heading{padding:19px 22px;border-bottom:1px solid #dce5f0;display:flex;justify-content:space-between;align-items:flex-start;gap:12px}.ev-product-heading h2{font-size:21px;display:flex;align-items:center;gap:10px;margin:0}.ev-product-heading p{font-size:13px;color:#64748b;margin:7px 0 0}.ev-product-close{border:0;background:#edf3fa;color:#18365f;border-radius:8px;width:34px;height:34px;font-size:24px;cursor:pointer}.ev-product-search{padding:18px 22px;display:flex;flex-direction:column;gap:7px}.ev-product-search label{font-size:12px;font-weight:700}.ev-product-search input{width:100%;border:1px solid #cbd8e8;border-radius:9px;padding:12px 14px;font-size:14px;outline:none}.ev-product-search input:focus{border-color:#1674e5;box-shadow:0 0 0 3px #1674e51f}.ev-product-table-wrap{margin:0 22px;flex:1;min-height:0;overflow:auto;border:1px solid #dce5f0;border-radius:9px}.ev-product-table{width:100%;border-collapse:collapse;text-align:left;font-size:13px}.ev-product-table-wrap>.ev-product-table{table-layout:fixed}.ev-product-table-wrap>.ev-product-table{min-width:980px}.ev-product-table-wrap>.ev-product-table th:nth-child(1),.ev-product-table-wrap>.ev-product-table td:nth-child(1),.ev-product-table-wrap>.ev-product-table th:nth-child(2),.ev-product-table-wrap>.ev-product-table td:nth-child(2),.ev-product-table-wrap>.ev-product-table th:nth-child(4),.ev-product-table-wrap>.ev-product-table td:nth-child(4),.ev-product-table-wrap>.ev-product-table th:nth-child(5),.ev-product-table-wrap>.ev-product-table td:nth-child(5),.ev-product-table-wrap>.ev-product-table th:nth-child(6),.ev-product-table-wrap>.ev-product-table td:nth-child(6){text-align:center!important}.ev-product-table-wrap>.ev-product-table th:nth-child(3),.ev-product-table-wrap>.ev-product-table td:nth-child(3){text-align:left!important}.ev-product-table-wrap>.ev-product-table th:nth-child(7),.ev-product-table-wrap>.ev-product-table td:nth-child(7){text-align:center!important}.ev-product-table-wrap .ev-ean-actions{justify-content:center}.ev-product-grade-tag{display:inline-block;margin-left:7px;padding:3px 7px;border-radius:999px;background:#e7f0ff;color:#1554a1;font-size:11px;font-weight:800;white-space:nowrap;vertical-align:middle}.ev-product-table-wrap>.ev-product-table th:nth-child(1){width:8%}.ev-product-table-wrap>.ev-product-table th:nth-child(2){width:20%}.ev-product-table-wrap>.ev-product-table th:nth-child(3){width:27%}.ev-product-table-wrap>.ev-product-table th:nth-child(4){width:12%}.ev-product-table-wrap>.ev-product-table th:nth-child(5){width:12%}.ev-product-table-wrap>.ev-product-table th:nth-child(6){width:9%}.ev-product-table-wrap>.ev-product-table th:nth-child(7){width:12%}.ev-product-table-wrap>.ev-product-table th:nth-child(n+4){text-align:right}.ev-product-table-wrap>.ev-product-table th:nth-child(7){text-align:center!important}.ev-product-table-wrap>.ev-product-table td:nth-child(n+4){text-align:right}.ev-product-table-wrap>.ev-product-table td:nth-child(7){text-align:center!important}.ev-ean-cell{text-align:left!important}.ev-ean-actions{display:flex;align-items:center;gap:5px;min-width:0}.ev-ean-link,.ev-ean-copy,.ev-ean-sort{border:0;background:transparent;cursor:pointer;font:inherit}.ev-ean-link{color:#1357a5;text-decoration:underline;text-underline-offset:2px;padding:3px 0;white-space:nowrap}.ev-ean-copy{border:1px solid #cbd8e8;border-radius:5px;padding:3px 5px;color:#234b7d;font-size:10px;flex-shrink:0}.ev-ean-sort{color:inherit;font-weight:700;padding:0;text-align:left;white-space:nowrap}.ev-ean-sort span{color:#2867b5}.ev-product-table-wrap .ev-ean-sort{display:inline-flex;align-items:center;justify-content:inherit;gap:5px;width:100%;white-space:normal;text-align:inherit}.ev-product-table-wrap .ev-ean-sort:hover{color:#1765d5}.ev-product-table-wrap .ev-ean-sort:focus-visible{outline:2px solid #1765d5;outline-offset:3px;border-radius:3px}.ev-ean-empty{color:#8492a5}.ev-product-table th{background:#f1f5fb;padding:12px;color:#263b5b;white-space:nowrap;border-bottom:1px solid #dce5f0}.ev-product-table th:nth-child(n+3){text-align:right}.ev-product-empty{text-align:center;padding:70px 16px!important;color:#71819a}.ev-product-empty svg{display:block;margin:0 auto 12px}.ev-product-empty strong,.ev-product-empty span{display:block}.ev-product-empty strong{color:#344761;margin-bottom:7px}.ev-product-empty span{font-size:12px;line-height:1.5}.ev-product-actions{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:17px 22px;border-top:1px solid #dce5f0}.ev-product-actions-left{display:flex;flex-wrap:wrap;gap:9px}.ev-product-actions button{border:1px solid #cdd8e7;background:#fff;color:#15325a;border-radius:8px;padding:10px 15px;font-weight:700;cursor:pointer}.ev-product-actions button:disabled{opacity:.42;cursor:not-allowed}.ev-product-actions .ev-product-dismiss{background:#0b2454;color:white;border-color:#0b2454}@media(max-width:650px){.ev-product-overlay{padding:8px}.ev-product-modal{height:calc(100dvh - 16px)}.ev-product-heading,.ev-product-search,.ev-product-actions{padding:14px}.ev-product-table-wrap{margin:0 14px}.ev-product-actions{align-items:stretch}.ev-product-actions-left{gap:5px}.ev-product-actions button{padding:9px}.ev-product-table{min-width:560px}}*{box-sizing:border-box}html,body{margin:0}body{font-family:Arial,Helvetica,sans-serif;color:#10234b;background:#f5f7fb}.ev-dashboard{min-height:100vh}.ev-header{background:linear-gradient(100deg,#061632,#102b61);color:#fff}.ev-header-inner{min-height:73px;max-width:1600px;margin:auto;display:flex;align-items:center;gap:26px;padding:12px 25px}.ev-brand{display:flex;align-items:center;gap:9px;white-space:nowrap}.ev-brand strong{font-size:24px;letter-spacing:2px}.ev-brand strong span{color:#22b9ff}.ev-brand i{height:27px;width:1px;background:#ffffff55;margin:0 12px}.ev-brand-sub{font-size:16px}.ev-company{display:flex;align-items:center;gap:9px;border:1px solid #ffffff45;background:#ffffff14;border-radius:9px;padding:10px 14px;margin-left:auto;max-width:260px;min-width:140px}.ev-company span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ev-user{display:flex;align-items:center;gap:8px;max-width:205px}.ev-user span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}.ev-user small{display:block;color:#bdcbe5;font-size:11px;margin-top:3px}.ev-top-exit{display:flex;align-items:center;gap:7px;background:transparent;border:1px solid #ffffff55;border-radius:8px;padding:10px 13px;color:#fff;cursor:pointer}.ev-top-exit:disabled{opacity:.6}.ev-tabs{display:flex;align-items:center;gap:5px;padding:0 max(20px,calc((100vw - 1600px)/2));background:#fff;border-bottom:1px solid #dce3ed;overflow-x:auto}.ev-tabs button{white-space:nowrap;background:transparent;border:0;border-bottom:3px solid transparent;padding:13px 15px 11px;color:#243653;font-weight:600;cursor:pointer}.ev-tabs button.active{border-color:#1765d5;color:#0b2454}.ev-toolbar{background:#fff;box-shadow:0 4px 13px #0b245410}.ev-toolbar-scroll{display:flex;max-width:1600px;margin:auto;overflow-x:auto;padding:9px 14px 13px}.ev-toolbar-scroll button{display:flex;flex:1 0 110px;min-width:110px;flex-direction:column;align-items:center;justify-content:center;gap:8px;border:0;border-right:1px solid #d9e1ed;background:#fff;color:#25364e;padding:12px 7px;cursor:pointer;font-size:13px;font-weight:700;min-height:86px}.ev-toolbar-scroll button:hover{background:#edf5ff;color:#0758c2}.ev-toolbar-scroll button:last-child{border-right:0}.ev-content{max-width:1600px;margin:0 auto;padding:38px 30px 65px}.ev-intro h1{font-size:27px;display:flex;align-items:center;gap:11px;margin:0 0 8px}.ev-intro p{color:#64748b;margin:0 0 27px;line-height:1.5}.ev-info,.ev-pending,.ev-error{padding:14px 17px;border-radius:10px;margin-bottom:20px}.ev-info{background:#eaf3ff;border:1px solid #bad8ff;display:flex;justify-content:space-between;gap:12px}.ev-info button{background:none;border:0;font-size:22px;cursor:pointer}.ev-pending{background:#fff7e7;border:1px solid #f2d79a}.ev-pending a,.ev-alert-body a{color:#0758c2;font-weight:bold}.ev-error{background:#fff0ee;color:#9c2f21}.ev-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:17px}.ev-kpis article{display:flex;align-items:center;gap:14px;background:#fff;border:1px solid #dbe4f1;border-radius:13px;padding:19px 16px;min-height:132px}.ev-kpis article>div{display:flex;flex-direction:column;gap:5px;min-width:0}.ev-kpis article div>span{font-size:14px;font-weight:bold}.ev-kpis strong{font-size:28px}.ev-kpis small{font-size:11px;color:#7c8ba2}.ev-kpi-icon{height:56px;width:56px;border-radius:50%;display:grid;place-items:center;flex-shrink:0}.ev-kpi-icon.blue{background:#e6f1ff;color:#1465c5}.ev-kpi-icon.green{background:#e6f8ec;color:#168046}.ev-kpi-icon.amber{background:#fff4de;color:#c47a00}.ev-kpi-icon.purple{background:#f0eaff;color:#6842bb}.ev-bottom-grid{display:grid;grid-template-columns:1.5fr 1fr;gap:20px;margin-top:24px}.ev-card{background:#fff;border:1px solid #dbe4f1;border-radius:13px;padding:20px;min-height:255px}.ev-card h2{font-size:19px;display:flex;align-items:center;gap:10px;margin:0 0 20px}.ev-table{border:1px solid #d9e2ee;border-radius:9px;overflow:hidden}.ev-table-head{background:#f0f4fa;display:grid;grid-template-columns:1fr 3fr 1fr;gap:10px;padding:13px;font-size:13px;font-weight:bold}.ev-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;color:#73829b;min-height:138px;padding:18px}.ev-empty p{font-size:13px;max-width:460px;line-height:1.5}.ev-alert-body{border-top:1px solid #e0e7f0;padding-top:22px;color:#60728a;line-height:1.6;font-size:14px}.ev-alert-body a{display:inline-block;margin-top:10px}@media(max-width:1100px){.ev-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.ev-brand-sub{display:none}.ev-brand i{display:none}.ev-header-inner{gap:14px}}@media(max-width:700px){.ev-header-inner{flex-wrap:wrap;padding:12px 15px}.ev-brand{width:100%}.ev-company{margin-left:0;flex:1}.ev-user{display:none}.ev-tabs{padding:0 8px}.ev-content{padding:25px 15px}.ev-bottom-grid{grid-template-columns:1fr}.ev-kpis{grid-template-columns:1fr}.ev-toolbar-scroll button{flex-basis:95px;min-width:95px}.ev-intro h1{font-size:23px}}

/* EVOLUX 24.7.8: cabeçalhos e cantos padronizados — prioridade explícita */
.ev-dashboard .ev-product-modal,.ev-dashboard .ev-form-modal,.ev-dashboard .ev-caixa-window,.ev-dashboard .ev-empresa-window,
.ev-cli-modal,.ev-cli-form-modal,.ev-supplier-modal,.ev-supplier-form-modal,.ev-xml-modal,.ev-ne-modal,.ev-pdv-cadastro,
.ev-rapida-modal,.ev-caixa .modal{border-radius:16px!important;overflow:hidden!important;box-shadow:0 22px 65px rgba(5,20,48,.22)}
.ev-dashboard .ev-product-heading,.ev-dashboard .ev-caixa-heading,
.ev-cli-header,.ev-supplier-head,.ev-xml-head,.ev-ne-modal>header,.ev-pdv-cadastro>header,
.company-modal-head,.ev-rapida-titulo{background:#0b2454!important;background-image:none!important;color:#fff!important;border-bottom:0!important;}
.ev-dashboard .ev-product-heading h2,.ev-dashboard .ev-product-heading h2 svg,.ev-dashboard .ev-caixa-heading h2,
.ev-cli-header h2,.ev-supplier-head h2,.ev-xml-head h2,.ev-ne-modal>header h2,.ev-pdv-cadastro>header h2,
.company-modal-head strong,.ev-rapida-titulo h2{color:#fff!important}
.ev-dashboard .ev-product-heading p,.ev-dashboard .ev-caixa-heading p,.ev-cli-header p,.ev-supplier-head p,.ev-xml-head p,.ev-ne-modal>header p,.ev-pdv-cadastro>header p{color:#dce7fa!important}
.ev-dashboard .ev-product-heading button,.ev-dashboard .ev-caixa-heading button,
.ev-cli-header button,.ev-supplier-head button,.ev-xml-head button,.ev-ne-modal>header button,.ev-pdv-cadastro>header button,
.company-modal-head button,.ev-rapida-titulo button{background:#ffffff1c!important;color:#fff!important;border:1px solid #ffffff44!important;border-radius:9px!important}
.ev-dashboard .ev-product-modal input,.ev-dashboard .ev-form-modal input,.ev-dashboard .ev-empresa-window input,
.ev-cli-modal input,.ev-cli-form-modal input,.ev-supplier-modal input,.ev-supplier-form-modal input,.ev-xml-modal input,.ev-ne-modal input,
.ev-pdv-cadastro input,.ev-pdv-cadastro select{border-radius:9px!important}
.ev-dashboard .ev-product-actions button,.ev-cli-footer button,.ev-supplier-footer button,.ev-xml-footer button,.ev-ne-modal footer button,.ev-pdv-cadastro footer button{border-radius:9px!important}

    `}</style>
  </main>;
}


function AbasContas({ativa,selecionar}:{ativa:"pagar"|"receber";selecionar:(aba:"pagar"|"receber")=>void}){
  return <nav className="ev-contas-abas" aria-label="Contas a pagar e a receber">
    <button type="button" aria-pressed={ativa==="pagar"} onClick={()=>selecionar("pagar")}>A pagar</button>
    <button type="button" aria-pressed={ativa==="receber"} onClick={()=>selecionar("receber")}>A receber</button>
  </nav>;
}
