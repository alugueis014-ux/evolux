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
  if(f?.papel!=='administrador')return resposta({error:'O arquivamento é restrito à administração.'},403);
  const id=req.nextUrl.searchParams.get('id')||'';
  if(!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id))return resposta({error:'Produto inválido.'},400);
  const {data:produto,error:consulta}=await c.admin.from('produtos').select('ativo,arquivado_em')
   .eq('empresa_id',f.empresaId).eq('id',id).maybeSingle();
  if(consulta)throw consulta;
  if(!produto)return resposta({error:'Produto não encontrado.'},404);
  if(produto.arquivado_em)return resposta({ok:true,arquivado:true});
  // Arquivo lógico: oculta da operação diária sem apagar referências históricas.
  const {error}=await c.admin.from('produtos').update({ativo:false,arquivado_em:new Date().toISOString(),ativo_antes_arquivo:produto.ativo})
   .eq('empresa_id',f.empresaId).eq('id',id).is('arquivado_em',null);
  if(error)throw error;
  return resposta({ok:true,arquivado:true});
 }catch(e){console.error('Arquivamento de produto',e);return resposta({error:'Falha ao arquivar o produto.'},500);}
}

export async function PATCH(req:NextRequest){
 await connection();
 const resposta=(dados:unknown,status=200)=>NextResponse.json(dados,{status,headers:{'Cache-Control':'no-store'}});
 try{
  const c=await company(req);
  if(!c)return resposta({error:'Sessão inválida.'},401);
  const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);
  if(f?.papel!=='administrador')return resposta({error:'A restauração é restrita à administração.'},403);
  const id=req.nextUrl.searchParams.get('id')||'';
  if(!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id))return resposta({error:'Produto inválido.'},400);
  const {data:produto,error:consulta}=await c.admin.from('produtos').select('ativo_antes_arquivo,arquivado_em')
   .eq('empresa_id',f.empresaId).eq('id',id).maybeSingle();
  if(consulta)throw consulta;
  if(!produto)return resposta({error:'Produto não encontrado.'},404);
  if(!produto.arquivado_em)return resposta({error:'Este produto não está arquivado.'},409);
  const ativo=produto.ativo_antes_arquivo??false;
  const {error}=await c.admin.from('produtos').update({ativo,arquivado_em:null,ativo_antes_arquivo:null})
   .eq('empresa_id',f.empresaId).eq('id',id).not('arquivado_em','is',null);
  if(error)throw error;
  return resposta({ok:true,ativo});
 }catch(e){console.error('Restauração de produto',e);return resposta({error:'Falha ao restaurar o produto.'},500);}
}
