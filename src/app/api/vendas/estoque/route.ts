import {NextRequest,NextResponse} from 'next/server';
import {company} from '@/lib/funcionarios-server';
import {validarSessaoFuncionario} from '@/lib/sessao-funcionario';
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const fail=(error:string,status=400,codigo?:string)=>NextResponse.json({error,codigo},{status});
export async function POST(req:NextRequest){
 try{
  const c=await company(req);if(!c)return fail('Sessão inválida.',401);
  const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);if(!f)return fail('Funcionário sem sessão válida.',403);
  const b=await req.json();
  if(b.acao==='pin'){
   if(!uuid(b.administradorId)||!uuid(b.referencia)||!uuid(b.dados?.turno)||!Array.isArray(b.dados?.itens)||typeof b.pin!=='string'||b.pin.length<3||b.pin.length>64)return fail('Dados inválidos.');
   const {data:d,error:de}=await c.admin.rpc('evolux_dados_autorizacao_estoque',{p_empresa:f.empresaId,p_turno:b.dados.turno,p_operador:f.funcionarioId,p_usuario:c.user.id,p_itens:b.dados.itens});
   if(de)return fail(de.message,409,de.code);
   if(!Array.isArray(d?.itens)||d.itens.some((i:{id:string;estoque:number;quantidade:number})=>{const exibido=b.dados.itens.find((x:{id:string})=>x.id===i.id);return !exibido||!Number.isFinite(exibido.estoque)||Number(i.estoque)<Math.min(Number(exibido.estoque),Number(i.quantidade));}))return fail('Estoque mudou. Confira os saldos atualizados e autorize novamente.',409);
   const {data:a,error:ae}=await c.admin.rpc('evolux_verificar_pin_funcionario',{p_empresa:f.empresaId,p_funcionario:b.administradorId,p_pin:b.pin});
   if(ae||!a?.[0]?.autorizado||a[0].perfil!=='administrador')return fail('PIN de administrador inválido ou bloqueado.',403);
   const {data:r,error:re}=await c.admin.from('evolux_autorizacoes_remotas').insert({empresa_id:f.empresaId,operador_id:f.funcionarioId,usuario_auth_id:c.user.id,administrador_id:b.administradorId,operacao:'vender_sem_estoque',referencia:b.referencia,dados:d,status:'aprovada',decidida_em:new Date().toISOString()}).select('id').single();
   if(re||!r)return fail('Falha ao registrar autorização.',500);
   return NextResponse.json({id:r.id});
  }
  if(b.acao==='finalizar'){
   const a=b.args;
   if(!a||a.p_empresa_id!==f.empresaId||!uuid(a.p_caixa_turno_id)||!uuid(a.p_chave_operacao))return fail('Operação inválida.',400,'P0001');
   let autorizacao=b.id;
   if(!uuid(autorizacao)){
    if(autorizacao!=null)return fail('Operação inválida.',400,'P0001');
    const regras=await c.admin.from('evolux_configuracoes_vendas').select('permitir_sem_estoque,vendedores_sem_estoque,autorizado_por').eq('empresa_id',f.empresaId).maybeSingle();
    if(regras.error&&!['PGRST205','42703'].includes(regras.error.code))return fail('Falha ao consultar a permissão de estoque.',503,'P0001');
    const regra=regras.data;
    if(!regra?.permitir_sem_estoque||!regra.vendedores_sem_estoque.includes(f.funcionarioId)||!regra.autorizado_por)
      return fail('Autorização do administrador necessária.',403,'AUTORIZACAO_NECESSARIA');
    if(!Array.isArray(a.p_itens)||a.p_itens.some((i:{produto_id?:string;variacao_id?:string;quantidade?:number})=>!i||(!i.produto_id)||!Number.isFinite(Number(i.quantidade))||Number(i.quantidade)<=0))return fail('Itens inválidos.',400,'P0001');
    const {data:d,error:de}=await c.admin.rpc('evolux_dados_autorizacao_estoque',{p_empresa:f.empresaId,p_turno:a.p_caixa_turno_id,p_operador:f.funcionarioId,p_usuario:c.user.id,p_itens:a.p_itens.map((i:{produto_id:string;variacao_id?:string;quantidade:number})=>({id:i.variacao_id||i.produto_id,quantidade:i.quantidade}))});
    if(de)return fail(de.message,409,de.code);
    const {data:r,error:re}=await c.admin.from('evolux_autorizacoes_remotas').insert({
      empresa_id:f.empresaId,operador_id:f.funcionarioId,usuario_auth_id:c.user.id,administrador_id:regra.autorizado_por,
      operacao:'vender_sem_estoque',referencia:a.p_chave_operacao,dados:d,status:'aprovada',decidida_em:new Date().toISOString(),por_configuracao:true
    }).select('id').single();
    if(re||!r)return fail('Falha ao registrar a permissão de estoque.',503,'P0001');
    autorizacao=r.id;
   }
   const funcao=a.p_itens.some((i:{variacao_id?:string})=>!!i.variacao_id)?'evolux_finalizar_venda_grade_autorizada':'evolux_finalizar_venda_autorizada';
   const {data,error}=await c.admin.rpc(funcao,{p_empresa_id:f.empresaId,p_caixa_turno_id:a.p_caixa_turno_id,p_cliente_id:a.p_cliente_id,p_chave_operacao:a.p_chave_operacao,p_itens:a.p_itens,p_pagamentos:a.p_pagamentos,p_desconto:a.p_desconto,p_usuario:c.user.id,p_operador:f.funcionarioId,p_autorizacao:autorizacao});
   if(error)return fail(error.message,409,error.code);
   return NextResponse.json({data});
  }
  return fail('Ação inválida.');
 }catch{return fail('Falha na operação de estoque.',500);}
}
