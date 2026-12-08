begin;
create or replace function public.evolux_desvincular_item_fornecedor(
 p_empresa_id uuid, p_fornecedor_id uuid, p_codigo_fornecedor text,
 p_produto_id uuid, p_variacao_id uuid
) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists (
  select 1 from public.empresa_usuarios e
  where e.empresa_id=p_empresa_id and e.usuario_id=auth.uid()
 ) then
  raise exception 'Acesso restrito.';
 end if;

 delete from public.produto_fornecedor_vinculos v
 where v.empresa_id=p_empresa_id and v.fornecedor_id=p_fornecedor_id
   and v.codigo_fornecedor=p_codigo_fornecedor and v.produto_id=p_produto_id
   and v.variacao_id is not distinct from p_variacao_id;
 return found;
end;
$$;
revoke all on function public.evolux_desvincular_item_fornecedor(uuid,uuid,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.evolux_desvincular_item_fornecedor(uuid,uuid,text,uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
