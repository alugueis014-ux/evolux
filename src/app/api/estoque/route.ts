import {createClient} from '@supabase/supabase-js';
import {NextRequest,NextResponse} from 'next/server';
import {unstable_rethrow} from 'next/navigation';
import {company} from '@/lib/funcionarios-server';
import {validarSessaoFuncionario} from '@/lib/sessao-funcionario';
export async function GET(req:NextRequest){
 try{
 const c=await company(req);if(!c)return NextResponse.json({error:'Sessão inválida'},{status:401});
 const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);if(!f||f.papel!=='administrador')return NextResponse.json({error:'Acesso restrito'},{status:403});
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
 const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
 if(!url||!key)throw new Error('Configuração Supabase ausente');
 const db=createClient(url,key,{global:{headers:{Authorization:req.headers.get('authorization')!}},auth:{persistSession:false,autoRefreshToken:false}});
 const produtos=[];for(let o=0;;o+=500){const r=await db.from('produtos').select('id,codigo,descricao,codigo_barras,estoque_atual,preco_custo').eq('empresa_id',f.empresaId).eq('ativo',true).order('id').range(o,o+499);if(r.error)throw r.error;produtos.push(...r.data);if(r.data.length<500)break;}
 const lotes=[];let erroLotes='';try{for(let o=0;;o+=500){const r=await c.admin.from('evolux_lotes_validade').select('id,produto_id,lote,validade,quantidade').eq('empresa_id',f.empresaId).order('id').range(o,o+499);if(r.error){erroLotes='Controle de validade indisponível. Verifique a instalação do SQL.';break;}lotes.push(...r.data);if(r.data.length<500)break;}}catch(e){console.error('[Estoque lotes]',e);erroLotes='Controle de validade indisponível.';}
 const vendidos:Record<string,number>={};let erroHistorico='';try{if(req.nextUrl.searchParams.get('historico')==='1'){
 const inicio=new Date(Date.now()-30*86400000).toISOString();for(let o=0;;o+=50){const v=await db.from('vendas').select('id').eq('empresa_id',f.empresaId).eq('situacao','concluida').gte('criada_em',inicio).order('id').range(o,o+49);if(v.error)throw v.error;if(v.data.length){for(let i=0;;i+=500){const r=await db.from('venda_itens').select('produto_id,quantidade').in('venda_id',v.data.map(x=>x.id)).order('id').range(i,i+499);if(r.error)throw r.error;for(const x of r.data)vendidos[x.produto_id]=(vendidos[x.produto_id]||0)+Number(x.quantidade);if(r.data.length<500)break;}}if(v.data.length<50)break;}}}catch(e){console.error('[Estoque histórico]',e);erroHistorico='Histórico de vendas indisponível.';}
 return NextResponse.json({produtos,lotes,erroLotes,vendidos,erroHistorico},{headers:{'Cache-Control':'no-store'}});
 }catch(e){unstable_rethrow(e);console.error('[Estoque]',e);return NextResponse.json({error:'Falha ao consultar estoque ('+(typeof e==='object'&&e!==null&&'code' in e?String(e.code):'configuração ou conexão')+')'},{status:500});}
}
export async function POST(req:NextRequest) {
 try {
  const c = await company(req);
  if (!c) return NextResponse.json({error:'Sessão inválida'},{status:401});
  const f = await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);
  if (!f || f.papel !== 'administrador') return NextResponse.json({error:'Acesso restrito'},{status:403});
  const b = await req.json();
  if (b.acao === 'converter_embalagem') {
   const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
   if (b.conferido !== true || ![b.id,b.caixa,b.cartela,b.lote].every(v => typeof v === 'string' && uuid.test(v))
       || !Number.isInteger(b.caixas) || b.caixas < 1 || b.caixas > 10000
       || !Number.isInteger(b.fator) || b.fator < 1 || b.fator > 1000) {
    return NextResponse.json({error:'Confira os cadastros, o lote e as quantidades.'},{status:400});
   }
   const {error} = await c.admin.rpc('evolux_converter_embalagem',{
    p_empresa:f.empresaId,p_operador:f.funcionarioId,p_id:b.id,p_caixa:b.caixa,p_cartela:b.cartela,
    p_lote:b.lote,p_caixas:b.caixas,p_fator:b.fator
   });
   if (error) {
    const mensagem = error.code === 'PGRST202' ? 'Aplique o SQL Estoque - Conversão de embalagens.'
      : error.code === 'P0001' ? error.message : 'Não foi possível registrar a conversão. Tente novamente.';
    console.error('[Conversão de embalagens]',error);
    return NextResponse.json({error:mensagem},{status:400});
   }
   return NextResponse.json({ok:true});
  }
  const r = await c.admin.rpc('evolux_registrar_lote_validade',{
   p_empresa:f.empresaId,p_produto:b.produto_id,p_lote:b.lote,p_validade:b.validade,p_quantidade:b.quantidade
  });
  if (r.error) return NextResponse.json({error:r.error.message},{status:400});
  return NextResponse.json({ok:true});
 } catch (e) {
  unstable_rethrow(e);
  console.error('[Atualização de estoque]',e);
  return NextResponse.json({error:'Falha ao atualizar estoque'},{status:500});
 }
}
