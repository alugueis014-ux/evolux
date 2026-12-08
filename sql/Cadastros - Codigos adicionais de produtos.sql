begin;

create table if not exists public.produto_eans_adicionais(
 empresa_id uuid not null,
 produto_id uuid not null references public.produtos(id),
 codigo_barras text not null check(codigo_barras ~ '^[0-9]{8,14}$' and codigo_barras !~ '^0+$'),
 criado_em timestamptz not null default now(),
 criado_por uuid not null,
 primary key(empresa_id,codigo_barras)
);
alter table public.produto_eans_adicionais enable row level security;
revoke all on public.produto_eans_adicionais from public, anon, authenticated;
grant select on public.produto_eans_adicionais to authenticated,service_role;
drop policy if exists produto_eans_empresa on public.produto_eans_adicionais;
create policy produto_eans_empresa on public.produto_eans_adicionais for select to authenticated using (
 exists(select 1 from public.empresa_usuarios e where e.empresa_id=produto_eans_adicionais.empresa_id and e.usuario_id=auth.uid())
);

create or replace function public.evolux_proteger_ean_adicional() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_ean text:=nullif(btrim(new.codigo_barras),'');
begin
 if v_ean is null then return new;end if;
 if tg_op='UPDATE' and old.empresa_id=new.empresa_id and btrim(old.codigo_barras) is not distinct from v_ean then return new;end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.empresa_id::text||':'||v_ean,0));
 if exists(select 1 from public.produto_eans_adicionais a where a.empresa_id=new.empresa_id and a.codigo_barras=v_ean) then
  raise exception 'Este código já está cadastrado como EAN adicional.';
 end if;
 return new;
end;$$;
drop trigger if exists ev_proteger_ean_adicional on public.produtos;
create trigger ev_proteger_ean_adicional before insert or update of codigo_barras,empresa_id on public.produtos for each row execute function public.evolux_proteger_ean_adicional();
drop trigger if exists ev_proteger_ean_adicional on public.produto_variacoes;
create trigger ev_proteger_ean_adicional before insert or update of codigo_barras,empresa_id on public.produto_variacoes for each row execute function public.evolux_proteger_ean_adicional();

create or replace function public.evolux_vincular_ean_adicional_xml(p_empresa_id uuid,p_fornecedor_id uuid,p_codigo_fornecedor text,p_produto_id uuid,p_ean text) returns void
language plpgsql security definer set search_path='' as $$
declare
 v_ean text:=nullif(btrim(p_ean),'');
 destino public.produtos%rowtype;
 outro text;
begin
 if auth.uid() is null or not exists(select 1 from public.empresa_usuarios e where e.empresa_id=p_empresa_id and e.usuario_id=auth.uid()) then raise exception 'Acesso restrito.';end if;
 if v_ean is null or v_ean !~ '^[0-9]{8,14}$' or v_ean ~ '^0+$' then raise exception 'EAN inválido.';end if;
 select * into destino from public.produtos p where p.empresa_id=p_empresa_id and p.id=p_produto_id and p.ativo for update;
 if not found or exists(select 1 from public.produto_variacoes v where v.empresa_id=p_empresa_id and v.produto_id=p_produto_id) then
  raise exception 'Selecione um produto ativo sem grade. Os códigos da grade são cadastrados na própria variação.';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_empresa_id::text||':'||v_ean,0));
 select nome into outro from (
  select p.descricao as nome from public.produtos p where p.empresa_id=p_empresa_id and p.id<>p_produto_id and btrim(p.codigo_barras)=v_ean
  union all select coalesce(v.descricao,'Variação') from public.produto_variacoes v where v.empresa_id=p_empresa_id and btrim(v.codigo_barras)=v_ean
  union all select p.descricao from public.produto_eans_adicionais a join public.produtos p on p.id=a.produto_id where a.empresa_id=p_empresa_id and a.produto_id<>p_produto_id and a.codigo_barras=v_ean
 ) conflitos limit 1;
 if found then raise exception 'EAN já vinculado a %.',outro;end if;
 perform public.evolux_vincular_item_fornecedor(p_empresa_id,p_fornecedor_id,p_codigo_fornecedor,p_produto_id,null);
 if btrim(destino.codigo_barras) is distinct from v_ean then
  insert into public.produto_eans_adicionais(empresa_id,produto_id,codigo_barras,criado_por)
  values(p_empresa_id,p_produto_id,v_ean,auth.uid()) on conflict (empresa_id,codigo_barras) do nothing;
 end if;
end;$$;
revoke all on function public.evolux_proteger_ean_adicional(),public.evolux_vincular_ean_adicional_xml(uuid,uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.evolux_vincular_ean_adicional_xml(uuid,uuid,text,uuid,text) to authenticated;

create or replace function public.evolux_excluir_produto_sem_uso(p_empresa uuid,p_produto uuid) returns void
language plpgsql security definer set search_path='' as $$
declare v_estoque numeric;
begin
 select p.estoque_atual into v_estoque from public.produtos p where p.id=p_produto and p.empresa_id=p_empresa for update;
 if not found then raise exception 'Produto não encontrado.';end if;
 if coalesce(v_estoque,0)<>0 then raise exception 'Produto com saldo em estoque.';end if;
 if exists(select 1 from public.produto_movimentacoes m where m.produto_id=p_produto)
  or exists(select 1 from public.produto_ajustes_estoque a where a.produto_id=p_produto)
  or exists(select 1 from public.venda_itens i where i.produto_id=p_produto)
  or exists(select 1 from public.venda_troca_itens i where i.produto_id=p_produto)
  or exists(select 1 from public.nfe_entrada_itens i where i.produto_id=p_produto) then
  raise exception 'Produto com histórico de estoque, venda, troca ou nota fiscal.';
 end if;
 if exists(select 1 from public.produto_variacoes v where v.produto_id=p_produto)
  or exists(select 1 from public.produto_fornecedor_vinculos v where v.produto_id=p_produto)
  or exists(select 1 from public.produto_eans_adicionais a where a.produto_id=p_produto) then
  raise exception 'Produto vinculado a uma grade, fornecedor ou EAN adicional.';
 end if;
 delete from public.produtos where id=p_produto and empresa_id=p_empresa;
exception when foreign_key_violation then raise exception 'Produto vinculado a outro registro do sistema.';
end;$$;
revoke all on function public.evolux_excluir_produto_sem_uso(uuid,uuid) from public,anon,authenticated;
grant execute on function public.evolux_excluir_produto_sem_uso(uuid,uuid) to service_role;

notify pgrst,'reload schema';
commit;
