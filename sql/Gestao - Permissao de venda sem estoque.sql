begin;
alter table public.evolux_configuracoes_vendas
  add column if not exists vendedores_sem_estoque uuid[] not null default '{}',
  add column if not exists autorizado_por uuid;
alter table public.evolux_autorizacoes_remotas
  add column if not exists por_configuracao boolean not null default false;

create or replace function public.evolux_validar_saida_por_configuracao()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists (
    select 1 from public.evolux_autorizacoes_remotas a
    where a.id=new.autorizacao_id and a.empresa_id=new.empresa_id and a.por_configuracao
    and not exists (
      select 1 from public.evolux_configuracoes_vendas c
      where c.empresa_id=a.empresa_id and c.permitir_sem_estoque
      and a.operador_id=any(c.vendedores_sem_estoque)
    )
  ) then
    raise exception 'O vendedor não tem mais permissão para vender sem estoque.';
  end if;
  return new;
end;
$$;
revoke all on function public.evolux_validar_saida_por_configuracao() from public, anon, authenticated;
drop trigger if exists evolux_validar_saida_por_configuracao on public.evolux_estoque_saida_autorizada;
create trigger evolux_validar_saida_por_configuracao before insert on public.evolux_estoque_saida_autorizada
for each row execute function public.evolux_validar_saida_por_configuracao();
notify pgrst,'reload schema';
commit;
