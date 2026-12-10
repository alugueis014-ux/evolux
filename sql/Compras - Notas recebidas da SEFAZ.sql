begin;
create table if not exists public.evolux_sefaz_consultas (
  empresa_id uuid primary key references public.empresas(id) on delete cascade,
  cnpj text not null,
  ult_nsu text not null default '000000000000000',
  proxima_consulta timestamptz not null default '-infinity',
  ultima_consulta timestamptz,
  situacao text
);
create table if not exists public.evolux_sefaz_notas (
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  chave text not null,
  fornecedor text not null,
  emissao text,
  valor numeric,
  xml text,
  primary key (empresa_id,chave)
);
alter table public.evolux_sefaz_consultas enable row level security;
alter table public.evolux_sefaz_notas
  add column if not exists xml_disponivel boolean generated always as (xml is not null) stored;
alter table public.evolux_sefaz_notas enable row level security;
revoke all on public.evolux_sefaz_consultas, public.evolux_sefaz_notas from public,anon,authenticated;
grant select,insert,update on public.evolux_sefaz_consultas, public.evolux_sefaz_notas to service_role;
notify pgrst, 'reload schema';
commit;
