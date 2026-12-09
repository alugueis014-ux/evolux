begin;

create or replace function public.evolux_baixa_dinheiro_loja(
 p_empresa uuid,p_operador uuid,p_usuario uuid,p_acao text,p_dados jsonb
) returns void language plpgsql security definer set search_path='' as $$
declare
 v_caixa uuid;
 v_data date:=(p_dados->>'pago_em')::date;
 v_dados jsonb;
begin
 if not exists(select 1 from public.evolux_funcionarios where id=p_operador and empresa_id=p_empresa and ativo and papel='administrador')
  or not exists(select 1 from public.empresa_usuarios where empresa_id=p_empresa and usuario_id=p_usuario) then
  raise exception 'Acesso restrito à administração.';
 end if;
 if p_acao is null or p_acao not in ('baixar','corrigir_baixa') or v_data is null or not isfinite(v_data)
  or v_data>(now() at time zone 'America/Sao_Paulo')::date then
  raise exception 'Confira a data do pagamento.';
 end if;
 -- O mesmo título tem o mesmo bloqueio da baixa comum e da correção.
 perform id from public.evolux_contas_pagar where empresa_id=p_empresa and id=(p_dados->>'id')::uuid for update;
 if not found then raise exception 'Conta a pagar inexistente.'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('caixa-fisico:'||p_empresa::text,0));
 select id into v_caixa from public.evolux_bancos where empresa_id=p_empresa and tipo='caixa físico' and ativo and data_inicial<=v_data
 order by data_inicial,id limit 1 for update;
 if v_caixa is null then
  -- Um controle com saldo inicial zero pode começar na data do primeiro pagamento conhecido.
  select id into v_caixa from public.evolux_bancos
  where empresa_id=p_empresa and tipo='caixa físico' and ativo and saldo_inicial=0
  order by data_inicial,id limit 1 for update;
  if v_caixa is not null then
   update public.evolux_bancos set data_inicial=v_data where id=v_caixa and empresa_id=p_empresa;
  else
   -- Preserve a data de qualquer saldo inicial já registrado.
   insert into public.evolux_bancos(empresa_id,nome,tipo,saldo_inicial,data_inicial)
   values(p_empresa,'Caixa da loja','caixa físico',0,v_data) returning id into v_caixa;
  end if;
 end if;
 v_dados:=p_dados||jsonb_build_object('origem','banco','banco_id',v_caixa,'forma_pagamento','Dinheiro');
 if p_acao='corrigir_baixa' then
  perform public.evolux_corrigir_baixa(p_empresa,p_operador,p_usuario,v_dados);
 else
  perform public.evolux_conta_baixa_financeira(p_empresa,p_operador,p_usuario,'baixar',v_dados);
 end if;
end;
$$;

revoke all on function public.evolux_baixa_dinheiro_loja(uuid,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.evolux_baixa_dinheiro_loja(uuid,uuid,uuid,text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
