begin;
create table if not exists public.evolux_dispositivos (
 id uuid primary key default gen_random_uuid(), empresa_id uuid not null, funcionario_id uuid not null, usuario_auth_id uuid not null,
 expira_em timestamptz not null, inscricao jsonb, ultimo_aviso date, criado_em timestamptz not null default now()
);
alter table public.evolux_dispositivos enable row level security;
revoke all on public.evolux_dispositivos from anon, authenticated;
grant select,insert,update,delete on public.evolux_dispositivos to service_role;
create index if not exists evolux_dispositivos_empresa_idx on public.evolux_dispositivos(empresa_id,funcionario_id);
commit;
