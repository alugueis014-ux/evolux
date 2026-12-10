'use client';
import {fetchGuia} from "@/lib/sessao-guia-client";
import {controleZoomRelatorio,estiloZoomRelatorio,iniciarZoomRelatorio} from "@/lib/zoom-relatorio";
import {pagamentosLiquidos} from "@/lib/pagamentos-liquidos";
import {useState,useEffect,useRef,type ReactNode} from 'react';
type R=Record<string,any>;
type Dados=Record<string,R[]>&{erroTrocas?:string};
const moeda=(n:number|null)=>n===null?'Indisponível':n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const hoje=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
const campo={padding:5,border:'1px solid #cbd5e1',borderRadius:6,width:'100%',background:'#fff',color:'#172b49'};
export default function RelatorioVendas({fechar,token,rapido=false,seletor}:{fechar:()=>void;token:()=>Promise<string>;rapido?:boolean;seletor?:ReactNode}){
 const [inicio,si]=useState(rapido?hoje():hoje().slice(0,8)+'01'),[fim,sf]=useState(hoje()),[modo,sm]=useState('vendas'),[detSelecionado,sd]=useState('venda'),[dados,S]=useState<Dados|null>(null),[erro,E]=useState(''),[busy,B]=useState(false),[f,F]=useState<Record<string,string>>({}),[ord,O]=useState('data');
 const det=rapido?'item':detSelecionado;
 const [cad,C]=useState<Dados>({});
 useEffect(()=>{if(rapido)return;let ativo=true;void (async()=>{try{const r=await fetchGuia("/api/relatorios/vendas?cadastros=1",{headers:{Authorization:"Bearer "+await token()},cache:"no-store"});const j=await r.json();if(!r.ok)throw Error(j.error||"Falha nos filtros");if(ativo)C(j);}catch(e){if(ativo)E(e instanceof Error?e.message:"Falha nos filtros");}})();return()=>{ativo=false;};},[rapido]);
 const janela=useRef<Window|null>(null);
 const [preview,Q]=useState(0);
 async function buscar(){if(busy)return;const w=window.open('','_blank');if(!w){E('Permita pop-ups para visualizar o relatório.');return;}janela.current=w;w.document.write('<p>Gerando relatório…</p>');w.document.close();B(true);E('');S(null);try{const r=await fetchGuia('/api/relatorios/vendas?'+new URLSearchParams({inicio,fim:rapido?inicio:fim,trocas:'1',detalhesTrocas:'1'}),{headers:{Authorization:'Bearer '+await token()},cache:'no-store'});const j=await r.json();if(!r.ok)throw Error(j.error||('HTTP '+r.status));S(j);Q(x=>x+1);}catch(e){const msg=e instanceof Error?e.message:'Falha na consulta';E(msg);if(!w.closed){w.document.body.textContent='Não foi possível gerar o relatório: '+msg;}}finally{B(false);}}
 const [periodo,P]=useState('mes');
 function intervalo(p:string){P(p);if(p==='outro')return;const h=hoje();const dt=new Date(h+'T12:00:00Z');if(p==='semana'){dt.setUTCDate(dt.getUTCDate()-((dt.getUTCDay()+6)%7));si(dt.toISOString().slice(0,10));}else si(p==='ano'?h.slice(0,4)+'-01-01':h.slice(0,8)+'01');sf(h);S(null);}
 useEffect(()=>{const fn=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();fechar();}};window.addEventListener('keydown',fn);return()=>window.removeEventListener('keydown',fn);},[fechar]);
 const d=dados||{};const mapa=(k:string)=>new Map((d[k]||[]).map(x=>[x.id,x]));const cl=mapa('clientes'),tu=mapa('turnos'),fu=mapa('funcionarios');
 const porVenda=new Map<string,R[]>();for(const i of d.itens||[]){const l=porVenda.get(i.venda_id)||[];l.push(i);porVenda.set(i.venda_id,l);}
 const filtrados=(d.registros||[]).filter(v=>(!f.turno||v.caixa_turno_id===f.turno)&&(!f.vendedor||tu.get(v.caixa_turno_id)?.funcionario_id===f.vendedor));
 const itemOk=(_i:R)=>true;
 const filtroItem=false;const linhas:R[]=[];let bruto=0,desconto=0,canceladas=0,cmv=0,semCusto=0,contagem=0;
 for(const v of filtrados){const todos=porVenda.get(v.id)||[],items=todos.filter(itemOk);if(filtroItem&&!items.length)continue;const base=Number(v.subtotal),desc=Number(v.desconto||0);const selecionado=filtroItem?items:todos;const sub=filtroItem?items.reduce((s,i)=>s+Number(i.subtotal),0):base;const abat=base?desc*sub/base:0;const liquido=sub-abat;if(v.situacao==='cancelada'){canceladas+=liquido;continue;}if(v.situacao!=='concluida')continue;contagem++;bruto+=sub;desconto+=abat;const custo=selecionado.length&&selecionado.every(i=>i.custo_unitario!=null&&Number(i.custo_unitario)>=0)?selecionado.reduce((s,i)=>s+Number(i.custo_unitario)*Number(i.quantidade),0):null;if(custo===null)semCusto++;else cmv+=custo;
 const pagamentos={dinheiro:0,pix:0,debito:0,credito:0,cartao:0};for(const p of pagamentosLiquidos((d.pagamentos||[]).filter(p=>p.venda_id===v.id),v)){const k=p.forma==='cartao'&&['debito','credito'].includes(p.modalidade)?p.modalidade:p.forma;if(k in pagamentos)pagamentos[k as keyof typeof pagamentos]+=Number(p.valor||0);}
 const comum={turnoId:v.caixa_turno_id,vendedorId:tu.get(v.caixa_turno_id)?.funcionario_id||"",pagamentos,desconto:abat,data:v.criada_em,numero:v.numero,cliente:cl.get(v.cliente_id)?.nome||'Consumidor',vendedor:fu.get(tu.get(v.caixa_turno_id)?.funcionario_id)?.nome||'Não identificado',turno:tu.get(v.caixa_turno_id)?.numero||'—'};
 if(det==='item'){for(const i of selecionado){const val=Number(i.subtotal),liq=val-(base?desc*val/base:0);linhas.push({...comum,produto:i.descricao,codigo_barras:i.codigo_barras,quantidade:i.quantidade,desconto:val-liq,total:liq,custo:i.custo_unitario==null?null:Number(i.custo_unitario)*Number(i.quantidade)});}}else linhas.push({...comum,total:liquido,custo});}
 linhas.sort((a,b)=>ord==='valor'?b.total-a.total:ord==='numero'?Number(b.numero)-Number(a.numero):String(b.data).localeCompare(String(a.data)));

 const dia=(r:R)=>new Date(r.data).toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
 const dataBR=(v:string)=>v.split('-').reverse().join('/');
 const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
 const porItem=det==='item', lucroModo=modo==='lucro';
 const cols=['Nº da venda','Cliente','Vendedor',...(porItem?['Código de barras atual','Descrição do produto','Qtd.']:['Dinheiro','PIX','Débito','Crédito','Cartão s/ modalidade']),'Desconto','Valor líquido',...(lucroModo?['CMV','Lucro bruto','Margem']:[])];
 const margem=(l:number|null,t:number)=>l===null||!t?'—':(100*l/t).toFixed(2).replace('.',',')+'%';
 const valores=(r:R)=>[r.numero,r.cliente,r.vendedor,...(porItem?[r.codigo_barras||'—',r.produto,r.quantidade]:['dinheiro','pix','debito','credito','cartao'].map(k=>moeda(r.pagamentos[k]))),moeda(r.desconto),moeda(r.total),...(lucroModo?[moeda(r.custo),moeda(r.custo===null?null:r.total-r.custo),margem(r.custo===null?null:r.total-r.custo,r.total)]:[])];
 function totais(rs:R[],nome:string){const soma=(k:string)=>rs.reduce((a,r)=>a+Number(r[k]||0),0);const t=soma('total'),c=rs.some(r=>r.custo===null)?null:soma('custo');return [nome,'','',...(porItem?['','',soma('quantidade')]:['dinheiro','pix','debito','credito','cartao'].map(k=>moeda(rs.reduce((a,r)=>a+Number(r.pagamentos[k]||0),0)))),moeda(soma('desconto')),moeda(t),...(lucroModo?[moeda(c),moeda(c===null?null:t-c),margem(c===null?null:t-c,t)]:[])];}
 useEffect(()=>{if(!preview||!dados)return;const w=janela.current;if(!w||w.closed)return;try{const grupos=new Map<string,R[]>();for(const r of linhas){const k=dia(r);grupos.set(k,[...(grupos.get(k)||[]),r]);}const dias=Array.from(grupos.keys()).sort().reverse();const titulo=lucroModo?'RELATÓRIO DE LUCRATIVIDADE':porItem?'RELATÓRIO DE MOVIMENTAÇÃO POR ITEM':'RELATÓRIO DE MOVIMENTAÇÃO POR VENDA';const empresa=d.empresa?.[0];const row=(vs:unknown[],classe='')=>'<tr class="'+classe+'">'+vs.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>';const csvRows:unknown[][]=[['Data','Turno','Vendedor do turno',...cols]];
 let corpo='';
 for(const k of dias){
  const rs=grupos.get(k)!;
  corpo+='<tr class="dia"><th colspan="'+cols.length+'">VENDAS REALIZADAS EM '+dataBR(k)+'</th></tr>';
  const turnos=new Map<string,R[]>();
  for(const r of rs){const id=String(r.turnoId||'');const lista=turnos.get(id)||[];lista.push(r);turnos.set(id,lista);}
  for(const [id,items] of [...turnos].sort(([a],[b])=>String(tu.get(a)?.aberto_em||'').localeCompare(String(tu.get(b)?.aberto_em||'')))){
   const t=tu.get(id);
   const rotulo=t?'Turno '+t.numero:'Turno não identificado';
   corpo+='<tr class="vendedor"><th colspan="'+cols.length+'">'+esc(rotulo)+'</th></tr>';
   const vendedores=new Map<string,R[]>();
   for(const r of items){const id=String(r.vendedorId);const lista=vendedores.get(id)||[];lista.push(r);vendedores.set(id,lista);}
   for(const lista of [...vendedores.values()].sort((a,b)=>String(a[0].vendedor).localeCompare(String(b[0].vendedor),'pt-BR'))){
    const nome=String(lista[0].vendedor);
    corpo+='<tr class="vendedor"><th colspan="'+cols.length+'">'+esc(nome)+'</th></tr>'+lista.map(r=>row(valores(r))).join('')+row(totais(lista,'Subtotal do vendedor'),'subtotal');
    csvRows.push(...lista.map(r=>[dataBR(k),rotulo,nome,...valores(r)]),[dataBR(k),rotulo,nome,...totais(lista,'Subtotal do vendedor')]);
   }
   corpo+=row(totais(items,'Subtotal do turno'),'subtotal');
   csvRows.push([dataBR(k),rotulo,'',...totais(items,'Subtotal do turno')]);
  }
  corpo+=row(totais(rs,'Subtotal do dia'),'subtotal');
  csvRows.push([dataBR(k),'','',...totais(rs,'Subtotal do dia')]);
 }
 corpo+=row(totais(linhas,'TOTAL GERAL'),'total');
 csvRows.push(['','','',...totais(linhas,'TOTAL GERAL')]);
 const trocas=(d.trocas||[]).filter(t=>(!f.turno||t.caixa_turno_id===f.turno)&&(!f.vendedor||tu.get(t.caixa_turno_id)?.funcionario_id===f.vendedor))
  .slice().sort((a,b)=>String(b.concluido_em).localeCompare(String(a.concluido_em)));
 const linhasTrocas:unknown[][]=[];
 const cabecalhoTrocas=['Concluída em','Turno','Operador','Venda original','Movimento','Produto','Qtd.','Valor unitário','Detalhes'];
 const detalhesTrocas=trocas.map(t=>{
  const data=new Date(t.concluido_em).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});
  const turno=tu.get(t.caixa_turno_id);
  const rotuloTurno=turno?`Turno ${turno.numero}`:'Turno não identificado';
  const operador=fu.get(turno?.funcionario_id)?.nome||'Não identificado';
  const venda=t.venda_numero?`Nº ${t.venda_numero}`:'—';
  const motivo=t.motivo||'Motivo não informado';
  const movimentos=(t.itens||[]).map((i:R)=>({
   nome:i.tipo==='devolvido'?'Produto devolvido':i.tipo==='novo'?'Produto entregue':'Item da troca',
   descricao:i.descricao,quantidade:i.quantidade,valor:moeda(Number(i.valor_unitario)),
   condicao:i.condicao==='bom'?'Retorno ao estoque':i.condicao?`Condição registrada: ${i.condicao}`:''
  }));
  const pagamentos=[...(t.pagamentos||[]).map((p:R)=>`Diferença recebida (${p.forma}): ${moeda(Number(p.valor))}`),
   ...(t.reembolsos||[]).map((r:R)=>`Reembolso confirmado (${r.forma}): ${moeda(Number(r.valor))}${r.observacoes?' · '+r.observacoes:''}`)];
  const resumo=[`Motivo: ${motivo}`,`Itens devolvidos: ${moeda(Number(t.valor_devolvido))}`,
   `Itens entregues: ${moeda(Number(t.valor_novos_produtos))}`,`Diferença calculada: ${moeda(Number(t.diferenca))}`,...pagamentos].join(' | ');
  linhasTrocas.push([data,rotuloTurno,operador,venda,'Troca','','','',resumo],
   ...movimentos.map((i:{nome:string;descricao:string;quantidade:number;valor:string;condicao:string})=>[data,rotuloTurno,operador,venda,i.nome,i.descricao,i.quantidade,i.valor,i.condicao]));
  return `<article class="troca"><h3>Troca concluída · ${esc(data)}</h3><p>${esc(rotuloTurno)} · ${esc(operador)} · Venda original ${esc(venda)}</p>
   <ul>${movimentos.map((i:{nome:string;descricao:string;quantidade:number;valor:string;condicao:string})=>`<li><strong>${esc(i.nome)}</strong> · ${esc(i.descricao)} · ${esc(i.quantidade)} un. × ${esc(i.valor)}${i.condicao?' · '+esc(i.condicao):''}</li>`).join('')}</ul><p>${esc(resumo)}</p></article>`;
 }).join('');
 if(trocas.length)csvRows.push([],['TROCAS E DEVOLUÇÕES'],cabecalhoTrocas,...linhasTrocas);
 if(d.erroTrocas)csvRows.push([],['TROCAS E DEVOLUÇÕES',d.erroTrocas]);
 const secaoTrocas=d.erroTrocas?`<h2>Trocas e devoluções</h2><p>${esc(d.erroTrocas)}</p>`:trocas.length?`<h2>Trocas e devoluções (${trocas.length})</h2>${detalhesTrocas}`:'';
 const html=`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${titulo}</title><style>@page{size:A4 portrait;margin:12mm}*{box-sizing:border-box}body{margin:0;background:#e8ebef;color:#111;font:12px Arial,sans-serif}.toolbar{flex-wrap:wrap;position:sticky;top:0;background:#112c54;padding:12px;display:flex;gap:10px;z-index:1}.toolbar button{cursor:pointer;padding:8px 14px;border:1px solid #cbd5e1;border-radius:6px;background:white;color:#112c54;font-weight:bold}.paper{background:white;width:210mm;max-width:none;margin:20px auto;padding:35px;min-height:720px}h1{font-size:19px;margin:14px 0 20px;text-decoration:underline}table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:${lucroModo?'9px':'10px'}}th,td{overflow-wrap:anywhere;padding:4px;text-align:right;border-bottom:1px solid #ccc}th:nth-child(-n+3),td:nth-child(-n+3){text-align:left}${porItem?'th:nth-child(5),td:nth-child(5){text-align:left;width:30%;overflow-wrap:anywhere}th:nth-child(6),td:nth-child(6){text-align:center}':''}.dia th{text-align:left;padding-top:15px;font-size:11px}.vendedor th{text-align:left;background:#e8eef5;padding:8px 4px;break-after:avoid}.vendedor{break-after:avoid}.subtotal,.total{font-weight:bold}.total{border-top:2px solid #333}tr{break-inside:avoid}thead{display:table-header-group}.troca{margin:12px 0;padding:10px;border:1px solid #cad3df;border-radius:6px;break-inside:avoid}.troca h3,.troca p{margin:4px 0}.troca ul{margin:8px 0;padding-left:20px}.troca li{padding:2px 0}@media print{
 @page{margin:9mm}
 body{background:white;color:#171717}
 .toolbar{display:none}
 .paper{margin:0;padding:0;width:auto;max-width:none;min-height:0}
 h1{font-size:16px;margin:5px 0;text-decoration:none}
 p{margin:4px 0}
 th,td{padding:2px 3px;border-bottom:.5pt solid #ccc}
 .dia th,.vendedor th{background:white;padding:3px;border-top:.5pt solid #808080}
 .troca{margin:5px 0;padding:4px 6px;border-radius:0}
 .troca h3,.troca p,.troca ul{margin:2px 0}
 .troca li{padding:0}
}${estiloZoomRelatorio}</style></head><body><div class="toolbar"><button id="print">Imprimir</button><button id="pdf">Salvar PDF</button><button id="csv">Exportar Excel (CSV)</button>${controleZoomRelatorio}<button id="close">Fechar</button></div><main class="paper report-paper"><div style="float:right">Emissão: ${esc(new Date().toLocaleDateString('pt-BR'))}</div><strong>${esc(empresa?.razao_social||empresa?.nome_fantasia||'')}</strong><div>${esc(empresa?.documento||'')}</div><h1>${titulo}</h1><p>PERÍODO LISTADO: ${esc(dataBR(inicio))} a ${esc(dataBR(rapido?inicio:fim))}<br>FILTRADO POR: ${lucroModo?'Lucratividade':'Vendas finalizadas'}${f.turno?' — turno '+esc(tu.get(f.turno)?.numero||'selecionado'):''} — Vendedor: ${esc(f.vendedor?fu.get(f.vendedor)?.nome||'Não identificado':'Todos')}</p><table><thead><tr>${cols.map(c=>'<th>'+esc(c)+'</th>').join('')}</tr></thead><tbody>${corpo}</tbody></table>${!linhas.length?'<p>Nenhuma venda convencional encontrada.</p>':''}<p>Vendas: ${contagem} | Canceladas (à parte): ${esc(moeda(canceladas))}</p>${lucroModo&&semCusto?'<p>Existem vendas sem custo histórico. Lucratividade total indisponível.</p>':''}${secaoTrocas}</main></body></html>`;w.document.open();w.document.write(html);w.document.close();iniciarZoomRelatorio(w);w.document.getElementById('print')!.onclick=()=>w.print();w.document.getElementById('pdf')!.onclick=()=>w.print();w.document.getElementById('close')!.onclick=()=>w.close();w.document.getElementById('csv')!.onclick=()=>{const csv=csvRows.map(row=>row.map(v=>'"'+String(v??'').replace(/^[=+\-@\t\r]/,"'$&").replace(/"/g,'""')+'"').join(';')).join('\r\n');const u=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));const a=w.document.createElement('a');a.href=u;a.download='relatorio-vendas.csv';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};}catch(e){const msg=e instanceof Error?e.message:'Falha na montagem';E(msg);if(!w.closed)w.document.body.textContent='Erro ao montar relatório: '+msg;}},[preview]);
 const seletorCampo=(k:string,label:string,op:R[],nome:(x:R)=>string)=><label key={k} style={{display:'grid',gap:4}}>{label}<select style={campo} value={f[k]||''} onChange={e=>F({...f,[k]:e.target.value})}><option value="">Todos</option>{op.map(x=><option key={x.id} value={x.id}>{nome(x)}</option>)}</select></label>;
 const grupo={border:'1px solid #cbd5e1',borderRadius:8,padding:'4px 9px',minWidth:0,margin:0};
 const botao={...campo,width:'auto',cursor:'pointer',fontWeight:600,padding:'7px 12px'};
 const radio=(nome:string,valor:string,atual:string,alterar:(v:string)=>void,rotulo:string)=><label style={{display:'flex',alignItems:'center',gap:7,cursor:'pointer',padding:'4px 0'}}><input type="radio" name={nome} checked={atual===valor} onChange={()=>alterar(valor)} style={{width:16,height:16,accentColor:'#112c54',margin:0}}/>{rotulo}</label>;
 if(rapido)return <div className="ev-product-overlay"><section role="dialog" aria-modal="true" style={{width:'min(460px,94vw)',background:'#fff',borderRadius:14,overflow:'hidden',color:'#172b49'}}><div className="ev-product-heading"><h2>Relatório de Vendas</h2><button onClick={fechar} aria-label="Fechar" aria-keyshortcuts="Escape" title="Fechar (Esc)">×</button></div><div style={{padding:18,display:'grid',gap:12}}><label>Data<input type="date" style={campo} value={inicio} onChange={e=>{si(e.target.value);sf(e.target.value);F({});}}/></label>{erro&&<p role="alert">{erro}</p>}<div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10}}><button style={{...botao,background:'#fee2e2',color:'#b91c1c'}} onClick={fechar}>Cancelar</button><button style={{...botao,background:'#078443',color:'#fff'}} disabled={busy||!inicio} onClick={buscar}>{busy?'Consultando…':'Gerar relatório'}</button></div></div></section></div>;
 return <div className="ev-product-overlay"><section role="dialog" aria-modal="true" aria-label={seletor?"Relatórios de vendas":"Relatório Geral de Vendas"} style={{width:'min(94vw,760px)',maxHeight:'94vh',background:'#fff',borderRadius:14,overflow:'auto',color:'#172b49',boxShadow:'0 20px 60px #0004'}}><div style={{background:'#112c54',color:'#fff',padding:'10px 16px',display:'flex',alignItems:'center',justifyContent:'space-between'}}><h2 style={{margin:0,fontSize:20,fontWeight:700}}>{seletor?"Relatórios de vendas":"Relatório Geral de Vendas"}</h2><button onClick={fechar} aria-label="Fechar" aria-keyshortcuts="Escape" title="Fechar (Esc)" style={{background:'transparent',color:'white',border:0,fontSize:25,cursor:'pointer'}}>×</button></div><div style={{padding:12,display:'grid',gap:8,fontSize:14,pointerEvents:busy?'none':'auto'}}>{seletor}<style>{`@media(max-width:700px){.ev-relatorio-filtros{grid-template-columns:1fr!important}}`}</style><div className="ev-relatorio-filtros" style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:12}}><div style={{display:'grid',gap:6,alignContent:'start'}}><fieldset style={grupo}><legend>Modo do relatório</legend>{radio('modo','vendas',modo,sm,'Vendas finalizadas')}{radio('modo','lucro',modo,sm,'Lucratividade das vendas')}</fieldset><fieldset style={grupo}><legend>Detalhamento</legend><div style={{display:'flex',gap:20,flexWrap:'wrap'}}>{radio('det','venda',det,sd,'Por venda realizada')}{radio('det','item',det,sd,'Por item vendido')}</div></fieldset><fieldset style={grupo}><legend>Vendedor</legend>{seletorCampo('vendedor','',cad.funcionarios||[],x=>String(x.nome))}</fieldset></div><div style={{display:'grid',gap:6,alignContent:'start'}}><fieldset style={grupo}><legend>Opções de intervalo</legend><div style={{display:'flex',gap:14,flexWrap:'wrap'}}>{[['semana','Semana'],['mes','Mês'],['ano','Ano'],['outro','Outro']].map(([v,l])=><span key={v}>{radio('periodo',v,periodo,intervalo,l)}</span>)}</div></fieldset><fieldset style={grupo}><legend>Intervalo da consulta</legend><div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8}}><label>Iniciando em<input style={campo} type="date" value={inicio} onChange={e=>{P('outro');si(e.target.value);S(null);}}/></label><label>Terminando em<input style={campo} type="date" value={fim} onChange={e=>{P('outro');sf(e.target.value);S(null);}}/></label></div><div style={{marginTop:8}}>{seletorCampo('turno','Turno',cad.turnos||[],x=>String(x.numero)+' — '+new Date(x.aberto_em).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}))}</div></fieldset></div></div><fieldset style={grupo}><legend>Opções de visualização</legend><label>Ordenar por<select style={campo} value={ord} onChange={e=>O(e.target.value)}><option value="data">Data</option><option value="numero">Número</option><option value="valor">Valor</option></select></label></fieldset><div style={{display:'flex',gap:8,flexWrap:'wrap',justifyContent:'flex-end',borderTop:'1px solid #e2e8f0',paddingTop:8}}><button style={botao} onClick={()=>F({})}>Limpar filtros</button><button style={{...botao,background:'#112c54',color:'#fff'}} disabled={busy} onClick={buscar}>{busy?'Consultando…':'✓ Gerar relatório'}</button></div>{erro&&<p role="alert">{erro}</p>}</div></section></div>;
}
