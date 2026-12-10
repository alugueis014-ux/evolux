begin;

alter table public.evolux_banco_destino_pdv
 add column if not exists banco_debito_id uuid,
 add column if not exists debito_vigente_desde timestamptz;

do $$
begin
 if not exists(select 1 from pg_catalog.pg_constraint where conname='evolux_destino_debito_empresa_fk'
   and conrelid='public.evolux_banco_destino_pdv'::regclass) then
  alter table public.evolux_banco_destino_pdv add constraint evolux_destino_debito_empresa_fk
   foreign key (empresa_id,banco_debito_id) references public.evolux_bancos(empresa_id,id);
 end if;
end;
$$;

create or replace function public.evolux_configurar_destino_pdv(p_empresa uuid,p_operador uuid,p_dados jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
 pix uuid:=nullif(p_dados->>'banco_id','')::uuid;
 cartao uuid:=nullif(p_dados->>'banco_cartao_id','')::uuid;
 debito uuid:=nullif(p_dados->>'banco_debito_id','')::uuid;
 anterior public.evolux_banco_destino_pdv%rowtype;
 hoje date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
 if not exists(select 1 from public.evolux_funcionarios
  where id=p_operador and empresa_id=p_empresa and ativo and papel='administrador') then
  raise exception 'Acesso restrito à administração.';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('destino-pdv:'||p_empresa::text,0));
 select * into anterior from public.evolux_banco_destino_pdv where empresa_id=p_empresa;
 -- Interfaces anteriores podem omitir destinos que não editam.
 if not(p_dados ? 'banco_cartao_id') then cartao:=anterior.banco_cartao_id; end if;
 if not(p_dados ? 'banco_debito_id') then debito:=anterior.banco_debito_id; end if;
 if pix is null then cartao:=null; debito:=null; end if;
 perform id from public.evolux_bancos where empresa_id=p_empresa and id in (pix,cartao,debito) order by id for update;
 if cartao is not null and not exists(
  select 1 from public.evolux_bancos
  where empresa_id=p_empresa and id=cartao and ativo and tipo<>'caixa físico' and data_inicial<=hoje
 ) then
  raise exception 'Selecione uma conta bancária ativa para cartão de crédito.';
 end if;
 if debito is not null and not exists(
  select 1 from public.evolux_bancos
  where empresa_id=p_empresa and id=debito and ativo and tipo<>'caixa físico' and data_inicial<=hoje
 ) then
  raise exception 'Selecione uma conta bancária ativa para cartão de débito.';
 end if;
 perform public.evolux_banco_pdv_operacao(p_empresa,p_operador,'destino_pdv',p_dados);
 update public.evolux_banco_destino_pdv
 set banco_cartao_id=cartao,
     banco_debito_id=debito,
     debito_vigente_desde=case when coalesce(debito,cartao,pix)=coalesce(anterior.banco_debito_id,anterior.banco_cartao_id,anterior.banco_id)
       then coalesce(anterior.debito_vigente_desde,anterior.cartoes_vigente_desde,anterior.vigente_desde) else now() end,
     cartoes_vigente_desde=case when coalesce(cartao,pix)=coalesce(anterior.banco_cartao_id,anterior.banco_id)
       then coalesce(anterior.cartoes_vigente_desde,anterior.vigente_desde) else now() end,
     cartoes_automaticos=coalesce((p_dados->>'cartoes_automaticos')::boolean,anterior.cartoes_automaticos,false)
 where empresa_id=p_empresa;
end;
$$;

create or replace function public.evolux_proteger_destino_cartao()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.tipo='caixa físico' and old.tipo is distinct from new.tipo and exists(
  select 1 from public.evolux_banco_destino_pdv where empresa_id=new.empresa_id and (banco_cartao_id=new.id or banco_debito_id=new.id)
 ) then
  raise exception 'Altere o destino dos cartões antes de mudar esta conta para caixa físico.';
 end if;
 return new;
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
 destino uuid;
 inicio_vigencia timestamptz;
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
 select d.* into cfg from public.evolux_banco_destino_pdv d where d.empresa_id=v.empresa_id;
 if not found then return null; end if;
 select t.funcionario_id into operador from public.caixa_turnos t
 where t.id=v.caixa_turno_id and t.empresa_id=v.empresa_id;
 operador:=coalesce(operador,cfg.operador_id);
 dia:=(v.criada_em at time zone 'America/Sao_Paulo')::date;
 for p in select * from public.venda_pagamentos
   where venda_id=v.id and valor>0 and (forma='pix' or (forma='cartao' and modalidade in ('debito','credito')))
 loop
  fatia:=case when p.forma='pix' then 'pix' else p.modalidade end;
  destino:=case fatia
   when 'pix' then cfg.banco_id
   when 'credito' then coalesce(cfg.banco_cartao_id,cfg.banco_id)
   else coalesce(cfg.banco_debito_id,cfg.banco_cartao_id,cfg.banco_id)
  end;
  inicio_vigencia:=case fatia
   when 'pix' then cfg.vigente_desde
   when 'credito' then coalesce(cfg.cartoes_vigente_desde,cfg.vigente_desde)
   else coalesce(cfg.debito_vigente_desde,cfg.cartoes_vigente_desde,cfg.vigente_desde)
  end;
  if v.criada_em<inicio_vigencia or not exists (
   select 1 from public.evolux_bancos b where b.id=destino and b.empresa_id=v.empresa_id and b.ativo and b.tipo<>'caixa físico'
  ) then continue; end if;
  liquido:=case when fatia='pix' then p.valor else coalesce(p.valor_liquido,p.valor-p.taxa_valor) end;
  if liquido<0 or liquido>p.valor then liquido:=null; end if;
  insert into public.evolux_banco_recebiveis_pdv(pagamento_id,empresa_id,banco_id,venda_id,venda_numero,forma,previsto_em,bruto,liquido_previsto)
   values(p.id,v.empresa_id,destino,v.id,v.numero,fatia,dia+case when fatia='pix' then 0 else 1 end,p.valor,liquido)
   on conflict (pagamento_id) do nothing;
  if found and fatia='pix' then
   insert into public.evolux_banco_movimentos(empresa_id,banco_id,operador_id,data,descricao,valor)
   values(v.empresa_id,destino,operador,dia,'Pix do PDV · Venda nº '||v.numero,p.valor) returning id into id_mov;
   update public.evolux_banco_recebiveis_pdv set movimento_id=id_mov,confirmado_em=now(),confirmado_por=operador
    where pagamento_id=p.id;
  end if;
 end loop;
 return null;
end;
$$;

revoke all on function public.evolux_proteger_destino_cartao() from public,anon,authenticated,service_role;
revoke all on function public.evolux_configurar_destino_pdv(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.evolux_configurar_destino_pdv(uuid,uuid,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
