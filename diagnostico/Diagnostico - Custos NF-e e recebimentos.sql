-- Somente leitura. Não altera dados.
SELECT n.nspname AS esquema,p.oid::regprocedure::text AS assinatura,pg_get_functiondef(p.oid) AS definicao
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname IN ('public','evolux_private') AND p.prokind='f'
AND (p.proname ~* '(entrada_xml|produto_xml|vincular_item_fornecedor|receber_parcela|receber_crediario|resumo_caixa|finalizar_caixa|finalizar_venda|ajustar_estoque)');
SELECT table_name,column_name,data_type,is_nullable,column_default FROM information_schema.columns
WHERE table_schema='public' AND (table_name IN ('produtos','produto_movimentacoes','produto_fornecedor_vinculos','produto_variacoes','venda_itens','venda_pagamentos','evolux_crediario_recebimentos','formas_pagamento') OR table_name ~* '(nota|entrada|crediario|forma.*pagamento)') ORDER BY table_name,ordinal_position;
SELECT c.conrelid::regclass AS tabela,c.conname,pg_get_constraintdef(c.oid) AS definicao FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='public' AND (t.relname IN ('produtos','produto_movimentacoes','produto_fornecedor_vinculos','evolux_crediario_recebimentos','venda_pagamentos') OR t.relname ~* '(nota|entrada|forma.*pagamento)');
SELECT event_object_table,trigger_name,action_statement FROM information_schema.triggers WHERE trigger_schema='public' AND event_object_table IN ('produtos','produto_movimentacoes','venda_itens','evolux_crediario_recebimentos');
