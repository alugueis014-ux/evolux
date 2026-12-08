import {NextRequest,NextResponse,connection} from 'next/server';
import {resumoCrediario,type Divida} from '@/lib/crediario';
import {company} from '@/lib/funcionarios-server';
import {validarSessaoFuncionario} from '@/lib/sessao-funcionario';
export async function GET(req:NextRequest){return run(req,false)}
export async function POST(req:NextRequest){return run(req,true)}
async function run(req:NextRequest,write:boolean){await connection();const reply=(x:unknown,status=200)=>NextResponse.json(x,{status,headers:{'Cache-Control':'no-store'}});try{
 const c=await company(req);if(!c)return reply({error:'Sessão inválida'},401);
 const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);if(!f)return reply({error:'Sessão individual inválida'},403);
 const b=write?await req.json():null;
 if(b?.acao==='venda'){
 const a=b.args; if(!a||a.p_empresa_id!==f.empresaId)return reply({error:'Empresa inválida'},403);
 const r=await c.admin.rpc('evolux_finalizar_crediario',{p_empresa_id:f.empresaId,p_caixa_turno_id:a.p_caixa_turno_id,p_cliente_id:a.p_cliente_id,p_chave_operacao:a.p_chave_operacao,p_itens:a.p_itens,p_pagamentos:a.p_pagamentos,p_desconto:a.p_desconto,p_usuario:c.user.id,p_operador:f.funcionarioId,p_vencimento:b.vencimento,p_crediario:b.valor,p_parcelas:b.parcelas});
 if(r.error)return reply({error:r.error.message,codigo:r.error.code},400);return reply({data:r.data});}
 if(!write&&f.papel!=='administrador'&&!req.nextUrl.searchParams.get('busca')?.trim())return reply({rows:[]});
 if(write){if(process.env.EVOLUX_CREDIARIO_RECEBIMENTO_VALIDADO!=='true')return reply({error:'Recebimento bloqueado até validar a integração com o fechamento de caixa.'},409);if(b?.acao==='receber_lote'){const r=await c.admin.rpc('evolux_receber_lote',{p_empresa:f.empresaId,p_operador:f.funcionarioId,p_usuario:c.user.id,p_turno:b.turno,p_forma:b.forma,p_itens:b.itens});if(r.error)return reply({error:r.error.message},400);return reply({ok:true});}if(b?.acao!=='receber')return reply({error:'Operação inválida'},400);const r=await c.admin.rpc('evolux_receber_parcela',{p_empresa:f.empresaId,p_operador:f.funcionarioId,p_usuario:c.user.id,p_turno:b.turno,p_parcela:b.parcela,p_id:b.id,p_valor:b.valor,p_forma:b.forma});if(r.error)return reply({error:r.error.message},400);return reply({ok:true});}
 const cliente=req.nextUrl.searchParams.get('cliente');
 const resumo=req.nextUrl.searchParams.get('resumo')==='1';
 if((cliente||resumo)&&f.papel!=='administrador')return reply({error:'Acesso restrito'},403);
 if(cliente&&!/^[0-9a-f-]{36}$/i.test(cliente))return reply({error:'Cliente inválido'},400);
 const rows=[];for(let i=0;;i+=200){let q=c.admin.from('evolux_crediario').select('*,clientes(nome,documento),vendas(numero,situacao),evolux_crediario_recebimentos(*),evolux_crediario_parcelas(*)').eq('empresa_id',f.empresaId);if(cliente)q=q.eq('cliente_id',cliente);const r=await q.order('venda_id').range(i,i+199);if(r.error)throw r.error;rows.push(...r.data);if(r.data.length<200)break;}if(resumo)return reply({resumo:resumoCrediario(rows as unknown as Divida[])});
 if(cliente){
  const dividas=rows as unknown as Divida[];
  for(let i=0;i<dividas.length;i+=100){
   const lote=dividas.slice(i,i+100);
   const cands=lote.filter(d=>d.vendas?.situacao==='cancelada').map(d=>d.venda_id);
   if(!cands.length)continue;
   const r=await c.admin.from('venda_cancelamentos').select('id,venda_id,criado_em,motivo,situacao_estorno,valor_original')
    .eq('empresa_id',f.empresaId).in('venda_id',cands);
   if(r.error)throw r.error;
   for(const d of lote)d.cancelamentos=r.data.filter(a=>a.venda_id===d.venda_id);
  }
  return reply({rows:dividas});
 }
 const normalizar=(v:string)=>v.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();const busca=normalizar(req.nextUrl.searchParams.get("busca")||"");const cpf=busca.replace(/\D/g,"");return reply({rows:rows.filter(d=>!busca||normalizar(JSON.stringify(d.clientes)).includes(busca)||(cpf.length>0&&/^[\d.\-\/ ]+$/.test(busca)&&String(d.clientes?.documento||"").replace(/\D/g,"").includes(cpf)))});
 }catch(e){console.error(e);return reply({error:'Falha no crediário'},500);}}
