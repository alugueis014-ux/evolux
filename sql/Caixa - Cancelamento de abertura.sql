begin;

create table if not exists public.evolux_caixa_aberturas_canceladas (
  turno_id uuid primary key references public.caixa_turnos(id),
  empresa_id uuid not null,
  funcionario_id uuid not null,
  usuario_auth_id uuid not null,
  motivo text not null check (length(btrim(motivo)) between 5 and 1000),
  criado_em timestamptz not null default now()
);
create index if not exists evolux_caixa_aberturas_canceladas_empresa_data
  on public.evolux_caixa_aberturas_canceladas(empresa_id, criado_em desc);
alter table public.evolux_caixa_aberturas_canceladas enable row level security;
revoke all on public.evolux_caixa_aberturas_canceladas from public, anon, authenticated;
grant select on public.evolux_caixa_aberturas_canceladas to service_role;
-- A linha do tempo exibe somente os campos necessários do livro do turno.
grant select (id, empresa_id, caixa_turno_id, tipo, valor, criado_em) on public.caixa_movimentacoes to service_role;

create or replace function public.evolux_cancelar_abertura_caixa(
  p_turno_id uuid, p_empresa_id uuid, p_funcionario_id uuid, p_usuario_auth_id uuid, p_motivo text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_turno public.caixa_turnos%rowtype;
  v_papel text;
begin
  if length(coalesce(btrim(p_motivo), '')) not between 5 and 1000 then raise exception 'Informe o motivo do cancelamento.'; end if;

  select f.papel into v_papel from public.evolux_funcionarios f
  where f.id=p_funcionario_id and f.empresa_id=p_empresa_id and f.ativo;
  if not found or not exists(select 1 from public.empresa_usuarios eu
    where eu.empresa_id=p_empresa_id and eu.usuario_id=p_usuario_auth_id) then
    raise exception 'Usuário ou funcionário não autorizado.';
  end if;

  select t.* into v_turno from public.caixa_turnos t
  where t.id=p_turno_id and t.empresa_id=p_empresa_id for update;
  if not found or (v_papel <> 'administrador' and v_turno.funcionario_id is distinct from p_funcionario_id) then
    raise exception 'Turno indisponível para este funcionário.';
  end if;
  if exists(select 1 from public.evolux_caixa_aberturas_canceladas a where a.turno_id=p_turno_id) then return; end if;

  if v_turno.situacao <> 'aberto' or v_turno.fechado_em is not null then raise exception 'O turno não está aberto.'; end if;
  if exists(select 1 from public.vendas v where v.caixa_turno_id=p_turno_id)
     or exists(select 1 from public.caixa_movimentacoes m where m.caixa_turno_id=p_turno_id)
     or exists(select 1 from public.evolux_crediario_recebimentos c where c.caixa_turno_id=p_turno_id)
     or exists(select 1 from public.troca_pagamentos_diferenca p where p.caixa_turno_id=p_turno_id)
     or exists(select 1 from public.troca_reembolsos r where r.caixa_turno_id=p_turno_id)
     or exists(select 1 from public.evolux_caixa_revisoes r where r.caixa_turno_id=p_turno_id)
     or exists(select 1 from public.caixa_fechamentos f where f.caixa_turno_id=p_turno_id) then
    raise exception 'O turno já possui movimentação ou conferência. Utilize o fechamento normal.';
  end if;

  insert into public.evolux_caixa_aberturas_canceladas(turno_id,empresa_id,funcionario_id,usuario_auth_id,motivo)
  values(p_turno_id,p_empresa_id,p_funcionario_id,p_usuario_auth_id,btrim(p_motivo));
  update public.caixa_turnos set situacao='fechado',fechado_em=now() where id=p_turno_id;
end;
$$;
revoke all on function public.evolux_cancelar_abertura_caixa(uuid,uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.evolux_cancelar_abertura_caixa(uuid,uuid,uuid,uuid,text) to service_role;

create or replace function public.evolux_proteger_turno_cancelado()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.caixa_turno_id is null then return new; end if;
  if tg_op='UPDATE' then
    if new.caixa_turno_id is not distinct from old.caixa_turno_id then return new; end if;
  end if;
  perform 1 from public.caixa_turnos t where t.id=new.caixa_turno_id for key share;
  if exists(select 1 from public.evolux_caixa_aberturas_canceladas a where a.turno_id=new.caixa_turno_id) then
    raise exception 'A abertura deste turno foi cancelada.';
  end if;
  return new;
end;
$$;
revoke all on function public.evolux_proteger_turno_cancelado() from public, anon, authenticated;

do $$
declare tabela text;
begin
  foreach tabela in array array['vendas','caixa_movimentacoes','evolux_crediario_recebimentos','troca_pagamentos_diferenca','troca_reembolsos','evolux_caixa_revisoes','caixa_fechamentos'] loop
    execute format('drop trigger if exists evolux_proteger_turno_cancelado on public.%I',tabela);
    execute format('create trigger evolux_proteger_turno_cancelado before insert or update of caixa_turno_id on public.%I for each row execute function public.evolux_proteger_turno_cancelado()',tabela);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
commit;
