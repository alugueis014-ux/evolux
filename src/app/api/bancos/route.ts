import {NextRequest,NextResponse,connection} from 'next/server';
import {company} from '@/lib/funcionarios-server';
import {validarSessaoFuncionario} from '@/lib/sessao-funcionario';
export async function GET(req:NextRequest){return run(req,false)}
export async function POST(req:NextRequest){return run(req,true)}
async function run(req:NextRequest,write:boolean){await connection();const reply=(x:unknown,status=200)=>NextResponse.json(x,{status,headers:{'Cache-Control':'no-store'}});try{const c=await company(req);if(!c)return reply({error:'Sessão inválida'},401);const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);if(!f||f.papel!=='administrador')return reply({error:'Acesso restrito'},403);if(write){const b=await req.json();if(!b||!['novo','entrada','saida','transferencia','editar','destino_pdv','confirmar_repasse_pdv'].includes(b.acao))return reply({error:'Operação inválida'},400);const oficial=['editar','destino_pdv','confirmar_repasse_pdv'].includes(b.acao)?'evolux_banco_pdv_operacao':'evolux_banco_operacao';const r=await c.admin.rpc(oficial,{p_empresa:f.empresaId,p_operador:f.funcionarioId,p_acao:b.acao,p_dados:b});if(r.error)return reply({error:r.error.code==='PGRST202'?'Aplique a migração Contas bancárias e recebimentos do PDV no Supabase.':r.error.message},400);return reply({ok:true});}const a=await c.admin.from('evolux_bancos').select('*').eq('empresa_id',f.empresaId).order('nome');if(a.error)throw a.error;const movimentos=[];let semVinculo:{id:string;descricao:string;pago_em:string;valor_pago:number|null}[]=[];if(req.nextUrl.searchParams.get('extrato')==='1'){const data=req.nextUrl.searchParams.get('data');if(data&&!/^\d{4}-\d{2}-\d{2}$/.test(data))return reply({error:'Data inválida.'},400);for(let i=0;;i+=500){const q=c.admin.from('evolux_banco_movimentos').select('id,banco_id,data,descricao,valor,boleto_id').eq('empresa_id',f.empresaId);if(data)q.lte('data',data);const r=await q.order('data',{ascending:false}).order('id').range(i,i+499);if(r.error)throw r.error;movimentos.push(...r.data);if(r.data.length<500)break;}if(data){for(let i=0;;i+=500){const r=await c.admin.from('evolux_contas_pagar').select('id,descricao,pago_em,valor_pago').eq('empresa_id',f.empresaId).eq('situacao','pago').eq('pago_em',data).is('banco_id',null).order('id').range(i,i+499);if(r.error)throw r.error;semVinculo.push(...r.data);if(r.data.length<500)break;}
 const identificadas=new Set<string>();
 for(let i=0;i<semVinculo.length;i+=100){
  const baixas=await c.admin.from('evolux_baixas_origens').select('boleto_id').eq('empresa_id',f.empresaId).is('estornado_em',null).in('boleto_id',semVinculo.slice(i,i+100).map(b=>b.id));
  if(baixas.error){
   if(['PGRST205','42P01'].includes(baixas.error.code))break;
   throw baixas.error;
  }
  for(const b of baixas.data)identificadas.add(b.boleto_id);
 }
 semVinculo=semVinculo.filter(b=>!identificadas.has(b.id));
 } }
 let destinoPdv:string|null=null;
 let pdvDisponivel=false;
 const recebiveis=[];
 if(req.nextUrl.searchParams.get('extrato')==='1'){
  const cfg=await c.admin.from('evolux_banco_destino_pdv').select('banco_id').eq('empresa_id',f.empresaId).maybeSingle();
  if(cfg.error&&!['PGRST205','42P01'].includes(cfg.error.code))throw cfg.error;
  if(!cfg.error){
   pdvDisponivel=true;
   destinoPdv=cfg.data?.banco_id??null;
   for(let i=0;;i+=500){
    const r=await c.admin.from('evolux_banco_recebiveis_pdv').select('pagamento_id,banco_id,venda_numero,forma,previsto_em,bruto,liquido_previsto,confirmado_em,cancelado_em')
     .eq('empresa_id',f.empresaId).or('confirmado_em.is.null,cancelado_em.not.is.null')
     .order('previsto_em').order('pagamento_id').range(i,i+499);
    if(r.error)throw r.error;
    recebiveis.push(...r.data);
    if(r.data.length<500)break;
   }
  }
 }
 return reply({contas:a.data,movimentos,semVinculo,recebiveis,destinoPdv,pdvDisponivel});}catch(e){console.error(e);return reply({error:'Falha na gestão de bancos'},500);}}
