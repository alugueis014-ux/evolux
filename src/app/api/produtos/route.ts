import {NextRequest,NextResponse,connection} from 'next/server';
import {company} from '@/lib/funcionarios-server';
import {validarSessaoFuncionario} from '@/lib/sessao-funcionario';

export async function DELETE(req:NextRequest){
 await connection();
 const resposta=(dados:unknown,status=200)=>NextResponse.json(dados,{status,headers:{'Cache-Control':'no-store'}});
 try{
  const c=await company(req);
  if(!c)return resposta({error:'Sessão inválida.'},401);
  const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);
  if(f?.papel!=='administrador')return resposta({error:'A exclusão é restrita à administração.'},403);
  const id=req.nextUrl.searchParams.get('id')||'';
  if(!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id))return resposta({error:'Produto inválido.'},400);
  const {error}=await c.admin.rpc('evolux_excluir_produto_sem_uso',{p_empresa:f.empresaId,p_produto:id});
  if(error){
   if(error.code==='P0001')return resposta({error:error.message},409);
   if(error.code==='PGRST202')return resposta({error:'Aplique a migração Cadastros - Códigos adicionais de produtos.'},409);
   throw error;
  }
  return resposta({ok:true});
 }catch(e){console.error('Exclusão de produto',e);return resposta({error:'Falha ao excluir o produto.'},500);}
}
