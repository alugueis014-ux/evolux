import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
export async function historicoTrocas(db:SupabaseClient,empresa:string,inicio:string,fim:string,funcionario:string|undefined,admin:SupabaseClient,detalharRelatorio=false){
 const trocas:Record<string,any>[]=[];
 for(let o=0;;o+=200){const r=await db.from('venda_trocas').select('id,venda_id,concluido_em,motivo,valor_devolvido,valor_novos_produtos,diferenca,situacao').eq('empresa_id',empresa).eq('situacao','concluida').gte('concluido_em',inicio).lt('concluido_em',fim).order('id').range(o,o+199);if(r.error)throw r.error;trocas.push(...r.data);if(r.data.length<200)break;}
 const resultado=[];
 for(const t of trocas){const p=await db.from('troca_pagamentos_diferenca').select('id,troca_id,caixa_turno_id,forma,valor').eq('empresa_id',empresa).eq('troca_id',t.id);if(p.error)throw p.error;
 const reembolsos=detalharRelatorio?await admin.from('troca_reembolsos').select('caixa_turno_id,valor,forma,observacoes').eq('empresa_id',empresa).eq('troca_id',t.id).eq('situacao','confirmado'):null;
 if(reembolsos?.error)throw reembolsos.error;
 const turnos=[...new Set([...p.data,...(reembolsos?.data||[])].map(x=>x.caixa_turno_id).filter(Boolean))];const turno=turnos.length===1?turnos[0]:null;
 if(funcionario){if(!turno)continue;const r=await admin.from('caixa_turnos').select('id').eq('empresa_id',empresa).eq('id',turno).eq('funcionario_id',funcionario).maybeSingle();if(r.error)throw r.error;if(!r.data)continue;}
 const i=await db.from('venda_troca_itens').select('id,produto_id,tipo,quantidade,valor_unitario,condicao').eq('empresa_id',empresa).eq('troca_id',t.id);if(i.error)throw i.error;
 const ids=[...new Set(i.data.map(x=>x.produto_id))];const nomes=new Map<string,string>();if(ids.length){const r=await db.from('produtos').select('id,descricao').eq('empresa_id',empresa).in('id',ids);if(r.error)throw r.error;for(const x of r.data)nomes.set(x.id,x.descricao);}
 const total=p.data.reduce((s,x)=>s+Math.round(Number(x.valor)*100),0)/100;
 const venda=detalharRelatorio&&t.venda_id?await admin.from('vendas').select('numero').eq('empresa_id',empresa).eq('id',t.venda_id).maybeSingle():null;
 if(venda?.error)throw venda.error;
 resultado.push({...t,...(detalharRelatorio?{venda_numero:venda?.data?.numero,reembolsos:reembolsos?.data||[]}:{}),caixa_turno_id:turno,total,pagamentos:p.data,itens:i.data.map(x=>({...x,descricao:nomes.get(x.produto_id)||x.produto_id}))});}
 return resultado;
}
