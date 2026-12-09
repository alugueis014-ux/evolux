begin;

create table if not exists public.evolux_banco_lotes_pdv_anteriores(
 id uuid primary key default gen_random_uuid(),
 empresa_id uuid not null,
 banco_id uuid not null,
 operador_id uuid not null references public.evolux_funcionarios(id),
 data_venda date not null,
 data_credito date not null,
 valor numeric(14,2) not null check(valor>0),
 modo text not null check(modo in ('registrar','ja_incluido')),
 referencia text not null,
 movimento_id uuid references public.evolux_banco_movimentos(id),
 criado_em timestamptz not null default now(),
 foreign key(empresa_id,banco_id) references public.evolux_bancos(empresa_id,id),
 unique(empresa_id,banco_id,data_credito,referencia)
);
alter table public.evolux_banco_lotes_pdv_anteriores enable row level security;
revoke all on public.evolux_banco_lotes_pdv_anteriores from public,anon,authenticated;
alter table public.evolux_banco_recebiveis_pdv add column if not exists lote_anterior_id uuid references public.evolux_banco_lotes_pdv_anteriores(id);

create or replace function public.evolux_conferir_recebimentos_anteriores(
 p_empresa uuid,p_operador uuid,p_acao text,p_dados jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_banco uuid:=(p_dados->>'banco_id')::uuid;
 v_dia date:=(p_dados->>'dia')::date;
 v_hoje date:=(now() at time zone 'America/Sao_Paulo')::date;
 v_inicio timestamptz;
 v_fim timestamptz;
 v_credito date;
 v_valor numeric;
 v_bruto numeric;
 v_previsto date;
 v_ids uuid[];
 v_gravados uuid[];
 v_movimento uuid;
 v_lote uuid;
 v_referencia text;
 v_vendas jsonb;
 v_creditos jsonb;
begin
 if not exists(select 1 from public.evolux_funcionarios where id=p_operador and empresa_id=p_empresa and ativo and papel='administrador') then
  raise exception 'Acesso restrito à administração.';
 end if;
 if v_dia is null or not isfinite(v_dia) or v_dia>=v_hoje then
  raise exception 'Selecione uma data de venda anterior a hoje.';
 end if;
 if not exists(select 1 from public.evolux_bancos where id=v_banco and empresa_id=p_empresa and ativo and tipo<>'caixa físico') then
  raise exception 'Selecione uma conta bancária ativa.';
 end if;
 v_inicio:=v_dia::timestamp at time zone 'America/Sao_Paulo';
 v_fim:=(v_dia+1)::timestamp at time zone 'America/Sao_Paulo';
 if p_acao='consultar_recebimentos_anteriores' then
  select coalesce(jsonb_agg(to_jsonb(c)),'[]'::jsonb) into v_vendas
  from (
   select p.id,v.numero,v.criada_em,case when p.forma='pix' then 'pix' else p.modalidade end as forma,
    p.valor as bruto,case when p.forma='pix' then p.valor else coalesce(p.valor_liquido,p.valor-p.taxa_valor) end as liquido,
    r.pagamento_id is not null as vinculado,r.confirmado_em
   from public.vendas v
   join public.venda_pagamentos p on p.venda_id=v.id
   left join public.evolux_banco_recebiveis_pdv r on r.pagamento_id=p.id and r.empresa_id=p_empresa
   where v.empresa_id=p_empresa and v.situacao='concluida' and v.criada_em>=v_inicio and v.criada_em<v_fim
    and p.valor>0 and (p.forma='pix' or (p.forma='cartao' and p.modalidade in ('debito','credito')))
   order by v.criada_em,v.numero,p.id
   limit 5001
  ) c;
  if jsonb_array_length(v_vendas)>5000 then raise exception 'O volume de vendas desse dia excede o limite de conferência.'; end if;
  select coalesce(jsonb_agg(to_jsonb(c)),'[]'::jsonb) into v_creditos
  from (
   select data,descricao,valor from public.evolux_banco_movimentos
   where empresa_id=p_empresa and banco_id=v_banco and data between v_dia and v_hoje and valor>0
   order by data desc,criado_em desc,id desc limit 100
  ) c;
  return jsonb_build_object('vendas',v_vendas,'creditos',v_creditos);
 end if;
 if p_acao is distinct from 'confirmar_recebimentos_anteriores' then raise exception 'Operação inválida.'; end if;
 if jsonb_typeof(p_dados->'pagamentos') is distinct from 'array' then raise exception 'Selecione os recebimentos.'; end if;
 select array_agg(distinct x::uuid) into v_ids from jsonb_array_elements_text(p_dados->'pagamentos') x;
 if coalesce(cardinality(v_ids),0) not between 1 and 5000 or p_dados->>'conferido' is distinct from 'true'
  or coalesce(p_dados->>'modo','') not in ('registrar','ja_incluido') then
  raise exception 'Selecione os recebimentos e confirme a conferência do extrato.';
 end if;
 v_credito:=(p_dados->>'data_credito')::date;
 v_referencia:=nullif(btrim(p_dados->>'referencia'),'');
 v_valor:=(p_dados->>'valor')::numeric;
 if v_credito is null or not isfinite(v_credito) or v_credito<v_dia or v_credito>v_hoje or coalesce(length(v_referencia),0) not between 1 and 160
  or v_valor is null or v_valor::text in ('NaN','Infinity','-Infinity') or v_valor<=0 or v_valor<>round(v_valor,2) then
  raise exception 'Confira a data, o valor líquido e a referência do extrato.';
 end if;

 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('recebimentos-anteriores:'||p_empresa::text,0));
 perform v.id from public.vendas v where v.empresa_id=p_empresa
  and exists(select 1 from public.venda_pagamentos p where p.venda_id=v.id and p.id=any(v_ids))
  order by v.id for update;
 with candidatos as (
  select p.id,v.id as venda_id,v.numero,case when p.forma='pix' then 'pix' else p.modalidade end as forma,
   p.valor as bruto,case when p.forma='pix' then p.valor else coalesce(p.valor_liquido,p.valor-p.taxa_valor) end as liquido,
   v_dia+case when p.forma='pix' then 0 else 1 end as previsto
  from public.venda_pagamentos p join public.vendas v on v.id=p.venda_id
  where p.id=any(v_ids) and v.empresa_id=p_empresa and v.situacao='concluida' and v.criada_em>=v_inicio and v.criada_em<v_fim
   and p.valor>0 and (p.forma='pix' or (p.forma='cartao' and p.modalidade in ('debito','credito')))
 ), gravados as (
  insert into public.evolux_banco_recebiveis_pdv(pagamento_id,empresa_id,banco_id,venda_id,venda_numero,forma,previsto_em,bruto,liquido_previsto,confirmado_em,confirmado_por,referencia)
  select id,p_empresa,v_banco,venda_id,numero,forma,previsto,bruto,case when liquido between 0 and bruto then liquido end,
   now(),p_operador,v_referencia from candidatos order by id
  on conflict(pagamento_id) do nothing
  returning pagamento_id,bruto,previsto_em
 )
 select array_agg(pagamento_id),sum(bruto),max(previsto_em) into v_gravados,v_bruto,v_previsto from gravados;
 if cardinality(v_gravados) is distinct from cardinality(v_ids) then
  raise exception 'Algum recebimento já foi vinculado ou foi alterado. Atualize a consulta.';
 end if;
 if v_credito<v_previsto or v_valor>v_bruto then
  raise exception 'Confira a data prevista e o valor líquido dos recebimentos selecionados.';
 end if;
 insert into public.evolux_banco_lotes_pdv_anteriores(empresa_id,banco_id,operador_id,data_venda,data_credito,valor,modo,referencia)
 values(p_empresa,v_banco,p_operador,v_dia,v_credito,v_valor,p_dados->>'modo',v_referencia)
 on conflict(empresa_id,banco_id,data_credito,referencia) do nothing returning id into v_lote;
 if v_lote is null then raise exception 'Essa referência já foi usada para esta conta e data.'; end if;
 if p_dados->>'modo'='registrar' then
  perform id from public.evolux_bancos where empresa_id=p_empresa and id=v_banco and ativo and tipo<>'caixa físico' and data_inicial<=v_credito for update;
  if not found then raise exception 'O crédito é anterior ao saldo inicial desta conta ou a conta está indisponível.'; end if;
  insert into public.evolux_banco_movimentos(empresa_id,banco_id,operador_id,data,descricao,valor)
  values(p_empresa,v_banco,p_operador,v_credito,'Crédito de vendas anteriores do PDV · '||to_char(v_dia,'DD/MM/YYYY'),v_valor)
  returning id into v_movimento;
  update public.evolux_banco_lotes_pdv_anteriores set movimento_id=v_movimento where id=v_lote;
 end if;
 update public.evolux_banco_recebiveis_pdv set movimento_id=v_movimento,lote_anterior_id=v_lote
 where pagamento_id=any(v_ids) and empresa_id=p_empresa;
 return jsonb_build_object('quantidade',cardinality(v_ids),'movimentou',v_movimento is not null);
end;
$$;
revoke all on function public.evolux_conferir_recebimentos_anteriores(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.evolux_conferir_recebimentos_anteriores(uuid,uuid,text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
