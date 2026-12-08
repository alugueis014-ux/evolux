import {NextRequest,NextResponse,connection} from 'next/server';
import {company} from '@/lib/funcionarios-server';
import {validarSessaoFuncionario} from '@/lib/sessao-funcionario';

export async function POST(req:NextRequest){
 await connection();
 const resposta=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'no-store'}});
 try{
  const c=await company(req);
  if(!c)return resposta({error:'Sessão inválida.'},401);
  const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);
  if(f?.papel!=='administrador')return resposta({error:'Cadastro restrito à administração.'},403);
  const b=await req.json().catch(()=>null);
  const sigla=typeof b?.sigla==='string'?b.sigla.trim().toUpperCase():'';
  const descricao=typeof b?.descricao==='string'?b.descricao.trim():'';
  const fator=typeof b?.fator==='number'?b.fator:NaN;
  if(!/^[A-Z0-9]{1,12}$/.test(sigla)||!descricao||descricao.length>80||!Number.isInteger(fator)||fator<1||fator>100000)
   return resposta({error:'Informe a sigla, a descrição e uma quantidade inteira entre 1 e 100.000.'},400);
  const {error}=await c.admin.from('evolux_unidades_medida').upsert({empresa_id:f.empresaId,sigla,descricao,fator},{onConflict:'empresa_id,sigla'});
  if(error){
   if(['PGRST205','42P01'].includes(error.code))return resposta({error:'Aplique a migração Cadastros - Unidades de medida.'},409);
   throw error;
  }
  return resposta({ok:true});
 }catch(e){console.error('Cadastro de unidades',e);return resposta({error:'Não foi possível salvar a unidade.'},500);}
}
