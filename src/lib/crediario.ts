export type Receb={id:string;valor:number;principal:number;encargos:number;forma:string;criado_em:string;parcela_id:string};
export type Parcela={id:string;numero:number;valor:number;vencimento:string};
export type Divida={
 venda_id:string; criado_em:string; valor:number;
  origem?:'pdv'|'legado'|string|null;
  valor_original?:number|null;
  valor_pago_anterior?:number|null;
  data_venda?:string|null;
  referencia_externa?:string|null;
  observacoes?:string|null;
 clientes:{nome:string;documento:string|null}|null;
 vendas?:{numero:number;situacao:string}|null;
 cancelamentos?:{id:string;criado_em:string;motivo:string|null;situacao_estorno:string|null;valor_original:number|null}[];
 evolux_crediario_recebimentos:Receb[];
 evolux_crediario_parcelas:Parcela[];
};
export const hoje=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date());
export function calc(p:Parcela, recebimentos:Receb[], dia=hoje()){
 const rs=recebimentos.filter(x=>x.parcela_id===p.id);
 const principal=Math.max(0,Math.round((Number(p.valor)-rs.reduce((a,x)=>a+Number(x.principal),0))*100)/100);
 const dias=Math.max(0,(Date.parse(dia)-Date.parse(p.vencimento))/86400000);
 const encargos=principal&&dias?Math.max(0,Math.round(Number(p.valor)*(0.02+0.01*dias/30)*100)/100-rs.reduce((a,x)=>a+Number(x.encargos),0)):0;
 return {principal,encargos,saldo:Math.round((principal+encargos)*100)/100};
}
export function resumoCrediario(rows:Divida[]){
 const dia=hoje();
 let aberto=0,vencido=0;
 let proximo:string|null=null;
 for(const d of rows){
  if(d.vendas?.situacao==='cancelada')continue;
  for(const p of d.evolux_crediario_parcelas){
   const valor=Math.round(calc(p,d.evolux_crediario_recebimentos,dia).saldo*100);
   if(!valor)continue;
   aberto+=valor;
   if(p.vencimento<dia)vencido+=valor;
   else if(!proximo||p.vencimento<proximo)proximo=p.vencimento;
  }
 }
 return {aberto:aberto/100,vencido:vencido/100,proximo};
}

export function historicoCrediario(rows:Divida[]){
 const agora=hoje();
 return rows.flatMap(d=>{
  const venda=d.origem==='legado'
   ? ['Venda antiga',d.referencia_externa?`Referência ${d.referencia_externa}`:null].filter(Boolean).join(' · ')
   : d.vendas?.numero ? 'Venda nº '+d.vendas.numero : 'Venda no crediário';
  const detalheLegado=d.origem==='legado'
   ? [`Original ${Number(d.valor_original??Number(d.valor)+Number(d.valor_pago_anterior||0)).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}`,Number(d.valor_pago_anterior||0)>0?`Recebido antes ${Number(d.valor_pago_anterior).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}`:null,d.observacoes].filter(Boolean).join(' · ')
   : venda;
  const itens=[{id:d.venda_id,tipo:'compra',titulo:d.origem==='legado'?'Dívida antiga cadastrada':'Compra no crediário',data:d.data_venda?`${d.data_venda}T12:00:00-03:00`:d.criado_em,valor:Number(d.valor),detalhe:d.origem==='legado'?`${venda} · Saldo cadastrado ${Number(d.valor).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})} · ${detalheLegado}`:detalheLegado}];
  for(const cancelamento of d.cancelamentos??[]){
   itens.push({id:cancelamento.id,tipo:'cancelamento',titulo:'Venda cancelada',data:cancelamento.criado_em,
    valor:Number(cancelamento.valor_original??d.valor),
    detalhe:[venda,cancelamento.situacao_estorno==='realizado'?'Estorno registrado':cancelamento.situacao_estorno==='pendente'?'Estorno pendente':null,cancelamento.motivo].filter(Boolean).join(' · ')});
  }
  for(const p of d.evolux_crediario_parcelas){
   const recebimentos=d.evolux_crediario_recebimentos.filter(r=>r.parcela_id===p.id).sort((a,b)=>a.criado_em.localeCompare(b.criado_em)||a.id.localeCompare(b.id));
   let principal=Math.round(Number(p.valor)*100);
   for(const r of recebimentos){
    principal-=Math.round(Number(r.principal)*100);
    itens.push({id:r.id,tipo:'pagamento',titulo:principal>0?'Pagamento parcial':'Parcela quitada',data:r.criado_em,valor:Number(r.valor),detalhe:venda+' · Parcela '+p.numero+' · '+r.forma});
   }
   if(p.vencimento<agora){
    const data=p.vencimento+'T23:59:59-03:00';
    const pagos=recebimentos.filter(r=>Date.parse(r.criado_em)<=Date.parse(data));
    const valor=calc(p,pagos,p.vencimento).principal;
    if(valor>0&&d.vendas?.situacao!=='cancelada')itens.push({id:p.id,tipo:'vencimento',titulo:'Parcela vencida',data,valor,detalhe:venda+' · Parcela '+p.numero});
   }
  }
  return itens;
 }).sort((a,b)=>Date.parse(b.data)-Date.parse(a.data)||a.id.localeCompare(b.id));
}
