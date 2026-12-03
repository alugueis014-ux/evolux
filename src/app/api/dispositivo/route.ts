import {NextRequest,NextResponse} from 'next/server';
import {company} from '@/lib/funcionarios-server';
import {cookieDaGuia,definirCookieFuncionario,emitirSessaoFuncionario,lerDispositivo,lerSessaoFuncionario} from '@/lib/sessao-funcionario';
export async function POST(req:NextRequest){
 const c=await company(req);const id=lerDispositivo(req);
 if(!c||!id||!cookieDaGuia(req)||lerSessaoFuncionario(req))return NextResponse.json({error:'Sessão indisponível'},{status:401});
 const r=await c.admin.from('evolux_dispositivos').select('*').eq('id',id).eq('usuario_auth_id',c.user.id).gt('expira_em',new Date().toISOString()).maybeSingle();
 const d=r.data;if(r.error||!d||!c.links.some(l=>l.empresa_id===d.empresa_id))return NextResponse.json({error:'Sessão expirada'},{status:401});
 const f=await c.admin.from('evolux_funcionarios').select('id').eq('id',d.funcionario_id).eq('empresa_id',d.empresa_id).eq('ativo',true).eq('papel','administrador').maybeSingle();
 if(f.error||!f.data)return NextResponse.json({error:'Acesso revogado'},{status:403});
 const res=NextResponse.json({empresaId:d.empresa_id,funcionarioId:d.funcionario_id});
 definirCookieFuncionario(req,res,emitirSessaoFuncionario(req,d.empresa_id,d.funcionario_id,c.user.id,id));return res;
}
