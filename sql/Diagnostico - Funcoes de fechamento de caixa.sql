-- Somente leitura: copie o resultado para análise antes de liberar recebimentos.
SELECT p.oid::regprocedure AS assinatura, pg_get_functiondef(p.oid) AS definicao
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND (p.proname ILIKE '%caixa%' OR p.proname ILIKE '%financeiro%') AND p.prokind='f'
ORDER BY p.proname;
