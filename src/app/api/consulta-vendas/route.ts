import {NextRequest,NextResponse,connection} from 'next/server';
import {company} from '@/lib/funcionarios-server';
import {validarSessaoFuncionario} from '@/lib/sessao-funcionario';
import {criarConsultaVendasGrant,validarConsultaVendasGrant} from '@/lib/consulta-vendas-grant';

const resposta=(error:string,status:number)=>NextResponse.json({error},{status,headers:{'Cache-Control':'no-store'}});

export async function POST(req:NextRequest){
  try{
    const c=await company(req);
    if(!c)return resposta('Sessão inválida.',401);
    const operador=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);
    if(!operador||!c.links.some(link=>link.empresa_id===operador.empresaId))return resposta('Sessão do funcionário inválida.',403);
    const body=await req.json();
    const administradorId=String(body.administradorId||'');
    const pin=String(body.pin||'');
    if(!administradorId||pin.length<3||pin.length>64)return resposta('Selecione o administrador e informe a senha.',400);
    const {data:admin,error:erroAdmin}=await c.admin.from('evolux_funcionarios').select('id,papel,ativo').eq('id',administradorId).eq('empresa_id',operador.empresaId).maybeSingle();
    if(erroAdmin||!admin?.ativo||admin.papel!=='administrador')return resposta('Administrador não autorizado.',403);
    const {data,error}=await c.admin.rpc('evolux_verificar_pin_funcionario',{p_empresa:operador.empresaId,p_funcionario:administradorId,p_pin:pin});
    if(error)return resposta('Não foi possível validar a senha do administrador.',500);
    const resultado=Array.isArray(data)?data[0]:null;
    if(!resultado?.autorizado||resultado.perfil!=='administrador')return resposta(resultado?.motivo||'Senha do administrador inválida.',401);
    const autorizacao=criarConsultaVendasGrant(c.user.id,operador.funcionarioId,operador.empresaId);
    return NextResponse.json({autorizacao,expiraEm:Date.now()+15*60*1000},{headers:{'Cache-Control':'no-store'}});
  }catch{return resposta('Não foi possível autorizar a consulta de vendas.',500);}
}

export async function GET(req:NextRequest){
  await connection();
  try{
    const c=await company(req);
    if(!c)return resposta('Sessão inválida.',401);
    const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);
    if(!f||!c.links.some(link=>link.empresa_id===f.empresaId))return resposta('Sessão do funcionário inválida.',403);
    const autorizacao=req.headers.get('x-evolux-consulta-vendas');
    const liberado=f.papel==='administrador'||validarConsultaVendasGrant(autorizacao,c.user.id,f.funcionarioId,f.empresaId);
    if(!liberado)return resposta('A consulta requer autorização do administrador.',403);

    const vendaId=req.nextUrl.searchParams.get('vendaId');
    if(vendaId){
      const venda=await c.admin.from('vendas').select('*').eq('empresa_id',f.empresaId).eq('id',vendaId).maybeSingle();
      if(venda.error)return resposta('Falha ao consultar a venda.',500);
      if(!venda.data)return resposta('Venda não encontrada.',404);
      const [itens,pagamentos]=await Promise.all([
        c.admin.from('venda_itens').select('*').eq('venda_id',vendaId).order('id'),
        c.admin.from('venda_pagamentos').select('*').eq('venda_id',vendaId).order('id'),
      ]);
      if(itens.error||pagamentos.error)return resposta('Falha ao consultar os itens ou pagamentos da venda.',500);
      return NextResponse.json({venda:venda.data,itens:itens.data||[],pagamentos:pagamentos.data||[]},{headers:{'Cache-Control':'no-store'}});
    }

    const r=await c.admin.from('vendas').select('*').eq('empresa_id',f.empresaId).order('criada_em',{ascending:false}).limit(1000);
    if(r.error)return resposta('Falha ao consultar vendas.',500);
    const pagamentos:Record<string,unknown>[]=[];
    for(let i=0;i<r.data.length;i+=100){
      const ids=r.data.slice(i,i+100).map(v=>v.id);
      for(let o=0;;o+=500){
        const p=await c.admin.from('venda_pagamentos').select('id,venda_id,forma,valor,modalidade').in('venda_id',ids).order('id').range(o,o+499);
        if(p.error)return resposta('Falha ao consultar pagamentos.',500);
        pagamentos.push(...p.data);
        if(p.data.length<500)break;
      }
    }
    return NextResponse.json({vendas:r.data,pagamentos},{headers:{'Cache-Control':'no-store'}});
  }catch{return resposta('Falha na consulta de vendas.',500);}
}
