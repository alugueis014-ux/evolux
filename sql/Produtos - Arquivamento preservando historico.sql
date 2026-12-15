begin;

-- Separa produtos fora de uso dos inativos que ainda fazem parte do cadastro.
-- O produto continua no banco para preservar vendas, notas e movimentações.
alter table public.produtos
  add column if not exists arquivado_em timestamptz,
  add column if not exists ativo_antes_arquivo boolean;

grant select (id, empresa_id, ativo, arquivado_em, ativo_antes_arquivo)
  on public.produtos to service_role;
grant update (ativo, arquivado_em, ativo_antes_arquivo)
  on public.produtos to service_role;
grant select (arquivado_em) on public.produtos to authenticated;

notify pgrst, 'reload schema';
commit;
