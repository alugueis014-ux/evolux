import {NextRequest,NextResponse,connection} from 'next/server';
import {createClient} from '@supabase/supabase-js';
import {company} from '@/lib/funcionarios-server';
import {validarSessaoFuncionario} from '@/lib/sessao-funcionario';
import {pagamentosLiquidos} from '@/lib/pagamentos-liquidos';

type Evento={id:string;tipo:string;titulo:string;descricao:string;data:string;valor?:number;funcionario?:string|null;turno?:string|null;conta?:string|null;somenteData?:boolean};

export async function GET(req:NextRequest){
 await connection();
 const reply=(dados:unknown,status=200)=>NextResponse.json(dados,{status,headers:{'Cache-Control':'no-store'}});
 try{
  const c=await company(req);if(!c)return reply({error:'Sessão expirada.'},401);
  const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);
  if(f?.papel!=='administrador')return reply({error:'Acesso restrito à administração.'},403);
  const {admin}=c, empresa=f.empresaId, params=req.nextUrl.searchParams;
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if(!url||!key)throw Error('Configuração ausente');
  const usuario=createClient(url,key,{global:{headers:{Authorization:req.headers.get('authorization')!}},auth:{persistSession:false,autoRefreshToken:false}});
  const hoje=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date());
  const de=params.get('de')||new Date(Date.parse(hoje)-30*86400000).toISOString().slice(0,10);
  const ate=params.get('ate')||hoje;
  const valido=(d:string)=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
  if(!valido(de)||!valido(ate)||de>ate)return reply({error:'Período inválido.'},400);
  const fimData=new Date(Date.parse(ate)+86400000).toISOString().slice(0,10);
  const inicio=new Date(de+'T00:00:00-03:00').toISOString(), fim=new Date(fimData+'T00:00:00-03:00').toISOString();
  const tamanho=Number(params.get('limite')||100);
  const limite=Number.isInteger(tamanho)?Math.min(1000,Math.max(100,tamanho)):100;
  const ateBancario=ate<hoje?ate:hoje;
  const [vendas,cancelamentos,aberturas,fechamentos,anulacoes,caixa,recebimentos,contas,estoque,ajustes,bancos,movimentosBanco,trocas,reembolsos,receitas,notas]=await Promise.all([
   admin.from('vendas').select('id,numero,total,troco,caixa_turno_id,criada_em').eq('empresa_id',empresa).in('situacao',['concluida','cancelada']).gte('criada_em',inicio).lt('criada_em',fim).order('criada_em',{ascending:false}).order('id').limit(limite),
   admin.from('venda_cancelamentos').select('id,venda_id,valor_original,motivo,criado_em').eq('empresa_id',empresa).gte('criado_em',inicio).lt('criado_em',fim).order('criado_em',{ascending:false}).order('id').limit(limite),
   admin.from('caixa_turnos').select('id,numero,saldo_inicial,funcionario_id,aberto_em').eq('empresa_id',empresa).gte('aberto_em',inicio).lt('aberto_em',fim).order('aberto_em',{ascending:false}).order('id').limit(limite),
   admin.from('caixa_turnos').select('id,numero,funcionario_id,fechado_em').eq('empresa_id',empresa).eq('situacao','fechado').gte('fechado_em',inicio).lt('fechado_em',fim).order('fechado_em',{ascending:false}).order('id').limit(limite),
   admin.from('evolux_caixa_aberturas_canceladas').select('turno_id,funcionario_id,motivo,criado_em').eq('empresa_id',empresa).gte('criado_em',inicio).lt('criado_em',fim).order('criado_em',{ascending:false}).order('turno_id').limit(limite),
   admin.from('caixa_movimentacoes').select('id,caixa_turno_id,tipo,valor,criado_em').eq('empresa_id',empresa).gte('criado_em',inicio).lt('criado_em',fim).order('criado_em',{ascending:false}).order('id').limit(limite),
   admin.from('evolux_crediario_recebimentos').select('id,funcionario_id,valor,forma,criado_em,evolux_crediario!inner(empresa_id,clientes(nome))').eq('evolux_crediario.empresa_id',empresa).gte('criado_em',inicio).lt('criado_em',fim).order('criado_em',{ascending:false}).order('id').limit(limite),
   admin.from('evolux_contas_pagar').select('id,descricao,valor_pago,pago_em,banco_id').eq('empresa_id',empresa).eq('situacao','pago').gte('pago_em',de).lt('pago_em',fimData).order('pago_em',{ascending:false}).order('id').limit(limite),
   admin.from('evolux_grade_ajustes_estoque').select('id,produto_id,codigo_barras,estoque_anterior,estoque_novo,criado_em').eq('empresa_id',empresa).gte('criado_em',inicio).lt('criado_em',fim).order('criado_em',{ascending:false}).order('id').limit(limite),
   admin.from('produto_ajustes_estoque').select('id,produto_id,created_at').eq('empresa_id',empresa).gte('created_at',inicio).lt('created_at',fim).order('created_at',{ascending:false}).order('id').limit(limite),
   admin.from('evolux_bancos').select('id,nome,conta,tipo').eq('empresa_id',empresa),
   admin.from('evolux_banco_movimentos').select('id,banco_id,operador_id,data,descricao,valor,criado_em').eq('empresa_id',empresa).gte('data',de).lte('data',ateBancario).order('data',{ascending:false}).order('criado_em',{ascending:false}).order('id').limit(limite),
   usuario.from('venda_trocas').select('id,motivo,diferenca,concluido_em').eq('empresa_id',empresa).eq('situacao','concluida').gte('concluido_em',inicio).lt('concluido_em',fim).order('concluido_em',{ascending:false}).order('id').limit(limite),
   admin.from('troca_reembolsos').select('id,caixa_turno_id,forma,valor,confirmado_em').eq('empresa_id',empresa).eq('situacao','confirmado').gte('confirmado_em',inicio).lt('confirmado_em',fim).order('confirmado_em',{ascending:false}).order('id').limit(limite),
   admin.from('evolux_receitas').select('id,descricao,data,valor,natureza').eq('empresa_id',empresa).is('cancelado_em',null).gte('data',de).lte('data',ate).order('data',{ascending:false}).order('id').limit(limite),
   usuario.from('nfe_entradas').select('id,numero,serie,valor_total,created_at').eq('empresa_id',empresa).gte('created_at',inicio).lt('created_at',fim).order('created_at',{ascending:false}).order('id').limit(limite),
  ]);
  const fontes=[['Vendas',vendas],['Cancelamentos',cancelamentos],['Aberturas',aberturas],['Fechamentos',fechamentos],['Aberturas canceladas',anulacoes],['Movimentações do caixa',caixa],['Recebimentos de crediário',recebimentos],['Contas pagas',contas],['Ajustes de estoque da grade',estoque],['Ajustes de produtos',ajustes],['Contas bancárias',bancos],['Movimentações bancárias',movimentosBanco],['Trocas',trocas],['Reembolsos',reembolsos],['Receitas',receitas],['Notas fiscais',notas]] as const;
  const pendencias=fontes.filter(([,resultado])=>typeof resultado!=='string'&&resultado.error).map(([nome])=>String(nome));
  const turnosIds=[...new Set([...(caixa.data||[]).map(x=>x.caixa_turno_id),...(vendas.data||[]).map(x=>x.caixa_turno_id),...(anulacoes.data||[]).map(x=>x.turno_id),...(reembolsos.data||[]).map(x=>x.caixa_turno_id)].filter(Boolean))];
  const vendasIds=[...new Set((cancelamentos.data||[]).map(x=>x.venda_id).filter(Boolean))];
  const produtosIds=[...new Set([...(estoque.data||[]),...(ajustes.data||[])].map(x=>x.produto_id))];
  const [turnos,nomesVendas,produtos]=await Promise.all([
   turnosIds.length?admin.from('caixa_turnos').select('id,numero,funcionario_id').eq('empresa_id',empresa).in('id',turnosIds):{data:[]},
   vendasIds.length?admin.from('vendas').select('id,numero,caixa_turno_id').eq('empresa_id',empresa).in('id',vendasIds):{data:[]},
   produtosIds.length?usuario.from('produtos').select('id,descricao').eq('empresa_id',empresa).in('id',produtosIds):{data:[]},
  ]);
  const turnoPorId=new Map((turnos.data||[]).map(t=>[t.id,t]));
  const vendaPorId=new Map([...(vendas.data||[]),...(nomesVendas.data||[])].map(v=>[v.id,v]));
  const produtoPorId=new Map((produtos.data||[]).map(p=>[p.id,p.descricao]));
  const pagamentosPorVenda=new Map<string,Record<string,unknown>[]>();
  const vendasDoPeriodo=vendas.data||[];
  for(let i=0;i<vendasDoPeriodo.length;i+=80){
   const ids=vendasDoPeriodo.slice(i,i+80).map(v=>v.id);
   for(let offset=0;;offset+=500){
    const p=await admin.from('venda_pagamentos').select('id,venda_id,forma,modalidade,valor').in('venda_id',ids).order('id').range(offset,offset+499);
    if(p.error){if(!pendencias.includes('Formas de pagamento das vendas'))pendencias.push('Formas de pagamento das vendas');break;}
    for(const pg of p.data){
     const lista=pagamentosPorVenda.get(pg.venda_id)||[];
     lista.push(pg);pagamentosPorVenda.set(pg.venda_id,lista);
    }
    if(p.data.length<500)break;
   }
  }
  const moeda=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
  function resumoVenda(v:(typeof vendasDoPeriodo)[number]){
   const dados=pagamentosPorVenda.get(v.id)||[];
   if(!dados.length)return '';
   try{
    const valores=new Map<string,number>();
    const nomes:Record<string,string>={dinheiro:'Dinheiro',pix:'PIX',debito:'Débito',credito:'Crédito',cartao:'Cartão',crediario:'Crediário'};
    for(const p of pagamentosLiquidos(dados,v)){
     const forma=String(p.forma==='cartao'?(p.modalidade||p.forma):p.forma);
     valores.set(forma,(valores.get(forma)||0)+Math.round(Number(p.valor)*100));
    }
    return [...valores].map(([forma,centavos])=>(nomes[forma]||forma)+' '+moeda.format(centavos/100)).join(' · ');
   }catch{
    if(!pendencias.includes('Formas de pagamento das vendas'))pendencias.push('Formas de pagamento das vendas');
    return '';
   }
  }
  const anulados=new Set((anulacoes.data||[]).map(a=>a.turno_id));
  const rs=recebimentos.data as unknown as {id:string;funcionario_id:string;valor:number;forma:string;criado_em:string;evolux_crediario?:{clientes?:{nome:string}}}[]|null;
  const bancoPorId=new Map((bancos.data||[]).map(b=>[b.id,b.tipo==='caixa físico'?'Dinheiro da loja':[b.nome,b.conta].filter(Boolean).join(' · ')]));
  const dataLocal=(s:string)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date(s));
  const eventos:Evento[]=[
   ...(vendas.data||[]).map(v=>({id:'venda-'+v.id,tipo:'Vendas',titulo:'Venda registrada',descricao:['Recibo nº '+v.numero,resumoVenda(v)].filter(Boolean).join(' · '),data:v.criada_em,valor:Number(v.total),turno:v.caixa_turno_id})),
   ...(cancelamentos.data||[]).map(v=>({id:'cancelamento-'+v.id,tipo:'Vendas',titulo:'Venda cancelada',descricao:[vendaPorId.get(v.venda_id)?.numero?'Recibo nº '+vendaPorId.get(v.venda_id)?.numero:'Venda',v.motivo].filter(Boolean).join(' · '),data:v.criado_em,valor:v.valor_original==null?undefined:Number(v.valor_original)})),
   ...(aberturas.data||[]).map(t=>({id:'abertura-'+t.id,tipo:'Caixa',titulo:'Caixa aberto',descricao:'Turno nº '+t.numero,data:t.aberto_em,valor:Number(t.saldo_inicial),funcionario:t.funcionario_id,conta:'Gavetas do PDV'})),
   ...(fechamentos.data||[]).filter(t=>!anulados.has(t.id)).map(t=>({id:'fechamento-'+t.id,tipo:'Caixa',titulo:'Caixa fechado',descricao:'Turno nº '+t.numero,data:t.fechado_em,funcionario:t.funcionario_id,conta:'Gavetas do PDV'})),
   ...(anulacoes.data||[]).map(t=>({id:'abertura-cancelada-'+t.turno_id,tipo:'Caixa',titulo:'Abertura de caixa cancelada',descricao:'Turno nº '+(turnoPorId.get(t.turno_id)?.numero??'—')+' · '+t.motivo,data:t.criado_em,funcionario:t.funcionario_id})),
   ...(caixa.data||[]).map(t=>({id:'caixa-'+t.id,tipo:'Caixa',titulo:t.tipo==='sangria'?'Sangria':t.tipo==='suprimento'?'Suprimento':'Movimentação de caixa',descricao:'Turno nº '+(turnoPorId.get(t.caixa_turno_id)?.numero??'—'),data:t.criado_em,valor:(t.tipo==='sangria'?-1:1)*Number(t.valor),turno:t.caixa_turno_id,conta:'Gavetas do PDV'})),
   ...(rs||[]).map(r=>({id:'crediario-'+r.id,tipo:'Crediário',titulo:'Recebimento de crediário',descricao:[r.evolux_crediario?.clientes?.nome,r.forma].filter(Boolean).join(' · '),data:r.criado_em,valor:Number(r.valor),funcionario:r.funcionario_id})),
   ...(contas.data||[]).map(p=>({id:'conta-'+p.id,tipo:'Financeiro',titulo:'Conta paga',descricao:[p.descricao,bancoPorId.get(p.banco_id)].filter(Boolean).join(' · '),data:String(p.pago_em).length===10?p.pago_em+'T12:00:00-03:00':p.pago_em,valor:p.valor_pago==null?undefined:-Number(p.valor_pago),conta:bancoPorId.get(p.banco_id),somenteData:String(p.pago_em).length===10})),
   ...(movimentosBanco.data||[]).map(m=>{
    const conta=bancoPorId.get(m.banco_id);
    const mesmoDia=!!m.criado_em&&dataLocal(m.criado_em)===m.data;
    return {id:'banco-'+m.id,tipo:conta==='Dinheiro da loja'?'Caixa':'Bancos',
     titulo:(Number(m.valor)>0?'Entrada':'Saída')+(conta==='Dinheiro da loja'?' em dinheiro':' bancária'),
     descricao:[conta,m.descricao].filter(Boolean).join(' · '),data:mesmoDia?m.criado_em:m.data+'T12:00:00-03:00',
     somenteData:!mesmoDia,valor:Number(m.valor),funcionario:m.operador_id,conta};
   }),
   ...(trocas.data||[]).map(t=>({id:'troca-'+t.id,tipo:'Vendas',titulo:'Troca concluída',descricao:t.motivo||'Troca no PDV',data:t.concluido_em})),
   ...(reembolsos.data||[]).map(r=>({id:'reembolso-'+r.id,tipo:'Caixa',titulo:'Reembolso de troca',descricao:r.forma,data:r.confirmado_em,valor:-Number(r.valor),turno:r.caixa_turno_id,conta:r.forma==='dinheiro'?'Gavetas do PDV':null})),
   ...(receitas.data||[]).map(r=>({id:'receita-'+r.id,tipo:'Financeiro',titulo:r.natureza==='receita'?'Receita registrada':'Lançamento financeiro',descricao:r.descricao,data:r.data+'T12:00:00-03:00',somenteData:true,valor:Number(r.valor)})),
   ...(notas.data||[]).map(n=>({id:'nfe-'+n.id,tipo:'Estoque',titulo:'Entrada de NF-e',descricao:'Nota nº '+n.numero+' · Série '+n.serie,data:n.created_at,valor:Number(n.valor_total)})),
   ...(ajustes.data||[]).map(a=>({id:'ajuste-produto-'+a.id,tipo:'Estoque',titulo:'Ajuste de estoque',descricao:produtoPorId.get(a.produto_id)??'Produto',data:a.created_at})),
   ...(estoque.data||[]).map(a=>({id:'estoque-'+a.id,tipo:'Estoque',titulo:'Ajuste de estoque da grade',descricao:[produtoPorId.get(a.produto_id),a.codigo_barras,'De '+a.estoque_anterior+' para '+a.estoque_novo+' unidades'].filter(Boolean).join(' · '),data:a.criado_em})),
  ];
  const ids=[...new Set(eventos.map(e=>e.funcionario??turnoPorId.get(e.turno??'')?.funcionario_id).filter((id):id is string=>!!id))];
  const operadores=ids.length?await admin.from('evolux_funcionarios').select('id,nome').eq('empresa_id',empresa).in('id',ids):{data:[]};
  const nomes=new Map((operadores.data||[]).map(o=>[o.id,o.nome]));
  return reply({eventos:eventos.sort((a,b)=>Date.parse(b.data)-Date.parse(a.data)||a.id.localeCompare(b.id)).map(e=>({...e,operador:nomes.get(e.funcionario??turnoPorId.get(e.turno??'')?.funcionario_id??'')??null})),pendencias,limite,temMais:fontes.some(([,r])=>(r.data?.length??0)===limite)});
 }catch(e){console.error('Movimentações gerais',e);return reply({error:'Não foi possível consultar as movimentações.'},500);}
}
