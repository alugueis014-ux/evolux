'use client';
import {useState,useEffect} from 'react';
import {fetchGuia} from '@/lib/sessao-guia-client';
import {pagamentosLiquidos} from '@/lib/pagamentos-liquidos';
import {excelLivro,imprimirLivro,type LinhaLivro} from '@/lib/exportar-livro-caixa';
type R=Record<string,any>;
const hoje=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
const br=(v:number)=>v.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const n=(v:unknown)=>Number(v)||0;
const dia=(v:string)=>new Date(v).toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
const opcoes:Record<string,string>={negativo:'Estoque negativo',custo:'Sem preço de custo',barras:'Sem código de barras',parados:'Produtos sem movimentação',ranking:'Produtos mais vendidos',menos:'Produtos menos vendidos',dias:'Dias com mais vendas',vendedores:'Vendedores com mais vendas',ajustes:'Histórico de ajustes manuais',reposicao:'Sugestão de reposição',periodo:'Vendas por período',taxas:'Taxas de cartões',descontos:'Descontos concedidos',vendedor:'Vendas por vendedor',abaixo:'Vendas abaixo do custo'};
const formas=['dinheiro','pix','debito','credito','cartao'] as const;
const rotulos=['Dinheiro','PIX','Débito','Crédito','Cartão sem modalidade'];
export default function RelatoriosGerenciais({modoInicial,token,fechar}:{modoInicial:string;token:()=>Promise<string>;fechar:()=>void}){
 const [modo,M]=useState(modoInicial),[inicio,I]=useState(hoje().slice(0,8)+'01'),[fim,F]=useState(hoje()),[cobertura,C]=useState(30),[dados,D]=useState<R|null>(null),[busy,B]=useState(false),[erro,E]=useState('');
 const estoque=['negativo','custo','barras','parados','ranking','menos','ajustes','reposicao'].includes(modo);
 useEffect(()=>{const fn=(e:KeyboardEvent)=>{if(e.key==='Escape')fechar()};window.addEventListener('keydown',fn);return()=>window.removeEventListener('keydown',fn)},[fechar]);
 async function consultar(){B(true);D(null);E('');try{const headers={Authorization:'Bearer '+await token()};const q=new URLSearchParams({inicio,fim});const ler=async(path:string)=>{const r=await fetchGuia(path+'?'+q,{headers,cache:'no-store'});const j=await r.json();if(!r.ok)throw Error(j.error);return j};if(modo==='periodo')q.set('trocas','1');const [cadastro,vendas]=await Promise.all([estoque?ler('/api/relatorios/gerencial'):{},!estoque||['ranking','menos','parados','reposicao'].includes(modo)?ler('/api/relatorios/vendas'):{}]);D({...cadastro,...vendas});}catch(e){E(e instanceof Error?e.message:'Falha na consulta')}finally{B(false)}}
 const d=dados||{},produtos:R[]=d.produtos||[],mov:R[]=d.movimentos||[],vendas:R[]=(d.registros||[]).filter((v:R)=>v.situacao==='concluida'),itens:R[]=d.itens||[],pag:R[]=d.pagamentos||[];
 const vm=new Map(vendas.map(v=>[v.id,v])),tm=new Map((d.turnos||[]).map((v:R)=>[v.id,v])),fm=new Map((d.funcionarios||[]).map((v:R)=>[v.id,v]));
 const nome=(v:R)=>String((fm.get((tm.get(v.caixa_turno_id) as R|undefined)?.funcionario_id) as R|undefined)?.nome||'Não identificado');
 function vendedoresNoTurno(vs:R[]){
  const vendedores=new Map<string,R[]>();
  for(const v of vs){const operador=(tm.get(v.caixa_turno_id) as R|undefined)?.funcionario_id||'';const lista=vendedores.get(operador)||[];lista.push(v);vendedores.set(operador,lista);}
  return [...vendedores.values()].sort((a,b)=>nome(a[0]).localeCompare(nome(b[0]),'pt-BR'));
 }
 const qtd=new Map<string,number>();
 const receitaProduto=new Map<string,number>();
 for(const i of itens){
  const v=vm.get(i.venda_id);if(!v)continue;
  qtd.set(i.produto_id,(qtd.get(i.produto_id)||0)+n(i.quantidade));
  const fator=n(v.subtotal)?n(v.total)/n(v.subtotal):1;
  receitaProduto.set(i.produto_id,(receitaProduto.get(i.produto_id)||0)+n(i.subtotal)*fator);
 }
 const movimentados=new Set([...mov.map(m=>m.produto_id),...qtd.keys()]),pm=new Map(produtos.map(p=>[p.id,p]));
 const contexto=(v:R)=>[dia(v.criada_em),String((tm.get(v.caixa_turno_id) as R|undefined)?.numero??'—'),nome(v)];
 const compararContexto=(a:(string|number)[],b:(string|number)[])=>String(a[0]).localeCompare(String(b[0]))||String(a[1]).localeCompare(String(b[1]),'pt-BR',{numeric:true})||String(a[2]).localeCompare(String(b[2]),'pt-BR');
 let cols:string[]=[],rows:(string|number)[][]=[];
 if(estoque){cols=['Código','Código de barras','Produto','Estoque','Custo'];const base=(p:R)=>[String(p.codigo),p.codigo_barras||'—',p.descricao,n(p.estoque_atual),br(n(p.preco_custo))];let ps=produtos.filter(p=>p.ativo);if(modo==='negativo')ps=ps.filter(p=>n(p.estoque_atual)<0);if(modo==='custo')ps=ps.filter(p=>n(p.preco_custo)<=0);if(modo==='barras')ps=ps.filter(p=>!String(p.codigo_barras||'').trim());if(modo==='parados')ps=ps.filter(p=>!movimentados.has(p.id));if(modo==='ranking'||modo==='menos'){cols.push('Unidades vendidas','Vendas líquidas');ps=produtos.filter(p=>(qtd.get(p.id)||0)>0).sort((a,b)=>(modo==='menos'?1:-1)*((qtd.get(a.id)||0)-(qtd.get(b.id)||0))||String(a.descricao).localeCompare(String(b.descricao),'pt-BR'));}if(modo==='reposicao')cols.push('Vendidas','Sugestão');const dias=Math.max(1,Math.round((+new Date(fim)-+new Date(inicio))/86400000)+1);rows=ps.map(p=>{const q=qtd.get(p.id)||0;return [...base(p),...(['ranking','menos'].includes(modo)?[q,br(receitaProduto.get(p.id)||0)]:modo==='reposicao'?[q,Math.max(0,Math.ceil(q/dias*cobertura-n(p.estoque_atual)))]:[])]});if(modo==='reposicao')rows=rows.filter(r=>n(r[6])>0).sort((a,b)=>n(b[6])-n(a[6]));if(modo==='ajustes'){cols=['Data','Produto','Tipo','Quantidade','Motivo'];rows=mov.filter(m=>/ajust|invent.rio/i.test(m.motivo||'')).map(m=>[dia(m.created_at),pm.get(m.produto_id)?.descricao||m.produto_id,m.tipo,n(m.quantidade),m.motivo||'']);}}
 if(modo==='dias'||modo==='vendedores'){
  cols=[modo==='dias'?'Data':'Vendedor','Vendas concluídas','Valor líquido'];
  const porGrupo=new Map<string,{rotulo:string;quantidade:number;valor:number}>();
  for(const v of vendas){
   const data=dia(v.criada_em);
   const operador=(tm.get(v.caixa_turno_id) as R|undefined)?.funcionario_id;
   const chave=modo==='dias'?data:String(operador||'sem-vendedor');
   const rotulo=modo==='dias'?data.split('-').reverse().join('/')+' · '+new Intl.DateTimeFormat('pt-BR',{weekday:'long',timeZone:'America/Sao_Paulo'}).format(new Date(v.criada_em)):nome(v);
   const grupo=porGrupo.get(chave)||{rotulo,quantidade:0,valor:0};
   grupo.quantidade++;grupo.valor+=Math.round(n(v.total)*100);porGrupo.set(chave,grupo);
  }
  rows=[...porGrupo.values()].sort((a,b)=>b.quantidade-a.quantidade||b.valor-a.valor||a.rotulo.localeCompare(b.rotulo,'pt-BR'))
   .map(g=>[g.rotulo,g.quantidade,br(g.valor/100)]);
 }
 if(modo==='taxas'){cols=['Data','Turno','Vendedor','Venda','Modalidade','Bruto','Taxa','Líquido'];rows=pag.filter(p=>vm.has(p.venda_id)&&p.forma==='cartao').map(p=>[...contexto(vm.get(p.venda_id)!),String(vm.get(p.venda_id)?.numero),p.modalidade||'Não identificada',br(n(p.valor)),p.taxa_valor==null?'Indisponível':br(n(p.taxa_valor)),p.valor_liquido==null?'Indisponível':br(n(p.valor_liquido))]);}
 if(modo==='descontos'){cols=['Data','Turno','Vendedor','Venda','Desconto','Total'];rows=vendas.filter(v=>n(v.desconto)>0).map(v=>[...contexto(v),String(v.numero),br(n(v.desconto)),br(n(v.total))]);}
 if(modo==='vendedor'){
  cols=['Data','Turno','Vendedor','Vendas','Descontos','Total'];
  const gruposVenda=new Map<string,{grupo:string[];vendas:number;descontos:number;total:number}>();
  for(const v of vendas){
   const grupo=contexto(v), turno=tm.get(v.caixa_turno_id) as R|undefined;
   const chave=JSON.stringify([grupo[0],v.caixa_turno_id,turno?.funcionario_id]);
   const a=gruposVenda.get(chave)||{grupo,vendas:0,descontos:0,total:0};
   a.vendas++;a.descontos+=Math.round(n(v.desconto)*100);a.total+=Math.round(n(v.total)*100);gruposVenda.set(chave,a);
  }
  rows=[...gruposVenda.values()].map(a=>[...a.grupo,a.vendas,br(a.descontos/100),br(a.total/100)]);
 }
 if(modo==='abaixo'){cols=['Data','Turno','Vendedor','Venda','Produto','Quantidade','Receita líquida','Custo'];for(const i of itens){const v=vm.get(i.venda_id);if(!v||i.custo_unitario==null||n(i.custo_unitario)<=0)continue;const liq=n(i.subtotal)*(1-(n(v.subtotal)?n(v.desconto)/n(v.subtotal):0)),c=n(i.custo_unitario)*n(i.quantidade);if(liq<c)rows.push([...contexto(v),String(v.numero),i.descricao,n(i.quantidade),br(liq),br(c)]);}}
 if(['taxas','descontos','vendedor','abaixo'].includes(modo))rows.sort(compararContexto);
 let falhaPagamentos=false;const liquidos=(v:R,ps:R[])=>{try{return pagamentosLiquidos(ps,v)}catch{falhaPagamentos=true;return []}};
 const grupos=new Map<string,Map<string,R[]>>();const pagos=new Map<string,R[]>();for(const p of pag){const l=pagos.get(p.venda_id)||[];l.push(p);pagos.set(p.venda_id,l)}
 if(modo==='periodo'){for(const v of [...vendas.map(v=>({...v,operacao:'Venda',data:v.criada_em,ps:liquidos(v,pagos.get(v.id)||[])})),...(d.trocas||[]).map((t:R)=>({...t,operacao:'Troca',data:t.concluido_em,ps:t.pagamentos||[]}))]){const k=dia(v.data),g=grupos.get(k)||new Map<string,R[]>(),t=v.caixa_turno_id||'sem-turno';g.set(t,[...(g.get(t)||[]),v]);grupos.set(k,g)}}
 function resumo(vs:R[]){const a=[0,0,0,0,0];for(const v of vs)for(const p of v.ps||[]){const k=p.forma==='cartao'?(p.modalidade||'cartao'):p.forma;const j=formas.indexOf(k);if(j>=0)a[j]+=Math.round(n(p.valor)*100)}return a.map(x=>x/100)}
 const dias=[...grupos].sort(([a],[b])=>a.localeCompare(b));
 const turnosDoDia=(g:Map<string,R[]>)=>[...g].sort(([a],[b])=>String((tm.get(a) as R|undefined)?.aberto_em||'').localeCompare(String((tm.get(b) as R|undefined)?.aberto_em||'')));
 const todos=[...grupos.values()].flatMap(g=>[...g.values()].flat());const cards=(vs:R[])=>{const a=resumo(vs);return <div style={{display:'flex',gap:8,flexWrap:'wrap',margin:'8px 0'}}>{a.map((v,i)=>(i<4||v!==0)&&<div key={i} style={{flex:1,border:'1px solid #dbe4f1',borderRadius:8,padding:8,borderTop:`3px solid ${['#078443','#089B91','#0866D9','#7654C4','#64748b'][i]}`}}><small>{rotulos[i]}</small><br/><strong>{br(v)}</strong></div>)}</div>};
 function exportar(excel:boolean){const linhas:LinhaLivro[]=[{tipo:'cabecalho',celulas:[opcoes[modo]]},{tipo:'cabecalho',celulas:[`${inicio} a ${fim}`]}];if(modo==='periodo'){linhas.push({tipo:'cabecalho',celulas:['Data','Turno','Vendedor','Operação','Valor',...rotulos]});for(const [k,g] of dias)for(const [t,vs] of turnosDoDia(g))for(const vendedor of vendedoresNoTurno(vs))for(const v of vendedor)linhas.push({tipo:'cabecalho',celulas:[k,String((tm.get(t) as R|undefined)?.numero||'Não identificado'),nome(v),v.operacao+' '+(v.numero||''),br(n(v.total)),...resumo([v]).map(br)]});linhas.push({tipo:'cabecalho',celulas:['TOTAL','','','',br(resumo(todos).reduce((a,b)=>a+b,0)),...resumo(todos).map(br)]});}else{linhas.push({tipo:'cabecalho',celulas:cols});for(const r of rows)linhas.push({tipo:'cabecalho',celulas:r.map(String)});}try{if(excel)excelLivro(linhas,inicio);else imprimirLivro(linhas,inicio,false,opcoes[modo])}catch(e){E(e instanceof Error?e.message:'Falha na exportação')}}
 return <div className="ev-product-overlay"><section role="dialog" aria-modal="true" className="ev-product-window ev-relatorios-gerenciais" style={{width:'min(1100px,96vw)',maxHeight:'94vh',overflow:'auto',background:'white',color:'#10264c',borderRadius:14}}><div className="ev-product-heading"><h2>{opcoes[modo]}</h2><button onClick={fechar}>×</button></div><div style={{padding:16}}><div style={{display:'flex',gap:10,flexWrap:'wrap',alignItems:'end'}}><label>Relatório<select disabled={busy} value={modo} onChange={e=>{M(e.target.value);D(null)}}>{Object.entries(opcoes).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label>Início<input disabled={busy} type="date" value={inicio} onChange={e=>{I(e.target.value);D(null)}}/></label><label>Fim<input disabled={busy} type="date" value={fim} onChange={e=>{F(e.target.value);D(null)}}/></label>{modo==='reposicao'&&<label>Cobertura (dias)<input type="number" min={1} max={365} value={cobertura} onChange={e=>C(Math.max(1,Math.min(365,n(e.target.value))))}/></label>}<button disabled={busy} onClick={()=>void consultar()}>{busy?'Consultando…':'Consultar'}</button><button disabled={!dados||busy||falhaPagamentos||!!d.erroTrocas} onClick={()=>exportar(false)}>Abrir prévia</button><button disabled={!dados||busy||falhaPagamentos||!!d.erroTrocas} onClick={()=>exportar(true)}>Excel</button></div>{erro&&<p role="alert">{erro}</p>}{dados&&<div>{modo==='menos'&&<p>Produtos com pelo menos uma venda concluída no período.</p>}{modo==='parados'&&<p>Produtos ativos sem entrada, saída ou venda concluída no período.</p>}{modo==='ajustes'&&<p>Movimentações identificadas pelo motivo; registros antigos podem não identificar o funcionário.</p>}{modo==='reposicao'&&<p>Estimativa baseada nas vendas concluídas do período, sem considerar prazo de fornecedor ou devoluções.</p>}{modo==='abaixo'&&<p>Itens sem custo histórico válido não são classificados.</p>}{modo==='periodo'?<>{falhaPagamentos&&<p role="alert">Pagamentos inconsistentes: totais parciais.</p>}{d.erroTrocas&&<p role="alert">{d.erroTrocas}</p>}{dias.map(([k,g])=><details key={k} style={{border:'1px solid #dbe4f1',padding:10,marginTop:10,borderRadius:8}}><summary style={{cursor:'pointer',fontWeight:700}}>{k.split('-').reverse().join('/')} — {br(resumo([...g.values()].flat()).reduce((a,b)=>a+b,0))}</summary>{cards([...g.values()].flat())}{turnosDoDia(g).map(([t,vs])=><details key={t} style={{padding:8}}><summary style={{cursor:'pointer'}}>Caixa — turno {String((tm.get(t) as R|undefined)?.numero||'Não identificado')} — {br(resumo(vs).reduce((a,b)=>a+b,0))}</summary>{cards(vs)}{vendedoresNoTurno(vs).map(lista=><section key={lista[0].id}><h4>{nome(lista[0])}</h4>{lista.map(v=><div key={v.operacao+v.id}>{v.operacao} {v.numero||''} · {new Date(v.data).toLocaleTimeString('pt-BR',{timeZone:'America/Sao_Paulo'})} · {br(n(v.total))}</div>)}</section>)}</details>)}</details>)}<h3>Total do período: {br(resumo(todos).reduce((a,b)=>a+b,0))}</h3>{cards(todos)}</>:<><p>{rows.length} registros</p><div style={{overflow:'auto',maxHeight:'65vh'}}><table style={{width:'100%',borderCollapse:'collapse'}}><thead><tr>{cols.map(c=><th key={c} style={{textAlign:'left',padding:8}}>{c}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j} style={{padding:7,borderBottom:'1px solid #e2e8f0'}}>{v}</td>)}</tr>)}</tbody></table></div></>}</div>}</div></section></div>
}
