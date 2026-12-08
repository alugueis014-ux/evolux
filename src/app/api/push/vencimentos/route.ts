import { NextRequest,NextResponse } from 'next/server';
import { clients } from '@/lib/funcionarios-server';
import { avisar } from '@/lib/push-server';

export async function GET(req:NextRequest){
 const secret=process.env.CRON_SECRET;
 if(!secret||req.headers.get('authorization')!==`Bearer ${secret}`)return NextResponse.json({error:'Não autorizado'},{status:401});
 const {admin}=clients();
 const hoje=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date());
 const agora=new Date().toISOString(), empresas=new Set<string>();
 for(let inicio=0;;inicio+=500){
  const {data,error}=await admin.from('evolux_dispositivos').select('empresa_id').gt('expira_em',agora)
   .not('inscricao','is',null).order('id').range(inicio,inicio+499);
  if(error)return NextResponse.json({error:'Falha na consulta'},{status:500});
  data.forEach(d=>empresas.add(String(d.empresa_id)));
  if(data.length<500)break;
 }
 let falhas=0;
 for(const empresa of empresas){
  try{
   const p=await admin.from('evolux_contas_pagar').select('id').eq('empresa_id',empresa)
    .eq('situacao','pendente').lte('vencimento',hoje).limit(1);
   if(p.error)throw p.error;
   if(p.data.length)await avisar(empresa,'vencimentos-'+hoje);
  }catch{falhas++;}
 }
 return NextResponse.json({ok:falhas===0,falhas},{status:falhas?500:200});
}
