begin;

-- A rota do estoque consulta estes campos no servidor após validar a sessão
-- e o vínculo da pessoa à empresa. Mantém a permissão restrita às colunas usadas.
grant select (id, empresa_id, codigo, descricao, codigo_barras, estoque_atual, preco_custo, preco_venda, ativo)
  on public.produtos to service_role;

notify pgrst, 'reload schema';
commit;
