import { NextRequest,NextResponse } from 'next/server';
import { company } from '@/lib/funcionarios-server';
import { definirCookieFuncionario,emitirSessaoFuncionario,lerSessaoFuncionario,validarSessaoFuncionario,validadeDispositivo } from '@/lib/sessao-funcionario';
import { enviarPush } from '@/lib/push-server';

function falha(error:string,status:number){return NextResponse.json({error},{status});}

export async function POST(req:NextRequest){
 const c=await company(req);
 if(!c)return falha('Sessão inválida',401);
 const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);
 const id=lerSessaoFuncionario(req)?.dispositivo;
 if(!f||f.papel!=='administrador')return falha('Entre como administrador para configurar notificações.',403);
 const b=await req.json().catch(()=>null);
 if(!b||typeof b!=='object')return falha('Solicitação inválida',400);
 const dispositivo=()=>c.admin.from('evolux_dispositivos');
 const agora=new Date().toISOString();
 if(b.acao==='chave'){
  if(!process.env.VAPID_PUBLIC_KEY||!process.env.VAPID_PRIVATE_KEY||!process.env.VAPID_SUBJECT)return falha('Web Push não configurado no servidor.',503);
  return NextResponse.json({chave:process.env.VAPID_PUBLIC_KEY});
 }


 if(b.acao==='estado'||b.acao==='teste'){
  if(!id)return b.acao==='estado' ? NextResponse.json({ativo:false}) : falha('Ative as notificações neste dispositivo primeiro.',409);
  const {data,error}=await dispositivo().select('inscricao').eq('id',id).eq('usuario_auth_id',c.user.id).eq('funcionario_id',f.funcionarioId).eq('empresa_id',f.empresaId).gt('expira_em',agora).maybeSingle();
  if(error||!data)return falha('Dispositivo indisponível.',503);
  if(b.acao==='estado')return NextResponse.json({ativo:Boolean(b.endpoint&&data.inscricao?.endpoint===b.endpoint),recriar:Boolean(b.endpoint&&!data.inscricao)});
  if(!data.inscricao)return falha('Ative as notificações neste dispositivo primeiro.',409);
  const envio=await enviarPush(data.inscricao,'teste-'+crypto.randomUUID());
  if(envio==='enviado')return NextResponse.json({ok:true});
  if(envio==='expirado'){
   await dispositivo().update({inscricao:null}).eq('id',id).eq('usuario_auth_id',c.user.id).eq('funcionario_id',f.funcionarioId).eq('empresa_id',f.empresaId).gt('expira_em',agora).eq('inscricao->>endpoint',data.inscricao.endpoint);
   return falha('Inscrição expirada. Ative as notificações novamente.',410);
  }
  return falha(envio==='indisponivel'?'Web Push não configurado.':'Falha no envio Web Push.',502);
 }

 let inscricao=null;
 if(b.acao==='ativar'){
  const s=b.inscricao;
  let u:URL;
  try{u=new URL(s.endpoint);}catch{return falha('Inscrição inválida',400);}
  const provedores=['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com','notify.windows.com'];
  if(u.protocol!=='https:'||u.username||u.password||u.port||
   !provedores.some(h=>u.hostname===h||u.hostname.endsWith('.'+h))||
   typeof s.keys?.p256dh!=='string'||typeof s.keys?.auth!=='string'||JSON.stringify(s).length>4096)return falha('Inscrição inválida',400);
  inscricao=s;
 }else if(b.acao!=='desativar')return falha('Ação inválida',400);
 if(!id){
  if(!inscricao)return NextResponse.json({ok:true});
  const escopo={empresa_id:f.empresaId,funcionario_id:f.funcionarioId,usuario_auth_id:c.user.id};
  const existente=await dispositivo().select('id').match(escopo).eq('inscricao->>endpoint',inscricao.endpoint)
   .gt('expira_em',agora).order('criado_em',{ascending:false}).limit(1).maybeSingle();
  if(existente.error)return falha('Não foi possível consultar a inscrição deste dispositivo.',503);
  const registro=existente.data
   ? await dispositivo().update({inscricao,expira_em:validadeDispositivo()}).match(escopo).eq('id',existente.data.id).select('id').single()
   : await dispositivo().insert({...escopo,inscricao,expira_em:validadeDispositivo()}).select('id').single();
  if(registro.error||!registro.data)return falha('Falha ao registrar este dispositivo.',503);
  const resposta=NextResponse.json({ok:true});
  // Vincula a inscrição à guia atual. O cookie que mantém o login continua opcional.
  definirCookieFuncionario(req,resposta,emitirSessaoFuncionario(req,f.empresaId,f.funcionarioId,c.user.id,registro.data.id));
  return resposta;
 }
 const {data,error}=await dispositivo().update({inscricao}).eq('id',id).eq('usuario_auth_id',c.user.id).eq('funcionario_id',f.funcionarioId).eq('empresa_id',f.empresaId).gt('expira_em',agora).select('id').maybeSingle();
 if(error||!data)return falha('Falha ao salvar a inscrição',503);
 return NextResponse.json({ok:true});
}
