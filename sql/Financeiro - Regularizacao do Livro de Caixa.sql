begin;

create table if not exists public.evolux_livro_turnos_retirados (
  fechamento_id uuid primary key references public.caixa_fechamentos(id),
  empresa_id uuid not null,
  funcionario_id uuid not null,
  usuario_auth_id uuid not null,
  motivo text not null,
  criado_em timestamptz not null default now()
);

create table if not exists public.evolux_livro_cartoes_regularizados (
  pagamento_id text primary key,
  empresa_id uuid not null,
  funcionario_id uuid not null,
  usuario_auth_id uuid not null,
  valor_bruto numeric(14,2) not null,
  valor_liquido numeric(14,2) not null check (valor_liquido between 0 and valor_bruto),
  motivo text not null,
  criado_em timestamptz not null default now()
);

alter table public.evolux_livro_turnos_retirados enable row level security;
alter table public.evolux_livro_cartoes_regularizados enable row level security;
revoke all on public.evolux_livro_turnos_retirados, public.evolux_livro_cartoes_regularizados from public, anon, authenticated, service_role;
grant select on public.evolux_livro_turnos_retirados, public.evolux_livro_cartoes_regularizados to service_role;

create or replace function public.evolux_livro_pode_retirar(p_empresa uuid, p_fechamento uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.caixa_fechamentos f
    join public.caixa_turnos t on t.id=f.caixa_turno_id and t.empresa_id=f.empresa_id
    where f.id=p_fechamento and f.empresa_id=p_empresa and f.reaberto_em is null
      and f.diferenca=0 and t.situacao='fechado'
      and exists (select 1 from public.evolux_caixa_revisoes r where r.caixa_turno_id=t.id and r.empresa_id=p_empresa and r.status='aprovado' and r.pix=0 and r.cartao=0)
      and not exists (
        select 1 from public.vendas v where v.caixa_turno_id=t.id
        and (v.situacao is distinct from 'cancelada' or not exists (
          select 1 from public.venda_cancelamentos c
          where c.venda_id=v.id and c.empresa_id=p_empresa and c.situacao_estorno='realizado'
        ))
      )
      and not exists (select 1 from public.caixa_movimentacoes m where m.caixa_turno_id=t.id)
      and not exists (select 1 from public.evolux_crediario_recebimentos c where c.caixa_turno_id=t.id)
      and not exists (select 1 from public.troca_pagamentos_diferenca p where p.caixa_turno_id=t.id)
      and not exists (select 1 from public.troca_reembolsos r where r.caixa_turno_id=t.id)
  );
$$;

create or replace function public.evolux_livro_regularizar(
  p_empresa uuid, p_funcionario uuid, p_usuario uuid, p_acao text,
  p_id text, p_motivo text, p_liquido numeric
) returns void language plpgsql security definer set search_path = '' as $$
declare
  pagamento public.venda_pagamentos%rowtype;
begin
  if not exists (select 1 from public.evolux_funcionarios f where f.id=p_funcionario and f.empresa_id=p_empresa and f.ativo and f.papel='administrador')
    or not exists (select 1 from public.empresa_usuarios eu where eu.empresa_id=p_empresa and eu.usuario_id=p_usuario) then
    raise exception 'Acesso restrito.';
  end if;
  if length(coalesce(btrim(p_motivo), '')) not between 5 and 500 then
    raise exception 'Informe uma referência ou motivo de 5 a 500 caracteres.';
  end if;

  if p_acao='retirar' then
    perform t.id from public.caixa_turnos t join public.caixa_fechamentos f on f.caixa_turno_id=t.id
    where f.id=p_id::uuid and f.empresa_id=p_empresa and t.empresa_id=p_empresa for update of t, f;
    if not found or not public.evolux_livro_pode_retirar(p_empresa, p_id::uuid) then
      raise exception 'Só é possível retirar um fechamento aprovado sem movimentação ou diferença de caixa.';
    end if;
    insert into public.evolux_livro_turnos_retirados(fechamento_id,empresa_id,funcionario_id,usuario_auth_id,motivo)
    values(p_id::uuid,p_empresa,p_funcionario,p_usuario,btrim(p_motivo))
    on conflict (fechamento_id) do nothing;
  elsif p_acao='cartao' then
    select p.* into pagamento from public.venda_pagamentos p
    join public.vendas v on v.id=p.venda_id
    join public.caixa_turnos t on t.id=v.caixa_turno_id and t.empresa_id=v.empresa_id
    where p.id::text=p_id and v.empresa_id=p_empresa and v.situacao='concluida'
      and p.forma='cartao' and p.modalidade in ('debito','credito') and t.situacao='fechado'
      and exists (select 1 from public.caixa_fechamentos f where f.caixa_turno_id=t.id and f.empresa_id=p_empresa and f.reaberto_em is null)
      and exists (select 1 from public.evolux_caixa_revisoes r where r.caixa_turno_id=t.id and r.empresa_id=p_empresa and r.status='aprovado')
    for update of p for share of t, v;
    if not found then raise exception 'Pagamento indisponível para conferência.'; end if;
    if pagamento.taxa_valor is not null or pagamento.valor_liquido is not null
      or exists (select 1 from public.evolux_livro_cartoes_regularizados a where a.pagamento_id=p_id) then
      raise exception 'Este pagamento já foi conferido. Atualize o Livro de Caixa.';
    end if;
    if p_liquido is null or pagamento.valor is null or p_liquido < 0 or p_liquido > pagamento.valor or p_liquido <> round(p_liquido,2) then
      raise exception 'Informe um valor líquido válido, entre zero e o valor bruto.';
    end if;
    insert into public.evolux_livro_cartoes_regularizados(pagamento_id,empresa_id,funcionario_id,usuario_auth_id,valor_bruto,valor_liquido,motivo)
    values(p_id,p_empresa,p_funcionario,p_usuario,pagamento.valor,p_liquido,btrim(p_motivo));
  else
    raise exception 'Ação inválida.';
  end if;
end;
$$;

revoke all on function public.evolux_livro_pode_retirar(uuid,uuid), public.evolux_livro_regularizar(uuid,uuid,uuid,text,text,text,numeric) from public, anon, authenticated;
grant execute on function public.evolux_livro_pode_retirar(uuid,uuid), public.evolux_livro_regularizar(uuid,uuid,uuid,text,text,text,numeric) to service_role;
notify pgrst, 'reload schema';
commit;
