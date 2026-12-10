import {createClient} from '@supabase/supabase-js';
import {historicoTrocas} from '@/lib/historico-trocas';
import {NextRequest,NextResponse} from 'next/server';
import {unstable_rethrow} from 'next/navigation';
import {company} from '@/lib/funcionarios-server';
import {validarSessaoFuncionario} from '@/lib/sessao-funcionario';
export async function GET(req:NextRequest){
 try{
 const c=await company(req); if(!c)return NextResponse.json({error:'Sessão inválida'},{status:401});
 const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links); if(!f||f.papel!=='administrador')return NextResponse.json({error:'Acesso restrito'},{status:403});
 if(req.nextUrl.searchParams.get('cadastros')==='1'){const funcionarios:unknown[]=[];const turnos:unknown[]=[];for(const [t,cols,dest] of [['evolux_funcionarios','id,nome',funcionarios],['caixa_turnos','id,numero,aberto_em',turnos]] as const){for(let o=0;;o+=500){const r=await c.admin.from(t).select(cols).eq('empresa_id',f.empresaId).order('id').range(o,o+499);if(r.error)throw r.error;dest.push(...r.data);if(r.data.length<500)break;}}return NextResponse.json({funcionarios,turnos},{headers:{'Cache-Control':'no-store'}});}
 const dbLeitura=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!, {global:{headers:{Authorization:req.headers.get('authorization')!}},auth:{persistSession:false,autoRefreshToken:false}});
 const inicio=req.nextUrl.searchParams.get('inicio')||'', fim=req.nextUrl.searchParams.get('fim')||'';
 const a=new Date(inicio+'T00:00:00-03:00'), b=new Date(fim+'T00:00:00-03:00');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(inicio)||!/^\d{4}-\d{2}-\d{2}$/.test(fim)||!Number.isFinite(+a)||!Number.isFinite(+b)||a>b)return NextResponse.json({error:'Período inválido'},{status:400});
 b.setUTCDate(b.getUTCDate()+1);
 const registros=[];
 for(let offset=0;;offset+=200){
 const r=await c.admin.from('vendas').select('id,numero,criada_em,situacao,subtotal,desconto,total,troco,cliente_id,caixa_turno_id').eq('empresa_id',f.empresaId).in('situacao',['concluida','cancelada']).gte('criada_em',a.toISOString()).lt('criada_em',b.toISOString()).order('criada_em').order('id').range(offset,offset+199);
 if(r.error)throw r.error; registros.push(...r.data); if(r.data.length<200)break; if(registros.length>=20000)return NextResponse.json({error:'Período muito amplo. Reduza as datas.'},{status:400});
 }
 const itens:Record<string,unknown>[]=[], pagamentos:Record<string,unknown>[]=[];
 for(let i=0;i<registros.length;i+=100){const ids=registros.slice(i,i+100).map(v=>v.id);
 for(const [t,cols,dest] of [['venda_itens','id,venda_id,produto_id,descricao,quantidade,subtotal,custo_unitario',itens],['venda_pagamentos','id,venda_id,forma,modalidade,valor,taxa_valor,valor_liquido',pagamentos]] as const){for(let o=0;;o+=500){const r=await c.admin.from(t).select(cols).in('venda_id',ids).order('id').range(o,o+499);if(r.error)throw r.error;dest.push(...(r.data as unknown as Record<string,unknown>[]));if(r.data.length<500)break;}}
 }
 if(req.nextUrl.searchParams.get('taxas')==='1'){
  const pendentes=pagamentos.filter(p=>p.forma==='cartao'&&p.taxa_valor==null&&p.valor_liquido==null);
  for(let i=0;i<pendentes.length;i+=100){
   const lote=pendentes.slice(i,i+100);
   const ajustes=await c.admin.from('evolux_livro_cartoes_regularizados').select('pagamento_id,valor_bruto,valor_liquido')
    .eq('empresa_id',f.empresaId).in('pagamento_id',lote.map(p=>String(p.id)));
   if(ajustes.error){
    if(['42P01','PGRST205'].includes(ajustes.error.code))break;
    throw ajustes.error;
   }
   const porPagamento=new Map(ajustes.data.map(a=>[a.pagamento_id,a]));
   for(const p of lote){
    const ajuste=porPagamento.get(String(p.id));
    if(!ajuste||ajuste.valor_liquido==null)continue;
    const bruto=Math.round(Number(p.valor)*100);
    const liquido=Math.round(Number(ajuste.valor_liquido)*100);
    if(Math.round(Number(ajuste.valor_bruto)*100)===bruto&&liquido>=0&&liquido<=bruto){
     p.valor_liquido=liquido/100;
     p.taxa_valor=(bruto-liquido)/100;
    }
   }
  }
 }
 async function cadastro(t:string,cols:string){const rows=[];for(let o=0;;o+=500){const r=await c!.admin.from(t).select(cols).eq('empresa_id',f!.empresaId).order('id').range(o,o+499);if(r.error)throw r.error;rows.push(...r.data);if(r.data.length<500)return rows;}}
 const [clientes,turnos,funcionarios]=await Promise.all([cadastro('clientes','id,nome'),cadastro('caixa_turnos','id,numero,funcionario_id,situacao,aberto_em,fechado_em'),cadastro('evolux_funcionarios','id,nome')]);
 const produtos: {id:string;codigo_barras:string|null}[]=[];
 const idsProdutos=[...new Set(itens.map(i=>String(i.produto_id)).filter(id=>id&&id!=='null'&&id!=='undefined'))];
 for(let i=0;i<idsProdutos.length;i+=100){const r=await dbLeitura.from('produtos').select('id,codigo_barras').eq('empresa_id',f.empresaId).in('id',idsProdutos.slice(i,i+100));if(r.error)throw r.error;produtos.push(...r.data);}
 const codigos=new Map((produtos as unknown as {id:string;codigo_barras:string|null}[]).map(p=>[p.id,p.codigo_barras]));for(const i of itens)i.codigo_barras=codigos.get(String(i.produto_id))??null;
 let trocas:unknown[]=[],erroTrocas="";if(req.nextUrl.searchParams.get("trocas")==="1"){try{const detalhes=req.nextUrl.searchParams.get("detalhesTrocas")==="1";trocas=await historicoTrocas(detalhes?c.admin:dbLeitura,f.empresaId,a.toISOString(),b.toISOString(),undefined,c.admin,detalhes);}catch(error){unstable_rethrow(error);console.error('[Trocas no relatório de vendas]',error);erroTrocas="Não foi possível consultar as trocas do período.";}}
 const emp=await c.admin.from('empresas').select('razao_social,nome_fantasia,documento').eq('id',f.empresaId).maybeSingle();
 return NextResponse.json({registros,itens,pagamentos,clientes,turnos,funcionarios,trocas,erroTrocas,empresa:emp.error||!emp.data?[]:[emp.data]},{headers:{'Cache-Control':'no-store'}});
 }catch(error){unstable_rethrow(error);console.error("[Relatório de vendas]",error);return NextResponse.json({error:'Falha ao consultar vendas. '+(typeof error==='object'&&error!==null&&'code' in error?String(error.code):'Erro interno')},{status:500});}
}
