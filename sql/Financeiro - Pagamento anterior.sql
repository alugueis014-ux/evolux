begin;

alter table public.evolux_baixas_origens
 add column if not exists banco_id uuid references public.evolux_bancos(id);
alter table public.evolux_baixas_origens
 drop constraint if exists evolux_baixas_origens_origem_check;
alter table public.evolux_baixas_origens
 add constraint evolux_baixas_origens_origem_check check (
  (origem in ('caixa','correspondente') and banco_id is null)
  or (origem='pagamento_anterior' and caixa_turno_id is null and correspondente is null)
 );

create or replace function public.evolux_registrar_pagamento_anterior(
 p_empresa uuid,p_operador uuid,p_dados jsonb
) returns void language plpgsql security definer set search_path='' as $$
declare
 v_id uuid:=(p_dados->>'id')::uuid;
 v_banco uuid:=nullif(p_dados->>'banco_id','')::uuid;
 v_referencia text:=nullif(btrim(p_dados->>'referencia'),'');
 v_valor numeric(14,2);
begin
 if not exists(select 1 from public.evolux_funcionarios f
  where f.id=p_operador and f.empresa_id=p_empresa and f.ativo and f.papel='administrador') then
  raise exception 'Acesso restrito à administração.';
 end if;
 if (v_banco is null and p_dados->>'forma_pagamento' is distinct from 'Dinheiro')
  or (v_banco is not null and not exists(select 1 from public.evolux_bancos b where b.id=v_banco and b.empresa_id=p_empresa)) then
  raise exception 'Selecione a conta bancária usada no pagamento.';
 end if;
 if length(v_referencia)>160 then raise exception 'A referência deve ter até 160 caracteres.'; end if;

 perform public.evolux_boleto_operacao(p_empresa,p_operador,'baixar',p_dados);
 select valor_pago into strict v_valor from public.evolux_contas_pagar
 where id=v_id and empresa_id=p_empresa;
 if v_valor is null or v_valor::text='NaN' then raise exception 'Valor inválido.'; end if;
 insert into public.evolux_baixas_origens(empresa_id,boleto_id,operador_id,origem,banco_id,referencia,valor)
 values(p_empresa,v_id,p_operador,'pagamento_anterior',v_banco,v_referencia,v_valor);
end;
$$;
revoke all on function public.evolux_registrar_pagamento_anterior(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.evolux_registrar_pagamento_anterior(uuid,uuid,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
