import {NextRequest,NextResponse} from 'next/server';
import {company} from '@/lib/funcionarios-server';
import {definirCookieFuncionario,emitirSessaoFuncionario,limparCookieFuncionario,cookieDaGuia,validarSessaoFuncionario,lerSessaoFuncionario,lerDispositivo,tokenDispositivo,COOKIE_DISPOSITIVO,idSessaoAuth,DURACAO_DISPOSITIVO,validadeDispositivo} from '@/lib/sessao-funcionario';

export async function POST(req:NextRequest){
 try{
  if(!cookieDaGuia(req)||!idSessaoAuth(req))return NextResponse.json({error:"Guia inválida"},{status:400});
  const c=await company(req);
  if(!c)return NextResponse.json({error:'Sessão inválida'},{status:401});
  const body=await req.json();
  const empresaId=String(body.empresaId||'');
  const id=String(body.id||'');
  const pin=String(body.pin||'');
  if(!c.links.some(l=>l.empresa_id===empresaId))return NextResponse.json({error:'Empresa não autorizada'},{status:403});
  if(!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(id)||pin.length<3||pin.length>64)return NextResponse.json({error:'Credenciais inválidas'},{status:400});
  const {data,error}=await c.admin.rpc('evolux_verificar_pin_funcionario',{p_empresa:empresaId,p_funcionario:id,p_pin:pin});
  if(error)return NextResponse.json({error:'Falha ao validar PIN'},{status:500});
  const result=Array.isArray(data)?data[0]:null;
  if(!result?.autorizado)return NextResponse.json({error:result?.motivo||'Credenciais inválidas'},{status:401});
  const {data:funcionario,error:erroFuncionario}=await c.admin.from('evolux_funcionarios')
   .select('id,papel,ativo,nome').eq('empresa_id',empresaId).eq('id',id).maybeSingle();
  if(erroFuncionario||!funcionario?.ativo||funcionario.papel!==result.perfil)return NextResponse.json({error:'Funcionário não autorizado'},{status:403});
  const manter = body.manter === true && funcionario.papel === 'administrador';
  const lembrado = lerDispositivo(req);
  const anterior = lerSessaoFuncionario(req)?.dispositivo;
  let dispositivo: string | undefined;
  const response = NextResponse.json({ok:true,papel:funcionario.papel});
  response.cookies.delete('evolux_admin_dispositivo');
  if (manter && lembrado) {
   const existente = await c.admin.from('evolux_dispositivos').update({expira_em:validadeDispositivo()})
    .eq('id',lembrado).eq('empresa_id',empresaId).eq('funcionario_id',id)
    .eq('usuario_auth_id',c.user.id).gt('expira_em',new Date().toISOString()).select('id').maybeSingle();
   if (existente.error) return NextResponse.json({error:'Não foi possível renovar dispositivo'},{status:500});
   dispositivo = existente.data?.id;
  }
  if (manter && !dispositivo) {
   const r=await c.admin.from('evolux_dispositivos').insert({empresa_id:empresaId,funcionario_id:id,usuario_auth_id:c.user.id,expira_em:validadeDispositivo()}).select('id').single();
   if(r.error)return NextResponse.json({error:'Não foi possível registrar dispositivo'},{status:500});
   dispositivo=r.data.id;
  }
  const revogar = [...new Set([anterior, lembrado])].filter((d): d is string => Boolean(d && d !== dispositivo));
  if (revogar.length) {
   const r=await c.admin.from('evolux_dispositivos').delete().in('id',revogar).eq('usuario_auth_id',c.user.id);
   if(r.error)return NextResponse.json({error:'Falha ao revogar dispositivo anterior'},{status:500});
  }
  if (dispositivo) {
   response.cookies.set(COOKIE_DISPOSITIVO,tokenDispositivo(req,dispositivo),{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'strict',path:'/',maxAge:DURACAO_DISPOSITIVO});
  } else if (lembrado) response.cookies.delete(COOKIE_DISPOSITIVO);
  const token=emitirSessaoFuncionario(req,empresaId,id,c.user.id,dispositivo);
  const registro=await c.admin.from('evolux_historico_acessos').insert({empresa_id:empresaId,funcionario_id:id,nome:funcionario.nome,papel:funcionario.papel});
  if(registro.error)console.error('Falha na auditoria de acesso',registro.error.code);
  definirCookieFuncionario(req,response,token);
  return response;
 }catch{return NextResponse.json({error:'Falha de autenticação ou configuração da sessão'},{status:500});}
}

// A troca de funcionário deve chamar DELETE antes de retornar à seleção de usuário.
export async function DELETE(req:NextRequest){
 const c=await company(req);if(!c)return NextResponse.json({error:'Sessão inválida'},{status:401});
 const sessao=lerSessaoFuncionario(req);
 if(sessao&&sessao.usuarioAuthId!==c.user.id)return NextResponse.json({error:'Sessão inválida'},{status:403});
 const lembrado=lerDispositivo(req);
 const dispositivo=sessao?.dispositivo ?? (!sessao ? lembrado : null);
 if(dispositivo){const r=await c.admin.from("evolux_dispositivos").delete().eq("id",dispositivo).eq("usuario_auth_id",c.user.id);if(r.error)return NextResponse.json({error:"Falha ao revogar dispositivo"},{status:500});}
 const response=NextResponse.json({ok:true});
 if(dispositivo && lembrado===dispositivo)response.cookies.delete(COOKIE_DISPOSITIVO);
 response.cookies.delete("evolux_admin_dispositivo");
 limparCookieFuncionario(req,response);
 return response;
}

export async function GET(req:NextRequest){
 try{
  const c=await company(req,true);
  if(!c)return NextResponse.json({error:'Sessão inválida'},{status:401});
  const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links,true);
  if(!f)return NextResponse.json({error:'Selecione o funcionário novamente'},{status:401});
  const response=NextResponse.json(f,{headers:{'Cache-Control':'no-store'}});
  const dispositivo=lerSessaoFuncionario(req)?.dispositivo;
  if(dispositivo){
   const r=await c.admin.from('evolux_dispositivos').update({expira_em:validadeDispositivo()}).eq('id',dispositivo).eq('funcionario_id',f.funcionarioId).eq('usuario_auth_id',c.user.id).gt('expira_em',new Date().toISOString()).select('id').maybeSingle();
   if(r.error)return NextResponse.json({error:'Falha temporária ao renovar dispositivo'},{status:503});
   if(!r.data)return NextResponse.json({error:'Dispositivo indisponível'},{status:401});
   if(lerDispositivo(req)===dispositivo)response.cookies.set(COOKIE_DISPOSITIVO,tokenDispositivo(req,dispositivo),{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'strict',path:'/',maxAge:DURACAO_DISPOSITIVO});
  }
  definirCookieFuncionario(req,response,emitirSessaoFuncionario(req,f.empresaId,f.funcionarioId,c.user.id,dispositivo));
  return response;
 }catch{return NextResponse.json({error:'Falha ao validar sessão'},{status:500});}
}
