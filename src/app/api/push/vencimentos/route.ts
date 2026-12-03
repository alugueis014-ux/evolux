import {NextRequest,NextResponse} from 'next/server';
import {clients} from '@/lib/funcionarios-server';
import {avisar} from '@/lib/push-server';
export async function GET(req:NextRequest){
 const secret=process.env.CRON_SECRET;if(!secret||req.headers.get('authorization')!==`Bearer ${secret}`)return NextResponse.json({error:'Não autorizado'},{status:401});
 const {admin}=clients();const hoje=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date());
 const r=await admin.from('evolux_dispositivos').select('empresa_id').gt('expira_em',new Date().toISOString()).not('inscricao','is',null).limit(1000);if(r.error)return NextResponse.json({error:'Falha na consulta'},{status:500});
 for(const empresa of new Set((r.data||[]).map(d=>String(d.empresa_id)))){
  const p=await admin.from('evolux_contas_pagar').select('id').eq('empresa_id',empresa).eq('situacao','pendente').lte('vencimento',hoje).limit(1);if(p.error)return NextResponse.json({error:'Falha na consulta de contas'},{status:500});if(p.data?.length)await avisar(empresa,'vencimentos-'+hoje);
 }
 return NextResponse.json({ok:true});
}
