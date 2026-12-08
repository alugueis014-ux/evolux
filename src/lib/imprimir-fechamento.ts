type Obj=Record<string,unknown>;
export function imprimirFechamento(d:Obj){
 const t=d.turno as Obj,r=d.resumo as Obj,c=d.contagem as Obj,e=d.empresa as Obj,v=d.totais_vendas as Obj;
 const n=(x:unknown)=>{if(x==null||x===''||!Number.isFinite(Number(x)))throw Error('Valor de fechamento indisponível');return Math.round(Number(x)*100)};
 const esc=(x:unknown)=>String(x??'').replace(/[&<>"']/g,a=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[a]||a));
 const br=(x:number)=>(x/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
 const linha=(a:string,b:number,forte=false)=>`<div class="linha${forte?' forte':''}"><span>${esc(a)}</span><span>${br(b)}</span></div>`;
 const formas=[['Dinheiro','dinheiro'],['PIX','pix'],['Cartão de crédito','credito'],['Cartão de débito','debito'],['Cartão sem modalidade','cartao_sem_modalidade'],['Outros','outros']];
 const vendas=formas.filter(([,k],i)=>i<4||n(v[k])!==0).map(([a,k])=>linha(a,n(v[k]))).join('');
 const reembolsos=[['Reembolso em dinheiro','reembolsos_dinheiro'],['Reembolso em PIX','reembolsos_pix'],['Reembolso em cartão','reembolsos_cartao']].map(([nome,chave])=>({nome,valor:n(r[chave]??0)}));
 const totalReembolsos=reembolsos.reduce((total,item)=>total+item.valor,0);
 const recebido=n(d.total_recebimentos??d.total_vendas);
 const reembolsoDinheiro=reembolsos[0].valor;
 const dinheiroLiquido=reembolsoDinheiro>0?linha('Dinheiro líquido',n(v.dinheiro)-reembolsoDinheiro):'';
 const devolucoes=totalReembolsos>0?reembolsos.filter(item=>item.valor>0).map(item=>linha(item.nome,-item.valor)).join('')+linha('TOTAL LÍQUIDO',recebido-totalReembolsos,true):'';
 const difs:[string,number,number][]=[['Dinheiro',n(r.saldo_esperado),n(c.dinheiro)],['PIX',n(r.vendas_pix)+n(r.crediario_pix??0)+n(r.trocas_pix)-n(r.reembolsos_pix),n(c.pix)],['Cartão',n(r.vendas_cartao)+n(r.crediario_cartao??0)+n(r.trocas_cartao)-n(r.reembolsos_cartao),n(c.cartao)]];
 const divergencias=difs.filter(([,a,b])=>a!==b).map(([a,b,z])=>linha(a+' esperado',b)+linha(a+' contado',z)+linha((z>b?'SOBRA — ':'FALTA — ')+a,Math.abs(z-b),true)).join('');
 const cred=[['Crediário dinheiro','crediario_dinheiro'],['Crediário PIX','crediario_pix'],['Crediário cartão','crediario_cartao']].filter(([,k])=>n(r[k]??0)>0).map(([a,k])=>linha(a,n(r[k]))).join('');
 const extras=[['Sangrias','sangrias'],['Suprimentos','suprimentos']].filter(([,k])=>n(r[k]??0)!==0).map(([a,k])=>linha(a,n(r[k]))).join('');
 const html=`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Fechamento de caixa</title><style>@page{size:80mm auto;margin:0}*{box-sizing:border-box}body{width:72mm;margin:0 auto;padding:2mm;font:13px Arial,sans-serif;color:#000;background:#fff}h2,h3,p{margin:4px 0}h2,h3,.centro{text-align:center}h2{font-size:17px}h3{font-size:13px}.linha{display:flex;justify-content:space-between;gap:4px;margin:5px 0;break-inside:avoid}.linha span:last-child{white-space:nowrap}.forte{font-weight:bold}hr{border:0;border-top:1px dashed #444;margin:7px 0}</style></head><body><h2>${esc(e.nome_fantasia||e.razao_social||'Empresa')}</h2><h3>FECHAMENTO DE CAIXA</h3><p class="centro">APROVADO${d.reimpressao?' — REIMPRESSÃO':''}</p><hr/><p>Data: ${esc(new Date(String(t.fechado_em)).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}))}</p><p>Turno: ${esc(t.numero)}</p><p>Operador: ${esc(d.operador_nome)}</p><hr/>${linha('Saldo inicial',n(t.saldo_inicial),true)}<hr/><h3>RESUMO DOS RECEBIMENTOS</h3>${vendas}<hr/>${linha('TOTAL RECEBIDO',recebido,true)}${devolucoes}${dinheiroLiquido}${cred?'<hr/><h3>Crediário (já incluso no total)</h3>'+cred:''}${extras?'<hr/>'+extras:''}${divergencias?'<hr/><h3>CONFERÊNCIA DO CAIXA</h3>'+divergencias:''}<hr/><p>Supervisor: ${esc(d.aprovador_nome)}</p>${String(c.parecer??'').trim()?'<p>Observação: '+esc(c.parecer)+'</p>':''}<p class="centro">EVOLUX — Gestão Empresarial</p></body></html>`;
 const w=window.open('','_blank','width=430,height=720');if(!w)throw Error('Permita pop-ups para imprimir.');w.document.open();w.document.write(html);w.document.close();w.focus();w.print();
}
