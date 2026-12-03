SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN ('produtos','vendas','venda_itens','venda_pagamentos','empresa_usuarios','caixa_turnos','evolux_funcionarios')
ORDER BY tablename, indexname;
