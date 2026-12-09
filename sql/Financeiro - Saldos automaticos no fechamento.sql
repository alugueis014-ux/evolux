begin;

alter table public.evolux_banco_recebiveis_pdv
 add column if not exists automatico boolean not null default false;

alter table public.evolux_banco_destino_pdv
 add column if not exists cartoes_automaticos boolean not null default false;

create or replace function public.evolux_configurar_destino_pdv(p_empresa uuid,p_operador uuid,p_dados jsonb)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform public.evolux_banco_pdv_operacao(p_empresa,p_operador,'destino_pdv',p_dados);
 update public.evolux_banco_destino_pdv
 set cartoes_automaticos=coalesce((p_dados->>'cartoes_automaticos')::boolean,false)
 where empresa_id=p_empresa;
end;
$$;

create or replace function public.evolux_programar_cartoes_no_fechamento()
returns trigger language plpgsql security definer set search_path='' as $$
declare
 r record;
 movimento uuid;
 operador uuid;
 resumo jsonb;
 esperado_cartao numeric;
begin
 if new.status is distinct from 'aprovado' or new.cartao is null then return null; end if;
 if tg_op='UPDATE' and old.status is not distinct from new.status then return null; end if;
 if not exists(select 1 from public.caixa_turnos t
  where t.id=new.caixa_turno_id and t.empresa_id=new.empresa_id and t.situacao='fechado') then
  return null;
 end if;

 if not exists(select 1 from public.evolux_banco_destino_pdv d
  where d.empresa_id=new.empresa_id and d.cartoes_automaticos) then return null; end if;

 -- O esperado é calculado no resumo do turno, não é uma coluna da revisão.
 begin
  resumo:=public.evolux_resumo_caixa(new.caixa_turno_id);
  if resumo->>'vendas_cartao' is null then return null; end if;
  esperado_cartao:=(resumo->>'vendas_cartao')::numeric
   +coalesce((resumo->>'crediario_cartao')::numeric,0)
   +coalesce((resumo->>'trocas_cartao')::numeric,0)
   -coalesce((resumo->>'reembolsos_cartao')::numeric,0);
 exception when others then
  raise warning 'Cartões mantidos pendentes para o turno % (%).',new.caixa_turno_id,sqlstate;
  return null;
 end;
 if new.cartao is distinct from esperado_cartao then return null; end if;

 for r in
  select p.pagamento_id,p.banco_id,p.forma,p.venda_numero,p.previsto_em,p.liquido_previsto,d.operador_id
  from public.evolux_banco_recebiveis_pdv p
  join public.vendas v on v.id=p.venda_id and v.empresa_id=p.empresa_id
  join public.evolux_bancos b on b.id=p.banco_id and b.empresa_id=p.empresa_id
  join public.evolux_banco_destino_pdv d on d.empresa_id=p.empresa_id and d.cartoes_automaticos
  where p.empresa_id=new.empresa_id and v.caixa_turno_id=new.caixa_turno_id and v.situacao='concluida'
   and p.forma in ('debito','credito') and p.cancelado_em is null and p.confirmado_em is null
   and p.liquido_previsto between 0 and p.bruto and b.ativo and b.tipo<>'caixa físico'
   and b.data_inicial<=p.previsto_em
  order by p.pagamento_id for update of p
 loop
  operador:=coalesce(new.supervisor_funcionario_id,r.operador_id);
  if operador is null then continue; end if;
  movimento:=null;
  if r.liquido_previsto>0 then
   insert into public.evolux_banco_movimentos(empresa_id,banco_id,operador_id,data,descricao,valor)
   values(new.empresa_id,r.banco_id,operador,r.previsto_em,
    'Repasse automático de '||case when r.forma='credito' then 'crédito' else 'débito' end||' · Venda nº '||r.venda_numero,
    r.liquido_previsto)
   returning id into movimento;
  end if;
  update public.evolux_banco_recebiveis_pdv
  set movimento_id=movimento,automatico=true,confirmado_em=now(),confirmado_por=operador
  where pagamento_id=r.pagamento_id;
 end loop;
 return null;
end;
$$;

create or replace function public.evolux_reverter_cartao_programado_cancelado()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.cancelado_em is null and new.cancelado_em is not null and new.automatico and new.movimento_id is not null
  and new.previsto_em>(now() at time zone 'America/Sao_Paulo')::date then
  insert into public.evolux_banco_movimentos(empresa_id,banco_id,operador_id,data,descricao,valor)
  select m.empresa_id,m.banco_id,m.operador_id,m.data,'Cancelamento de repasse programado · Venda nº '||new.venda_numero,-m.valor
  from public.evolux_banco_movimentos m where m.id=new.movimento_id and m.empresa_id=new.empresa_id;
 end if;
 return null;
end;
$$;

drop trigger if exists evolux_programar_cartoes_no_fechamento on public.evolux_caixa_revisoes;
create constraint trigger evolux_programar_cartoes_no_fechamento
after insert or update of status on public.evolux_caixa_revisoes
deferrable initially deferred for each row execute function public.evolux_programar_cartoes_no_fechamento();

drop trigger if exists evolux_reverter_cartao_programado_cancelado on public.evolux_banco_recebiveis_pdv;
create trigger evolux_reverter_cartao_programado_cancelado
after update of cancelado_em on public.evolux_banco_recebiveis_pdv
for each row execute function public.evolux_reverter_cartao_programado_cancelado();

revoke all on function public.evolux_configurar_destino_pdv(uuid,uuid,jsonb),
 public.evolux_programar_cartoes_no_fechamento(),
 public.evolux_reverter_cartao_programado_cancelado() from public,anon,authenticated;
grant execute on function public.evolux_configurar_destino_pdv(uuid,uuid,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
