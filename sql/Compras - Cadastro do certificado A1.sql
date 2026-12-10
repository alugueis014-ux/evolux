begin;
create table if not exists public.evolux_sefaz_certificados (
  empresa_id uuid primary key references public.empresas(id) on delete cascade,
  cnpj text not null check (cnpj ~ '^[0-9]{14}$'),
  uf text not null check (uf ~ '^[0-9]{2}$'),
  segredo text not null,
  atualizado_em timestamptz not null default now()
);
alter table public.evolux_sefaz_certificados enable row level security;
revoke all on public.evolux_sefaz_certificados from public, anon, authenticated;
grant select, insert, update on public.evolux_sefaz_certificados to service_role;
notify pgrst, 'reload schema';
commit;
