begin;

create table if not exists public.evolux_banco_destino_pdv (
 empresa_id uuid primary key,
 banco_id uuid not null,
 operador_id uuid not null references public.evolux_funcionarios(id),
 vigente_desde timestamptz not null default now(),
 foreign key (empresa_id,banco_id) references public.evolux_bancos(empresa_id,id)
);

create table if not exists public.evolux_banco_recebiveis_pdv (
 pagamento_id uuid primary key references public.venda_pagamentos(id),
 empresa_id uuid not null,
 banco_id uuid not null,
 venda_id uuid not null references public.vendas(id),
 venda_numero bigint not null,
 forma text not null check (forma in ('pix','debito','credito')),
 previsto_em date not null,
 bruto numeric(14,2) not null check (bruto>0),
 liquido_previsto numeric(14,2),
 movimento_id uuid references public.evolux_banco_movimentos(id),
 confirmado_em timestamptz,
 confirmado_por uuid references public.evolux_funcionarios(id),
 referencia text,
 cancelado_em timestamptz,
 foreign key (empresa_id,banco_id) references public.evolux_bancos(empresa_id,id)
);
create index if not exists ev_banco_recebiveis_pdv_empresa_data on public.evolux_banco_recebiveis_pdv(empresa_id,banco_id,previsto_em);
create index if not exists ev_banco_recebiveis_pdv_venda on public.evolux_banco_recebiveis_pdv(venda_id);
alter table public.evolux_banco_destino_pdv enable row level security;
alter table public.evolux_banco_recebiveis_pdv enable row level security;
revoke all on public.evolux_banco_destino_pdv,public.evolux_banco_recebiveis_pdv from public,anon,authenticated,service_role;
grant select on public.evolux_banco_destino_pdv,public.evolux_banco_recebiveis_pdv to service_role;

create or replace function public.evolux_banco_pdv_operacao(p_empresa uuid,p_operador uuid,p_acao text,p_dados jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
 b public.evolux_bancos%rowtype;
 r public.evolux_banco_recebiveis_pdv%rowtype;
 v_conta_id uuid:=nullif(p_dados->>'banco_id','')::uuid;
 hoje date:=(now() at time zone 'America/Sao_Paulo')::date;
 dt date;
 valor numeric;
 id_mov uuid;
 ref text:=nullif(btrim(p_dados->>'referencia'),'');
begin
 if not exists(select 1 from public.evolux_funcionarios f where f.id=p_operador and f.empresa_id=p_empresa and f.ativo and f.papel='administrador') then
  raise exception 'Acesso restrito à administração.';
 end if;
 if p_acao='editar' then
  if nullif(btrim(p_dados->>'nome'),'') is null or p_dados->>'tipo' not in ('caixa físico','corrente','digital','poupança') or p_dados->>'tipo' is null
   or length(p_dados->>'nome')>160 or coalesce(p_dados->>'agencia','') !~ '^[0-9]{0,20}(-[0-9A-Z]{1,2})?$' or coalesce(p_dados->>'conta','') !~ '^[0-9]{0,20}(-[0-9A-Z]{1,2})?$' then
   raise exception 'Confira a identificação e o tipo da conta.';
  end if;
  select * into b from public.evolux_bancos a where a.empresa_id=p_empresa and a.id=v_conta_id for update;
  if not found then raise exception 'Conta indisponível.'; end if;
  if p_dados->>'tipo'='caixa físico' and exists(select 1 from public.evolux_banco_destino_pdv d where d.empresa_id=p_empresa and d.banco_id=v_conta_id) then
   raise exception 'Altere a conta de recebimento do PDV antes de mudar o tipo.';
  end if;
  update public.evolux_bancos set nome=btrim(p_dados->>'nome'),agencia=coalesce(p_dados->>'agencia',''),conta=coalesce(p_dados->>'conta',''),tipo=p_dados->>'tipo' where id=b.id and empresa_id=p_empresa;
 elsif p_acao='destino_pdv' then
  if v_conta_id is null then delete from public.evolux_banco_destino_pdv where empresa_id=p_empresa;return;end if;
  select * into b from public.evolux_bancos a where a.empresa_id=p_empresa and a.id=v_conta_id and a.ativo and a.tipo<>'caixa físico' and a.data_inicial<=hoje for update;
  if not found then raise exception 'Selecione uma conta bancária ativa com data inicial válida.'; end if;
  insert into public.evolux_banco_destino_pdv(empresa_id,banco_id,operador_id)
  values(p_empresa,v_conta_id,p_operador) on conflict (empresa_id) do update
  set banco_id=excluded.banco_id,operador_id=excluded.operador_id,vigente_desde=excluded.vigente_desde
  where public.evolux_banco_destino_pdv.banco_id is distinct from excluded.banco_id;
 elsif p_acao='confirmar_repasse_pdv' then
  select * into r from public.evolux_banco_recebiveis_pdv a where a.empresa_id=p_empresa and a.pagamento_id=(p_dados->>'pagamento_id')::uuid for update;
  if not found or r.forma='pix' or r.cancelado_em is not null then raise exception 'Repasse indisponível para confirmação.'; end if;
  if r.confirmado_em is not null then return; end if;
  dt:=(p_dados->>'data')::date;
  valor:=(p_dados->>'valor')::numeric;
  if dt is null or dt<r.previsto_em or dt>hoje or valor is null or valor<0 or valor>r.bruto or valor<>round(valor,2) or length(coalesce(ref,''))>160 then
   raise exception 'Confira a data e o valor líquido do repasse.';
  end if;
  if valor>0 then
   insert into public.evolux_banco_movimentos(empresa_id,banco_id,operador_id,data,descricao,valor)
   values(p_empresa,r.banco_id,p_operador,dt,'Repasse de '||case r.forma when 'credito' then 'crédito' else 'débito' end||' · Venda nº '||r.venda_numero,valor)
   returning id into id_mov;
  end if;
  update public.evolux_banco_recebiveis_pdv set confirmado_em=now(),confirmado_por=p_operador,referencia=ref,movimento_id=id_mov
   where pagamento_id=r.pagamento_id;
 else raise exception 'Operação inválida.';
 end if;
end;
$$;

create or replace function public.evolux_banco_pdv_capturar()
returns trigger language plpgsql security definer set search_path='' as $$
declare
 v public.vendas%rowtype;
 cfg public.evolux_banco_destino_pdv%rowtype;
 p record;
 operador uuid;
 dia date;
 fatia text;
 liquido numeric;
 id_mov uuid;
begin
 if TG_TABLE_NAME='vendas' then
  select * into v from public.vendas where id=new.id;
 else
  select * into v from public.vendas where id=new.venda_id;
 end if;
 if not found then return null; end if;
 if v.situacao='cancelada' then
  update public.evolux_banco_recebiveis_pdv set cancelado_em=now() where venda_id=v.id and cancelado_em is null;
  return null;
 end if;
 if v.situacao<>'concluida' then return null; end if;
 select d.* into cfg from public.evolux_banco_destino_pdv d
 join public.evolux_bancos b on b.id=d.banco_id and b.empresa_id=d.empresa_id and b.ativo
 where d.empresa_id=v.empresa_id and v.criada_em>=d.vigente_desde;
 if not found then return null; end if;
 select t.funcionario_id into operador from public.caixa_turnos t
 where t.id=v.caixa_turno_id and t.empresa_id=v.empresa_id;
 operador:=coalesce(operador,cfg.operador_id);
 dia:=(v.criada_em at time zone 'America/Sao_Paulo')::date;
 for p in select * from public.venda_pagamentos
   where venda_id=v.id and valor>0 and (forma='pix' or (forma='cartao' and modalidade in ('debito','credito')))
 loop
  fatia:=case when p.forma='pix' then 'pix' else p.modalidade end;
  liquido:=case when fatia='pix' then p.valor else coalesce(p.valor_liquido,p.valor-p.taxa_valor) end;
  if liquido<0 or liquido>p.valor then liquido:=null; end if;
  insert into public.evolux_banco_recebiveis_pdv(pagamento_id,empresa_id,banco_id,venda_id,venda_numero,forma,previsto_em,bruto,liquido_previsto)
   values(p.id,v.empresa_id,cfg.banco_id,v.id,v.numero,fatia,dia+case when fatia='pix' then 0 else 1 end,p.valor,liquido)
   on conflict (pagamento_id) do nothing;
  if found and fatia='pix' then
   insert into public.evolux_banco_movimentos(empresa_id,banco_id,operador_id,data,descricao,valor)
   values(v.empresa_id,cfg.banco_id,operador,dia,'Pix do PDV · Venda nº '||v.numero,p.valor) returning id into id_mov;
   update public.evolux_banco_recebiveis_pdv set movimento_id=id_mov,confirmado_em=now(),confirmado_por=operador
    where pagamento_id=p.id;
  end if;
 end loop;
 return null;
end;
$$;

drop trigger if exists ev_banco_pdv_venda on public.vendas;
create constraint trigger ev_banco_pdv_venda after insert or update of situacao on public.vendas
 deferrable initially deferred for each row execute function public.evolux_banco_pdv_capturar();
drop trigger if exists ev_banco_pdv_pagamento on public.venda_pagamentos;
create constraint trigger ev_banco_pdv_pagamento after insert on public.venda_pagamentos
 deferrable initially deferred for each row execute function public.evolux_banco_pdv_capturar();

revoke all on function public.evolux_banco_pdv_operacao(uuid,uuid,text,jsonb), public.evolux_banco_pdv_capturar() from public,anon,authenticated,service_role;
grant execute on function public.evolux_banco_pdv_operacao(uuid,uuid,text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
