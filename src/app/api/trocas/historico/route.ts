import {NextRequest,NextResponse} from 'next/server';
import {unstable_rethrow} from 'next/navigation';
import {company} from '@/lib/funcionarios-server';
import {validarSessaoFuncionario} from '@/lib/sessao-funcionario';
import {historicoTrocas} from '@/lib/historico-trocas';
export async function GET(req:NextRequest){try{const c=await company(req);if(!c)return NextResponse.json({error:'Sessão inválida'},{status:401});const f=await validarSessaoFuncionario(req,c.user.id,c.admin);if(!f)return NextResponse.json({error:'Sessão inválida'},{status:403});const dia=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());const a=new Date(dia+'T00:00:00-03:00'),b=new Date(+a+86400000);const trocas=await historicoTrocas(c.admin,f.empresaId,a.toISOString(),b.toISOString(),f.papel==='administrador'?undefined:f.funcionarioId);return NextResponse.json({trocas},{headers:{'Cache-Control':'no-store'}});}catch(e){unstable_rethrow(e);console.error('[Histórico de trocas]',e);return NextResponse.json({error:'Falha ao consultar trocas'},{status:500});}}
