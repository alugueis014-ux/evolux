begin;
create table if not exists public.evolux_receitas (
 id uuid primary key, empresa_id uuid not null, funcionario_id uuid not null,
 descricao text not null, categoria text not null, data date not null,
 forma text not null check (forma in ('dinheiro','pix','transferencia')),
 valor numeric(14,2) not null check (valor>0), natureza text not null check (natureza in ('receita','conciliar')),
 observacoes text, criado_em timestamptz not null default now(), cancelado_em timestamptz,
 cancelado_por uuid, motivo_cancelamento text
);
alter table public.evolux_receitas enable row level security;
revoke all on public.evolux_receitas from public, anon, authenticated;
grant select,insert,update on public.evolux_receitas to service_role;
create index if not exists evolux_receitas_empresa_data on public.evolux_receitas(empresa_id,data);
commit;
