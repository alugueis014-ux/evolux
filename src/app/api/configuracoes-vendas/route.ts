import {NextRequest,NextResponse} from 'next/server';
import {company} from '@/lib/funcionarios-server';
import {validarSessaoFuncionario} from '@/lib/sessao-funcionario';

async function executar(req:NextRequest) {
  try {
    const c=await company(req);
    if(!c)return NextResponse.json({error:'Sessão inválida.'},{status:401});
    const f=await validarSessaoFuncionario(req,c.user.id,c.admin,c.links);
    if(!f)return NextResponse.json({error:'Acesso restrito.'},{status:403});
    const tabela=c.admin.from('evolux_configuracoes_vendas');
    if(req.method==='GET'&&req.nextUrl.searchParams.get('pdv')==='1'){
      const {data,error}=await tabela.select('vendedores_remocao,permitir_sem_estoque').eq('empresa_id',f.empresaId).maybeSingle();
      if(error)throw error;
      return NextResponse.json({remover:data?.vendedores_remocao.includes(f.funcionarioId)??false,semEstoque:data?.permitir_sem_estoque??true},{headers:{'Cache-Control':'no-store'}});
    }
    if(f.papel!=='administrador')return NextResponse.json({error:'Acesso restrito.'},{status:403});
    const vendedores=await c.admin.from('evolux_funcionarios').select('id,nome').eq('empresa_id',f.empresaId).eq('papel','vendedor').eq('ativo',true).order('nome');
    if(vendedores.error)throw vendedores.error;
    if(req.method==='GET'){
      const {data,error}=await tabela.select('permitir_sem_estoque,desconto_maximo,vendedores_remocao,vendedores_sem_estoque').eq('empresa_id',f.empresaId).maybeSingle();
      if(error)throw error;
      return NextResponse.json({
        permitir_sem_estoque:data?.permitir_sem_estoque??true,
        desconto_maximo:data?.desconto_maximo??100,
        vendedores_remocao:vendedores.data.filter(v=>data?.vendedores_remocao.includes(v.id)).map(v=>v.id),
        vendedores_sem_estoque:vendedores.data.filter(v=>data?.vendedores_sem_estoque.includes(v.id)).map(v=>v.id),
        vendedores:vendedores.data,
      },{headers:{'Cache-Control':'no-store'}});
    }
    const body=await req.json().catch(()=>null);
    const limite=body?.desconto_maximo;
    if(typeof body?.permitir_sem_estoque!=='boolean'||typeof limite!=='number'||!Number.isFinite(limite)||
      limite<0||limite>100||Math.abs(limite*100-Math.round(limite*100))>1e-8){
      return NextResponse.json({error:'Informe um limite entre 0 e 100%, com até duas casas decimais.'},{status:400});
    }
    const ids=new Set(vendedores.data.map(v=>v.id));
    if(!Array.isArray(body.vendedores_remocao)||!body.vendedores_remocao.every((id:unknown)=>typeof id==='string'&&ids.has(id)))
      return NextResponse.json({error:'Atualize a lista de vendedores ativos.'},{status:400});
    if(!Array.isArray(body.vendedores_sem_estoque)||!body.vendedores_sem_estoque.every((id:unknown)=>typeof id==='string'&&ids.has(id)))
      return NextResponse.json({error:'Atualize a lista de vendedores ativos.'},{status:400});
    const {error}=await tabela.upsert({empresa_id:f.empresaId,permitir_sem_estoque:body.permitir_sem_estoque,desconto_maximo:limite,
      vendedores_remocao:[...new Set(body.vendedores_remocao)],vendedores_sem_estoque:[...new Set(body.vendedores_sem_estoque)],autorizado_por:f.funcionarioId});
    if(error)throw error;
    return NextResponse.json({ok:true});
  }catch(e){
    const faltaSql=typeof e==='object'&&e!==null&&'code' in e&&['PGRST205','PGRST204','42703'].includes(String(e.code));
    return NextResponse.json({error:faltaSql?'Confira os SQLs de configurações de vendas e permissão de venda sem estoque.':'Falha ao acessar as configurações de vendas.'},{status:503});
  }
}

export const GET=executar;
export const PUT=executar;
