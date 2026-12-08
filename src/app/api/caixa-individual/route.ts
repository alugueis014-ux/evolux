import {avisar} from '@/lib/push-server';
import {pagamentosLiquidos} from "@/lib/pagamentos-liquidos";
import {after,NextRequest,NextResponse} from 'next/server';
import {createClient} from '@supabase/supabase-js';
import {company} from '@/lib/funcionarios-server';
import {validarSessaoFuncionario} from '@/lib/sessao-funcionario';
import {temAteDuasCasas} from '@/lib/dinheiro';
const headers={'Cache-Control':'no-store'};
function fail(message:string,status=400){return NextResponse.json({error:message},{status,headers});}
// Recebimentos de trocas já são líquidos e já integram saldo_esperado na RPC.
function somarTrocas(totais:{dinheiro:number;pix:number;cartao_sem_modalidade:number}, resumo:Record<string,unknown>){
 const centavos=(k:string)=>{const v=Number(resumo[k]);if(resumo[k]==null||!Number.isFinite(v)||v<0)throw new Error('Resumo de trocas indisponível: '+k);return Math.round(v*100);};
 const dinheiro=centavos('trocas_dinheiro'),pix=centavos('trocas_pix'),cartao=centavos('trocas_cartao');
 totais.dinheiro+=dinheiro;totais.pix+=pix;totais.cartao_sem_modalidade+=cartao;
 return dinheiro+pix+cartao;
}
function somarCrediario(totais:{dinheiro:number;pix:number;cartao_sem_modalidade:number}, resumo:Record<string,unknown>){
 const c=(k:string)=>{const v=Number(resumo[k]);if(resumo[k]==null||!Number.isFinite(v)||v<0)throw new Error('Resumo de crediário indisponível: '+k);return Math.round(v*100);};
 const d=c('crediario_dinheiro'),p=c('crediario_pix'),a=c('crediario_cartao');
 totais.dinheiro+=d;totais.pix+=p;totais.cartao_sem_modalidade+=a;return d+p+a;
}
async function handle(req:NextRequest,method:'GET'|'POST'){
 try{
  const c=await company(req);if(!c)return fail('Sessão Supabase inválida',401);
  const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);
  if(!f)return fail('Sessão do funcionário inválida. Selecione o usuário novamente.',401);
  const body:Record<string,unknown>=method==='POST'?await req.json():{};
  const action=method==='GET'?'turno':String(body.acao||'');
  const admin=c.admin;
  // As rotinas de fechamento chamam evolux_resumo_caixa(), que exige auth.uid().
  // O cliente service_role nao possui a identidade do usuario autenticado.
  // Este cliente usa o JWT ja validado por company(req), sem expor chaves privilegiadas.
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const token=req.headers.get('authorization')?.replace(/^Bearer\s+/i,'').trim()||'';
  if(!url||!key||!token)return fail('Autenticacao Supabase nao configurada',401);
  const usuario=createClient(url,key,{
   global:{headers:{Authorization:`Bearer ${token}`}},
   auth:{persistSession:false,autoRefreshToken:false}
  });
  if(action==='turno'){
   const {data,error}=await admin.from('caixa_turnos').select('id,numero,saldo_inicial,aberto_em,operador_id').eq('empresa_id',f.empresaId).eq('funcionario_id',f.funcionarioId).eq('situacao','aberto').maybeSingle();
   if(error)throw new Error(error.message);
   let conferencia;
   if(data && req.nextUrl.searchParams.get('conferencia')==='1'){
    const status=await usuario.rpc('evolux_status_caixa',{p_caixa_turno_id:data.id});
    if(status.error)return fail(status.error.message,500);
    conferencia=status.data;
   }
   return NextResponse.json({turno:data,conferencia,funcionario:f.nome,papel:f.papel,empresaId:f.empresaId,usuarioId:c.user.id},{headers});
  }
  if(action==='abertos'||action==='detalhe_aberto'){
   if(f.papel!=='administrador')return fail('Acesso restrito à administração',403);
   if(action==='abertos'){
    const {data,error}=await admin.from('caixa_turnos').select('id,numero,saldo_inicial,aberto_em,funcionario_id').eq('empresa_id',f.empresaId).eq('situacao','aberto').order('aberto_em',{ascending:false});
    if(error)throw new Error(error.message);
    const ids=[...new Set((data||[]).map(t=>t.funcionario_id).filter(Boolean))];
    const nomes=new Map<string,string>();
    if(ids.length){const r=await admin.from('evolux_funcionarios').select('id,nome').eq('empresa_id',f.empresaId).in('id',ids);if(r.error)throw new Error(r.error.message);for(const x of r.data||[])nomes.set(x.id,x.nome);}
    return NextResponse.json({caixas:(data||[]).map(t=>({...t,operador_nome:nomes.get(t.funcionario_id)||'Operador não identificado'}))},{headers});
   }
   const id=String(body.turno_id||'');
   const t=await admin.from('caixa_turnos').select('id,numero,saldo_inicial,aberto_em').eq('id',id).eq('empresa_id',f.empresaId).eq('situacao','aberto').maybeSingle();
   if(t.error)throw new Error(t.error.message);if(!t.data)return fail('Turno aberto não encontrado',404);
   const r=await usuario.rpc('evolux_resumo_caixa',{p_caixa_turno_id:id});if(r.error)return fail(r.error.message);if(!r.data)return fail('Resumo indisponível',500);
   const vendas:Record<string,unknown>[]=[];
   for(let offset=0;;offset+=500){const v=await admin.from('vendas').select('id,numero,total,troco,criada_em').eq('empresa_id',f.empresaId).eq('caixa_turno_id',id).eq('situacao','concluida').order('id').range(offset,offset+499);if(v.error)throw new Error(v.error.message);vendas.push(...(v.data||[]));if((v.data||[]).length<500)break;}
   const totais={dinheiro:0,pix:0,credito:0,debito:0,cartao_sem_modalidade:0,outros:0};
   const pagamentos=new Map<string,Record<string,unknown>[]>();
   for(let i=0;i<vendas.length;i+=100){const ids=vendas.slice(i,i+100).map(v=>String(v.id));for(let offset=0;;offset+=500){const p=await admin.from('venda_pagamentos').select('id,venda_id,forma,valor,modalidade,bandeira,parcelas').in('venda_id',ids).order('id').range(offset,offset+499);if(p.error)throw new Error(p.error.message);for(const x of p.data||[]){const k=x.forma==='dinheiro'?'dinheiro':x.forma==='pix'?'pix':x.forma==='cartao'?(x.modalidade==='credito'?'credito':x.modalidade==='debito'?'debito':'cartao_sem_modalidade'):'outros';totais[k]+=Math.round(Number(x.valor)*100);const lista=pagamentos.get(x.venda_id)||[];lista.push(x);pagamentos.set(x.venda_id,lista);}if((p.data||[]).length<500)break;}}
   totais.dinheiro=0;
   for(const v of vendas){const id=String(v.id);const liquidos=pagamentosLiquidos(pagamentos.get(id)||[],v);pagamentos.set(id,liquidos);totais.dinheiro+=liquidos.filter(p=>p.forma==='dinheiro').reduce((a,p)=>a+Math.round(Number(p.valor)*100),0);}
   const aPrazo=[...pagamentos.values()].flat().filter(p=>p.forma==='crediario').reduce((a,p)=>a+Math.round(Number(p.valor)*100),0);
   totais.outros-=aPrazo;
   const totalTrocas=somarTrocas(totais,r.data);
   const totalCred=somarCrediario(totais,r.data);
   return NextResponse.json({turno:t.data,resumo:r.data,totais:Object.fromEntries(Object.entries(totais).map(([k,v])=>[k,v/100])),total_vendas:vendas.reduce((a,v)=>a+Math.round(Number(v.total)*100),0)/100,total_recebimentos:(vendas.reduce((a,v)=>a+Math.round(Number(v.total)*100),0)+totalTrocas+totalCred-aPrazo)/100,vendas:vendas.sort((a,b)=>String(b.criada_em).localeCompare(String(a.criada_em))).map(v=>({...v,pagamentos:pagamentos.get(String(v.id))||[]}))},{headers});
  }
  if(action==='estornos'||action==='confirmar_estorno'){
   if(f.papel!=='administrador')return fail('Acesso restrito à administração',403);
   if(action==='estornos'){
    const {data,error}=await admin.from('venda_cancelamentos').select('id,venda_id,valor_original,pagamentos_originais,motivo,criado_em').eq('empresa_id',f.empresaId).eq('situacao_estorno','pendente').order('criado_em',{ascending:false}).limit(100);
    if(error)return fail(error.message);
    const ids=(data||[]).map(x=>x.venda_id);
    const vendas=ids.length?await admin.from('vendas').select('id,numero,caixa_turno_id').eq('empresa_id',f.empresaId).in('id',ids):{data:[],error:null};
    if(vendas.error)return fail(vendas.error.message);
    const mapa=new Map((vendas.data||[]).map(v=>[v.id,v]));
    return NextResponse.json({estornos:(data||[]).map(x=>({...x,venda:mapa.get(x.venda_id)?.numero??null}))},{headers});
   }
   const id=String(body.cancelamento_id||'');const obs=String(body.observacao||'').trim();
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)||obs.length<5||obs.length>1000||body.confirmado!==true)return fail('Confirmação ou justificativa inválida');
   const {data,error}=await admin.rpc('evolux_confirmar_estorno_individual',{p_cancelamento_id:id,p_empresa_id:f.empresaId,p_funcionario_id:f.funcionarioId,p_usuario_auth_id:c.user.id,p_observacao:obs});
   if(error)return fail(error.message);return NextResponse.json(data,{headers});
  }
  if(action==='cancelar_abertura'){
   const id=String(body.turno_id||''), motivo=String(body.motivo||'').trim();
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)||motivo.length<5||motivo.length>1000)return fail('Informe um motivo de 5 a 1000 caracteres.');
   const r=await admin.rpc('evolux_cancelar_abertura_caixa',{p_turno_id:id,p_empresa_id:f.empresaId,p_funcionario_id:f.funcionarioId,p_usuario_auth_id:c.user.id,p_motivo:motivo});
   if(r.error)return fail(r.error.code==='PGRST202'?'Aplique a migração Caixa - Cancelamento de abertura.':r.error.message);
   return NextResponse.json({ok:true},{headers});
  }
  if(action==='reabrir'){
   if(f.papel!=='administrador')return fail('Acesso restrito à administração',403);
   const id=String(body.turno_id||''),motivo=String(body.motivo||'').trim(),pin=String(body.pin||'');
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)||motivo.length<5||motivo.length>1000||pin.length<3||pin.length>64)return fail('PIN ou justificativa inválidos');
   const v=await admin.rpc('evolux_verificar_pin_funcionario',{p_empresa:f.empresaId,p_funcionario:f.funcionarioId,p_pin:pin});
   const validado=Array.isArray(v.data)?v.data[0]:null;
   if(v.error||!validado?.autorizado||validado.perfil!=='administrador')return fail('PIN administrativo inválido',403);
   const r=await admin.rpc('evolux_reabrir_caixa_individual',{p_turno_id:id,p_empresa_id:f.empresaId,p_funcionario_id:f.funcionarioId,p_usuario_auth_id:c.user.id,p_motivo:motivo});
   if(r.error)return fail(r.error.message);return NextResponse.json(r.data,{headers});
  }
  if(action==='abrir'){
   const valor=Number(body.saldo_inicial);
   if(!Number.isFinite(valor)||valor<0||!temAteDuasCasas(valor))return fail('Saldo inicial inválido');
   const {data,error}=await admin.from('caixa_turnos').insert({empresa_id:f.empresaId,operador_id:c.user.id,funcionario_id:f.funcionarioId,saldo_inicial:valor}).select('id,numero,saldo_inicial').single();
   if(error)return fail(error.code==='23505'?'Já existe um turno aberto para este funcionário':error.message,error.code==='23505'?409:400);
   return NextResponse.json({turno:data},{headers});
  }
  if(action==='enviar'){
   const {data,error}=await admin.rpc('evolux_caixa_enviar_individual',{p_turno_id:body.turno_id,p_funcionario_id:f.funcionarioId,p_usuario_auth_id:c.user.id,p_dinheiro:body.dinheiro,p_pix:body.pix,p_cartao:body.cartao,p_justificativa:body.justificativa||null});
   if(error)return fail(error.message);after(()=>avisar(f.empresaId,'conferencia-caixa-'+crypto.randomUUID()));return NextResponse.json(data,{headers});
  }
  if(action==='decidir'){
   if(f.papel!=='administrador')return fail('Somente administrador pode aprovar ou devolver',403);
   const {data,error}=await usuario.rpc('evolux_caixa_decidir_individual',{p_revisao_id:body.revisao_id,p_aprovar:body.aprovar,p_parecer:body.parecer||null,p_supervisor_funcionario_id:f.funcionarioId,p_usuario_auth_id:c.user.id});
   if(error)return fail(error.message);return NextResponse.json(data,{headers});
  }
  if(action==='regularizar_legado'){
   if(f.papel!=='administrador')return fail('Somente administrador pode regularizar turno legado',403);
   const parecer=String(body.parecer||'').trim();
   if(!parecer||parecer.length>900||typeof body.aprovar!=='boolean'||!Number.isSafeInteger(Number(body.revisao_id)))return fail('Decisão ou justificativa inválida');
   const {data,error}=await usuario.rpc('evolux_regularizar_caixa_legado',{
    p_revisao_id:body.revisao_id,p_aprovar:body.aprovar,p_parecer:parecer,
    p_supervisor_funcionario_id:f.funcionarioId,p_usuario_auth_id:c.user.id
   });
   if(error)return fail(error.message);return NextResponse.json(data,{headers});
  }
  if(action==='recontar_legado'){
   if(f.papel!=='administrador')return fail('Somente administrador pode registrar recontagem legada',403);
   const justificativa=String(body.justificativa||'').trim();
   const valores=[body.dinheiro,body.pix,body.cartao].map(Number);
   if(!justificativa||justificativa.length>900||valores.some(v=>!Number.isFinite(v)||v<0||Math.abs(v*100-Math.round(v*100))>0.000001))return fail('Valores ou justificativa inválidos');
   const {data,error}=await usuario.rpc('evolux_recontar_caixa_legado',{
    p_turno_id:body.turno_id,p_dinheiro:valores[0],p_pix:valores[1],p_cartao:valores[2],
    p_justificativa:justificativa,p_supervisor_funcionario_id:f.funcionarioId,p_usuario_auth_id:c.user.id
   });
   if(error)return fail(error.message);return NextResponse.json(data,{headers});
  }
  if(action==='relatorios_operador'||action==='visualizar_relatorio'){
   const {data:turnos,error}=await admin.from('caixa_turnos').select('id,numero,aberto_em,fechado_em').eq('empresa_id',f.empresaId).eq('funcionario_id',f.funcionarioId).eq('situacao','fechado').order('fechado_em',{ascending:false}).limit(100);
   if(error)return fail(error.message,500);
   const ids=(turnos||[]).map(t=>t.id);
   if(!ids.length)return NextResponse.json({relatorios:[]},{headers});
   const r=await admin.from('evolux_caixa_revisoes').select('caixa_turno_id,relatorio_visualizado_em').eq('empresa_id',f.empresaId).eq('status','aprovado').in('caixa_turno_id',ids);
   if(r.error)return fail(r.error.message,500);
   const mapa=new Map((r.data||[]).map(x=>[x.caixa_turno_id,x.relatorio_visualizado_em]));
   if(action==='visualizar_relatorio'){
    const id=String(body.turno_id||'');if(!mapa.has(id))return fail('Relatório não encontrado',404);
    const u=await admin.from('evolux_caixa_revisoes').update({relatorio_visualizado_em:new Date().toISOString()}).eq('empresa_id',f.empresaId).eq('caixa_turno_id',id).eq('status','aprovado').is('relatorio_visualizado_em',null);
    if(u.error)return fail(u.error.message,500);return NextResponse.json({ok:true},{headers});
   }
   return NextResponse.json({relatorios:(turnos||[]).filter(t=>mapa.has(t.id)&&!mapa.get(t.id)).map(t=>({...t,visualizado:false}))},{headers});
  }
  if(action==='comprovante_historico'){
   const turnoId=String(body.turno_id||'');
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(turnoId))return fail('Identificador de turno inválido');
   const {data:turno,error:et}=await admin.from('caixa_turnos')
    .select('id,numero,empresa_id,funcionario_id,situacao,fechado_em,aberto_em,saldo_inicial')
    .eq('empresa_id',f.empresaId).eq('id',turnoId).maybeSingle();
   if(et)return fail(et.message,500);
   if(!turno||turno.situacao!=='fechado'||!turno.fechado_em)return fail('Fechamento não encontrado',404);
   if(f.papel!=='administrador'&&turno.funcionario_id!==f.funcionarioId)return fail('Acesso restrito ao próprio turno',403);
   // A API ja validou o JWT, o PIN e a empresa do administrador.
   // A leitura do registro arquivado ocorre apenas no servidor, por service_role.
   // Nao depende de SELECT/RLS no cliente authenticated.
   const {data:fechamento,error:ef}=await admin.from('caixa_fechamentos')
    .select('id,saldo_esperado,saldo_informado').eq('empresa_id',f.empresaId)
    .eq('caixa_turno_id',turno.id).is('reaberto_em',null).maybeSingle();
   if(ef)return fail(ef.message,500);
   if(!fechamento)return fail('Registro de fechamento não encontrado',404);
   const {data:contagem,error:ec}=await admin.from('evolux_caixa_revisoes')
    .select('dinheiro,pix,cartao,parecer,supervisor_funcionario_id,relatorio_visualizado_em')
    .eq('empresa_id',f.empresaId).eq('caixa_turno_id',turno.id)
    .eq('status','aprovado').order('tentativa',{ascending:false}).limit(1).maybeSingle();
   if(ec)return fail(ec.message,500);
   if(!contagem)return fail('Contagem aprovada não encontrada',404);
   if(f.papel!=='administrador'&&(body.resumo_operador!==true||contagem.relatorio_visualizado_em))return fail('Comprovante indisponível. Solicite a reimpressão ao administrador.',403);
   const {data:resumo,error:er}=await usuario.rpc('evolux_resumo_caixa',{p_caixa_turno_id:turno.id});
   if(er)return fail(er.message,500);
   if(!resumo)return fail('Resumo financeiro indisponível',500);
   // Verifica que o dinheiro esperado é consistente com o fechamento arquivado.
   const esperado=Number((resumo as Record<string,unknown>).saldo_esperado);
   if(!Number.isFinite(esperado)||Math.abs(esperado-Number(fechamento.saldo_esperado))>0.01)
    return fail('Resumo atual difere do fechamento arquivado. Impressão bloqueada para evitar valores incorretos.',409);
   const ids=[turno.funcionario_id,contagem.supervisor_funcionario_id].filter((x):x is string=>typeof x==='string');
   const nomes=new Map<string,string>();
   if(ids.length){
    const {data:funcs,error:en}=await admin.from('evolux_funcionarios')
     .select('id,nome').eq('empresa_id',f.empresaId).in('id',ids);
    if(en)return fail(en.message,500);
    for(const item of funcs||[])nomes.set(item.id,item.nome);
   }
   const emp=await admin.from('empresas').select('razao_social,nome_fantasia,documento').eq('id',f.empresaId).single();
   if(emp.error)return fail(emp.error.message,500);
   // Resumo exclusivo do comprovante do operador; não altera a conferência administrativa.
   if(body.resumo_operador===true){
   const vendas:Record<string,unknown>[]=[];
   for(let offset=0;;offset+=500){const v=await admin.from('vendas').select('id,numero,total,troco,criada_em').eq('empresa_id',f.empresaId).eq('caixa_turno_id',turno.id).eq('situacao','concluida').order('id').range(offset,offset+499);if(v.error)throw new Error(v.error.message);vendas.push(...(v.data||[]));if((v.data||[]).length<500)break;}
   const totais={dinheiro:0,pix:0,credito:0,debito:0,cartao_sem_modalidade:0,outros:0};
   const pagamentos=new Map<string,Record<string,unknown>[]>();
   for(let i=0;i<vendas.length;i+=100){const ids=vendas.slice(i,i+100).map(v=>String(v.id));for(let offset=0;;offset+=500){const p=await admin.from('venda_pagamentos').select('id,venda_id,forma,valor,modalidade,bandeira,parcelas').in('venda_id',ids).order('id').range(offset,offset+499);if(p.error)throw new Error(p.error.message);for(const x of p.data||[]){const k=x.forma==='dinheiro'?'dinheiro':x.forma==='pix'?'pix':x.forma==='cartao'?(x.modalidade==='credito'?'credito':x.modalidade==='debito'?'debito':'cartao_sem_modalidade'):'outros';totais[k]+=Math.round(Number(x.valor)*100);const lista=pagamentos.get(x.venda_id)||[];lista.push(x);pagamentos.set(x.venda_id,lista);}if((p.data||[]).length<500)break;}}
   totais.dinheiro=0;
   for(const v of vendas){const id=String(v.id);const liquidos=pagamentosLiquidos(pagamentos.get(id)||[],v);pagamentos.set(id,liquidos);totais.dinheiro+=liquidos.filter(p=>p.forma==='dinheiro').reduce((a,p)=>a+Math.round(Number(p.valor)*100),0);}
   const total=vendas.reduce((a,v)=>a+Math.round(Number(v.total)*100),0);
   if(Object.values(totais).reduce((a,v)=>a+v,0)!==total)return fail('Pagamentos não conferem com as vendas do turno.',409);
   const aPrazo=[...pagamentos.values()].flat().filter(p=>p.forma==='crediario').reduce((a,p)=>a+Math.round(Number(p.valor)*100),0);
   totais.outros-=aPrazo;
   const totalTrocas=somarTrocas(totais,resumo);
   const totalCred=somarCrediario(totais,resumo);
   return NextResponse.json({turno,contagem,resumo,empresa:emp.data,totais_vendas:Object.fromEntries(Object.entries(totais).map(([k,v])=>[k,v/100])),total_vendas:total/100,total_recebimentos:(total+totalTrocas+totalCred-aPrazo)/100,
    operador_nome:nomes.get(turno.funcionario_id)||'Operador não identificado',aprovador_nome:nomes.get(contagem.supervisor_funcionario_id)||'Administrador'},{headers});
   }
   return NextResponse.json({turno,contagem,resumo,empresa:emp.data,
    operador_nome:turno.funcionario_id?nomes.get(turno.funcionario_id)||'Operador não identificado':'Não identificado (turno antigo)',
    aprovador_nome:contagem.supervisor_funcionario_id?nomes.get(contagem.supervisor_funcionario_id)||'Administrador':'Administrador'
   },{headers});
  }
  if(action==='pendentes'){
   if(f.papel!=='administrador')return fail('Acesso restrito à administração',403);
   const {data,error}=await usuario.rpc('evolux_listar_caixas_supervisao',{p_empresa_id:f.empresaId});
   if(error)return fail(error.message);
   const lista=(data||[]) as Record<string,unknown>[];
   const {data:legados,error:el}=await admin.from('caixa_turnos')
    .select('id,numero').eq('empresa_id',f.empresaId).eq('situacao','aberto').is('funcionario_id',null);
   if(el)throw new Error(el.message);
   for(const t of legados||[]){
    const {data:ultima,error:er}=await admin.from('evolux_caixa_revisoes')
     .select('id,caixa_turno_id,operador_id,tentativa,criado_em,justificativa,dinheiro,pix,cartao,status')
     .eq('caixa_turno_id',t.id).order('tentativa',{ascending:false}).limit(1).maybeSingle();
    if(er)throw new Error(er.message);
    if(ultima?.status==='devolvido')lista.push({...ultima,numero:t.numero,operador_nome:'Operador não identificado (turno antigo)',legado_devolvido:true});
   }

   const ids=lista.map(r=>String(r.caixa_turno_id));
   if(!ids.length)return NextResponse.json({pendentes:[]},{headers});
   const {data:turnos,error:et}=await admin.from('caixa_turnos').select('id,funcionario_id').eq('empresa_id',f.empresaId).in('id',ids);
   if(et)throw new Error(et.message);
   const mapa=new Map((turnos||[]).map(t=>[t.id,t.funcionario_id]));
   const fids=[...new Set([...mapa.values()].filter(Boolean))];
   const nomes=new Map<string,string>();
   if(fids.length){const {data:funcs,error:ef}=await admin.from('evolux_funcionarios').select('id,nome').eq('empresa_id',f.empresaId).in('id',fids);if(ef)throw new Error(ef.message);for(const x of funcs||[])nomes.set(x.id,x.nome);}
   return NextResponse.json({pendentes:lista.map(r=>({...r,funcionario_id:mapa.get(String(r.caixa_turno_id))||null,operador_nome:nomes.get(String(mapa.get(String(r.caixa_turno_id))))||'Operador não identificado (turno antigo)'}))},{headers});
  }
  return fail('Ação não reconhecida');
 }catch(e){return fail(e instanceof Error?e.message:'Falha na operação',500);}
}
export async function GET(req:NextRequest){return handle(req,'GET');}
export async function POST(req:NextRequest){return handle(req,'POST');}
