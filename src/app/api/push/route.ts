import * as webpush from 'web-push';
import {NextRequest,NextResponse} from 'next/server';
import {company} from '@/lib/funcionarios-server';
import {lerSessaoFuncionario,validarSessaoFuncionario} from '@/lib/sessao-funcionario';
export async function POST(req:NextRequest){
 const c=await company(req);if(!c)return NextResponse.json({error:'Sessão inválida'},{status:401});
 const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links),id=lerSessaoFuncionario(req)?.dispositivo;
 if(!f||f.papel!=='administrador'||!id)return NextResponse.json({error:'Entre novamente marcando Manter conectado.'},{status:403});
 const b=await req.json();if(b.acao==='chave')return NextResponse.json({chave:process.env.VAPID_PUBLIC_KEY||null});
 if(b.acao==='teste'){
  const {data:d,error}=await c.admin.from('evolux_dispositivos').select('inscricao').eq('id',id).eq('usuario_auth_id',c.user.id).eq('funcionario_id',f.funcionarioId).eq('empresa_id',f.empresaId).gt('expira_em',new Date().toISOString()).maybeSingle();
  if(error||!d?.inscricao)return NextResponse.json({error:'Ative as notificações neste dispositivo primeiro.'},{status:409});
  const pub=process.env.VAPID_PUBLIC_KEY,priv=process.env.VAPID_PRIVATE_KEY,subject=process.env.VAPID_SUBJECT;
  if(!pub||!priv||!subject)return NextResponse.json({error:'Web Push não configurado.'},{status:503});
  try{webpush.setVapidDetails(subject,pub,priv);await webpush.sendNotification(d.inscricao,JSON.stringify({tag:'teste-'+crypto.randomUUID()}),{TTL:60,urgency:'high',timeout:5000});return NextResponse.json({ok:true});}
  catch(e){const status=(e as {statusCode?:number}).statusCode;return NextResponse.json({error:status===404||status===410?'Inscrição expirada. Desative e ative novamente.':'Falha no envio Web Push.'},{status:502});}
 }
 let inscricao=null;
 if(b.acao==='ativar'){
  const s=b.inscricao;let u:URL;try{u=new URL(s.endpoint);}catch{return NextResponse.json({error:'Inscrição inválida'},{status:400});}
  if(u.protocol!=='https:'||u.username||u.password||u.port||!['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].some(h=>u.hostname===h||u.hostname.endsWith('.'+h))||typeof s.keys?.p256dh!=='string'||typeof s.keys?.auth!=='string'||JSON.stringify(s).length>4096)return NextResponse.json({error:'Inscrição inválida'},{status:400});
  inscricao=s;
 }else if(b.acao!=='desativar')return NextResponse.json({error:'Ação inválida'},{status:400});
 const r=await c.admin.from('evolux_dispositivos').update({inscricao}).eq('id',id).eq('usuario_auth_id',c.user.id);return NextResponse.json(r.error?{error:'Falha ao salvar'}:{ok:true},{status:r.error?500:200});
}
