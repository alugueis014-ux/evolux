import 'server-only';
import * as webpush from 'web-push';
import {clients} from '@/lib/funcionarios-server';
export async function avisar(empresa:string,tag:string,administrador?:string){
 try{
  const pub=process.env.VAPID_PUBLIC_KEY,priv=process.env.VAPID_PRIVATE_KEY,subject=process.env.VAPID_SUBJECT;if(!pub||!priv||!subject)return;
  const push=webpush;push.setVapidDetails(subject,pub,priv);
  const {admin}=clients();let q=admin.from('evolux_dispositivos').select('*').eq('empresa_id',empresa).gt('expira_em',new Date().toISOString()).not('inscricao','is',null);if(administrador)q=q.eq('funcionario_id',administrador);
  const r=await q.limit(100);if(r.error)throw r.error;
  await Promise.all((r.data||[]).map(async d=>{try{
   const [f,v]=await Promise.all([admin.from('evolux_funcionarios').select('id').eq('id',d.funcionario_id).eq('empresa_id',empresa).eq('ativo',true).eq('papel','administrador').maybeSingle(),admin.from('empresa_usuarios').select('empresa_id').eq('empresa_id',empresa).eq('usuario_id',d.usuario_auth_id).maybeSingle()]);if(!f.data||!v.data)return;
   await push.sendNotification(d.inscricao,JSON.stringify({title:'EVOLUX',body:'Há uma pendÃªncia para conferir no sistema.',tag}),{TTL:300,timeout:5000,urgency:tag.startsWith("autorizacao-")?"high":"normal"});
  }catch(e){const status=(e as {statusCode?:number}).statusCode;if(status===404||status===410)await admin.from('evolux_dispositivos').update({inscricao:null}).eq('id',d.id);else console.error('Falha Web Push',status||'envio');}}));
 }catch{console.error('Web Push indisponível');}
}

