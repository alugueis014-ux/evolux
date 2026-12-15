import type { SupabaseClient } from '@supabase/supabase-js';

// O Supabase devolve no máximo 1000 linhas por requisição. Antes, o PDV usava
// .limit(1000), então produtos além do milésimo ficavam invisíveis na busca e
// no leitor de código de barras. Aqui carregamos todas as páginas.
const TAMANHO_PAGINA = 1000;
const LIMITE_DE_SEGURANCA = 50000; // evita laço infinito em caso de erro inesperado

type ResultadoProdutos = { data: unknown[]; error: null } | { data: null; error: { message: string } };

async function consultarProdutosAtivos(db: SupabaseClient, empresaId: string, campos: string): Promise<ResultadoProdutos> {
  const todos: unknown[] = [];
  for (let inicio = 0; inicio < LIMITE_DE_SEGURANCA; inicio += TAMANHO_PAGINA) {
    const { data, error } = await db
      .from('produtos')
      .select(campos)
      .eq('empresa_id', empresaId)
      .eq('ativo', true)
      .order('descricao')
      .order('id') // desempate estável: sem isso a paginação pode repetir ou pular itens
      .range(inicio, inicio + TAMANHO_PAGINA - 1)
      .abortSignal(AbortSignal.timeout(15000));
    if (error) return { data: null, error };
    const pagina = (data || []) as unknown[];
    todos.push(...pagina);
    if (pagina.length < TAMANHO_PAGINA) break;
  }
  return { data: todos, error: null };
}

// Compartilha apenas consultas simultâneas, nunca resultados entre empresas.
const pendentes = new WeakMap<SupabaseClient, Map<string, ReturnType<typeof consultarProdutosAtivos>>>();
export function carregarProdutosAtivos(db: SupabaseClient, empresaId: string, campos: string) {
  let mapa = pendentes.get(db);
  if (!mapa) { mapa = new Map(); pendentes.set(db, mapa); }
  const chave = JSON.stringify([empresaId, campos]);
  const anterior = mapa.get(chave);
  if (anterior) return anterior;
  const atual = consultarProdutosAtivos(db, empresaId, campos).catch((e: unknown)=>({data:null,error:{message:e instanceof Error?e.message:'Falha ao consultar produtos'}})).finally(() => mapa.delete(chave));
  mapa.set(chave, atual);
  return atual;
}

// Busca sob demanda, sempre restrita à empresa. Código numérico exato tem prioridade.
export async function pesquisarProdutos(db: SupabaseClient, empresaId: string, termo: string, ativos = true, limite: number | null = 50, comFornecedor = false, incluirArquivados = false) {
  const t = termo.trim();
  if (!t) return [];
  const campos = 'id,codigo,codigo_barras,descricao,preco_custo,preco_custo_st,preco_venda,estoque_atual,ativo,arquivado_em';
  const base = () => { let q = db.from('produtos').select(campos).eq('empresa_id', empresaId); if(!incluirArquivados)q=q.is('arquivado_em',null); return ativos ? q.eq('ativo', true) : q; };
  const literal = (v: string) => '"' + v.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  const numero = /^\d+$/.test(t) && Number.isSafeInteger(Number(t)) && Number(t)<=2147483647;
  const sinal = AbortSignal.timeout(30000);
  const porCodigo = () => base().or('codigo_barras.eq.'+literal(t)+(numero?',codigo.eq.'+Number(t):'')).order('id').abortSignal(sinal);
  const porDescricao = () => base().ilike('descricao','%'+t.replace(/[%_\\]/g,c=>'\\'+c)+'%').order('descricao').order('id').abortSignal(sinal);
  async function obter(consulta:typeof porCodigo){
   if(limite!==null){
    const r=await consulta().limit(limite);
    if(r.error)throw Error(r.error.message);
    return r.data;
   }
   const resultados=[];
   for(let inicio=0;;inicio+=500){
    const r=await consulta().range(inicio,inicio+499);
    if(r.error)throw Error(r.error.message);
    resultados.push(...r.data);
    if(r.data.length<500)return resultados;
   }
  }
  const alias=/^\d{8,14}$/.test(t)?await db.from('produto_eans_adicionais').select('produto_id').eq('empresa_id',empresaId).eq('codigo_barras',t).abortSignal(sinal).maybeSingle():null;
  if(alias?.error&&!['PGRST205','42P01'].includes(alias.error.code))throw Error(alias.error.message);
  if(alias?.data&&!comFornecedor){
   const r=await base().eq('id',alias.data.produto_id).abortSignal(sinal);
   if(r.error)throw Error(r.error.message);
   return r.data.map(p=>({...p,ean_consultado:t}));
  }
  const exatos=alias?.data?await base().eq('id',alias.data.produto_id).abortSignal(sinal).then(r=>{
   if(r.error)throw Error(r.error.message);return r.data;
  }):await obter(porCodigo);
  if(!comFornecedor)return exatos.length?exatos:obter(porDescricao);
  const vinculos=[];
  for(let i=0;;i+=500){
   const r=await db.from('produto_fornecedor_vinculos').select('produto_id,fornecedor_id').eq('empresa_id',empresaId).eq('codigo_fornecedor',t).order('id').range(i,i+499).abortSignal(sinal);
   if(r.error)throw Error(r.error.message);
   vinculos.push(...r.data);if(r.data.length<500)break;
  }
  if(!vinculos.length)return exatos.length?exatos:obter(porDescricao);
  const ids=[...new Set(vinculos.map(v=>v.produto_id))], fornecedores=[...new Set(vinculos.map(v=>v.fornecedor_id))];
  const [produtosF,nomes]=await Promise.all([
   Promise.all(Array.from({length:Math.ceil(ids.length/100)},(_,i)=>base().in('id',ids.slice(i*100,i*100+100)).abortSignal(sinal))),
   Promise.all(Array.from({length:Math.ceil(fornecedores.length/100)},(_,i)=>db.from('fornecedores').select('id,razao_social').eq('empresa_id',empresaId).in('id',fornecedores.slice(i*100,i*100+100)).abortSignal(sinal)))
  ]);
  for(const r of [...produtosF,...nomes])if(r.error)throw Error(r.error.message);
  const nomePorId=new Map(nomes.flatMap(r=>r.data||[]).map(f=>[f.id,f.razao_social]));
  const achados=new Map(exatos.map(p=>[p.id,{...p,fornecedores_busca:[] as string[]}]));
  for(const p of produtosF.flatMap(r=>r.data||[]))achados.set(p.id,{
   ...p,fornecedores_busca:[...new Set(vinculos.filter(v=>v.produto_id===p.id).map(v=>String(nomePorId.get(v.fornecedor_id)||'Fornecedor')))]
  });
  return [...achados.values()];
}


// A bipagem precisa consultar a identidade da variação antes de interpretar o código interno.
export async function identificarVariacaoPdv(db: SupabaseClient, empresaId: string, codigo: string) {
  const variacoes = await db.from('produto_variacoes')
    .select('id,produto_id,descricao,atributos,estoque_atual,ativo')
    .eq('empresa_id', empresaId)
    .eq('codigo_barras', codigo)
    .limit(2)
    .abortSignal(AbortSignal.timeout(15000));
  if (variacoes.error) throw Error(variacoes.error.message);
  if (!variacoes.data.length) return null;
  if (variacoes.data.length > 1) throw Error('Há mais de uma variação com este código de barras.');

  const variacao = variacoes.data[0];
  const produto = await db.from('produtos').select('codigo,descricao,preco_custo,preco_venda,ativo')
    .eq('empresa_id', empresaId).eq('id', variacao.produto_id)
    .abortSignal(AbortSignal.timeout(15000)).maybeSingle();
  if (produto.error) throw Error(produto.error.message);
  const descricao = variacao.descricao || Object.entries(variacao.atributos ?? {})
    .map(([nome, valor]) => nome + ': ' + valor).join(' · ');
  return {
    id: variacao.id as string,
    produto_principal_id: variacao.produto_id as string,
    codigo: Number(produto.data?.codigo ?? 0),
    codigo_barras: codigo,
    descricao: [produto.data?.descricao, descricao].filter(Boolean).join(' · ') || 'Variação',
    estoque_atual: Number(variacao.estoque_atual ?? 0),
    preco_venda: Number(produto.data?.preco_venda ?? 0),
    preco_custo: produto.data?.preco_custo ?? null,
    ativo: Boolean(variacao.ativo && produto.data?.ativo),
  };
}
