import {NextRequest,NextResponse,connection} from 'next/server';
import {resumoCrediario,type Divida} from '@/lib/crediario';
import {company} from '@/lib/funcionarios-server';
import {validarSessaoFuncionario} from '@/lib/sessao-funcionario';
export async function GET(req:NextRequest){return run(req,false)}
export async function POST(req:NextRequest){return run(req,true)}
async function run(req:NextRequest,write:boolean){await connection();const reply=(x:unknown,status=200)=>NextResponse.json(x,{status,headers:{'Cache-Control':'no-store'}});try{
 const c=await company(req);if(!c)return reply({error:'Sessão inválida'},401);
 const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);if(!f)return reply({error:'Sessão individual inválida'},403);
 const b=write?await req.json():null;
 if(write&&b?.acao==='lancar_legado'){
  if(f.papel!=='administrador')return reply({error:'Somente o administrador pode cadastrar saldo de venda antiga.'},403);
  const id=String(b.id||''),clienteId=String(b.clienteId||''),referencia=String(b.referencia||'').trim(),observacoes=String(b.observacoes||'').trim();
  const valorOriginal=Number(String(b.valorOriginal??'').replace(',','.')),valorPagoAnterior=Number(String(b.valorPagoAnterior??'').replace(',','.'));
  const quantidade=Number(b.parcelas),primeiroVencimento=String(b.primeiroVencimento||''),dataVenda=String(b.dataVenda||'');
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const dataValida=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
  if(!uuid.test(id)||!uuid.test(clienteId))return reply({error:'Identificação da dívida ou do cliente inválida.'},400);
  if(!Number.isFinite(valorOriginal)||!Number.isFinite(valorPagoAnterior)||valorOriginal<=0||valorOriginal>999999999999.99||valorPagoAnterior<0||valorPagoAnterior>=valorOriginal||Math.abs(Math.round(valorOriginal*100)/100-valorOriginal)>0.0000001||Math.abs(Math.round(valorPagoAnterior*100)/100-valorPagoAnterior)>0.0000001)return reply({error:'Confira o valor original e o valor recebido antes. O saldo em aberto precisa ser maior que zero.'},400);
  const saldo=Math.round((valorOriginal-valorPagoAnterior)*100)/100;
  if(!Number.isInteger(quantidade)||quantidade<1||quantidade>60||Math.round(saldo*100)<quantidade)return reply({error:'Informe de 1 a 60 parcelas; cada parcela deve ter ao menos R$ 0,01.'},400);
  if(!dataValida(primeiroVencimento)||dataVenda&&!dataValida(dataVenda))return reply({error:'Confira as datas informadas.'},400);
  if(referencia.length>100||observacoes.length>500)return reply({error:'A referência aceita até 100 caracteres e as observações até 500.'},400);
  const {data:cliente,error:erroCliente}=await c.admin.from('clientes').select('id').eq('id',clienteId).eq('empresa_id',f.empresaId).eq('ativo',true).maybeSingle();
  if(erroCliente||!cliente)return reply({error:'Cliente ativo não encontrado nesta empresa.'},404);
  const {data,error}=await c.admin.rpc('evolux_lancar_crediario_legado',{p_id:id,p_empresa:f.empresaId,p_cliente:clienteId,p_operador:f.funcionarioId,p_usuario:c.user.id,p_valor_original:valorOriginal,p_valor_pago_anterior:valorPagoAnterior,p_parcelas:quantidade,p_primeiro_vencimento:primeiroVencimento,p_data_venda:dataVenda||null,p_referencia:referencia||null,p_observacoes:observacoes||null});
  if(error)return reply({error:error.message||'Não foi possível cadastrar o saldo antigo.'},400);
  return reply({data,saldo});
 }
 if(!write&&req.nextUrl.searchParams.get('clientes')==='1'){
  if(f.papel!=='administrador')return reply({error:'Apenas o administrador pode cadastrar dívidas antigas.'},403);
  const termo=(req.nextUrl.searchParams.get('busca')||'').trim();
  if(termo.length<2)return reply({clientes:[]});
  // Pesquisa sob demanda: nunca carrega o cadastro inteiro de clientes.
  // A consulta permanece isolada por empresa e retorna no máximo 50 opções.
  const seguro=termo.replace(/[%,()\\]/g,' ').replace(/\s+/g,' ').trim();
  const digitos=termo.replace(/\D/g,'');
  const documentosFormatados=digitos.length===11?[digitos.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/,'$1.$2.$3-$4')]:digitos.length===14?[digitos.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/,'$1.$2.$3/$4-$5')]:[];
  const consulta=c.admin.from('clientes').select('id,nome,documento')
   .eq('empresa_id',f.empresaId).eq('ativo',true)
   .ilike('nome',`%${seguro}%`).order('nome').limit(50);
  const porNome=await consulta;
  if(porNome.error)return reply({error:'Não foi possível pesquisar os clientes.'},500);
  let encontrados=porNome.data||[];
  if(digitos.length>=2){
   let documentoQuery=c.admin.from('clientes').select('id,nome,documento')
    .eq('empresa_id',f.empresaId).eq('ativo',true);
   if(documentosFormatados.length){
    documentoQuery=documentoQuery.in('documento',[digitos,...documentosFormatados]);
   }else{
    documentoQuery=documentoQuery.ilike('documento',`%${termo.replace(/[%,()\\]/g,' ').trim()}%`);
   }
   const documento=await documentoQuery.order('nome').limit(50);
   if(documento.error)return reply({error:'Não foi possível pesquisar os clientes.'},500);
   const ids=new Set(encontrados.map(x=>x.id));
   encontrados=[...encontrados,...(documento.data||[]).filter(x=>!ids.has(x.id))];
  }
  return reply({clientes:encontrados.slice(0,50)});
 }
 if(b?.acao==='venda'){
 const a=b.args; if(!a||a.p_empresa_id!==f.empresaId)return reply({error:'Empresa inválida'},403);
 const r=await c.admin.rpc('evolux_finalizar_crediario',{p_empresa_id:f.empresaId,p_caixa_turno_id:a.p_caixa_turno_id,p_cliente_id:a.p_cliente_id,p_chave_operacao:a.p_chave_operacao,p_itens:a.p_itens,p_pagamentos:a.p_pagamentos,p_desconto:a.p_desconto,p_usuario:c.user.id,p_operador:f.funcionarioId,p_vencimento:b.vencimento,p_crediario:b.valor,p_parcelas:b.parcelas});
 if(r.error)return reply({error:r.error.message,codigo:r.error.code},400);return reply({data:r.data});}
 if(!write&&f.papel!=='administrador'&&!req.nextUrl.searchParams.get('busca')?.trim())return reply({rows:[]});
 if(write){if(process.env.EVOLUX_CREDIARIO_RECEBIMENTO_VALIDADO!=='true')return reply({error:'Recebimento bloqueado até validar a integração com o fechamento de caixa.'},409);if(b?.acao==='receber_lote'){const r=await c.admin.rpc('evolux_receber_lote',{p_empresa:f.empresaId,p_operador:f.funcionarioId,p_usuario:c.user.id,p_turno:b.turno,p_forma:b.forma,p_itens:b.itens});if(r.error)return reply({error:r.error.message},400);return reply({ok:true});}if(b?.acao!=='receber')return reply({error:'Operação inválida'},400);const r=await c.admin.rpc('evolux_receber_parcela',{p_empresa:f.empresaId,p_operador:f.funcionarioId,p_usuario:c.user.id,p_turno:b.turno,p_parcela:b.parcela,p_id:b.id,p_valor:b.valor,p_forma:b.forma});if(r.error)return reply({error:r.error.message},400);return reply({ok:true});}
 const cliente=req.nextUrl.searchParams.get('cliente');
 const resumo=req.nextUrl.searchParams.get('resumo')==='1';
 if((cliente||resumo)&&f.papel!=='administrador')return reply({error:'Acesso restrito'},403);
 if(cliente&&!/^[0-9a-f-]{36}$/i.test(cliente))return reply({error:'Cliente inválido'},400);
 const rows=[];for(let i=0;;i+=200){let q=c.admin.from('evolux_crediario').select('*,clientes(nome,documento),evolux_crediario_recebimentos(*),evolux_crediario_parcelas(*)').eq('empresa_id',f.empresaId);if(cliente)q=q.eq('cliente_id',cliente);const r=await q.order('venda_id').range(i,i+199);if(r.error)throw r.error;rows.push(...r.data);if(r.data.length<200)break;}
 const vendaIds=Array.from(new Set(rows.map((d:Record<string,unknown>)=>String(d.venda_id||'')).filter(Boolean)));
 const vendas=new Map<string,{id:string;numero:number;situacao:string}>();
 for(let i=0;i<vendaIds.length;i+=100){const r=await c.admin.from('vendas').select('id,numero,situacao').eq('empresa_id',f.empresaId).in('id',vendaIds.slice(i,i+100));if(r.error)throw r.error;for(const v of r.data||[])vendas.set(String(v.id),v);}
 const enriquecidas=rows.map((d:Record<string,unknown>)=>({...d,vendas:vendas.get(String(d.venda_id||''))||null})) as unknown as Divida[];
 if(resumo)return reply({resumo:resumoCrediario(enriquecidas)});
 if(cliente){
  const dividas=enriquecidas;
  for(let i=0;i<dividas.length;i+=100){
   const lote=dividas.slice(i,i+100);
   const cands=lote.filter(d=>d.vendas?.situacao==='cancelada').map(d=>d.venda_id);
   if(!cands.length)continue;
   const r=await c.admin.from('venda_cancelamentos').select('id,venda_id,criado_em,motivo,situacao_estorno,valor_original')
    .eq('empresa_id',f.empresaId).in('venda_id',cands);
   if(r.error)throw r.error;
   for(const d of lote)d.cancelamentos=r.data.filter(a=>a.venda_id===d.venda_id);
  }
  return reply({rows:dividas});
 }
 const normalizar=(v:string)=>v.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();const busca=normalizar(req.nextUrl.searchParams.get("busca")||"");const cpf=busca.replace(/\D/g,"");return reply({rows:enriquecidas.filter(d=>!busca||normalizar(JSON.stringify(d.clientes)).includes(busca)||(cpf.length>0&&/^[\d.\-\/ ]+$/.test(busca)&&String(d.clientes?.documento||"").replace(/\D/g,"").includes(cpf)))});
 }catch(e){console.error(e);return reply({error:'Falha no crediário'},500);}}
