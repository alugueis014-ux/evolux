import 'server-only';
import * as webpush from 'web-push';
import { setTimeout as esperar } from 'node:timers/promises';
import { clients } from '@/lib/funcionarios-server';

export async function enviarPush(inscricao: webpush.PushSubscription, tag: string) {
 const publicKey=process.env.VAPID_PUBLIC_KEY,privateKey=process.env.VAPID_PRIVATE_KEY,subject=process.env.VAPID_SUBJECT;
 if(!publicKey||!privateKey||!subject) return 'indisponivel' as const;
 const teste=tag.startsWith('teste-'), urgente=tag.startsWith('autorizacao-')||teste;
 const corpo=teste?'Notificação de teste.':urgente?'Uma autorização precisa da sua atenção.':'Há uma pendência para conferir no sistema.';
 const opcoes={TTL:teste?60:urgente?300:86400,urgency:urgente?'high' as const:'normal' as const,timeout:5000,vapidDetails:{subject,publicKey,privateKey}};
 for(let tentativa=0;tentativa<2;tentativa++){
  try{
   await webpush.sendNotification(inscricao,JSON.stringify({title:'EVOLUX',body:corpo,tag}),opcoes);
   return 'enviado' as const;
  }catch(erro){
   const {statusCode,headers}=erro as {statusCode?:number;headers?:Record<string,string|undefined>};
   if(statusCode===404||statusCode===410)return 'expirado' as const;
   const retryAfter=headers?.['retry-after'];
   const espera=retryAfter ? (/^\d+$/.test(retryAfter) ? Number(retryAfter)*1000 : Math.max(0,Date.parse(retryAfter)-Date.now())) : 350;
   if(tentativa===0&&(!statusCode||statusCode===429||statusCode>=500)&&Number.isFinite(espera)&&espera<=2000){await esperar(Math.max(350,espera));continue;}
   console.error('Falha Web Push',statusCode||'conexão');
   return 'falhou' as const;
  }
 }
 return 'falhou' as const;
}

export async function avisar(empresa:string, tag:string, administrador?:string) {
 const {admin}=clients();
 const agora=new Date().toISOString();
 const expirados: {id:string;endpoint:string}[]=[];
 for(let inicio=0;;inicio+=50){
  let consulta=admin.from('evolux_dispositivos').select('id,empresa_id,funcionario_id,usuario_auth_id,inscricao')
   .eq('empresa_id',empresa).gt('expira_em',agora).not('inscricao','is',null).order('id');
  if(administrador)consulta=consulta.eq('funcionario_id',administrador);
  const {data,error}=await consulta.range(inicio,inicio+49);
  if(error){console.error('Falha ao consultar dispositivos',error.code);return;}
  // Limita a concorrência sem interromper a entrega aos demais dispositivos.
  for(let pos=0;pos<data.length;pos+=10){
   await Promise.all(data.slice(pos,pos+10).map(async d=>{
    const [f,v]=await Promise.all([
     admin.from('evolux_funcionarios').select('id').eq('id',d.funcionario_id).eq('empresa_id',empresa).eq('ativo',true).eq('papel','administrador').maybeSingle(),
     admin.from('empresa_usuarios').select('empresa_id').eq('empresa_id',empresa).eq('usuario_id',d.usuario_auth_id).maybeSingle(),
    ]);
    if(!f.data||!v.data)return;
    const status=await enviarPush(d.inscricao,tag);
    if(status==='expirado'){
     // Mantém a linha no conjunto paginado até concluir a leitura dos destinatários.
     expirados.push({id:d.id,endpoint:d.inscricao.endpoint});
    }
   }));
  }
  if(data.length<50)break;
 }
 await Promise.all(expirados.map(d=>admin.from('evolux_dispositivos').update({inscricao:null}).eq('id',d.id).eq('inscricao->>endpoint',d.endpoint)));
}
