import {createClient} from '@supabase/supabase-js';
import {NextRequest,NextResponse,connection} from 'next/server';
import {company} from '@/lib/funcionarios-server';
import {validarSessaoFuncionario} from '@/lib/sessao-funcionario';
export async function GET(req:NextRequest){await connection();try{
 const c=await company(req);if(!c)return NextResponse.json({error:'Sessão inválida'},{status:401});
 const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);if(!f||f.papel!=='administrador')return NextResponse.json({error:'Acesso restrito'},{status:403});
 const dbLeitura=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!, {global:{headers:{Authorization:req.headers.get('authorization')!}},auth:{persistSession:false,autoRefreshToken:false}});
 const inicio=req.nextUrl.searchParams.get('inicio')||'',fim=req.nextUrl.searchParams.get('fim')||'';
 const a=new Date(inicio+'T00:00:00-03:00'),b=new Date(fim+'T00:00:00-03:00');if(!/^\d{4}-\d{2}-\d{2}$/.test(inicio)||!/^\d{4}-\d{2}-\d{2}$/.test(fim)||!Number.isFinite(+a)||!Number.isFinite(+b)||a>b)return NextResponse.json({error:'Período inválido'},{status:400});b.setUTCDate(b.getUTCDate()+1);
 const produtos=[],movimentos=[];
 for(let o=0;;o+=500){const r=await dbLeitura.from('produtos').select('id,codigo,codigo_barras,descricao,estoque_atual,preco_custo,ativo').eq('empresa_id',f.empresaId).order('id').range(o,o+499);if(r.error)throw r.error;produtos.push(...r.data);if(r.data.length<500)break;}
 for(let o=0;;o+=500){const r=await dbLeitura.from('produto_movimentacoes').select('id,produto_id,tipo,quantidade,motivo,created_at').eq('empresa_id',f.empresaId).gte('created_at',a.toISOString()).lt('created_at',b.toISOString()).order('id').range(o,o+499);if(r.error)throw r.error;movimentos.push(...r.data);if(r.data.length<500)break;if(movimentos.length>=50000)throw Error('Reduza o período.');}
 return NextResponse.json({produtos,movimentos},{headers:{'Cache-Control':'no-store'}});
 }catch(e){console.error(e);return NextResponse.json({error:'Falha na consulta de estoque. Confira permissões e período.'},{status:500});}}
