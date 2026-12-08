begin;

create index if not exists evolux_produtos_descricao_busca
  on public.produtos (empresa_id, lower(regexp_replace(btrim(descricao), '[[:space:]]+', ' ', 'g')));

create or replace function public.evolux_validar_descricao_produto()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_descricao text := lower(regexp_replace(btrim(new.descricao), '[[:space:]]+', ' ', 'g'));
begin
  if tg_op = 'UPDATE' then
    if new.empresa_id = old.empresa_id and v_descricao is not distinct from
      lower(regexp_replace(btrim(old.descricao), '[[:space:]]+', ' ', 'g')) then
      return new;
    end if;
  end if;
  if nullif(v_descricao, '') is null then return new; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('descricao-produto:' || new.empresa_id::text || ':' || v_descricao, 0));
  if exists (select 1 from public.produtos p where p.empresa_id = new.empresa_id
      and p.id is distinct from new.id
      and lower(regexp_replace(btrim(p.descricao), '[[:space:]]+', ' ', 'g')) = v_descricao) then
    raise exception 'Já existe um produto com esta descrição na empresa.'
      using errcode = '23505', detail = 'produto_descricao';
  end if;
  return new;
end;
$$;

revoke all on function public.evolux_validar_descricao_produto() from public, anon, authenticated;
drop trigger if exists evolux_validar_descricao_produto on public.produtos;
create trigger evolux_validar_descricao_produto
  before insert or update of descricao, empresa_id on public.produtos
  for each row execute function public.evolux_validar_descricao_produto();

grant select (id, empresa_id, produto_id, created_at) on public.produto_ajustes_estoque to service_role;

notify pgrst, 'reload schema';
commit;
