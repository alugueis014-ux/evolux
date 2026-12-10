import { NextRequest, NextResponse, connection } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { clients, company } from '@/lib/funcionarios-server';
import { validarSessaoFuncionario } from '@/lib/sessao-funcionario';
import { pagamentosLiquidos } from '@/lib/pagamentos-liquidos';
const headers={'Cache-Control':'no-store'};
function cent(v:unknown, campo='valor'){
 if(v==null||v===''||!Number.isFinite(Number(v)))throw Error('Valor financeiro indisponível: '+campo);
 return Math.round(Number(v)*100);
}
const tabelaAusente = (code: string) => code === 'PGRST205' || code === '42P01';

async function somasTurno(admin:ReturnType<typeof clients>['admin'], empresa:string, turno:string, origem:'crediario'|'trocas'|'reembolsos'){
 const totais={dinheiro:0,pix:0,cartao:0};
 for(let o=0;;o+=300){
  const consulta=origem==='crediario'
   ? admin.from('evolux_crediario_recebimentos').select('id,forma,valor,evolux_crediario!inner(empresa_id)').eq('evolux_crediario.empresa_id',empresa)
   : origem==='trocas'
    ? admin.from('troca_pagamentos_diferenca').select('id,forma,valor').eq('empresa_id',empresa)
    : admin.from('troca_reembolsos').select('id,forma,valor').eq('empresa_id',empresa).eq('situacao','confirmado');
  const r=await consulta.eq('caixa_turno_id',turno).order('id').range(o,o+299);
  if(r.error)throw Error('Não foi possível consultar '+origem+' do turno.');
  for(const p of r.data){
   const forma:unknown=p.forma;
   if(forma==='dinheiro'||forma==='pix'||forma==='cartao')totais[forma]+=cent(p.valor,origem);
   else throw Error('Forma de pagamento não reconhecida em '+origem+'.');
  }
  if(r.data.length<300)return totais;
 }
}
export async function POST(req:NextRequest){
 const resposta=(error:string,status:number)=>NextResponse.json({error},{status,headers});
 try{
  const c=await company(req);
  if(!c)return resposta('Sessão inválida.',401);
  const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);
  if(f?.papel!=='administrador')return resposta('Acesso restrito.',403);
  const body=await req.json().catch(()=>null);
  const {acao,id,motivo,liquido}=body??{};
  const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  if((acao!=='retirar'&&acao!=='cartao')||typeof id!=='string'||!(uuid.test(id)||(acao==='cartao'&&/^\d{1,20}$/.test(id)))||
     typeof motivo!=='string'||motivo.trim().length<5||motivo.trim().length>500)
   return resposta('Confira a referência ou o motivo informado.',400);
  if(acao==='cartao'&&(typeof liquido!=='string'||!/^\d{1,12}(?:[.,]\d{1,2})?$/.test(liquido.trim())))
   return resposta('Informe o valor líquido confirmado, com até duas casas decimais.',400);
  const {error}=await c.admin.rpc('evolux_livro_regularizar',{
   p_empresa:f.empresaId,p_funcionario:f.funcionarioId,p_usuario:c.user.id,p_acao:acao,p_id:id,p_motivo:motivo.trim(),
   p_liquido:acao==='cartao'?Number(liquido.trim().replace(',','.')):null
  });
  if(error){
   if(error.code==='P0001')return resposta(error.message,409);
   console.error('Regularização do Livro de Caixa',error);
   return resposta('Não foi possível registrar a regularização.',500);
  }
  return NextResponse.json({ok:true},{headers});
 }catch(e){
  console.error('Regularização do Livro de Caixa',e);
  return resposta('Falha ao regularizar o Livro de Caixa.',500);
 }
}

async function consultarDespesasMensais(admin:ReturnType<typeof clients>['admin'],empresaId:string,mes:string,inicio:Date,fim:Date,pendencias:string[],detalhar=false){
 let despesas=[];for(let o=0;;o+=500){const r=await admin.from('evolux_contas_pagar').select('id,descricao,fornecedor,pago_em,valor_pago,banco_id,forma_pagamento,categoria_id').eq('empresa_id',empresaId).eq('situacao','pago').gte('pago_em',mes+'-01').lt('pago_em',fim.toISOString().slice(0,10)).order('id').range(o,o+499);if(r.error)throw r.error;despesas.push(...r.data);if(r.data.length<500)break;}
 const origens=new Map<string,{origem:string;banco_id?:string|null}>();
 let adiantamentosDisponiveis=true;
 for(let i=0;i<despesas.length;i+=100){
  const ids=despesas.slice(i,i+100).map(d=>d.id);
  const consulta=(campos:string)=>admin.from('evolux_baixas_origens').select(campos).eq('empresa_id',empresaId)
   .is('estornado_em',null).in('boleto_id',ids);
  const campos='boleto_id,origem';
  const completa=await consulta(detalhar?campos+',banco_id':campos);
  const r=completa.error&&['42703','PGRST204'].includes(completa.error.code)?await consulta(campos):completa;
  if(r.error){
   if(tabelaAusente(r.error.code)){adiantamentosDisponiveis=false;break;}
   throw r.error;
  }
  for(const b of r.data as unknown as {boleto_id:string;origem:string;banco_id?:string|null}[])origens.set(b.boleto_id,b);
 }
 despesas=despesas.filter(d=>origens.get(d.id)?.origem!=='correspondente');
 const idsRepasses=new Set<string>();
 const repasses: {id:string;baixa_id:string;data:string;valor:number;estornado_em:string|null;banco_id:string|null;caixa_turno_id:string|null}[]=[];
 if(adiantamentosDisponiveis){
  for(const dataEstorno of [false,true]){
   for(let o=0;;o+=500){
    const consulta=admin.from('evolux_correspondente_repasses').select('id,baixa_id,data,valor,estornado_em,banco_id,caixa_turno_id').eq('empresa_id',empresaId);
    const r=await (dataEstorno
     ? consulta.gte('estornado_em',inicio.toISOString()).lt('estornado_em',fim.toISOString())
     : consulta.gte('data',mes+'-01').lt('data',fim.toISOString().slice(0,10)))
     .order('id').range(o,o+499);
    if(r.error){if(tabelaAusente(r.error.code))break;throw r.error;}
    for(const linha of r.data)if(!idsRepasses.has(linha.id)){repasses.push(linha);idsRepasses.add(linha.id);}
    if(r.data.length<500)break;
   }
  }
 }
 const baixasRepasse=new Map<string,{nome:string;boletoId:string}>();
 const idsBaixas=[...new Set(repasses.map(r=>r.baixa_id))];
 for(let i=0;i<idsBaixas.length;i+=100){
  const r=await admin.from('evolux_baixas_origens').select('id,correspondente,boleto_id').eq('empresa_id',empresaId).in('id',idsBaixas.slice(i,i+100));
  if(r.error)throw r.error;
  for(const b of r.data)baixasRepasse.set(b.id,{nome:b.correspondente||'Correspondente',boletoId:b.boleto_id});
 }
 const categoriaRepasse=new Map<string,string|null>();
 if(detalhar){
  const boletos=[...new Set([...baixasRepasse.values()].map(b=>b.boletoId))];
  for(let i=0;i<boletos.length;i+=100){
   const resultado=await admin.from('evolux_contas_pagar').select('id,categoria_id').eq('empresa_id',empresaId).in('id',boletos.slice(i,i+100));
   if(resultado.error)throw resultado.error;
   for(const boleto of resultado.data)categoriaRepasse.set(boleto.id,boleto.categoria_id);
  }
 }
 const contas = new Map<string,{nome:string;tipo:string;conta:string}>();
 if(detalhar){
  for(let offset=0;;offset+=500){
   const bancos=await admin.from('evolux_bancos').select('id,nome,tipo,conta').eq('empresa_id',empresaId).order('id').range(offset,offset+499);
   if(bancos.error){if(tabelaAusente(bancos.error.code))break;throw bancos.error;}
   for(const banco of bancos.data)contas.set(banco.id,banco);
   if(bancos.data.length<500)break;
  }
 }
 const rotuloBanco=(id:string)=>{
  const banco=contas.get(id);
  if(!banco)return 'Conta bancária';
  if(banco.tipo==='caixa físico')return 'Dinheiro da loja';
  return banco.conta ? banco.nome+' · '+banco.conta : banco.nome;
 };
 const dataLocal=(data:string)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date(data));
 const repassesMes=repasses.flatMap(r=>{
  const baixa=baixasRepasse.get(r.baixa_id);
  const nome=baixa?.nome||'Correspondente';
  const categoria_id=baixa?categoriaRepasse.get(baixa.boletoId)??null:null;
  const origem=r.caixa_turno_id?'Dinheiro do turno':r.banco_id?rotuloBanco(r.banco_id):'Origem não registrada';
  const saida=r.data.startsWith(mes+'-')?[{id:'repasse-'+r.id,descricao:'Repasse · '+nome,pago_em:r.data,valor_pago:r.valor,origem,categoria_id}]:[];
  const estorno=r.estornado_em?dataLocal(r.estornado_em):null;
  if(estorno?.startsWith(mes+'-'))saida.push({id:'estorno-repasse-'+r.id,descricao:'Estorno de repasse · '+nome,pago_em:estorno,valor_pago:-r.valor,origem,categoria_id});
  return saida;
 });
 for(const despesa of despesas.filter(d=>d.valor_pago==null)){
  const baixa=await admin.from('evolux_banco_movimentos').select('valor').eq('empresa_id',empresaId)
   .eq('boleto_id',despesa.id).eq('data',String(despesa.pago_em).slice(0,10)).lt('valor',0).limit(2);
  if(!baixa.error&&baixa.data.length===1)despesa.valor_pago=-cent(baixa.data[0].valor,'baixa bancária')/100;
  else pendencias.push('Conta paga em '+despesa.pago_em+' — '+despesa.descricao+': valor pago sem baixa comprovada.');
 }
 const contasPagas=despesas.filter(d=>d.valor_pago!=null).map(d=>{
  const baixa=origens.get(d.id);
  const banco=baixa?.banco_id||d.banco_id;
  const origem=baixa?.origem==='caixa'?'Dinheiro do turno'
   :baixa?.origem==='pagamento_anterior'?(banco?rotuloBanco(banco):'Dinheiro da loja')+' · Pagamento anterior'
   :banco?rotuloBanco(banco):d.forma_pagamento||'Origem não registrada';
  return {id:d.id,descricao:d.descricao,fornecedor:d.fornecedor?.trim(),pago_em:d.pago_em,valor_pago:d.valor_pago,origem,categoria_id:d.categoria_id};
 });
 return [...contasPagas,...repassesMes].sort((a,b)=>String(a.pago_em).localeCompare(String(b.pago_em))||a.id.localeCompare(b.id));
}

export async function GET(req:NextRequest){
 await connection();
 try{
 const c=await company(req);if(!c)return NextResponse.json({error:'Sessão inválida.'},{status:401,headers});
 const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);if(!f||f.papel!=='administrador')return NextResponse.json({error:'Acesso restrito.'},{status:403,headers});
 const dinheiroAte=req.nextUrl.searchParams.get('dinheiroAte');
 const mes=req.nextUrl.searchParams.get('mes')||'';
 const ate=dinheiroAte?new Date(dinheiroAte+'T00:00:00-03:00'):null;
 if(dinheiroAte!==null&&(!ate||!/^\d{4}-\d{2}-\d{2}$/.test(dinheiroAte)||!Number.isFinite(+ate)||ate.toISOString().slice(0,10)!==dinheiroAte))
  return NextResponse.json({error:'Data inválida.'},{status:400,headers});
 if(!ate&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes))return NextResponse.json({error:'Mês inválido.'},{status:400,headers});
 const [ano,m]=mes.split('-').map(Number);
 const inicio=new Date(`${mes}-01T00:00:00-03:00`),fim=ate?new Date(+ate+86400000):new Date(Date.UTC(ano,m,1,3));
 if(!ate&&req.nextUrl.searchParams.get('despesas')==='1'){
  const pendencias:string[]=[];
  const [despesas,categorias]=await Promise.all([
   consultarDespesasMensais(c.admin,f.empresaId,mes,inicio,fim,pendencias,true),
   c.admin.from('despesa_categorias').select('id,nome').eq('empresa_id',f.empresaId).order('nome').order('id')
  ]);
  if(categorias.error)throw categorias.error;
  return NextResponse.json({despesas,pendencias,categorias:categorias.data},{headers});
 }
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;if(!url||!key)throw Error('Configuração ausente');
 const db=createClient(url,key,{global:{headers:{Authorization:req.headers.get('authorization')!}},auth:{persistSession:false,autoRefreshToken:false}});
 const turnos=[];
 for(let o=0;;o+=200){const q=c.admin.from('caixa_turnos').select('id,numero,funcionario_id,aberto_em,fechado_em').eq('empresa_id',f.empresaId).eq('situacao','fechado');const r=await (ate?q.lt('fechado_em',fim.toISOString()):q.gte('aberto_em',inicio.toISOString()).lt('aberto_em',fim.toISOString())).order('aberto_em').order('id').range(o,o+199);if(r.error)throw r.error;turnos.push(...r.data);if(r.data.length<200)break;}
 const fechamentos=[], pendencias:string[]=[];
 const pendenciasCartao: {id:string; aviso:string; bruto:number}[]=[];
 for(let inicioLote=0;inicioLote<turnos.length;inicioLote+=4){
 const loteFechamentos=await Promise.all(turnos.slice(inicioLote,inicioLote+4).map(async t=>{try{
 const [rev,fechamento,nome]=await Promise.all([
 c.admin.from('evolux_caixa_revisoes').select('id').eq('empresa_id',f.empresaId).eq('caixa_turno_id',t.id).eq('status','aprovado').limit(1).maybeSingle(),
 c.admin.from('caixa_fechamentos').select('id,diferenca').eq('empresa_id',f.empresaId).eq('caixa_turno_id',t.id).is('reaberto_em',null).single(),
 ate?null:c.admin.from('evolux_funcionarios').select('nome').eq('empresa_id',f.empresaId).eq('id',t.funcionario_id).maybeSingle()
 ]);if(rev.error)throw rev.error;if(!rev.data)return null;if(fechamento.error)throw fechamento.error;if(nome?.error)throw nome.error;
 const retirada=await c.admin.from('evolux_livro_turnos_retirados').select('fechamento_id').eq('empresa_id',f.empresaId).eq('fechamento_id',fechamento.data.id).maybeSingle();
 if(retirada.error&&!tabelaAusente(retirada.error.code))throw retirada.error;
 if(retirada.data)return null;
 const valores={dinheiro:0,pix:0,debito:0,credito:0,cartao_crediario:0,taxas:0};
 const vendas=[];for(let o=0;;o+=200){const r=await c.admin.from('vendas').select('id,numero,total,troco').eq('empresa_id',f.empresaId).eq('caixa_turno_id',t.id).eq('situacao','concluida').order('id').range(o,o+199);if(r.error)throw r.error;vendas.push(...r.data);if(r.data.length<200)break;}
 for(let i=0;i<vendas.length;i+=100){const lote=vendas.slice(i,i+100);const pagos:Record<string,unknown>[]=[];for(let o=0;;o+=500){const r=await c.admin.from('venda_pagamentos').select('id,venda_id,forma,valor,modalidade,taxa_valor,valor_liquido').in('venda_id',lote.map(v=>v.id)).order('id').range(o,o+499);if(r.error)throw r.error;pagos.push(...r.data);if(r.data.length<500)break;}
 const semDados=ate?[]:pagos.filter(p=>p.forma==='cartao'&&p.taxa_valor==null&&p.valor_liquido==null);
 if(semDados.length){
  for(let j=0;j<semDados.length;j+=100){
   const ajustes=await c.admin.from('evolux_livro_cartoes_regularizados').select('pagamento_id,valor_bruto,valor_liquido').eq('empresa_id',f.empresaId).in('pagamento_id',semDados.slice(j,j+100).map(p=>String(p.id)));
   if(ajustes.error&&!tabelaAusente(ajustes.error.code))throw ajustes.error;
   const porPagamento=new Map(ajustes.data?.map(a=>[a.pagamento_id,a]));
   for(const p of semDados.slice(j,j+100)){
    const ajuste=porPagamento.get(String(p.id));
    if(ajuste&&cent(ajuste.valor_bruto)===cent(p.valor))p.valor_liquido=ajuste.valor_liquido;
   }
  }
 }
 const porVenda=new Map<unknown,Record<string,unknown>[]>();for(const p of pagos){const lista=porVenda.get(p.venda_id);if(lista)lista.push(p);else porVenda.set(p.venda_id,[p]);}
 for(const v of lote){const ps=pagamentosLiquidos(porVenda.get(v.id)||[],v);if(ps.reduce((s,p)=>s+cent(p.valor),0)!==cent(v.total))throw Error('Pagamentos não conferem no turno '+t.numero);
 for(const p of ps){const bruto=cent(p.valor);if(p.forma==='crediario'||(ate&&p.forma!=='dinheiro'))continue;if(p.forma==='dinheiro'||p.forma==='pix')valores[p.forma]+=bruto;else if(p.forma==='cartao'&&(p.modalidade==='debito'||p.modalidade==='credito')){
  if(p.taxa_valor==null&&p.valor_liquido==null){
   const valorBruto=(bruto/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
   const dia=new Date(t.aberto_em).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'});
   const aviso=dia+' · Turno '+t.numero+' · Venda nº '+v.numero+': cartão ('+(p.modalidade==='debito'?'débito':'crédito')+') de '+valorBruto+' bruto, sem taxa ou valor líquido histórico.';
   pendencias.push(aviso);
   if(!retirada.error)pendenciasCartao.push({id:String(p.id),aviso,bruto:bruto/100});
   continue;
  }
  const taxa=p.taxa_valor==null ? bruto-cent(p.valor_liquido,'líquido do cartão') : cent(p.taxa_valor,'taxa histórica do cartão'),liq=p.valor_liquido==null ? bruto-taxa : cent(p.valor_liquido,'líquido do cartão');if(taxa<0||liq<0||bruto-taxa!==liq)throw Error('Taxa histórica inconsistente no turno '+t.numero);valores[p.modalidade]+=liq;valores.taxas+=taxa;}else throw Error('Forma de pagamento sem classificação no turno '+t.numero);}}}
 const resumo=await db.rpc('evolux_resumo_caixa',{p_caixa_turno_id:t.id});
 const r=resumo.data as Record<string,unknown>|null;
 const origens=['crediario','trocas','reembolsos'] as const;
 const [crediario,trocas,reembolsos]=await Promise.all(origens.map(origem=>{
  const [dinheiro,pix,cartao]=['dinheiro','pix','cartao'].map(forma=>r?.[origem+'_'+forma]);
  return dinheiro==null||pix==null||cartao==null
   ? somasTurno(c.admin,f.empresaId,t.id,origem)
   : {dinheiro:cent(dinheiro,origem),pix:cent(pix,origem),cartao:cent(cartao,origem)};
 }));
 valores.dinheiro+=crediario.dinheiro+trocas.dinheiro-reembolsos.dinheiro;
 if(ate)return {dinheiro:valores.dinheiro/100};
 valores.pix+=crediario.pix+trocas.pix-reembolsos.pix;
 valores.cartao_crediario+=crediario.cartao;
 if(trocas.cartao!==0||reembolsos.cartao!==0)throw Error('Troca ou reembolso em cartão sem modalidade e taxa histórica.');
 const elegibilidade=!retirada.error&&vendas.length===0&&Number(fechamento.data.diferenca)===0
  ? await c.admin.rpc('evolux_livro_pode_retirar',{p_empresa:f.empresaId,p_fechamento:fechamento.data.id}) : null;
 return {pode_retirar:elegibilidade?.data===true,id:fechamento.data.id,caixa_turno_id:t.id,turno_numero:t.numero,aberto_em:t.aberto_em,fechado_em:t.fechado_em,operador:nome?.data?.nome||'Não identificado',diferenca:fechamento.data.diferenca,...Object.fromEntries(Object.entries(valores).map(([k,v])=>[k,v/100]))};
 }catch(e){pendencias.push('Turno '+t.numero+': '+(e instanceof Error?e.message:'Não foi possível conferir os dados.'));return null;}
 }));for(const registro of loteFechamentos)if(registro)fechamentos.push(registro);
 }
 if(ate){
  const totalCentavos=fechamentos.reduce((s,f)=>s+cent(f.dinheiro),0);
  return NextResponse.json({totalCentavos,fechamentos:fechamentos.length,pendencias},{headers});
 }
 const empresa=await db.from('empresas').select('razao_social,nome_fantasia,documento').eq('id',f.empresaId).single();if(empresa.error)throw empresa.error;
 const despesas=await consultarDespesasMensais(c.admin,f.empresaId,mes,inicio,fim,pendencias);
 const receitas=[];for(let o=0;;o+=500){const r=await c.admin.from('evolux_receitas').select('id,descricao,data,valor').eq('empresa_id',f.empresaId).eq('natureza','receita').is('cancelado_em',null).gte('data',mes+'-01').lt('data',fim.toISOString().slice(0,10)).order('id').range(o,o+499);if(r.error)throw r.error;receitas.push(...r.data);if(r.data.length<500)break;}
 return NextResponse.json({fechamentos,despesas,receitas,pendencias,pendenciasCartao,empresa:empresa.data},{headers});
 }catch(e){console.error('Livro de Caixa',e);return NextResponse.json({error:e instanceof Error?e.message:'Falha na consulta do Livro de Caixa. Confira as permissões.'},{status:500,headers});}
}
