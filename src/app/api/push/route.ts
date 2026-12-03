import {NextRequest,NextResponse} from 'next/server';
import {company} from '@/lib/funcionarios-server';
import {lerSessaoFuncionario,validarSessaoFuncionario} from '@/lib/sessao-funcionario';
export async function POST(req:NextRequest){
 const c=await company(req);if(!c)return NextResponse.json({error:'Sessão inválida'},{status:401});
 const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links),id=lerSessaoFuncionario(req)?.dispositivo;
 if(!f||f.papel!=='administrador'||!id)return NextResponse.json({error:'Entre novamente marcando Manter conectado.'},{status:403});
 const b=await req.json();if(b.acao==='chave')return NextResponse.json({chave:process.env.VAPID_PUBLIC_KEY||null});
 let inscricao=null;
 if(b.acao==='ativar'){
  const s=b.inscricao;let u:URL;try{u=new URL(s.endpoint);}catch{return NextResponse.json({error:'Inscrição inválida'},{status:400});}
  if(u.protocol!=='https:'||u.username||u.password||u.port||!['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].some(h=>u.hostname===h||u.hostname.endsWith('.'+h))||typeof s.keys?.p256dh!=='string'||typeof s.keys?.auth!=='string'||JSON.stringify(s).length>4096)return NextResponse.json({error:'Inscrição inválida'},{status:400});
  inscricao=s;
 }else if(b.acao!=='desativar')return NextResponse.json({error:'Ação inválida'},{status:400});
 const r=await c.admin.from('evolux_dispositivos').update({inscricao}).eq('id',id).eq('usuario_auth_id',c.user.id);return NextResponse.json(r.error?{error:'Falha ao salvar'}:{ok:true},{status:r.error?500:200});
}
