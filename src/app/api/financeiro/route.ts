import { NextRequest, NextResponse, connection } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { company } from '@/lib/funcionarios-server';
import { validarSessaoFuncionario } from '@/lib/sessao-funcionario';
import { pagamentosLiquidos } from '@/lib/pagamentos-liquidos';
const headers={'Cache-Control':'no-store'};
const cent=(v:unknown)=>{if(v==null||!Number.isFinite(Number(v)))throw Error('Valor financeiro indisponível');return Math.round(Number(v)*100);};
export async function GET(req:NextRequest){
 await connection();
 try{
 const c=await company(req);if(!c)return NextResponse.json({error:'Sessão inválida.'},{status:401,headers});
 const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);if(!f||f.papel!=='administrador')return NextResponse.json({error:'Acesso restrito.'},{status:403,headers});
 const mes=req.nextUrl.searchParams.get('mes')||'';if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes))return NextResponse.json({error:'Mês inválido.'},{status:400,headers});
 const [ano,m]=mes.split('-').map(Number);const inicio=new Date(`${mes}-01T00:00:00-03:00`),fim=new Date(Date.UTC(ano,m,1,3));
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;if(!url||!key)throw Error('Configuração ausente');
 const db=createClient(url,key,{global:{headers:{Authorization:req.headers.get('authorization')!}},auth:{persistSession:false,autoRefreshToken:false}});
 const turnos=[];
 for(let o=0;;o+=200){const r=await c.admin.from('caixa_turnos').select('id,numero,funcionario_id,aberto_em,fechado_em').eq('empresa_id',f.empresaId).eq('situacao','fechado').gte('aberto_em',inicio.toISOString()).lt('aberto_em',fim.toISOString()).order('aberto_em').order('id').range(o,o+199);if(r.error)throw r.error;turnos.push(...r.data);if(r.data.length<200)break;}
 const fechamentos=[];
 for(let inicioLote=0;inicioLote<turnos.length;inicioLote+=4){
 const loteFechamentos=await Promise.all(turnos.slice(inicioLote,inicioLote+4).map(async t=>{
 const [rev,fechamento,nome]=await Promise.all([
 c.admin.from('evolux_caixa_revisoes').select('id').eq('empresa_id',f.empresaId).eq('caixa_turno_id',t.id).eq('status','aprovado').limit(1).maybeSingle(),
 c.admin.from('caixa_fechamentos').select('id,diferenca').eq('empresa_id',f.empresaId).eq('caixa_turno_id',t.id).is('reaberto_em',null).single(),
 c.admin.from('evolux_funcionarios').select('nome').eq('empresa_id',f.empresaId).eq('id',t.funcionario_id).maybeSingle()
 ]);if(rev.error)throw rev.error;if(!rev.data)return null;if(fechamento.error)throw fechamento.error;if(nome.error)throw nome.error;
 const valores={dinheiro:0,pix:0,debito:0,credito:0,cartao_crediario:0,taxas:0};
 const vendas=[];for(let o=0;;o+=200){const r=await c.admin.from('vendas').select('id,total,troco').eq('empresa_id',f.empresaId).eq('caixa_turno_id',t.id).eq('situacao','concluida').order('id').range(o,o+199);if(r.error)throw r.error;vendas.push(...r.data);if(r.data.length<200)break;}
 for(let i=0;i<vendas.length;i+=100){const lote=vendas.slice(i,i+100);const pagos:Record<string,unknown>[]=[];for(let o=0;;o+=500){const r=await c.admin.from('venda_pagamentos').select('id,venda_id,forma,valor,modalidade,taxa_valor,valor_liquido').in('venda_id',lote.map(v=>v.id)).order('id').range(o,o+499);if(r.error)throw r.error;pagos.push(...r.data);if(r.data.length<500)break;}
 const porVenda=new Map<unknown,Record<string,unknown>[]>();for(const p of pagos){const lista=porVenda.get(p.venda_id);if(lista)lista.push(p);else porVenda.set(p.venda_id,[p]);}
 for(const v of lote){const ps=pagamentosLiquidos(porVenda.get(v.id)||[],v);if(ps.reduce((s,p)=>s+cent(p.valor),0)!==cent(v.total))throw Error('Pagamentos não conferem no turno '+t.numero);
 for(const p of ps){const bruto=cent(p.valor);if(p.forma==='crediario')continue;if(p.forma==='dinheiro'||p.forma==='pix')valores[p.forma]+=bruto;else if(p.forma==='cartao'&&(p.modalidade==='debito'||p.modalidade==='credito')){const taxa=cent(p.taxa_valor),liq=cent(p.valor_liquido);if(taxa<0||liq<0||bruto-taxa!==liq)throw Error('Taxa histórica inconsistente no turno '+t.numero);valores[p.modalidade]+=liq;valores.taxas+=taxa;}else throw Error('Forma de pagamento sem classificação no turno '+t.numero);}}}
 const resumo=await db.rpc('evolux_resumo_caixa',{p_caixa_turno_id:t.id});if(resumo.error)throw resumo.error;const r=resumo.data;if(!r)throw Error('Resumo indisponível');
 valores.dinheiro+=cent(r.crediario_dinheiro);valores.pix+=cent(r.crediario_pix);valores.cartao_crediario+=cent(r.crediario_cartao);
 valores.dinheiro+=cent(r.trocas_dinheiro)-cent(r.reembolsos_dinheiro);valores.pix+=cent(r.trocas_pix)-cent(r.reembolsos_pix);
 if(cent(r.trocas_cartao)!==0||cent(r.reembolsos_cartao)!==0)throw Error('Turno '+t.numero+': troca/reembolso em cartão sem modalidade e taxa histórica registradas.');
 return {id:fechamento.data.id,caixa_turno_id:t.id,turno_numero:t.numero,aberto_em:t.aberto_em,fechado_em:t.fechado_em,operador:nome.data?.nome||'Não identificado',diferenca:fechamento.data.diferenca,...Object.fromEntries(Object.entries(valores).map(([k,v])=>[k,v/100]))};
 }));for(const f of loteFechamentos)if(f)fechamentos.push(f);
 }
 const empresa=await db.from('empresas').select('razao_social,nome_fantasia,documento').eq('id',f.empresaId).single();if(empresa.error)throw empresa.error;
 const despesas=[];for(let o=0;;o+=500){const r=await c.admin.from('evolux_contas_pagar').select('id,descricao,pago_em,valor_pago').eq('empresa_id',f.empresaId).eq('situacao','pago').gte('pago_em',mes+'-01').lt('pago_em',fim.toISOString().slice(0,10)).order('id').range(o,o+499);if(r.error)throw r.error;for(const x of r.data){cent(x.valor_pago);despesas.push(x);}if(r.data.length<500)break;}
 const receitas=[];for(let o=0;;o+=500){const r=await c.admin.from('evolux_receitas').select('id,descricao,data,valor').eq('empresa_id',f.empresaId).eq('natureza','receita').is('cancelado_em',null).gte('data',mes+'-01').lt('data',fim.toISOString().slice(0,10)).order('id').range(o,o+499);if(r.error)throw r.error;receitas.push(...r.data);if(r.data.length<500)break;}
 return NextResponse.json({fechamentos,despesas,receitas,empresa:empresa.data},{headers});
 }catch(e){console.error('Livro de Caixa',e);return NextResponse.json({error:e instanceof Error?e.message:'Falha na consulta do Livro de Caixa. Confira as permissões.'},{status:500,headers});}
}
