"use client";

import {totalLivroCaixa} from "@/lib/total-livro-caixa";
import {fetchGuia} from "@/lib/sessao-guia-client";
import { useEffect, useMemo, useState } from "react";
import { excelLivro, imprimirLivro, type LinhaLivro } from "@/lib/exportar-livro-caixa";
import {clienteEmpresa as createClient} from "@/lib/supabase-browser";

type Receita = {id:string;descricao:string;data:string;valor:number};
const somaReceitas=(rows:Receita[])=>rows.reduce((a,r)=>a+Math.round(Number(r.valor)*100),0)/100;
type Fechamento = { id:string; turno_numero:number; aberto_em:string; fechado_em:string; operador:string; dinheiro:number; pix:number; debito:number; credito:number; cartao_crediario:number; taxas:number; diferenca:number };
const formas = ['dinheiro','pix','debito','credito','cartao_crediario'] as const;
const rotulos = ['Dinheiro','PIX','Débito','Crédito','Cartão crediário (bruto)'];
const soma = (rows:Fechamento[]) => Object.fromEntries(formas.map(k=>[k,rows.reduce((a,r)=>a+Math.round(r[k]*100),0)/100])) as Record<typeof formas[number],number>;
const total = (r:Record<typeof formas[number],number>)=>formas.reduce((a,k)=>a+Math.round(r[k]*100),0)/100;
const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL && (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
  ? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!) : null;
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const somaDif=(rows:Fechamento[])=>rows.reduce((a,r)=>a+Math.round(Number(r.diferenca)*100),0)/100;
const dif=(n:number)=><span style={{color:n>0?"#078443":n<0?"#D32232":"#64748B",background:"#fff",borderRadius:4,padding:"2px 4px",fontWeight:700}}>{n>0?"+ ":n<0?"− ":""}{brl(Math.abs(n))}</span>;
const numero = (n: unknown) => Number(n) || 0;
const diaLocal = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));

export default function FinanceiroModal({ onClose }: { onClose: () => void }) {
  const [mes, setMes] = useState(() => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" }).format(new Date()));
  const [receitas,setReceitas]=useState<Receita[]>([]);
  const [despesas,setDespesas]=useState<{id:string;descricao:string;pago_em:string;valor_pago:number}[]>([]);
  const [fechamentos, setFechamentos] = useState<Fechamento[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [empresa,setEmpresa]=useState<{razao_social:string;nome_fantasia:string;documento:string}|null>(null);
  const [erroExportacao,setErroExportacao]=useState("");
  const [mesCarregado,setMesCarregado]=useState("");
  const [erro, setErro] = useState("");
  const [detalhe, setDetalhe] = useState<string | null>(null);
  useEffect(() => {
    let ativo = true;
    async function carregar() {
      if (!supabase) { setErro("Conexão Supabase indisponível."); return; }
      setCarregando(true); setErro(""); setDetalhe(null);
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) throw new Error("Sessão expirada. Faça login novamente.");
        const res = await fetchGuia(`/api/financeiro?mes=${encodeURIComponent(mes)}`, { headers: { Authorization: `Bearer ${session.access_token}` }, cache: "no-store" });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Não foi possível consultar o Livro-Caixa.");
        if (ativo) {setFechamentos(json.fechamentos || []);setDespesas(json.despesas||[]);setReceitas(json.receitas||[]);setEmpresa(json.empresa);setMesCarregado(mes);}
      } catch (e) { if (ativo) { setFechamentos([]);setDespesas([]);setReceitas([]); setErro(e instanceof Error ? e.message : "Falha na consulta."); } }
      finally { if (ativo) setCarregando(false); }
    }
    void carregar(); return () => { ativo = false; };
  }, [mes]);
  useEffect(() => {
    const fechar = (e: KeyboardEvent) => { if (e.key === "Escape") { if (detalhe) setDetalhe(null); else onClose(); } };
    window.addEventListener("keydown", fechar); return () => window.removeEventListener("keydown", fechar);
  }, [detalhe, onClose]);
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
  const exportar=(tipo:'excel'|'pdf'|'imprimir')=>{setErroExportacao("");try{
    if(!empresa||mesCarregado!==mes||erro||carregando)return;
    const [ano,m]=mes.split('-').map(Number);const ultimo=new Date(Date.UTC(ano,m,0)).getUTCDate();
    const linhasExport:LinhaLivro[]=[{tipo:'cabecalho',celulas:['LIVRO DE CAIXA']},{tipo:'cabecalho',celulas:[empresa.nome_fantasia||empresa.razao_social]},{tipo:'cabecalho',celulas:[`Razão social: ${empresa.razao_social} | CPF/CNPJ: ${empresa.documento||'Não informado'}`]},{tipo:'cabecalho',celulas:[`Período: 01/${mes.slice(5)}/${ano} a ${ultimo}/${mes.slice(5)}/${ano} | Emissão: ${new Date().toLocaleString('pt-BR')}`]},{tipo:'cabecalho',celulas:['Turno','Operador',...rotulos,'Sobra/Falta (dinheiro)','Outras receitas','Total']}];
    for(const d of linhas){linhasExport.push({tipo:'dia',celulas:[d.dia.split('-').reverse().join('/')]});for(const t of d.turnos)linhasExport.push({tipo:'turno',celulas:[`Turno ${t.turno_numero}`,t.operador,...formas.map(k=>t[k]),Number(t.diferenca),0,total(t)+Number(t.diferenca)]});for(const r of d.receitas)linhasExport.push({tipo:'turno',celulas:['Outra receita',r.descricao,...formas.map(()=>0),0,Number(r.valor),Number(r.valor)]});linhasExport.push({tipo:'total',celulas:['TOTAL DO DIA','',...formas.map(k=>d.valores[k]),somaDif(d.turnos),somaReceitas(d.receitas),total(d.valores)+somaDif(d.turnos)+somaReceitas(d.receitas)]});}
    linhasExport.push({tipo:'total',celulas:['TOTAL GERAL DO MÊS','',...formas.map(k=>totais[k]),somaDif(fechamentos),receitasTotal,totalAjustado]},{tipo:'cabecalho',celulas:['Fechamentos aprovados, agrupados pela data de abertura do turno. Cartões de vendas líquidos de taxas; cartão de crediário bruto; valores não representam necessariamente depósitos bancários. Contas pagas registradas abaixo.']});
    linhasExport.push({tipo:'cabecalho',celulas:['OUTRAS RECEITAS']},...receitas.map(r=>({tipo:'cabecalho' as const,celulas:[r.data,r.descricao,brl(Number(r.valor))]})),{tipo:'cabecalho',celulas:['Total outras receitas',brl(receitasTotal)]});
    linhasExport.push({tipo:'cabecalho',celulas:['CONTAS PAGAS NO MÊS']},...despesas.map(d=>({tipo:'cabecalho' as const,celulas:[d.pago_em,d.descricao,brl(Number(d.valor_pago))]})),{tipo:'cabecalho',celulas:['Total de contas pagas',brl(despesasTotal)]},{tipo:'cabecalho',celulas:['Diferença gerencial parcial',brl(diferencaGerencial)]});
    if(tipo==='excel')excelLivro(linhasExport,mes);else imprimirLivro(linhasExport,mes,tipo==='pdf');
  }catch(e){setErroExportacao(e instanceof Error?e.message:'Falha ao exportar.');}};
  const bloqueado=!!erro||carregando||!empresa||mesCarregado!==mes;
  const selecionado=linhas.find(x=>x.dia===detalhe);
  return <div className="ev-fin-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <section className="ev-fin-modal" role="dialog" aria-modal="true" aria-label="Livro de Caixa">
      <header className="ev-fin-head"><div><h2>Livro de Caixa</h2><p>Livro-Caixa mensal • fechamentos aprovados e outras receitas</p></div><button onClick={onClose} aria-label="Fechar">×</button></header>

      <div className="ev-fin-controls"><label>Mês de referência <input type="month" value={mes} onChange={e => setMes(e.target.value)} /></label><div className="ev-fin-export"><button disabled={bloqueado} onClick={()=>exportar('imprimir')}>Imprimir</button><button disabled={bloqueado} onClick={()=>exportar('pdf')}>Exportar PDF</button><button disabled={bloqueado} onClick={()=>exportar('excel')}>Exportar Excel</button></div></div>
      {!erro&&!carregando&&<div className="ev-fin-summary">{formas.map((k,i)=><div key={k}><small>{rotulos[i]}</small><strong>{brl(totais[k])}</strong></div>)}</div>}
      <p className="ev-fin-note">Sobra/Falta refere-se ao dinheiro contado na gaveta. Recebimentos líquidos agrupados pela data de abertura do turno (somente fechamentos aprovados), incluindo trocas. Cartões de vendas com taxas históricas descontadas; cartão de crediário em valor bruto, sem modalidade ou taxa histórica; não representam necessariamente depósitos bancários. Outras receitas confirmadas entram na data informada no lançamento, independentemente de turno. Contas pagas são consideradas pela data de pagamento; a diferença gerencial inclui sobras e faltas, não representa saldo bancário nem lucro contábil.</p>
      {erroExportacao&&<div className="ev-fin-error" role="alert">{erroExportacao}</div>}
      {erro&&<div className="ev-fin-error" role="alert">{erro}</div>}
      <div className="ev-fin-table"><table><thead><tr><th>Dia / Turno</th><th>Operador</th>{rotulos.map(r=><th key={r}>{r}</th>)}<th>Sobra/Falta</th><th>Outras receitas</th><th>Total</th><th>Ações</th></tr></thead><tbody>
      {carregando?<tr><td colSpan={11}>Consultando fechamentos...</td></tr>:erro?<tr><td colSpan={11}>Totais indisponíveis.</td></tr>:!linhas.length?<tr><td colSpan={11}>Nenhuma movimentação no período.</td></tr>:linhas.map(x=><Grupo key={x.dia} dia={x.dia} turnos={x.turnos} valores={x.valores} receitas={x.receitas} ver={()=>setDetalhe(x.dia)}/>)}
      {!erro&&!carregando&&linhas.length>0&&<tr className="ev-fin-total-mes"><td colSpan={2}>TOTAL GERAL DO MÊS</td>{formas.map(k=><td key={k}>{brl(totais[k])}</td>)}<td>{dif(somaDif(fechamentos))}</td><td>{brl(receitasTotal)}</td><td>{brl(totalAjustado)}</td><td/></tr>}
      </tbody></table></div>
      {!erro&&!carregando&&<div style={{padding:"8px 22px"}}><strong>Outras receitas: {brl(receitasTotal)} · Contas pagas: {brl(despesasTotal)} · Diferença gerencial: {brl(diferencaGerencial)}</strong><details><summary>Detalhar contas pagas</summary>{despesas.map(d=><div key={d.id}>{d.pago_em} — {d.descricao} — {brl(Number(d.valor_pago))}</div>)}</details></div>}
      <footer className="ev-fin-footer"><span>{fechamentos.length} fechamento(s) aprovado(s)</span><button onClick={onClose}>Fechar</button></footer>
      {selecionado&&<div className="ev-fin-detail-overlay"><section className="ev-fin-detail" role="dialog" aria-label="Detalhes do dia"><header><h3>{selecionado.dia.split('-').reverse().join('/')}</h3><button onClick={()=>setDetalhe(null)}>×</button></header><div className="ev-fin-detail-body">{selecionado.turnos.map(t=><article key={t.id}><b>Turno {t.turno_numero} — {t.operador}</b>{formas.map((k,i)=><span key={k}>{rotulos[i]}: {brl(t[k])}</span>)}<span>Cartões brutos: {brl(t.debito+t.credito+t.taxas)}</span><span>Taxas: {brl(t.taxas)}</span><span>Diferença de caixa: {brl(numero(t.diferenca))}</span></article>)}{selecionado.receitas.map(r=><article key={r.id}><b>Outra receita</b><span>{r.descricao}: {brl(Number(r.valor))}</span></article>)}</div><footer><button onClick={()=>setDetalhe(null)}>Fechar</button></footer></section></div>}
    </section>
    <style jsx global>{`
      .ev-fin-overlay{position:fixed;inset:0;z-index:2700;background:#07162fa8;display:flex;align-items:center;justify-content:center;padding:16px}.ev-fin-modal{width:min(1160px,100%);height:min(780px,calc(100dvh - 32px));display:flex;flex-direction:column;overflow:hidden;background:#fff;border-radius:16px;box-shadow:0 24px 75px #06152c55;color:#152b4a}.ev-fin-head{background:#0b2454;color:#fff;display:flex;align-items:center;justify-content:space-between;padding:19px 24px}.ev-fin-head h2{font-size:21px;color:#fff;margin:0}.ev-fin-head p{font-size:12px;color:#dce7fa;margin:6px 0 0}.ev-fin-head button,.ev-fin-detail header button{background:transparent;color:#fff;border:0;font-size:28px;cursor:pointer}.ev-fin-tabs{display:flex;gap:8px;overflow-x:auto;padding:12px 20px;border-bottom:1px solid #e1e9f4;white-space:nowrap}.ev-fin-tabs strong,.ev-fin-tabs span{padding:9px 12px;border-radius:8px;font-size:12px}.ev-fin-tabs strong{background:#0b2454;color:white}.ev-fin-tabs span{background:#f0f4fa;color:#8190a4}.ev-fin-controls{display:flex;justify-content:space-between;align-items:end;gap:12px;padding:14px 22px}.ev-fin-controls label{display:flex;flex-direction:column;gap:5px;font-size:12px;font-weight:700}.ev-fin-controls input{padding:8px;border:1px solid #cbd8e8;border-radius:8px}.ev-fin-controls button,.ev-fin-footer button,.ev-fin-table button,.ev-fin-detail footer button{background:#0b2454;color:white;border:0;border-radius:8px;padding:9px 14px;cursor:pointer;font-weight:700}.ev-fin-summary{display:grid;grid-template-columns:repeat(5,1fr);gap:12px;margin:0 22px 12px}.ev-fin-summary div{border:1px solid #dce5f0;border-radius:10px;padding:13px;background:#f6f9fe;display:flex;flex-direction:column;gap:6px}.ev-fin-summary small{color:#667b94;font-size:11px}.ev-fin-summary strong{font-size:20px;color:#0b2454}.ev-fin-note{font-size:11px;line-height:1.5;color:#5c6f85;margin:0 22px 12px}.ev-fin-error{background:#fff0ee;color:#9d2b20;padding:12px;margin:0 22px 10px;border-radius:8px}.ev-fin-table{overflow:auto;flex:1;min-height:0;margin:0 22px 12px;border:1px solid #dce5f0;border-radius:9px}.ev-fin-table table{width:100%;border-collapse:collapse;font-size:12px;white-space:nowrap}.ev-fin-table th{position:sticky;top:0;background:#eef3fb;color:#263b5b;text-align:right;padding:12px}.ev-fin-table th:first-child,.ev-fin-table td:first-child{text-align:left}.ev-fin-table td{border-top:1px solid #e4ebf4;text-align:right;padding:10px 12px}.ev-fin-footer{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 22px;border-top:1px solid #e4ebf4;font-size:12px;color:#667b94}.ev-fin-detail-overlay{position:absolute;inset:0;z-index:1;background:#06152ca8;display:flex;align-items:center;justify-content:center;padding:20px}.ev-fin-detail{width:min(580px,100%);max-height:80vh;overflow:hidden;display:flex;flex-direction:column;background:#fff;border-radius:14px}.ev-fin-detail header{background:#0b2454;color:white;display:flex;align-items:center;justify-content:space-between;padding:15px 20px}.ev-fin-detail h3{margin:0;font-size:17px}.ev-fin-detail-body{padding:18px;overflow:auto;display:grid;gap:12px}.ev-fin-detail article{background:#f5f8fc;border:1px solid #dce5f0;border-radius:10px;padding:12px;display:grid;gap:6px;font-size:13px}.ev-fin-detail footer{padding:12px 18px;text-align:right}@media(max-width:680px){.ev-fin-summary{grid-template-columns:1fr}.ev-fin-modal{height:calc(100dvh - 16px)}.ev-fin-head{padding:15px}}
      .ev-fin-table .ev-fin-total-dia td,.ev-fin-table .ev-fin-total-mes td{background:#10264c;color:white;font-weight:800;padding:15px 10px}.ev-fin-table .ev-fin-total-mes td{font-size:14px;border-top:5px solid white}.ev-fin-table .ev-fin-dia td{background:#eef3fb;font-weight:700;text-align:left}.ev-fin-table .ev-fin-total-dia button{background:white;color:#10264c}.ev-fin-export{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}.ev-fin-export button:nth-child(2){background:#D32232}.ev-fin-export button:nth-child(3){background:#078443}.ev-fin-controls button:disabled{opacity:.5;cursor:not-allowed}
      @media print{body *{visibility:hidden!important}.ev-fin-modal,.ev-fin-modal *{visibility:visible!important}.ev-fin-modal{position:static;width:100%;height:auto;overflow:visible;box-shadow:none;display:block}.ev-fin-table{overflow:visible}.ev-fin-overlay{position:absolute;display:block}.ev-fin-table tr{break-inside:avoid;print-color-adjust:exact;-webkit-print-color-adjust:exact}.ev-fin-table th{position:static}.ev-fin-overlay{background:white;padding:0}.ev-fin-controls button,.ev-fin-footer button,.ev-fin-table button,.ev-fin-detail-overlay{display:none!important}}
    `}</style>
  </div>;
}

function Grupo({dia,turnos,valores,receitas,ver}:{dia:string;turnos:Fechamento[];valores:ReturnType<typeof soma>;receitas:Receita[];ver:()=>void}){return <><tr className="ev-fin-dia"><td colSpan={11}>{dia.split('-').reverse().join('/')}</td></tr>{turnos.map(t=><tr key={t.id}><td>Turno {t.turno_numero}</td><td>{t.operador}</td>{formas.map(k=><td key={k}>{brl(t[k])}</td>)}<td>{dif(Number(t.diferenca))}</td><td>—</td><td>{brl(total(t)+Number(t.diferenca))}</td><td/></tr>)}<tr className="ev-fin-total-dia"><td colSpan={2}>TOTAL DO DIA</td>{formas.map(k=><td key={k}>{brl(valores[k])}</td>)}<td>{dif(somaDif(turnos))}</td><td>{brl(somaReceitas(receitas))}</td><td>{brl(total(valores)+somaDif(turnos)+somaReceitas(receitas))}</td><td><button onClick={ver}>Ver</button></td></tr></>}
