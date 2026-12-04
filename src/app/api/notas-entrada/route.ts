import {NextRequest,NextResponse} from 'next/server';
import {company} from '@/lib/funcionarios-server';
import {validarSessaoFuncionario} from '@/lib/sessao-funcionario';
export async function POST(req:NextRequest){
 try{
 const c=await company(req); if(!c)return NextResponse.json({error:'Sessão inválida'},{status:401});
 const {empresaId,notaId,pin,motivo}=await req.json();
 const op=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);
 if(!op||op.empresaId!==empresaId||op.papel!=='administrador'||!c.links.some(l=>l.empresa_id===empresaId&&l.papel==='administrador'))return NextResponse.json({error:'Administrador necessário'},{status:403});
 if(typeof pin!=='string'||pin.length<3||pin.length>64||typeof motivo!=='string'||!motivo.trim()||motivo.length>500)return NextResponse.json({error:'Informe PIN e motivo'},{status:400});
 const {data,error}=await c.admin.rpc('evolux_verificar_pin_funcionario',{p_empresa:empresaId,p_funcionario:op.funcionarioId,p_pin:pin});
 if(error||!data?.[0]?.autorizado||data[0].perfil!=='administrador')return NextResponse.json({error:'PIN inválido ou bloqueado'},{status:403});
 const r=await c.admin.rpc('evolux_excluir_nfe_teste',{p_empresa:empresaId,p_nota:notaId,p_usuario:c.user.id,p_operador:op.funcionarioId,p_motivo:motivo.trim()});
 if(r.error)return NextResponse.json({error:r.error.message},{status:409});
 return NextResponse.json({ok:true});
 }catch{return NextResponse.json({error:'Não foi possível concluir a exclusão. Atualize a lista antes de tentar novamente.'},{status:500});}
}
