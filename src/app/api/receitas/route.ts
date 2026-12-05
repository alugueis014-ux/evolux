import {NextRequest,NextResponse,connection} from 'next/server';
import {company} from '@/lib/funcionarios-server';
import {validarSessaoFuncionario} from '@/lib/sessao-funcionario';
async function executar(req:NextRequest){
 await connection();
 try{
 const c=await company(req);if(!c)return NextResponse.json({error:'Sessão inválida'},{status:401});
 const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);if(!f||f.papel!=='administrador')return NextResponse.json({error:'Acesso restrito'},{status:403});
 const tabela=c.admin.from('evolux_receitas');
 if(req.method==='GET'){
 const mes=req.nextUrl.searchParams.get('mes')||'';if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes))return NextResponse.json({error:'Mês inválido'},{status:400});
 const [a,m]=mes.split('-').map(Number);const fim=new Date(Date.UTC(a,m,1)).toISOString().slice(0,10);
 const rows=[];for(let o=0;;o+=500){const r=await c.admin.from('evolux_receitas').select('*').eq('empresa_id',f.empresaId).gte('data',mes+'-01').lt('data',fim).order('data',{ascending:false}).order('id').range(o,o+499);if(r.error)throw r.error;rows.push(...r.data);if(r.data.length<500)break;}
 return NextResponse.json({rows},{headers:{'Cache-Control':'no-store'}});
 }
 const b=await req.json();
 if(b.acao==='cancelar'){
 const motivo=String(b.motivo||'').trim();if(!motivo||motivo.length>500)return NextResponse.json({error:'Informe o motivo'},{status:400});
 const r=await tabela.update({cancelado_em:new Date().toISOString(),cancelado_por:f.funcionarioId,motivo_cancelamento:motivo}).eq('empresa_id',f.empresaId).eq('id',b.id).is('cancelado_em',null).select('id').single();if(r.error)throw r.error;return NextResponse.json({ok:true});
 }
 const valor=Number(b.valor),descricao=String(b.descricao||'').trim(),categoria=String(b.categoria||'').trim(),data=String(b.data||''),forma=String(b.forma||'');
 if(!descricao||descricao.length>200||!categoria||categoria.length>100||!Number.isFinite(valor)||valor<=0||valor>99999999||Math.abs(valor*100-Math.round(valor*100))>0.00001||!/^\d{4}-\d{2}-\d{2}$/.test(data)||!['dinheiro','pix','transferencia'].includes(forma)||!['receita','conciliar'].includes(b.natureza)||!/^\w{8}-\w{4}-\w{4}-\w{4}-\w{12}$/.test(String(b.id)))return NextResponse.json({error:'Dados inválidos'},{status:400});
 const r=await tabela.insert({id:b.id,empresa_id:f.empresaId,funcionario_id:f.funcionarioId,descricao,categoria,data,forma,valor,natureza:b.natureza,observacoes:String(b.observacoes||'').slice(0,500)});if(r.error)throw r.error;return NextResponse.json({ok:true});
 }catch(e){console.error('Receitas',e);return NextResponse.json({error:'Não foi possível concluir a operação. Atualize a lista antes de repetir.'},{status:500});}
}
export const GET=executar;export const POST=executar;
