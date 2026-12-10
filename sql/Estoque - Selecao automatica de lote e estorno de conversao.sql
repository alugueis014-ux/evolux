begin;

alter table public.evolux_conversoes_embalagem
  add column if not exists estornado_em timestamptz,
  add column if not exists estornado_por uuid;

create or replace function public.evolux_converter_embalagem_automatica(
  p_empresa uuid, p_operador uuid, p_id uuid, p_caixa uuid, p_cartela uuid,
  p_caixas integer, p_fator integer
) returns void language plpgsql security invoker set search_path = '' as $$
declare lote_escolhido uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_empresa::text || p_id::text, 0));
  select lote_id into lote_escolhido from public.evolux_conversoes_embalagem
    where empresa_id=p_empresa and id=p_id;
  if not found then
    perform id from public.produtos where empresa_id=p_empresa and id in (p_caixa,p_cartela) order by id for update;
    select id into lote_escolhido from public.evolux_lotes_validade
      where empresa_id=p_empresa and produto_id=p_caixa and quantidade>=p_caixas
        and validade>=(now() at time zone 'America/Sao_Paulo')::date
        and lower(trim(evolux_lotes_validade.lote))<>'sem lote informado'
      order by validade,id limit 1 for update;
    if not found then
      raise exception 'Nenhum lote válido tem caixas suficientes para esta conversão. Confira o estoque no Controle de validade.';
    end if;
  end if;
  perform public.evolux_converter_embalagem(p_empresa,p_operador,p_id,p_caixa,p_cartela,lote_escolhido,p_caixas,p_fator);
end;
$$;

create or replace function public.evolux_estornar_conversao_embalagem(
  p_empresa uuid, p_operador uuid, p_id uuid
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  conversao public.evolux_conversoes_embalagem%rowtype;
  caixa public.produtos%rowtype;
  cartela public.produtos%rowtype;
  lote_destino public.evolux_lotes_validade%rowtype;
  total_cartelas integer;
  motivo text;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_empresa::text || p_id::text, 0));
  select * into conversao from public.evolux_conversoes_embalagem where empresa_id=p_empresa and id=p_id for update;
  if not found then raise exception 'Conversão não encontrada.'; end if;
  if conversao.estornado_em is not null then return; end if;
  perform id from public.produtos where empresa_id=p_empresa
    and id in (conversao.caixa_id,conversao.cartela_id) order by id for update;
  select * into caixa from public.produtos where empresa_id=p_empresa and id=conversao.caixa_id;
  select * into cartela from public.produtos where empresa_id=p_empresa and id=conversao.cartela_id;
  total_cartelas := conversao.caixas * conversao.cartelas_por_caixa;
  if caixa.id is null or cartela.id is null then raise exception 'Produto da conversão não encontrado.'; end if;
  if coalesce(cartela.estoque_atual,0)<total_cartelas then raise exception 'Estoque insuficiente para retirar as cartelas da conversão.'; end if;
  select * into lote_destino from public.evolux_lotes_validade where empresa_id=p_empresa and produto_id=cartela.id
    and lote=conversao.lote and validade=conversao.validade for update;
  if not found or lote_destino.quantidade<total_cartelas then raise exception 'O lote tem cartelas insuficientes para desfazer a conversão.'; end if;
  motivo := format('Estorno de conversão de embalagens %s',p_id);
  insert into public.produto_movimentacoes(empresa_id,produto_id,tipo,quantidade,custo_unitario,motivo)
    values (p_empresa,cartela.id,'saida',total_cartelas,cartela.preco_custo,motivo),
           (p_empresa,caixa.id,'entrada',conversao.caixas,caixa.preco_custo,motivo);
  if not exists(select 1 from public.produtos where id=cartela.id and estoque_atual=cartela.estoque_atual-total_cartelas)
    or not exists(select 1 from public.produtos where id=caixa.id and estoque_atual=coalesce(caixa.estoque_atual,0)+conversao.caixas) then
    raise exception 'O estoque não foi atualizado conforme o estorno.';
  end if;
  if lote_destino.quantidade=total_cartelas then
    delete from public.evolux_lotes_validade where id=lote_destino.id;
  else
    update public.evolux_lotes_validade set quantidade=evolux_lotes_validade.quantidade-total_cartelas
      where id=lote_destino.id;
  end if;
  insert into public.evolux_lotes_validade as origem(empresa_id,produto_id,lote,validade,quantidade)
    values(p_empresa,caixa.id,conversao.lote,conversao.validade,conversao.caixas)
    on conflict(empresa_id,produto_id,lote,validade) do update set quantidade=origem.quantidade+excluded.quantidade;
  update public.evolux_conversoes_embalagem set estornado_em=now(),estornado_por=p_operador
    where empresa_id=p_empresa and id=p_id;
end;
$$;

grant update on public.evolux_conversoes_embalagem to service_role;
revoke all on function public.evolux_converter_embalagem_automatica(uuid,uuid,uuid,uuid,uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.evolux_converter_embalagem_automatica(uuid,uuid,uuid,uuid,uuid,integer,integer) to service_role;
revoke all on function public.evolux_estornar_conversao_embalagem(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.evolux_estornar_conversao_embalagem(uuid,uuid,uuid) to service_role;
notify pgrst, 'reload schema';
commit;
