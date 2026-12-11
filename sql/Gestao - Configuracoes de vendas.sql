begin;
create table if not exists public.evolux_configuracoes_vendas (
  empresa_id uuid primary key references public.empresas(id) on delete cascade,
  permitir_sem_estoque boolean not null default true,
  desconto_maximo numeric(5,2) not null default 100 check (desconto_maximo between 0 and 100)
);
alter table public.evolux_configuracoes_vendas
  add column if not exists vendedores_remocao uuid[] not null default '{}';
alter table public.evolux_configuracoes_vendas enable row level security;
revoke all on public.evolux_configuracoes_vendas from public, anon, authenticated;
grant select, insert, update on public.evolux_configuracoes_vendas to service_role;

create or replace function public.evolux_aplicar_configuracoes_vendas()
returns trigger language plpgsql security definer set search_path='' as $$
declare regras public.evolux_configuracoes_vendas%rowtype;
begin
  select * into regras from public.evolux_configuracoes_vendas where empresa_id=new.empresa_id;
  if tg_table_name='evolux_estoque_saida_autorizada' then
    if regras.permitir_sem_estoque is false then
      raise exception 'Venda sem estoque desativada nas configurações da empresa.';
    end if;
  elsif new.situacao='concluida' and new.desconto > round(new.subtotal * coalesce(regras.desconto_maximo,100)/100,2) then
    raise exception 'Desconto acima do limite de %%% configurado pela empresa.', regras.desconto_maximo;
  end if;
  return new;
end;
$$;
revoke all on function public.evolux_aplicar_configuracoes_vendas() from public, anon, authenticated;
drop trigger if exists evolux_limitar_desconto_venda on public.vendas;
create trigger evolux_limitar_desconto_venda before insert or update of desconto, subtotal
on public.vendas for each row execute function public.evolux_aplicar_configuracoes_vendas();
drop trigger if exists evolux_configurar_saida_autorizada on public.evolux_estoque_saida_autorizada;
create trigger evolux_configurar_saida_autorizada before insert
on public.evolux_estoque_saida_autorizada for each row execute function public.evolux_aplicar_configuracoes_vendas();
notify pgrst,'reload schema';
commit;
