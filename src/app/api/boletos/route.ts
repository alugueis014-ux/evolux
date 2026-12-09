import {createClient} from '@supabase/supabase-js';
import {NextRequest,NextResponse} from 'next/server';
import {company} from '@/lib/funcionarios-server';
import {validarSessaoFuncionario} from '@/lib/sessao-funcionario';

export async function GET(req:NextRequest){return run(req,false)}
export async function POST(req:NextRequest){return run(req,true)}

async function run(req:NextRequest,write:boolean){
 const reply=(x:unknown,status=200)=>NextResponse.json(x,{status,headers:{'Cache-Control':'no-store'}});
 try{
  const c=await company(req);
  if(!c)return reply({error:'Sessão inválida'},401);
  const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);
  if(!f||f.papel!=='administrador')return reply({error:'Acesso restrito'},403);
  const empresa=f.empresaId;
  const admin=c.admin;
  if(write){
   const b=await req.json().catch(()=>null);
   if(!b||typeof b!=='object')return reply({error:'Dados inválidos.'},400);
   if((b.acao==='novo'||b.acao==='editar')&&typeof b.fornecedor==='string'&&b.fornecedor.trim()&&!(typeof b.descricao==='string'&&b.descricao.trim())){
    const documento=typeof b.documento==='string'?b.documento.trim():'';
    b.descricao=b.fornecedor.trim()+(documento?' · '+documento:'');
   }
   if(b.acao==='baixar'&&!b.origem&&b.banco_id)b.origem='banco';
   const passaPeloFinanceiro=['baixar','estornar','repassar','estornar_repasse'].includes(b.acao);
   const historico=b.acao==='baixar'&&b.origem==='pagamento_anterior';
   const correcao=b.acao==='corrigir_baixa';
   const dinheiroLoja=(correcao||b.acao==='baixar')&&b.origem==='dinheiro_loja';
   const rpc=dinheiroLoja
    ? await admin.rpc('evolux_baixa_dinheiro_loja',{p_empresa:empresa,p_operador:f.funcionarioId,p_usuario:c.user.id,p_acao:b.acao,p_dados:b})
    : correcao
    ? await admin.rpc('evolux_corrigir_baixa',{p_empresa:empresa,p_operador:f.funcionarioId,p_usuario:c.user.id,p_dados:b})
    : historico
    ? await admin.rpc('evolux_registrar_pagamento_anterior',{p_empresa:empresa,p_operador:f.funcionarioId,p_dados:b})
    : passaPeloFinanceiro
    ? await admin.rpc('evolux_conta_baixa_financeira',{p_empresa:empresa,p_operador:f.funcionarioId,p_usuario:c.user.id,p_acao:b.acao,p_dados:b})
    : await admin.rpc('evolux_boleto_operacao',{p_empresa:empresa,p_operador:f.funcionarioId,p_acao:b.acao,p_dados:b});
   if(rpc.error){
    if(rpc.error.code==='PGRST202'||rpc.error.code==='42883')return reply({error:dinheiroLoja?'Aplique a migração Financeiro - Baixas em dinheiro da loja.':correcao?'Aplique a migração Financeiro - Conciliação bancária e correção de baixa.':historico?'Aplique no Supabase a migração Financeiro - Pagamento anterior.':'Aplique no Supabase a migração Baixas em caixa e correspondentes.'},409);
    if(['P0001','22P02','22007','22008'].includes(rpc.error.code))return reply({error:rpc.error.code==='P0001'?rpc.error.message:'Confira os campos informados.'},400);
    throw rpc.error;
   }
   return reply({ok:true});
  }

  if(req.nextUrl.searchParams.get('fornecedores')==='1'){
   const url=process.env.NEXT_PUBLIC_SUPABASE_URL!;
   const key=(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!;
   const leitura=createClient(url,key,{global:{headers:{Authorization:req.headers.get('authorization')!}},auth:{persistSession:false,autoRefreshToken:false}});
   const fornecedores=[];
   for(let offset=0;;offset+=500){
    const r=await leitura.from('fornecedores').select('id,razao_social,nome_fantasia,cnpj')
     .eq('empresa_id',empresa).order('razao_social').order('id').range(offset,offset+499);
    if(r.error){
     console.error('Busca de fornecedores para boleto',r.error);
     return reply({error:'Não foi possível consultar os fornecedores desta empresa.'},500);
    }
    fornecedores.push(...r.data);
    if(r.data.length<500)break;
   }
   return reply({fornecedores});
  }
  async function consultarBaixas(inicio:number){
   const campos='id,boleto_id,origem,correspondente,referencia,valor,caixa_turno_id';
   const consultar=(selecao:string)=>admin.from('evolux_baixas_origens').select(selecao).eq('empresa_id',empresa).is('estornado_em',null).order('id').range(inicio,inicio+499);
   const resultado=await consultar(campos+',banco_id');
   return resultado.error&&['42703','PGRST204'].includes(resultado.error.code)?await consultar(campos):resultado;
  }
  const [categorias,turnos,primeirasBaixas]=await Promise.all([
   admin.from('despesa_categorias').select('id,nome,ativo').eq('empresa_id',empresa).order('nome'),
   admin.from('caixa_turnos').select('id,numero,funcionario_id,aberto_em').eq('empresa_id',empresa).eq('situacao','aberto').order('aberto_em'),
   consultarBaixas(0)
  ]);
  if(categorias.error)throw categorias.error;
  if(turnos.error)throw turnos.error;
  const disponivel=!primeirasBaixas.error;
  if(primeirasBaixas.error&&!['42P01','PGRST205'].includes(primeirasBaixas.error.code))throw primeirasBaixas.error;
  const baixas=primeirasBaixas.data||[];
  for(let i=500;baixas.length===i;i+=500){
   const r=await consultarBaixas(i);
   if(r.error)throw r.error;
   baixas.push(...r.data);
  }
  const rows=[];
  for(let i=0;;i+=500){
   const r=await admin.from('evolux_contas_pagar').select('*').eq('empresa_id',empresa).order('vencimento').order('id').range(i,i+499);
   if(r.error)throw r.error;
   rows.push(...r.data);
   if(r.data.length<500)break;
  }
  const repasses:Record<string,unknown>[]=[];
  const correspondentes=(baixas as unknown as {id:string;origem:string}[]).filter(b=>b.origem==='correspondente');
  for(let i=0;i<correspondentes.length;i+=100){
   const ids=correspondentes.slice(i,i+100).map(b=>b.id);
   for(let o=0;;o+=500){
    const r=await admin.from('evolux_correspondente_repasses').select('id,baixa_id,data,valor,referencia,caixa_turno_id,banco_id,estornado_em')
     .eq('empresa_id',empresa).in('baixa_id',ids).order('data',{ascending:false}).order('id').range(o,o+499);
    if(r.error)throw r.error;
    repasses.push(...r.data);
    if(r.data.length<500)break;
   }
  }
  const funcionarios=[...new Set(turnos.data.map(t=>t.funcionario_id).filter(Boolean))];
  const operadores=funcionarios.length
   ? await admin.from('evolux_funcionarios').select('id,nome').eq('empresa_id',empresa).in('id',funcionarios)
   : null;
  if(operadores?.error)throw operadores.error;
  const nomes=new Map((operadores?.data||[]).map(f=>[f.id,f.nome]));
  return reply({rows,categorias:categorias.data,baixas,repasses,disponivel,caixas:turnos.data.map(t=>({...t,operador:nomes.get(t.funcionario_id)||'Não identificado'}))});
 }catch(e){
  console.error(e);
  return reply({error:'Falha na gestão de contas a pagar.'},500);
 }
}
