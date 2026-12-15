import {NextRequest,NextResponse} from 'next/server';
import {unstable_rethrow} from 'next/navigation';
import {company} from '@/lib/funcionarios-server';
import {validarSessaoFuncionario} from '@/lib/sessao-funcionario';
export async function GET(req:NextRequest){
 try{
 const c=await company(req);if(!c)return NextResponse.json({error:'Sessão inválida'},{status:401});
 const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);if(!f||f.papel!=='administrador')return NextResponse.json({error:'Acesso restrito'},{status:403});
 if(req.nextUrl.searchParams.get('conversoes')==='1'){
  const r=await c.admin.from('evolux_conversoes_embalagem').select('id,caixa_id,cartela_id,caixas,cartelas_por_caixa,criado_em,estornado_em')
   .eq('empresa_id',f.empresaId).order('criado_em',{ascending:false}).order('id',{ascending:false}).limit(100);
  if(r.error)return NextResponse.json({error:'Histórico indisponível. Confira o SQL de seleção automática e estorno.'},{status:503});
  const ids=[...new Set(r.data.flatMap(item=>[item.caixa_id,item.cartela_id]))];
  const produtos=ids.length?await c.admin.from('produtos').select('id,descricao').eq('empresa_id',f.empresaId).in('id',ids):null;
  if(produtos?.error)throw produtos.error;
  const nomes=new Map(produtos?.data?.map(item=>[item.id,item.descricao]));
  return NextResponse.json({conversoes:r.data.map(item=>({...item,caixa:nomes.get(item.caixa_id),cartela:nomes.get(item.cartela_id)}))},{headers:{'Cache-Control':'no-store'}});
 }
 // A rota já validou que a pessoa é administradora. Use o cliente de servidor
 // também na leitura para evitar que políticas RLS do usuário bloqueiem o refresh
 // após a conversão, que é gravada pelo service role.
 const produtos=[];for(let o=0;;o+=500){const r=await c.admin.from('produtos').select('id,codigo,descricao,codigo_barras,estoque_atual,preco_custo,preco_venda').eq('empresa_id',f.empresaId).eq('ativo',true).order('id').range(o,o+499);if(r.error)throw r.error;produtos.push(...r.data);if(r.data.length<500)break;}
 const lotes=[];let erroLotes='';try{for(let o=0;;o+=500){const r=await c.admin.from('evolux_lotes_validade').select('id,produto_id,lote,validade,quantidade').eq('empresa_id',f.empresaId).order('id').range(o,o+499);if(r.error){erroLotes='Controle de validade indisponível. Verifique a instalação do SQL.';break;}lotes.push(...r.data);if(r.data.length<500)break;}}catch(e){console.error('[Estoque lotes]',e);erroLotes='Controle de validade indisponível.';}
 const vendidos:Record<string,number>={};let erroHistorico='';try{if(req.nextUrl.searchParams.get('historico')==='1'){
 const solicitado=Number(req.nextUrl.searchParams.get('dias')||30),dias=[7,30,90,180].includes(solicitado)?solicitado:30;
 const inicio=new Date(Date.now()-dias*86400000).toISOString();for(let o=0;;o+=50){const v=await c.admin.from('vendas').select('id').eq('empresa_id',f.empresaId).eq('situacao','concluida').gte('criada_em',inicio).order('id').range(o,o+49);if(v.error)throw v.error;if(v.data.length){for(let i=0;;i+=500){const r=await c.admin.from('venda_itens').select('produto_id,quantidade').in('venda_id',v.data.map(x=>x.id)).order('id').range(i,i+499);if(r.error)throw r.error;for(const x of r.data)vendidos[x.produto_id]=(vendidos[x.produto_id]||0)+Number(x.quantidade);if(r.data.length<500)break;}}if(v.data.length<50)break;}}}catch(e){console.error('[Estoque histórico]',e);erroHistorico='Histórico de vendas indisponível.';}
 return NextResponse.json({produtos,lotes,erroLotes,vendidos,erroHistorico},{headers:{'Cache-Control':'no-store'}});
 }catch(e){unstable_rethrow(e);console.error('[Estoque]',e);const codigo=typeof e==='object'&&e!==null&&'code' in e?String(e.code):'';const error=codigo==='42501'?'Permissão de leitura do estoque ausente. Aplique o SQL Produtos - Permissao de consulta de estoque.sql no banco.':'Falha ao consultar estoque ('+(codigo||'configuração ou conexão')+')';return NextResponse.json({error},{status:500});}
}
export async function POST(req:NextRequest) {
 try {
  const c = await company(req);
  if (!c) return NextResponse.json({error:'Sessão inválida'},{status:401});
  const f = await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);
  if (!f || f.papel !== 'administrador') return NextResponse.json({error:'Acesso restrito'},{status:403});
  const b = await req.json();
  const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
  if(b.acao==='estornar_conversao'){
   if(typeof b.id!=='string'||!uuid.test(b.id))return NextResponse.json({error:'Conversão inválida.'},{status:400});
   const {error}=await c.admin.rpc('evolux_estornar_conversao_embalagem',{p_empresa:f.empresaId,p_operador:f.funcionarioId,p_id:b.id});
   if(error)return NextResponse.json({error:error.code==='P0001'?error.message:'Estorno indisponível. Confira o SQL de seleção automática e estorno.'},{status:400});
   return NextResponse.json({ok:true});
  }
  if (b.acao === 'converter_embalagem') {
   if (![b.id,b.caixa,b.cartela].every(v => typeof v === 'string' && uuid.test(v))
       || !Number.isInteger(b.caixas) || b.caixas < 1 || b.caixas > 10000
       || !Number.isInteger(b.fator) || b.fator < 1 || b.fator > 1000) {
    return NextResponse.json({error:'Confira os cadastros, o lote e as quantidades.'},{status:400});
   }
   const {error} = await c.admin.rpc('evolux_converter_embalagem_automatica',{
    p_empresa:f.empresaId,p_operador:f.funcionarioId,p_id:b.id,p_caixa:b.caixa,p_cartela:b.cartela,
    p_caixas:b.caixas,p_fator:b.fator
   });
   if (error) {
    const mensagem = error.code === 'PGRST202' ? 'Aplique o SQL Estoque - Selecao automatica de lote e estorno de conversao.'
      : error.code === 'P0001' ? error.message
      : error.code === '42501' ? 'O banco recusou a atualização do estoque. Confira as permissões do SQL da conversão.'
      : error.message ? `Falha ao registrar a conversão: ${error.message}` : 'Não foi possível registrar a conversão. Tente novamente.';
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
