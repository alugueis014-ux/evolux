import {NextRequest,NextResponse} from 'next/server';
import {company} from '@/lib/funcionarios-server';
import {cookieDaGuia,definirCookieFuncionario,emitirSessaoFuncionario,lerDispositivo,lerSessaoFuncionario,COOKIE_DISPOSITIVO,tokenDispositivo,DURACAO_DISPOSITIVO,validadeDispositivo} from '@/lib/sessao-funcionario';
export async function POST(req:NextRequest){
 const c=await company(req,true);const id=lerDispositivo(req);
 if(!c||!id||!cookieDaGuia(req)||lerSessaoFuncionario(req))return NextResponse.json({error:'Sessão indisponível'},{status:401});
 const r=await c.admin.from('evolux_dispositivos').select('*').eq('id',id).eq('usuario_auth_id',c.user.id).gt('expira_em',new Date().toISOString()).maybeSingle();
 const {esperado,empresaEsperada}=(await req.json().catch(()=>null))??{};
 const d=r.data;if(r.error)return NextResponse.json({error:'Falha temporária ao consultar dispositivo'},{status:503});
 if(!d||(esperado&&esperado!==d.funcionario_id)||(empresaEsperada&&empresaEsperada!==d.empresa_id)||!c.links.some(l=>l.empresa_id===d.empresa_id))return NextResponse.json({error:'Sessão expirada'},{status:401});
 const f=await c.admin.from('evolux_funcionarios').select('id,nome,papel').eq('id',d.funcionario_id).eq('empresa_id',d.empresa_id).eq('ativo',true).eq('papel','administrador').maybeSingle();
 if(f.error)return NextResponse.json({error:'Falha temporária ao consultar funcionário'},{status:503});
 if(!f.data)return NextResponse.json({error:'Acesso revogado'},{status:403});
 const renovado=await c.admin.from('evolux_dispositivos').update({expira_em:validadeDispositivo()}).eq('id',id).eq('usuario_auth_id',c.user.id).gt('expira_em',new Date().toISOString()).select('id').maybeSingle();
 if(renovado.error)return NextResponse.json({error:'Falha temporária ao renovar dispositivo'},{status:503});
 if(!renovado.data)return NextResponse.json({error:'Dispositivo indisponível'},{status:401});
 const res=NextResponse.json({empresaId:d.empresa_id,funcionarioId:d.funcionario_id,nome:f.data.nome,papel:f.data.papel},{headers:{'Cache-Control':'no-store'}});
 res.cookies.set(COOKIE_DISPOSITIVO,tokenDispositivo(req,id),{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'strict',path:'/',maxAge:DURACAO_DISPOSITIVO});
 definirCookieFuncionario(req,res,emitirSessaoFuncionario(req,d.empresa_id,d.funcionario_id,c.user.id,id));return res;
}
