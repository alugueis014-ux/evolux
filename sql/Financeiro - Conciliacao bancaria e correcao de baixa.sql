begin;

create table if not exists public.evolux_conciliacoes_bancarias (
 movimento_id uuid primary key references public.evolux_banco_movimentos(id),
 empresa_id uuid not null,
 operador_id uuid not null,
 data_extrato date not null,
 referencia text,
 conciliado_em timestamptz not null default now()
);
alter table public.evolux_conciliacoes_bancarias enable row level security;
revoke all on public.evolux_conciliacoes_bancarias from public,anon,authenticated;
grant select on public.evolux_conciliacoes_bancarias to service_role;

create or replace function public.evolux_conciliar_movimento(p_empresa uuid,p_operador uuid,p_dados jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
 m public.evolux_banco_movimentos%rowtype;
 v_boleto uuid;
 dt date;
 ref text;
begin
 if not exists(select 1 from public.evolux_funcionarios where id=p_operador and empresa_id=p_empresa and ativo and papel='administrador') then
  raise exception 'Acesso restrito.';
 end if;
 select boleto_id into v_boleto from public.evolux_banco_movimentos where id=(p_dados->>'movimento_id')::uuid and empresa_id=p_empresa;
 if v_boleto is not null then
  perform id from public.evolux_contas_pagar where id=v_boleto and empresa_id=p_empresa for update;
 end if;
 select * into m from public.evolux_banco_movimentos where id=(p_dados->>'movimento_id')::uuid and empresa_id=p_empresa for update;
 if not found then raise exception 'Movimento bancário não encontrado.'; end if;
 if p_dados->>'acao'='desconciliar' then
  delete from public.evolux_conciliacoes_bancarias where empresa_id=p_empresa and movimento_id=m.id;
  return;
 end if;
 dt:=(p_dados->>'data_extrato')::date;
 ref:=nullif(btrim(p_dados->>'referencia'),'');
 if dt is null or dt>(now() at time zone 'America/Sao_Paulo')::date or length(ref)>160
  or abs(m.valor) is distinct from (p_dados->>'valor')::numeric then
  raise exception 'Confira a data e informe o mesmo valor que consta no extrato.';
 end if;
 insert into public.evolux_conciliacoes_bancarias(movimento_id,empresa_id,operador_id,data_extrato,referencia)
 values(m.id,p_empresa,p_operador,dt,ref)
 on conflict(movimento_id) do nothing;
end;
$$;

create or replace function public.evolux_proteger_baixa_conciliada()
returns trigger language plpgsql set search_path='' as $$
declare
 movimento uuid;
begin
 if old.situacao='pago' and new.situacao is distinct from 'pago' and old.banco_id is not null then
  select m.id into movimento from public.evolux_banco_movimentos m
  where m.empresa_id=old.empresa_id and m.boleto_id=old.id and m.banco_id=old.banco_id
   and m.data=old.pago_em and m.valor=-old.valor_pago
  order by m.criado_em desc,m.id desc limit 1;
  if exists(select 1 from public.evolux_conciliacoes_bancarias where movimento_id=movimento) then
   raise exception 'Desfaça a conciliação da baixa bancária antes de alterá-la.';
  end if;
 end if;
 return new;
end;
$$;
drop trigger if exists evolux_proteger_baixa_conciliada on public.evolux_contas_pagar;
create trigger evolux_proteger_baixa_conciliada
before update of situacao on public.evolux_contas_pagar
for each row execute function public.evolux_proteger_baixa_conciliada();

create or replace function public.evolux_corrigir_baixa(p_empresa uuid,p_operador uuid,p_usuario uuid,p_dados jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
 t public.evolux_contas_pagar%rowtype;
 anterior public.evolux_baixas_origens%rowtype;
 origem text:=p_dados->>'origem';
 motivo text:=btrim(coalesce(p_dados->>'motivo_correcao',''));
 v_anterior jsonb;
 v_posterior jsonb;
begin
 if not exists(select 1 from public.evolux_funcionarios where id=p_operador and empresa_id=p_empresa and ativo and papel='administrador')
  or not exists(select 1 from public.empresa_usuarios where empresa_id=p_empresa and usuario_id=p_usuario) then
  raise exception 'Acesso restrito.';
 end if;
 if origem is null or origem not in ('banco','pagamento_anterior','correspondente','caixa') or length(motivo) not between 3 and 500 then
  raise exception 'Informe a origem e o motivo da correção.';
 end if;
 select * into t from public.evolux_contas_pagar where id=(p_dados->>'id')::uuid and empresa_id=p_empresa for update;
 if not found or t.situacao is distinct from 'pago' then raise exception 'A conta precisa estar paga.'; end if;
 if jsonb_build_object('pago_em',t.pago_em,'valor_pago',t.valor_pago,'forma_pagamento',t.forma_pagamento)
    is distinct from p_dados->'baixa_conferida' then
  raise exception 'A baixa mudou. Atualize a consulta e revise os dados.';
 end if;
 select * into anterior from public.evolux_baixas_origens where empresa_id=p_empresa and boleto_id=t.id and estornado_em is null for update;
 if (anterior.id::text is distinct from nullif(p_dados->>'baixa_id','')) or
    (t.banco_id::text is distinct from nullif(p_dados->>'banco_anterior','')) then
  raise exception 'A origem da baixa mudou. Atualize a consulta.';
 end if;
 if anterior.origem='caixa' then
  raise exception 'Baixa da gaveta: use o estorno autorizado do caixa antes de registrar outra baixa.';
 end if;
 v_anterior:=to_jsonb(t)||jsonb_build_object('registro_origem',to_jsonb(anterior));
 if t.banco_id is not null and anterior.id is null then
  perform public.evolux_boleto_operacao(p_empresa,p_operador,'estornar',p_dados);
  insert into public.evolux_banco_movimentos(empresa_id,banco_id,boleto_id,operador_id,data,descricao,valor)
  values(p_empresa,t.banco_id,t.id,p_operador,t.pago_em,'Correção da baixa: '||t.descricao,t.valor_pago);
  update public.evolux_contas_pagar set banco_id=null where id=t.id;
 else
  perform public.evolux_conta_baixa_financeira(p_empresa,p_operador,p_usuario,'estornar',p_dados);
 end if;
 if origem='pagamento_anterior' then
  perform public.evolux_registrar_pagamento_anterior(p_empresa,p_operador,p_dados);
 else
  perform public.evolux_conta_baixa_financeira(p_empresa,p_operador,p_usuario,'baixar',p_dados);
 end if;
 select to_jsonb(b)||jsonb_build_object('origem_corrigida',origem,'banco_informado',p_dados->>'banco_id','motivo_correcao',motivo)
 into v_posterior from public.evolux_contas_pagar b where b.id=t.id;
 insert into public.evolux_boleto_auditoria(empresa_id,boleto_id,operador_id,acao,anterior,posterior)
 values(p_empresa,t.id,p_operador,'corrigir_baixa',v_anterior,v_posterior);
end;
$$;

revoke all on function public.evolux_proteger_baixa_conciliada(),
 public.evolux_conciliar_movimento(uuid,uuid,jsonb),
 public.evolux_corrigir_baixa(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.evolux_conciliar_movimento(uuid,uuid,jsonb),
 public.evolux_corrigir_baixa(uuid,uuid,uuid,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
