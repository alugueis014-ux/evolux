"use client";

import NumericInput from "../NumericInput";
import {totalLivroCaixa} from "@/lib/total-livro-caixa";
import {fetchGuia} from "@/lib/sessao-guia-client";
import { Fragment, useEffect, useMemo, useState } from "react";
import { excelLivro, imprimirLivro, type LinhaLivro } from "@/lib/exportar-livro-caixa";
import {clienteEmpresa as createClient} from "@/lib/supabase-browser";

type Despesa = {id:string;descricao:string;fornecedor?:string;categoria_id?:string|null;pago_em:string;valor_pago:number;origem:string};
type Receita = {id:string;descricao:string;data:string;valor:number};
const somaReceitas=(rows:Receita[])=>rows.reduce((a,r)=>a+Math.round(Number(r.valor)*100),0)/100;
type PendenciaCartao = {id:string; aviso:string; bruto:number};
type AcaoLivro = {tipo:"cartao"; pendencia:PendenciaCartao} | {tipo:"retirar"; turno:Fechamento};
type Fechamento = { id:string; pode_retirar?:boolean; turno_numero:number; aberto_em:string; fechado_em:string; operador:string; dinheiro:number; pix:number; debito:number; credito:number; cartao_crediario:number; taxas:number; diferenca:number };
const formas = ['dinheiro','pix','debito','credito','cartao_crediario'] as const;
const rotulos = ['Dinheiro','PIX','Débito','Crédito','Crediário'];
const soma = (rows:Fechamento[]) => Object.fromEntries(formas.map(k=>[k,rows.reduce((a,r)=>a+Math.round(r[k]*100),0)/100])) as Record<typeof formas[number],number>;
const total = (r:Record<typeof formas[number],number>)=>formas.reduce((a,k)=>a+Math.round(r[k]*100),0)/100;
const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL && (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
  ? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!) : null;
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const somaDif=(rows:Fechamento[])=>rows.reduce((a,r)=>a+Math.round(Number(r.diferenca)*100),0)/100;
const dif=(n:number)=><span style={{color:n>0?"#078443":n<0?"#D32232":"#64748B",background:"#fff",borderRadius:4,padding:"2px 4px",fontWeight:700}}>{n>0?"+ ":n<0?"− ":""}{brl(Math.abs(n))}</span>;
const numero = (n: unknown) => Number(n) || 0;
const diaLocal = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));

export default function FinanceiroModal({ onClose, relatorioDespesas=false, relatorioGeral=false }: {
  onClose: () => void;
  relatorioDespesas?: boolean;
  relatorioGeral?: boolean;
}) {
  const [mes, setMes] = useState(() => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" }).format(new Date()));
  const [receitas,setReceitas]=useState<Receita[]>([]);
  const [despesas,setDespesas]=useState<Despesa[]>([]);
  const [categorias,setCategorias]=useState<{id:string;nome:string}[]>([]);
  const [filtrosCategoria,setFiltrosCategoria]=useState([""]);
  const [fechamentos, setFechamentos] = useState<Fechamento[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [empresa,setEmpresa]=useState<{razao_social:string;nome_fantasia:string;documento:string}|null>(null);
  const [erroExportacao,setErroExportacao]=useState("");
  const [mesCarregado,setMesCarregado]=useState("");
  const [pendencias,setPendencias]=useState<string[]>([]);
  const [pendenciasCartao,setPendenciasCartao]=useState<PendenciaCartao[]>([]);
  const [revisao,setRevisao]=useState(0);
  const [acao,setAcao]=useState<AcaoLivro|null>(null);
  const [salvando,setSalvando]=useState(false);
  const [valorLiquido,setValorLiquido]=useState("");
  const [erroAcao,setErroAcao]=useState("");
  const [avisoAcao,setAvisoAcao]=useState("");
  const [erro, setErro] = useState("");
  const [diasExpandidos,setDiasExpandidos]=useState<Set<string>>(()=>new Set());
  const [menuImprimir,setMenuImprimir]=useState(false);
  useEffect(() => {
    let ativo = true;
    async function carregar() {
      if (!supabase) { setErro("Conexão Supabase indisponível."); return; }
      setCarregando(true); setErro(""); setPendencias([]); setPendenciasCartao([]); setDiasExpandidos(new Set());
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) throw new Error("Sessão expirada. Faça login novamente.");
        const res = await fetchGuia(`/api/financeiro?mes=${encodeURIComponent(mes)}${relatorioDespesas ? "&despesas=1" : ""}`, { headers: { Authorization: `Bearer ${session.access_token}` }, cache: "no-store" });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Não foi possível consultar o relatório.");
        if (ativo) {setFechamentos(json.fechamentos || []);setDespesas(json.despesas||[]);setCategorias(json.categorias||[]);setReceitas(json.receitas||[]);setPendencias(json.pendencias||[]);setPendenciasCartao(json.pendenciasCartao||[]);setEmpresa(json.empresa);setMesCarregado(mes);}
      } catch (e) { if (ativo) { setFechamentos([]);setDespesas([]);setReceitas([]); setErro(e instanceof Error ? e.message : "Falha na consulta."); } }
      finally { if (ativo) setCarregando(false); }
    }
    void carregar(); return () => { ativo = false; };
  }, [mes,revisao,relatorioDespesas]);
  useEffect(() => {
    const fechar = (e: KeyboardEvent) => { if (e.key === "Escape") { if (acao) { if (!salvando) setAcao(null); } else if (menuImprimir) setMenuImprimir(false); else onClose(); } };
    window.addEventListener("keydown", fechar); return () => window.removeEventListener("keydown", fechar);
  }, [acao, menuImprimir, onClose, salvando]);

  function iniciarAcao(proxima:AcaoLivro) {
    setErroAcao("");
    setAvisoAcao("");
    setValorLiquido("");
    setAcao(proxima);
  }

  async function salvarAcao(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!acao || salvando) return;
    const dados=new FormData(event.currentTarget);
    setSalvando(true);
    setErroAcao("");
    try {
      const session=(await supabase?.auth.getSession())?.data.session;
      if (!session) throw new Error("Sessão expirada. Faça login novamente.");
      const res=await fetchGuia("/api/financeiro",{
        method:"POST",
        headers:{Authorization:`Bearer ${session.access_token}`,"Content-Type":"application/json"},
        body:JSON.stringify({
          acao:acao.tipo,
          id:acao.tipo==="cartao"?acao.pendencia.id:acao.turno.id,
          motivo:dados.get("motivo"),
          liquido:valorLiquido
        })
      });
      const json=await res.json();
      if (!res.ok) {
        if(res.status===409)setRevisao(n=>n+1);
        throw new Error(json.error||"Não foi possível salvar.");
      }
      setAvisoAcao(acao.tipo==="cartao"?"Pagamento conferido.":"Turno retirado do Livro de Caixa.");
      setAcao(null);
      setCarregando(true);
      setRevisao(n=>n+1);
    } catch(e) {
      setErroAcao(e instanceof Error?e.message:"Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  }
  const linhas = useMemo(() => {
    const mapa = new Map<string,Fechamento[]>();
    for(const f of fechamentos){const dia=diaLocal(f.aberto_em);mapa.set(dia,[...(mapa.get(dia)||[]),f]);}
    for(const r of receitas){if(!mapa.has(r.data))mapa.set(r.data,[]);}
    return [...mapa].sort(([a],[b])=>b.localeCompare(a)).map(([dia,turnos])=>({dia,turnos:turnos.sort((a,b)=>a.turno_numero-b.turno_numero),valores:soma(turnos),receitas:receitas.filter(r=>r.data===dia)}));
  },[fechamentos,receitas]);
  const totais=soma(fechamentos);
  const despesasTotal=despesas.reduce((a,d)=>a+Math.round(Number(d.valor_pago)*100),0)/100;
  const receitasTotal=receitas.reduce((a,r)=>a+Math.round(Number(r.valor)*100),0)/100;
  const totalAjustado=totalLivroCaixa(fechamentos)+receitasTotal;
  const diferencaGerencial=(Math.round(totalAjustado*100)-Math.round(despesasTotal*100))/100;
  const movimentosGerais = relatorioGeral ? [
    ...fechamentos.map(f=>({id:`turno-${f.id}`,dia:diaLocal(f.aberto_em),
      descricao:`Turno ${f.turno_numero} · ${f.operador}`,
      origem:formas.map((forma,i)=>f[forma] ? `${rotulos[i]} ${brl(f[forma])}` : "").concat(f.diferenca ? `Sobra/falta ${brl(f.diferenca)}` : "").filter(Boolean).join(" · "),
      entrada:totalLivroCaixa([f]),saida:null})),
    ...receitas.map(r=>({id:`receita-${r.id}`,dia:r.data,descricao:r.descricao,origem:"Outra receita",entrada:Number(r.valor),saida:null})),
    ...despesas.map(d=>({id:`despesa-${d.id}`,dia:d.pago_em.slice(0,10),descricao:descricaoDespesa(d),origem:d.origem,entrada:null,saida:Number(d.valor_pago)})),
  ].sort((a,b)=>b.dia.localeCompare(a.dia)) : [];
  const resultadoMes = diferencaGerencial>0 ? "Positivo" : diferencaGerencial<0 ? "Negativo" : "Zerado";
  const dataBr = (dia:string)=>dia.split("-").reverse().join("/");
  const colunasGerais = ["Data","Lançamento","Origem","Entrada","Saída"];
  const linhasGerais = movimentosGerais.map(m=>[dataBr(m.dia),m.descricao,m.origem,m.entrada??"—",m.saida??"—"]);
  const exportar=(tipo:'excel'|'pdf'|'imprimir',formato:'resumido'|'detalhado'='detalhado')=>{setErroExportacao("");try{
    if(!empresa||mesCarregado!==mes||erro||carregando||pendencias.length)return;
    if(relatorioGeral){
      const titulo="Livro Caixa Geral";
      const relatorio:LinhaLivro[]=[
        {tipo:'cabecalho',celulas:[titulo,empresa.nome_fantasia||empresa.razao_social]},
        {tipo:'cabecalho',celulas:[`Mês de referência: ${mes.split("-").reverse().join("/")}`]},
        {tipo:'cabecalho',celulas:colunasGerais},
        ...linhasGerais.map(celulas=>({tipo:'turno' as const,celulas})),
        {tipo:'total',celulas:["TOTAL DO MÊS","","",brl(totalAjustado),brl(despesasTotal)]},
        {tipo:'total',celulas:[`Resultado do mês · ${resultadoMes}`,"","","",brl(diferencaGerencial)]},
      ];
      if(tipo==='excel')excelLivro(relatorio,mes,{titulo,calcularTotalLinha:false});
      else imprimirLivro(relatorio,mes,tipo==='pdf',titulo);
      return;
    }
    const [ano,m]=mes.split('-').map(Number);const ultimo=new Date(Date.UTC(ano,m,0)).getUTCDate();
    const linhasExport:LinhaLivro[]=[{tipo:'cabecalho',celulas:['LIVRO DE CAIXA']},{tipo:'cabecalho',celulas:[empresa.nome_fantasia||empresa.razao_social]},{tipo:'cabecalho',celulas:[`Razão social: ${empresa.razao_social} | CPF/CNPJ: ${empresa.documento||'Não informado'}`]},{tipo:'cabecalho',celulas:[`Período: 01/${mes.slice(5)}/${ano} a ${ultimo}/${mes.slice(5)}/${ano} | Emissão: ${new Date().toLocaleString('pt-BR')}`]},{tipo:'cabecalho',celulas:['Turno','Operador',...rotulos,'Sobra/Falta (dinheiro)','Outras receitas','Total']}];
    for(const d of linhas){linhasExport.push({tipo:'dia',celulas:[d.dia.split('-').reverse().join('/')]});if(formato==='detalhado'){for(const t of d.turnos)linhasExport.push({tipo:'turno',celulas:[`Turno ${t.turno_numero}`,t.operador,...formas.map(k=>t[k]),Number(t.diferenca),0,total(t)+Number(t.diferenca)]});for(const r of d.receitas)linhasExport.push({tipo:'turno',celulas:['Outra receita',r.descricao,...formas.map(()=>0),0,Number(r.valor),Number(r.valor)]});}linhasExport.push({tipo:'total',celulas:['TOTAL DO DIA','',...formas.map(k=>d.valores[k]),somaDif(d.turnos),somaReceitas(d.receitas),total(d.valores)+somaDif(d.turnos)+somaReceitas(d.receitas)]});}
    linhasExport.push({tipo:'total',celulas:['TOTAL GERAL DO MÊS','',...formas.map(k=>totais[k]),somaDif(fechamentos),receitasTotal,totalAjustado]},{tipo:'cabecalho',celulas:['Fechamentos aprovados, agrupados pela data de abertura do turno. Cartões de vendas líquidos de taxas; crediário recebido em cartão pelo valor bruto; valores não representam necessariamente depósitos bancários. Contas pagas registradas abaixo.']});
    linhasExport.push({tipo:'cabecalho',celulas:['OUTRAS RECEITAS']},...receitas.map(r=>({tipo:'cabecalho' as const,celulas:[r.data,r.descricao,brl(Number(r.valor))]})),{tipo:'cabecalho',celulas:['Total outras receitas',brl(receitasTotal)]});
    linhasExport.push({tipo:'cabecalho',celulas:['CONTAS PAGAS NO MÊS']},...despesas.map(d=>({tipo:'cabecalho' as const,celulas:[d.pago_em,d.descricao,brl(Number(d.valor_pago))]})),{tipo:'cabecalho',celulas:['Total de contas pagas',brl(despesasTotal)]},{tipo:'cabecalho',celulas:['Diferença gerencial parcial',brl(diferencaGerencial)]});
    if(tipo==='excel')excelLivro(linhasExport,mes);else imprimirLivro(linhasExport,mes,tipo==='pdf');
  }catch(e){setErroExportacao(e instanceof Error?e.message:'Falha ao exportar.');}};
  const bloqueado=!!erro||!!pendencias.length||carregando||(!relatorioDespesas&&!empresa)||mesCarregado!==mes;
  const categoriasSelecionadas=new Set(filtrosCategoria.filter(Boolean));
  const despesasFiltradas=categoriasSelecionadas.size
    ? despesas.filter(d=>categoriasSelecionadas.has(d.categoria_id||"sem-categoria"))
    : despesas;
  function exportarDespesas(tipo:'excel'|'pdf'|'imprimir'){
    if(bloqueado||!despesasFiltradas.length)return;
    setErroExportacao("");
    try{
      const nomes=categorias.filter(c=>categoriasSelecionadas.has(c.id)).map(c=>c.nome);
      if(categoriasSelecionadas.has("sem-categoria"))nomes.push("Sem categoria");
      const {dias,total}=agruparDespesas(despesasFiltradas);
      const linhas:LinhaLivro[]=[
        {tipo:'cabecalho',celulas:['DESPESAS']},
        {tipo:'cabecalho',celulas:[`Mês de referência: ${mes.split('-').reverse().join('/')}`]},
        {tipo:'cabecalho',celulas:[nomes.length?`Categorias: ${nomes.join(', ')}`:'Todas as categorias']},
        {tipo:'cabecalho',celulas:['Despesa','Origem do pagamento','Valor']}
      ];
      for(const [dia,grupo] of dias){
        linhas.push({tipo:'dia',celulas:[dia.split('-').reverse().join('/')]});
        for(const d of grupo.lancamentos)linhas.push({tipo:'turno',celulas:[descricaoDespesa(d),d.origem,Number(d.valor_pago)]});
        linhas.push({tipo:'total',celulas:['TOTAL DO DIA','',grupo.centavos/100]});
      }
      linhas.push({tipo:'total',celulas:['TOTAL DO MÊS','',total/100]});
      if(tipo==='excel')excelLivro(linhas,mes,{titulo:'Despesas',calcularTotalLinha:false});
      else imprimirLivro(linhas,mes,tipo==='pdf','Despesas');
    }catch(e){setErroExportacao(e instanceof Error?e.message:'Falha ao exportar.');}
  }
  const titulo=relatorioGeral?"Livro Caixa Geral":relatorioDespesas?"Despesas":"Livro de Caixa";
  return <div className="ev-fin-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <section className="ev-fin-modal" role="dialog" aria-modal="true" aria-label={titulo}>
      <header className="ev-fin-head"><div><h2>{titulo}</h2><p>{relatorioGeral?"Entradas, saídas e resultado do mês":relatorioDespesas?"Pagamentos por dia e origem":"Livro-Caixa mensal • fechamentos aprovados e outras receitas"}</p></div><button onClick={onClose} aria-label="Fechar" aria-keyshortcuts="Escape" title="Fechar (Esc)">×</button></header>

      <div className="ev-fin-corpo">
      <div className="ev-fin-controls"><label>Mês de referência <input type="month" value={mes} onChange={e => setMes(e.target.value)} /></label>
      {relatorioDespesas&&<fieldset className="ev-fin-categorias"><legend>Categorias</legend>
        {filtrosCategoria.map((categoria,i)=><div key={i} className="ev-fin-categoria">
          <select aria-label={`Categoria ${i+1}`} value={categoria}
            onChange={e=>{const valor=e.target.value;setFiltrosCategoria(prev=>prev.map((c,j)=>j===i?valor:c));}}>
            <option value="">{filtrosCategoria.length===1?"Todas as categorias":"Selecione a categoria"}</option>
            {[...categorias,{id:"sem-categoria",nome:"Sem categoria"}].map(c=><option key={c.id} value={c.id}
              disabled={c.id!==categoria&&categoriasSelecionadas.has(c.id)}>{c.nome}</option>)}
          </select>
          {filtrosCategoria.length>1&&<button type="button" className="ev-fin-categoria-remover" aria-label={`Remover filtro de categoria ${i+1}`}
            onClick={()=>setFiltrosCategoria(prev=>prev.filter((_,j)=>i!==j))}>×</button>}
        </div>)}
        <button type="button" className="ev-fin-categoria-adicionar" aria-label="Adicionar filtro de categoria"
          title="Adicionar filtro de categoria" disabled={filtrosCategoria.length>=categorias.length+1}
          onClick={()=>setFiltrosCategoria(prev=>[...prev,""])}>+</button>
        {categoriasSelecionadas.size>0&&<button type="button" className="ev-fin-categoria-limpar" onClick={()=>setFiltrosCategoria([""])}>Limpar</button>}
      </fieldset>}
      <div className="ev-fin-export">{!relatorioDespesas&&!relatorioGeral&&<div className="ev-fin-print-wrap"><button type="button" aria-expanded={menuImprimir} onClick={()=>setMenuImprimir(value=>!value)} disabled={bloqueado}>Imprimir ▾</button>{menuImprimir&&<div className="ev-fin-print-menu" role="menu"><button type="button" role="menuitem" onClick={()=>{setMenuImprimir(false);exportar('imprimir','resumido');}}>Imprimir resumido</button><button type="button" role="menuitem" onClick={()=>{setMenuImprimir(false);exportar('imprimir','detalhado');}}>Imprimir detalhado</button></div>}</div>}{(['imprimir','pdf','excel'] as const).filter(tipo=>relatorioDespesas||relatorioGeral||tipo!=='imprimir').map(tipo=><button type="button" key={tipo} className={tipo==='pdf'?'ev-fin-export-pdf':tipo==='excel'?'ev-fin-export-excel':'ev-fin-export-print'}
        disabled={bloqueado||relatorioDespesas&&!despesasFiltradas.length} onClick={()=>relatorioDespesas?exportarDespesas(tipo):exportar(tipo)}>
        {tipo==='imprimir'?'Imprimir':tipo==='pdf'?'Exportar PDF':'Exportar Excel'}
      </button>)}</div></div>
      {erroExportacao&&<div className="ev-fin-error" role="alert">{erroExportacao}</div>}
      {relatorioDespesas ? <LancamentosDespesas despesas={despesasFiltradas} quantidadeCategorias={categoriasSelecionadas.size} pendencias={pendencias} erro={erro} carregando={carregando||mesCarregado!==mes&&!erro}/> : <>
      {relatorioGeral && !erro && !carregando && mesCarregado===mes && <div className="ev-fin-summary">
        <div className="ev-fin-geral-entrada"><small>Entradas{pendencias.length?" conferidas":""}</small><strong>{brl(totalAjustado)}</strong></div>
        <div className="ev-fin-geral-saida"><small>Saídas{pendencias.length?" conferidas":""}</small><strong>{brl(despesasTotal)}</strong></div>
        <div><small>Resultado do mês</small><strong>{pendencias.length?"Pendente de conferência":<>{dif(diferencaGerencial)} · {resultadoMes}</>}</strong></div>
      </div>}
      {!relatorioGeral&&!erro&&!carregando&&<div className="ev-fin-summary">{formas.map((k,i)=><div key={k}><small>{rotulos[i]}</small><strong>{brl(totais[k])}</strong></div>)}</div>}
      <details className="ev-fin-orientacoes"><summary>Como ler os valores</summary><p className="ev-fin-note">Sobra/Falta refere-se ao dinheiro contado na gaveta. Recebimentos líquidos agrupados pela data de abertura do turno (somente fechamentos aprovados), incluindo trocas. Cartões de vendas com taxas históricas descontadas; o crediário recebido em cartão aparece pelo valor bruto; não representam necessariamente depósitos bancários. Outras receitas confirmadas entram na data informada no lançamento, independentemente de turno. As despesas entram pela data de pagamento. Valores adiantados pelo correspondente entram na data de cada repasse, e devoluções são registradas na data do estorno. A diferença gerencial é calculada com esses lançamentos; a diferença gerencial inclui sobras e faltas, não representa saldo bancário nem lucro contábil.</p></details>
      {erro&&<div className="ev-fin-error" role="alert">{erro}</div>}
      {avisoAcao&&<p role="status" className="ev-fin-aviso-acao">{avisoAcao}</p>}
      {pendencias.length>0&&<details open className="ev-fin-error ev-fin-pendencias"><summary><strong>Livro de Caixa parcial</strong><span>{pendencias.length === 1 ? "1 registro pendente de conferência" : `${pendencias.length} registros pendentes de conferência`}</span></summary><p>Impressão e exportação ficam indisponíveis até a regularização.</p><ul>
        {pendenciasCartao.map(p=><li key={p.id}><span>{p.aviso}</span><button type="button" onClick={()=>iniciarAcao({tipo:"cartao",pendencia:p})}>Resolver pendência</button></li>)}
        {pendencias.filter(aviso=>!pendenciasCartao.some(p=>p.aviso===aviso)).map((aviso,i)=><li key={i}>{aviso}</li>)}
      </ul></details>}
      {relatorioGeral ? <div className="ev-fin-table ev-fin-geral-table" role="region" aria-label="Entradas e saídas do mês" tabIndex={0}>
        <table><thead><tr>{colunasGerais.map(c=><th key={c}>{c}</th>)}</tr></thead><tbody>
          {erro ? <tr><td colSpan={5}>Movimentações indisponíveis.</td></tr>
            : carregando||mesCarregado!==mes ? <tr><td colSpan={5}>Consultando movimentações...</td></tr>
            : movimentosGerais.length ? movimentosGerais.map(m=><tr key={m.id}>
              <td>{dataBr(m.dia)}</td><td>{m.descricao}</td><td>{m.origem}</td>
              <td className={m.entrada===null?"ev-fin-geral-vazio":"ev-fin-geral-entrada"}>{m.entrada===null?"—":brl(m.entrada)}</td>
              <td className={m.saida===null?"ev-fin-geral-vazio":"ev-fin-geral-saida"}>{m.saida===null?"—":brl(m.saida)}</td>
            </tr>)
            : <tr><td colSpan={5}>Nenhuma movimentação conferida no mês.</td></tr>}
        </tbody></table>
      </div> : <>
      <div className="ev-fin-table ev-fin-receitas-tabela" role="region" aria-label="Movimentações do mês" tabIndex={0}><table><thead><tr><th>Dia / Turno</th><th>Operador</th>{rotulos.map(r=><th key={r}>{r}</th>)}<th>Sobra/Falta</th><th>Outras receitas</th><th>Total</th><th>Ações</th></tr></thead><tbody>
      {carregando?<tr><td colSpan={11}>Consultando fechamentos...</td></tr>:erro?<tr><td colSpan={11}>Totais indisponíveis.</td></tr>:!linhas.length?<tr><td colSpan={11}>{pendencias.length ? 'Nenhuma movimentação conferida no período.' : 'Nenhuma movimentação no período.'}</td></tr>:linhas.map(x=><Grupo key={x.dia} dia={x.dia} turnos={x.turnos} valores={x.valores} receitas={x.receitas} expandido={diasExpandidos.has(x.dia)} alternar={()=>setDiasExpandidos(d=>{const n=new Set(d);if(n.has(x.dia))n.delete(x.dia);else n.add(x.dia);return n;})} retirar={turno=>iniciarAcao({tipo:"retirar",turno})}/>)}
      {!erro&&!carregando&&linhas.length>0&&<tr className="ev-fin-total-mes"><td colSpan={2}>{pendencias.length ? 'TOTAL CONFERIDO' : 'TOTAL GERAL DO MÊS'}</td>{formas.map(k=><td key={k}>{brl(totais[k])}</td>)}<td>{dif(somaDif(fechamentos))}</td><td>{brl(receitasTotal)}</td><td>{brl(totalAjustado)}</td><td/></tr>}
      </tbody></table></div>
      {!erro&&!carregando&&<div className="ev-fin-balanco"><strong>Outras receitas: {brl(receitasTotal)} · Despesas pagas{pendencias.length ? ' conferidas' : ''}: {brl(despesasTotal)} · Diferença gerencial: {pendencias.length ? 'Pendente de conferência' : brl(diferencaGerencial)}</strong><details><summary>Detalhar despesas pagas</summary>{despesas.map(d=><div key={d.id}>{String(d.pago_em).slice(0,10).split('-').reverse().join('/')} · {d.descricao} · {brl(Number(d.valor_pago))}</div>)}</details></div>}
      </>}
      </>}
      </div>
      <footer className="ev-fin-footer"><span>{relatorioDespesas
        ? mesCarregado===mes&&!erro&&!carregando&&`${despesasFiltradas.length} lançamento(s)`
        : <>{fechamentos.length} fechamento(s) aprovado(s){pendencias.length ? ' · mês parcial' : ''}</>}
      </span></footer>
      {acao&&<div className="ev-fin-detail-overlay"><section className="ev-fin-detail" role="dialog" aria-modal="true" aria-labelledby="ev-fin-acao-titulo">
        <header><h3 id="ev-fin-acao-titulo">{acao.tipo==="cartao"?"Resolver pendência":"Retirar turno do Livro de Caixa"}</h3><button type="button" aria-label="Fechar" disabled={salvando} onClick={()=>setAcao(null)}>×</button></header>
        <form className="ev-fin-form-acao" onSubmit={salvarAcao}>
          <div className="ev-fin-detail-body">
            {acao.tipo==="cartao"?<><p>{acao.pendencia.aviso}</p>
              <label>Valor líquido confirmado (R$)<NumericInput value={valorLiquido} onChange={e=>setValorLiquido(e.target.value)} decimalSeparator="." name="liquido" inputMode="decimal" placeholder="0,00" autoComplete="off" autoFocus required disabled={salvando}/></label>
            </>:<p>{diaLocal(acao.turno.aberto_em).split("-").reverse().join("/")} · Turno {acao.turno.turno_numero} · {acao.turno.operador}. O fechamento continua disponível no histórico de caixa.</p>}
            <label>{acao.tipo==="cartao"?"Referência do comprovante":"Motivo da retirada"}<textarea name="motivo" rows={2} minLength={5} maxLength={500} required autoFocus={acao.tipo==="retirar"} disabled={salvando}/></label>
            {erroAcao&&<p role="alert" className="ev-fin-error">{erroAcao}</p>}
          </div>
          <footer><button type="button" disabled={salvando} onClick={()=>setAcao(null)}>Cancelar</button><button type="submit" disabled={salvando}>{salvando?"Salvando…":acao.tipo==="cartao"?"Confirmar pagamento":"Retirar do livro"}</button></footer>
        </form>
      </section></div>}
    </section>
    <style jsx global>{`
      .ev-fin-summary>div.ev-fin-geral-entrada,.ev-fin-geral-table th:nth-child(4),.ev-fin-geral-table td.ev-fin-geral-entrada{background:#e8f6ee;color:#14633e}
      .ev-fin-summary>div.ev-fin-geral-saida,.ev-fin-geral-table th:nth-child(5),.ev-fin-geral-table td.ev-fin-geral-saida{background:#fcecec;color:#a1262d}
      .ev-fin-summary>div:is(.ev-fin-geral-entrada,.ev-fin-geral-saida) :is(small,strong){color:inherit}
      .ev-fin-geral-table td:is(.ev-fin-geral-entrada,.ev-fin-geral-saida){font-weight:700;white-space:nowrap}
      .ev-fin-geral-table td.ev-fin-geral-vazio{color:#66758a}
      .ev-fin-overlay{position:fixed;inset:0;z-index:2700;background:#07162fa8;display:flex;align-items:center;justify-content:center;padding:16px}.ev-fin-modal{position:relative;width:min(1700px,100%);height:calc(100dvh - 24px);display:flex;flex-direction:column;overflow:hidden;background:#fff;border-radius:16px;box-shadow:0 24px 75px #06152c55;color:#152b4a}.ev-fin-head{background:#0b2454;color:#fff;display:flex;align-items:center;justify-content:space-between;padding:19px 24px}.ev-fin-head h2{font-size:21px;color:#fff;margin:0}.ev-fin-head p{font-size:12px;color:#dce7fa;margin:6px 0 0}.ev-fin-head button,.ev-fin-detail header button{background:transparent;color:#fff;border:0;font-size:28px;cursor:pointer}.ev-fin-tabs{display:flex;gap:8px;overflow-x:auto;padding:12px 20px;border-bottom:1px solid #e1e9f4;white-space:nowrap}.ev-fin-tabs strong,.ev-fin-tabs span{padding:9px 12px;border-radius:8px;font-size:12px}.ev-fin-tabs strong{background:#0b2454;color:white}.ev-fin-tabs span{background:#f0f4fa;color:#8190a4}.ev-fin-controls{display:flex;justify-content:space-between;align-items:end;gap:12px;padding:14px 22px}.ev-fin-controls label{display:flex;flex-direction:column;gap:5px;font-size:12px;font-weight:700}.ev-fin-controls input{padding:8px;border:1px solid #cbd8e8;border-radius:8px}.ev-fin-controls button,.ev-fin-footer button,.ev-fin-table button,.ev-fin-detail footer button{background:#0b2454;color:white;border:0;border-radius:8px;padding:9px 14px;cursor:pointer;font-weight:700}.ev-fin-summary{display:grid;grid-template-columns:repeat(5,1fr);gap:12px;margin:0 22px 12px}.ev-fin-summary div{border:1px solid #dce5f0;border-radius:10px;padding:13px;background:#f6f9fe;display:flex;flex-direction:column;gap:6px}.ev-fin-summary small{color:#667b94;font-size:11px}.ev-fin-summary strong{font-size:20px;color:#0b2454}.ev-fin-note{font-size:11px;line-height:1.5;color:#5c6f85;margin:0 22px 12px}.ev-fin-error{background:#fff0ee;color:#9d2b20;padding:12px;margin:0 22px 10px;border-radius:8px}.ev-fin-table{min-height:0;margin:0 22px 16px;border:1px solid #dce5f0;border-radius:9px}.ev-fin-table table{width:100%;border-collapse:separate;border-spacing:0;font-size:15px;font-variant-numeric:tabular-nums}.ev-fin-table th{position:sticky;top:0;z-index:1;background:#eef3fb;color:#263b5b;text-align:right;padding:12px 10px;line-height:1.3}.ev-fin-table th:first-child,.ev-fin-table td:first-child{text-align:left}.ev-fin-table td{border-top:1px solid #e4ebf4;text-align:right;padding:12px 10px;white-space:nowrap}.ev-fin-table td:nth-child(2){white-space:normal;overflow-wrap:anywhere;text-align:left}.ev-fin-table th:nth-child(2){text-align:left}.ev-fin-footer{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 22px;border-top:1px solid #e4ebf4;font-size:12px;color:#667b94}.ev-fin-detail-overlay{position:absolute;inset:0;z-index:1;background:#06152ca8;display:flex;align-items:center;justify-content:center;padding:20px}.ev-fin-detail{width:min(580px,100%);max-height:80vh;overflow:hidden;display:flex;flex-direction:column;background:#fff;border-radius:14px}.ev-fin-detail header{background:#0b2454;color:white;display:flex;align-items:center;justify-content:space-between;padding:15px 20px}.ev-fin-detail h3{margin:0;font-size:17px}.ev-fin-detail-body{padding:18px;overflow:auto;display:grid;gap:12px}.ev-fin-detail article{background:#f5f8fc;border:1px solid #dce5f0;border-radius:10px;padding:12px;display:grid;gap:6px;font-size:13px}.ev-fin-detail footer{padding:12px 18px;text-align:right}@media(max-width:680px){.ev-fin-summary{grid-template-columns:repeat(2,minmax(0,1fr))}.ev-fin-modal{height:calc(100dvh - 16px)}.ev-fin-head{padding:15px}}
      @media screen {
        .ev-fin-table.ev-fin-receitas-tabela .ev-fin-turno td{background:#fff}
        .ev-fin-table.ev-fin-receitas-tabela .ev-fin-turno:nth-child(even) td{background:#f3f6fb}
        .ev-fin-table.ev-fin-receitas-tabela .ev-fin-total-dia td{background:#e3f4ec;color:#14513b;border-top:1px solid #b7dbca;padding-block:11px}
        .ev-fin-table.ev-fin-receitas-tabela .ev-fin-total-dia td:first-child{box-shadow:inset 4px 0 #25805e}
        .ev-fin-table.ev-fin-receitas-tabela .ev-fin-total-dia button{background:#fff;color:#14513b;border:1px solid #a8d2bf}
        .ev-fin-table.ev-fin-receitas-tabela .ev-fin-total-mes td{background:#10264c;color:#fff}
      }
      .ev-fin-table .ev-fin-total-dia td,.ev-fin-table .ev-fin-total-mes td{background:#10264c;color:white;font-weight:800;padding:15px 10px}.ev-fin-table .ev-fin-total-mes td{font-size:14px;border-top:5px solid white}.ev-fin-table .ev-fin-total-dia button{background:white;color:#10264c}.ev-fin-export{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end}.ev-fin-export .ev-fin-export-pdf{background:#D32232}.ev-fin-export .ev-fin-export-excel{background:#078443}.ev-fin-print-wrap{position:relative}.ev-fin-print-menu{position:absolute;right:0;top:calc(100% + 6px);z-index:3;display:grid;min-width:190px;padding:5px;background:#fff;border:1px solid #cbd8e8;border-radius:9px;box-shadow:0 8px 24px #06152c28}.ev-fin-export .ev-fin-print-menu button{background:#fff;color:#10264c;text-align:left;border-radius:6px;white-space:nowrap}.ev-fin-print-menu button:hover{background:#edf3fb}.ev-fin-controls button:disabled{opacity:.5;cursor:not-allowed}
      .ev-fin-corpo{min-height:0;flex:1;overflow:auto;scrollbar-gutter:stable;padding-bottom:16px}
      .ev-fin-controls:has(select){justify-content:flex-start;gap:14px;align-items:flex-end;flex-wrap:wrap}
      .ev-fin-controls:has(select) .ev-fin-export{margin-inline-start:auto}
      .ev-fin-controls select{border:1px solid #c7d5e5;border-radius:8px;background:#fff;color:#10264c;padding:5px 10px;font:inherit}
      .ev-fin-categorias{display:flex;flex-wrap:wrap;align-items:center;gap:6px;border:0;padding:0;margin:0;min-width:0}
      .ev-fin-categorias legend{margin-bottom:6px;font-size:13px;font-weight:700}
      .ev-fin-categoria{display:flex;gap:3px;min-width:0;max-width:100%}
      .ev-fin-categoria select{min-width:0}
      .ev-fin-categorias button{height:34px;min-width:34px;border:1px solid #c7d5e5;border-radius:8px;font:inherit;font-weight:700;background:#fff;color:#10264c}
      .ev-fin-categorias .ev-fin-categoria-adicionar{display:grid;place-items:center;width:34px;padding:0;background:#10264c;color:white;font-size:22px;line-height:1}
      .ev-fin-categorias .ev-fin-categoria-remover{color:#a12626}
      .ev-fin-categorias button:disabled{opacity:.5}
      .ev-fin-despesas-resumo{grid-template-columns:repeat(auto-fit,minmax(180px,270px))!important}
      .ev-fin-despesas-resumo>div{background:#fff1ef;border-color:#f6cbc4;border-left:4px solid #b42318}
      .ev-fin-despesas-resumo>div :is(small,strong){color:#9f241b}
      .ev-fin-despesas-tabela table{min-width:0}
      .ev-fin-despesas-tabela td:nth-child(2),.ev-fin-despesas-tabela th:nth-child(2){text-align:left}
      .ev-fin-despesas-tabela td:last-child,.ev-fin-despesas-tabela th:last-child{text-align:right;white-space:nowrap}
      .ev-fin-despesas-tabela tbody tr:nth-child(even):not(.ev-fin-total-dia) td{background:#f8fafc}
      .ev-fin-table.ev-fin-despesas-tabela .ev-fin-total-dia td{background:#fff4db;color:#79470c;border-bottom-color:#ecd29b}
      .ev-fin-despesas-origem{display:inline-block;padding:4px 9px;border-radius:6px;background:#e9f1ff;color:#254b9b;font-weight:600}
      .ev-fin-despesas-origem[data-origem="dinheiro"]{background:#e5f5ec;color:#14623d}
      .ev-fin-despesas-origem[data-origem="anterior"]{background:#f1eaff;color:#5d368e}
      .ev-fin-despesas-origem[data-origem="indefinida"]{background:#edf0f4;color:#4a5669}
      .ev-fin-despesas-tabela td.ev-fin-despesa-estorno{color:#14623d;font-weight:700}
      .ev-fin-summary div{padding:10px 14px}
      .ev-fin-summary small{font-size:13px}
      .ev-fin-summary strong{font-size:clamp(18px,2vw,24px)}
      .ev-fin-orientacoes{margin:0 22px 12px;color:#415f81;font-size:13px}
      .ev-fin-orientacoes summary,.ev-fin-pendencias summary{cursor:pointer}
      .ev-fin-orientacoes .ev-fin-note{margin:8px 0 0;font-size:13px}
      .ev-fin-pendencias{padding:9px 12px;font-size:14px}
      .ev-fin-pendencias summary span{margin-inline-start:10px}
      .ev-fin-pendencias p{margin:8px 0 0}
      .ev-fin-pendencias li{padding-block:5px}
      .ev-fin-pendencias li button{margin-inline-start:10px;background:#a52a22;color:white;padding:7px 12px;border:0;border-radius:8px;font:inherit;font-weight:700}
      .ev-fin-aviso-acao{padding:10px 14px;border-radius:8px;background:#e5f4ea;color:#146237}
      .ev-fin-form-acao label{display:grid;gap:6px;margin-block:12px}
      .ev-fin-form-acao input,.ev-fin-form-acao textarea{box-sizing:border-box;width:100%;padding:9px;border:1px solid #c7d5e5;border-radius:8px;font:inherit}
      .ev-fin-form-acao footer{display:flex;justify-content:flex-end;gap:8px}
      .ev-fin-balanco{padding:4px 22px 0;font-size:14px;line-height:1.5}
      @media(min-width:1150px){.ev-fin-modal .ev-fin-table{overflow:visible!important}}
      @media(max-width:1149px){.ev-fin-table table{min-width:1040px}.ev-fin-table th{position:static}}
      @media(max-width:680px){.ev-fin-controls{align-items:stretch;flex-direction:column}.ev-fin-export{justify-content:flex-start}.ev-fin-pendencias summary span{display:block;margin:4px 0 0}}
      @media print{.ev-fin-corpo{overflow:visible;padding:0}body *{visibility:hidden!important}.ev-fin-modal,.ev-fin-modal *{visibility:visible!important}.ev-fin-modal{position:static;width:100%;height:auto;overflow:visible;box-shadow:none;display:block}.ev-fin-table{overflow:visible}.ev-fin-overlay{position:absolute;display:block}.ev-fin-table tr{break-inside:avoid;print-color-adjust:exact;-webkit-print-color-adjust:exact}.ev-fin-table th{position:static}.ev-fin-overlay{background:white;padding:0}.ev-fin-controls button,.ev-fin-footer button,.ev-fin-table button,.ev-fin-detail-overlay{display:none!important}.ev-fin-print-menu{display:none!important}}
    `}</style>
  </div>;
}

function Grupo({dia,turnos,valores,receitas,expandido,alternar,retirar}:{dia:string;turnos:Fechamento[];valores:ReturnType<typeof soma>;receitas:Receita[];expandido:boolean;alternar:()=>void;retirar:(turno:Fechamento)=>void}){return <><tr className="ev-fin-total-dia"><td colSpan={2}><button type="button" className="ev-fin-day-toggle" aria-expanded={expandido} onClick={alternar}>{expandido?"▾ Recolher":"▸ Ver detalhes"}</button> {dia.split('-').reverse().join('/')} · TOTAL DO DIA</td>{formas.map(k=><td key={k}>{brl(valores[k])}</td>)}<td>{dif(somaDif(turnos))}</td><td>{brl(somaReceitas(receitas))}</td><td>{brl(total(valores)+somaDif(turnos)+somaReceitas(receitas))}</td><td/></tr>{expandido&&<>{turnos.map(t=><tr className="ev-fin-turno" key={t.id}><td>Turno {t.turno_numero}</td><td>{t.operador}</td>{formas.map(k=><td key={k}>{brl(t[k])}</td>)}<td>{dif(Number(t.diferenca))}</td><td>—</td><td>{brl(total(t)+Number(t.diferenca))}</td><td>{t.pode_retirar&&<button type="button" onClick={()=>retirar(t)}>Retirar do livro</button>}</td></tr>)}{receitas.map(r=><tr className="ev-fin-turno ev-fin-outra-receita" key={r.id}><td>Outra receita</td><td colSpan={6}>{r.descricao}</td><td>—</td><td>{brl(Number(r.valor))}</td><td>{brl(Number(r.valor))}</td><td/></tr>)}</>}</>}

function agruparDespesas(despesas:Despesa[]){
 const porDia=new Map<string,{lancamentos:Despesa[];centavos:number}>();
 let total=0;
 for(const despesa of despesas){
  const dia=despesa.pago_em.slice(0,10);
  const centavos=Math.round(Number(despesa.valor_pago)*100);
  const grupo=porDia.get(dia)??{lancamentos:[],centavos:0};
  grupo.lancamentos.push(despesa);
  grupo.centavos+=centavos;
  porDia.set(dia,grupo);
  total+=centavos;
 }
 return {dias:[...porDia].sort(([a],[b])=>b.localeCompare(a)),total};
}

function fornecedorNaDespesa(d:Despesa){
 const fornecedor=d.fornecedor;
 return fornecedor&&!d.descricao?.toLocaleLowerCase('pt-BR').includes(fornecedor.toLocaleLowerCase('pt-BR'))?fornecedor:"";
}

function descricaoDespesa(d:Despesa){
 return [fornecedorNaDespesa(d),d.descricao?.trim()].filter(Boolean).join(' · ');
}

function LancamentosDespesas({despesas,quantidadeCategorias,pendencias,erro,carregando}:{
 despesas:Despesa[];quantidadeCategorias:number;pendencias:string[];erro:string;carregando:boolean;
}){
 if(erro)return <p role="alert" className="ev-fin-error">{erro}</p>;
 if(carregando)return <p role="status" className="ev-fin-balanco">Consultando despesas…</p>;
 const {dias,total}=agruparDespesas(despesas);
 return <>
  <div className="ev-fin-summary ev-fin-despesas-resumo"><div><small>{pendencias.length?"Total conferido":quantidadeCategorias>1?"Total das categorias no mês":quantidadeCategorias===1?"Total da categoria no mês":"Total do mês"}</small><strong>{brl(total/100)}</strong></div></div>
  {pendencias.length>0&&<details className="ev-fin-error ev-fin-pendencias"><summary>Despesas com valor pendente de conferência</summary><ul>
   {pendencias.map((p,i)=><li key={i}>{p}</li>)}
  </ul></details>}
  <div className="ev-fin-table ev-fin-despesas-tabela" role="region" aria-label="Despesas do mês" tabIndex={0}>
   <table><thead><tr><th scope="col">Despesa</th><th scope="col">Origem do pagamento</th><th scope="col">Valor</th></tr></thead>
    <tbody>{dias.map(([dia,grupo])=><Fragment key={dia}>
      {grupo.lancamentos.map(d=>{
       const fornecedor=fornecedorNaDespesa(d);
       const descricao=d.descricao?.trim();
       const origem=d.origem.includes('Pagamento anterior')?'anterior'
        :d.origem.toLowerCase().startsWith('dinheiro')?'dinheiro'
        :d.origem==='Origem não registrada'?'indefinida':'outra';
       return <tr key={d.id}>
        <td>{fornecedor&&<><strong>{fornecedor}</strong>{descricao&&' · '}</>}{descricao}</td>
        <td><span className="ev-fin-despesas-origem" data-origem={origem}>{d.origem}</span></td>
        <td className={Number(d.valor_pago)<0?'ev-fin-despesa-estorno':undefined}>{brl(Number(d.valor_pago))}</td>
       </tr>;
      })}
      <tr className="ev-fin-total-dia"><td colSpan={2}>TOTAL DO DIA · {dia.split('-').reverse().join('/')}</td><td>{brl(grupo.centavos/100)}</td></tr>
    </Fragment>)}
    {!dias.length&&<tr><td colSpan={3}>{quantidadeCategorias?"Nenhuma despesa para a seleção no mês.":pendencias.length?"Nenhuma despesa conferida no mês.":"Nenhuma despesa paga no mês."}</td></tr>}
    </tbody>
   </table>
  </div>
 </>;
}
