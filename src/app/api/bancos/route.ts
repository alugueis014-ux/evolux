import {NextRequest,NextResponse,connection} from 'next/server';
import {company} from '@/lib/funcionarios-server';
import {validarSessaoFuncionario} from '@/lib/sessao-funcionario';
export async function GET(req:NextRequest){return run(req,false)}
export async function POST(req:NextRequest){return run(req,true)}
async function run(req:NextRequest,write:boolean){await connection();const reply=(x:unknown,status=200)=>NextResponse.json(x,{status,headers:{'Cache-Control':'no-store'}});try{const c=await company(req);if(!c)return reply({error:'Sessão inválida'},401);const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);if(!f||f.papel!=='administrador')return reply({error:'Acesso restrito'},403);if(write){const b=await req.json();if(!b||!['novo','entrada','saida','transferencia','editar','destino_pdv','confirmar_repasse_pdv','conciliar','desconciliar'].includes(b.acao))return reply({error:'Operação inválida'},400);if(b.acao==='destino_pdv'&&typeof b.cartoes_automaticos==='boolean'){
 const r=await c.admin.rpc('evolux_configurar_destino_pdv',{p_empresa:f.empresaId,p_operador:f.funcionarioId,p_dados:b});
 if(r.error)return reply({error:r.error.code==='PGRST202'?'Aplique a migração Financeiro - Saldos automáticos no fechamento.':r.error.message},400);
 return reply({ok:true});
 }const conciliacao=['conciliar','desconciliar'].includes(b.acao);const oficial=conciliacao?'evolux_conciliar_movimento':['editar','destino_pdv','confirmar_repasse_pdv'].includes(b.acao)?'evolux_banco_pdv_operacao':'evolux_banco_operacao';const r=await c.admin.rpc(oficial,{p_empresa:f.empresaId,p_operador:f.funcionarioId,...(!conciliacao?{p_acao:b.acao}:{}),p_dados:b});if(r.error)return reply({error:r.error.code==='PGRST202'?(conciliacao?'Aplique a migração Financeiro - Conciliação bancária e correção de baixa.':'Aplique a migração Contas bancárias e recebimentos do PDV no Supabase.'):r.error.message},400);return reply({ok:true});}const a=await c.admin.from('evolux_bancos').select('*').eq('empresa_id',f.empresaId).order('nome');if(a.error)throw a.error;const movimentos=[];let semVinculo:{id:string;descricao:string;pago_em:string;valor_pago:number|null}[]=[];if(req.nextUrl.searchParams.get('extrato')==='1'){const data=req.nextUrl.searchParams.get('data');if(data&&!/^\d{4}-\d{2}-\d{2}$/.test(data))return reply({error:'Data inválida.'},400);for(let i=0;;i+=500){const q=c.admin.from('evolux_banco_movimentos').select('id,banco_id,data,descricao,valor,boleto_id,criado_em').eq('empresa_id',f.empresaId);if(data)q.lte('data',data);const r=await q.order('data',{ascending:false}).order('criado_em',{ascending:false}).order('id',{ascending:false}).range(i,i+499);if(r.error)throw r.error;movimentos.push(...r.data);if(r.data.length<500)break;}if(req.nextUrl.searchParams.get('resumo')==='1')return reply({contas:a.data,movimentos});
 if(data){for(let i=0;;i+=500){const r=await c.admin.from('evolux_contas_pagar').select('id,descricao,pago_em,valor_pago').eq('empresa_id',f.empresaId).eq('situacao','pago').eq('pago_em',data).is('banco_id',null).order('id').range(i,i+499);if(r.error)throw r.error;semVinculo.push(...r.data);if(r.data.length<500)break;}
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
 const conciliacoes:unknown[]=[];
 let conciliacaoDisponivel=true;
 if(req.nextUrl.searchParams.get('extrato')==='1'){
  const dia=req.nextUrl.searchParams.get('data');
  const de=req.nextUrl.searchParams.get('de')||dia;
  if(de&&(!/^\d{4}-\d{2}-\d{2}$/.test(de)||(dia&&de>dia)))return reply({error:'Período inválido.'},400);
  const ids=movimentos.filter(m=>!de||m.data>=de).map(m=>m.id);
  for(let i=0;i<Math.max(ids.length,1);i+=100){
   const base=c.admin.from('evolux_conciliacoes_bancarias').select('movimento_id,data_extrato,referencia').eq('empresa_id',f.empresaId);
   const r=await (ids.length?base.in('movimento_id',ids.slice(i,i+100)):base.limit(0));
   if(r.error&&['PGRST205','42P01'].includes(r.error.code)){conciliacaoDisponivel=false;break;}
   if(r.error)throw r.error;
   conciliacoes.push(...r.data);
  }
 }
 let destinoPdv:string|null=null;
 let pdvDisponivel=false;
 let cartoesAutomaticos:boolean|null=null;
 let destinoCartoes:string|null=null;
 let destinosSeparados=false;
 let destinoDebito:string|null=null;
 let destinosPorModalidade=false;
 const recebiveis=[];
 if(req.nextUrl.searchParams.get('extrato')==='1'){
  const completo=await c.admin.from('evolux_banco_destino_pdv').select('banco_id,banco_cartao_id,banco_debito_id,cartoes_automaticos').eq('empresa_id',f.empresaId).maybeSingle();
  destinosPorModalidade=!completo.error;
  destinoDebito=completo.data?.banco_debito_id??null;
  const atual=completo.error&&['42703','PGRST204'].includes(completo.error.code)
   ? await c.admin.from('evolux_banco_destino_pdv').select('banco_id,banco_cartao_id,cartoes_automaticos').eq('empresa_id',f.empresaId).maybeSingle()
   : completo;
  destinosSeparados=!atual.error;
  destinoCartoes=atual.data?.banco_cartao_id??null;
  let cfg=atual.error&&['42703','PGRST204'].includes(atual.error.code)
   ? await c.admin.from('evolux_banco_destino_pdv').select('banco_id,cartoes_automaticos').eq('empresa_id',f.empresaId).maybeSingle()
   : atual;
  if(cfg.error&&['42703','PGRST204'].includes(cfg.error.code)){
   const legado=await c.admin.from('evolux_banco_destino_pdv').select('banco_id').eq('empresa_id',f.empresaId).maybeSingle();
   if(legado.error)cfg={...cfg,error:legado.error};
   else{pdvDisponivel=true;destinoPdv=legado.data?.banco_id??null;}
  }else if(!cfg.error)cartoesAutomaticos=cfg.data?.cartoes_automaticos===true;
  if(cfg.error&&!pdvDisponivel&&!['PGRST205','42P01'].includes(cfg.error.code))throw cfg.error;
  if(!cfg.error||pdvDisponivel){
   pdvDisponivel=true;
   if(!cfg.error)destinoPdv=cfg.data?.banco_id??null;
   const hoje=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
   const campos='pagamento_id,banco_id,venda_numero,forma,previsto_em,bruto,liquido_previsto,confirmado_em,cancelado_em';
   const consultar=(i:number,automatico:boolean)=>c.admin.from('evolux_banco_recebiveis_pdv')
    .select(automatico?campos+',automatico':campos).eq('empresa_id',f.empresaId)
    .or(automatico?`confirmado_em.is.null,cancelado_em.not.is.null,and(automatico.eq.true,previsto_em.gt.${hoje})`:'confirmado_em.is.null,cancelado_em.not.is.null')
    .order('previsto_em').order('pagamento_id').range(i,i+499);
   let automatico=true;
   for(let i=0;;i+=500){
    let r=await consultar(i,automatico);
    if(i===0&&r.error&&['42703','PGRST204'].includes(r.error.code)){automatico=false;r=await consultar(i,false);}
    if(r.error)throw r.error;
    recebiveis.push(...r.data);
    if(r.data.length<500)break;
   }
  }
 }
 return reply({contas:a.data,movimentos,conciliacoes,conciliacaoDisponivel,semVinculo,recebiveis,destinoPdv,destinoCartoes,destinosSeparados,destinoDebito,destinosPorModalidade,pdvDisponivel,cartoesAutomaticos});}catch(e){console.error(e);return reply({error:'Falha na gestão de bancos'},500);}}
