-- Executar no ambiente de teste. A função existente valida empresa, produto e saldo.
begin;
alter function public.evolux_registrar_lote_validade(uuid,uuid,text,date,numeric) security definer;
alter function public.evolux_registrar_lote_validade(uuid,uuid,text,date,numeric) set search_path = pg_catalog, public;
revoke all on function public.evolux_registrar_lote_validade(uuid,uuid,text,date,numeric) from public, anon, authenticated;
grant execute on function public.evolux_registrar_lote_validade(uuid,uuid,text,date,numeric) to service_role;
commit;
