-- EVOLUX — Desempenho: índices de apoio às consultas mais frequentes
-- NÃO foi executado em nenhum banco. Rode primeiro em um ambiente de teste.
-- O esquema base (tabelas, RLS, RPCs) não veio no projeto enviado; por isso:
--   1) rode a consulta de diagnóstico abaixo e veja o que já existe;
--   2) todos os comandos usam IF NOT EXISTS; os nomes de colunas vêm do código TypeScript.
-- Cada CREATE INDEX CONCURRENTLY deve ser executado SOZINHO (não funciona dentro de
-- transação nem junto com outros comandos no mesmo envio do SQL Editor).
-- Não altera dados, não mexe em RLS e não concede permissões.

-- ===== 0. Diagnóstico: índices atuais das tabelas envolvidas =====
SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN ('produtos','vendas','venda_itens','venda_pagamentos','empresa_usuarios','caixa_turnos','evolux_funcionarios')
ORDER BY tablename, indexname;

-- ===== 1. Catálogo do PDV =====
-- Finalidade: a consulta paginada do catálogo filtra empresa_id + ativo e ordena por descricao, id.
-- Com o índice, o banco devolve cada página já ordenada, sem ordenar milhares de linhas a cada recarga.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_produtos_catalogo_pdv
  ON public.produtos (empresa_id, descricao, id) WHERE ativo;

-- ===== 2. Vínculo usuário/empresa =====
-- Finalidade: toda rota de API e a abertura do PDV consultam empresa_usuarios só por usuario_id.
-- Se a chave primária for (empresa_id, usuario_id), essa busca não é coberta. Confira no diagnóstico.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_empresa_usuarios_usuario
  ON public.empresa_usuarios (usuario_id);

-- ===== 3. Vendas do turno (resumo e fechamento de caixa) =====
-- Finalidade: a rota do caixa lista as vendas concluídas de um turno, paginando por id.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_vendas_turno_concluidas
  ON public.vendas (empresa_id, caixa_turno_id, id) WHERE situacao = 'concluida';

-- ===== 4. Vendas por período (relatórios, histórico, vendas do dia) =====
-- Finalidade: filtros por empresa, situação e data, mais recentes primeiro.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_vendas_empresa_situacao_data
  ON public.vendas (empresa_id, situacao, criada_em DESC);

-- ===== 5. Itens e pagamentos de uma venda =====
-- Finalidade: detalhe da venda, troca, cancelamento e fechamento buscam itens e pagamentos por venda_id.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_venda_itens_venda
  ON public.venda_itens (venda_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_venda_pagamentos_venda
  ON public.venda_pagamentos (venda_id);

-- ===== 6. Troca de mercadoria: localizar vendas que contêm um produto =====
-- Finalidade: a busca de troca consulta venda_itens por produto_id.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_venda_itens_produto
  ON public.venda_itens (produto_id);

-- ===== 7. Depois de criar: atualizar estatísticas =====
-- ANALYZE public.produtos; ANALYZE public.vendas; ANALYZE public.venda_itens; ANALYZE public.venda_pagamentos;

-- ===== Reversão (se algum índice não trouxer ganho) =====
-- DROP INDEX CONCURRENTLY IF EXISTS public.idx_produtos_catalogo_pdv;  (e assim por diante, pelo nome)
