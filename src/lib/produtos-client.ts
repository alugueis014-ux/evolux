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
export async function pesquisarProdutos(db: SupabaseClient, empresaId: string, termo: string, ativos = true, limite = 50) {
  const t = termo.trim();
  if (!t) return [];
  const campos = 'id,codigo,codigo_barras,descricao,preco_custo,preco_custo_st,preco_venda,estoque_atual,ativo';
  const base = () => { const q = db.from('produtos').select(campos).eq('empresa_id', empresaId); return ativos ? q.eq('ativo', true) : q; };
  const literal = (v: string) => '"' + v.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  const numero = /^\d+$/.test(t) && Number.isSafeInteger(Number(t)) && Number(t)<=2147483647;
  const exatos = await base().or('codigo_barras.eq.'+literal(t)+(numero?',codigo.eq.'+Number(t):'')).limit(limite).abortSignal(AbortSignal.timeout(15000));
  if(exatos.error) throw Error(exatos.error.message);
  if(exatos.data?.length) return exatos.data;
  const r = await base().ilike('descricao','%'+t.replace(/[%_\\]/g,c=>'\\'+c)+'%').order('descricao').order('id').limit(limite).abortSignal(AbortSignal.timeout(15000));
  if(r.error) throw Error(r.error.message);
  return r.data || [];
}
