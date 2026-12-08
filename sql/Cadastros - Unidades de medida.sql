begin;
create table if not exists public.evolux_unidades_medida(
 empresa_id uuid not null references public.empresas(id),
 sigla text not null check(sigla ~ '^[A-Z0-9]{1,12}$'),
 descricao text not null check(length(btrim(descricao)) between 1 and 80),
 fator integer not null check(fator between 1 and 100000),
 primary key(empresa_id,sigla)
);
alter table public.evolux_unidades_medida enable row level security;
revoke all on public.evolux_unidades_medida from public,anon,authenticated;
grant select on public.evolux_unidades_medida to authenticated,service_role;
grant insert,update on public.evolux_unidades_medida to service_role;
drop policy if exists evolux_unidades_leitura on public.evolux_unidades_medida;
create policy evolux_unidades_leitura on public.evolux_unidades_medida for select to authenticated using (
 exists(select 1 from public.empresa_usuarios e where e.empresa_id=evolux_unidades_medida.empresa_id and e.usuario_id=auth.uid())
);
notify pgrst,'reload schema';
commit;
