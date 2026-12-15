begin;

-- A conversão movimenta dois cadastros independentes: sai a caixa e entram as unidades.
-- Lote e validade permanecem disponíveis para conversões antigas, mas deixam de ser requisito.
alter table public.evolux_conversoes_embalagem
  add column if not exists estornado_em timestamptz,
  add column if not exists estornado_por uuid;

alter table public.evolux_conversoes_embalagem
  alter column lote_id drop not null,
  alter column lote drop not null,
  alter column validade drop not null;

create or replace function public.evolux_converter_embalagem_automatica(
  p_empresa uuid, p_operador uuid, p_id uuid, p_caixa uuid, p_cartela uuid,
  p_caixas integer, p_fator integer
) returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  origem public.produtos%rowtype;
  destino public.produtos%rowtype;
  anterior public.evolux_conversoes_embalagem%rowtype;
  cartelas integer;
  motivo text;
begin
  if p_empresa is null or p_operador is null or p_id is null or p_caixa is null or p_cartela is null
     or p_caixa = p_cartela or p_caixas is null or p_caixas not between 1 and 10000
     or p_fator is null or p_fator not between 1 and 1000 then
    raise exception 'Confira os produtos e as quantidades.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_empresa::text || p_id::text, 0));
  select * into anterior from public.evolux_conversoes_embalagem
    where empresa_id = p_empresa and id = p_id for update;
  if found then
    if row(anterior.caixa_id, anterior.cartela_id, anterior.caixas, anterior.cartelas_por_caixa)
       is distinct from row(p_caixa, p_cartela, p_caixas, p_fator) then
      raise exception 'Esta conversão já foi registrada com outros dados.';
    end if;
    return;
  end if;

  perform id from public.produtos
    where empresa_id = p_empresa and id in (p_caixa, p_cartela) order by id for update;
  select * into origem from public.produtos where empresa_id = p_empresa and id = p_caixa and ativo;
  select * into destino from public.produtos where empresa_id = p_empresa and id = p_cartela and ativo;
  if origem.id is null or destino.id is null then raise exception 'Selecione dois produtos ativos da loja.'; end if;
  if exists (select 1 from public.produto_variacoes
    where empresa_id = p_empresa and produto_id in (p_caixa, p_cartela) and ativo) then
    raise exception 'Escolha produtos com estoque próprio, sem variações ativas.';
  end if;
  if coalesce(origem.estoque_atual, 0) < p_caixas then raise exception 'Estoque de caixas insuficiente.'; end if;

  cartelas := p_caixas * p_fator;
  motivo := pg_catalog.format('Conversão de embalagens %s · %s caixa(s) → %s unidade(s)', p_id, p_caixas, cartelas);
  insert into public.evolux_conversoes_embalagem
    (empresa_id, id, operador_id, caixa_id, cartela_id, lote_id, lote, validade, caixas, cartelas_por_caixa)
    values (p_empresa, p_id, p_operador, p_caixa, p_cartela, null, null, null, p_caixas, p_fator);

  insert into public.produto_movimentacoes (empresa_id, produto_id, tipo, quantidade, custo_unitario, motivo)
    values (p_empresa, p_caixa, 'saida', p_caixas, origem.preco_custo, motivo),
           (p_empresa, p_cartela, 'entrada', cartelas, destino.preco_custo, motivo);
  if not exists (select 1 from public.produtos where empresa_id = p_empresa and id = p_caixa
      and estoque_atual = origem.estoque_atual - p_caixas)
     or not exists (select 1 from public.produtos where empresa_id = p_empresa and id = p_cartela
      and estoque_atual = coalesce(destino.estoque_atual, 0) + cartelas) then
    raise exception 'O estoque não foi atualizado conforme a conversão.';
  end if;
end;
$$;

create or replace function public.evolux_estornar_conversao_embalagem(
  p_empresa uuid, p_operador uuid, p_id uuid
) returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  conversao public.evolux_conversoes_embalagem%rowtype;
  caixa public.produtos%rowtype;
  cartela public.produtos%rowtype;
  lote_destino public.evolux_lotes_validade%rowtype;
  total_cartelas integer;
  motivo text;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_empresa::text || p_id::text, 0));
  select * into conversao from public.evolux_conversoes_embalagem
    where empresa_id = p_empresa and id = p_id for update;
  if not found then raise exception 'Conversão não encontrada.'; end if;
  if conversao.estornado_em is not null then return; end if;

  perform id from public.produtos where empresa_id = p_empresa
    and id in (conversao.caixa_id, conversao.cartela_id) order by id for update;
  select * into caixa from public.produtos where empresa_id = p_empresa and id = conversao.caixa_id;
  select * into cartela from public.produtos where empresa_id = p_empresa and id = conversao.cartela_id;
  total_cartelas := conversao.caixas * conversao.cartelas_por_caixa;
  if caixa.id is null or cartela.id is null then raise exception 'Produto da conversão não encontrado.'; end if;
  if coalesce(cartela.estoque_atual, 0) < total_cartelas then
    raise exception 'Estoque insuficiente para retirar as cartelas da conversão.';
  end if;

  if conversao.lote_id is not null then
    select * into lote_destino from public.evolux_lotes_validade
      where empresa_id = p_empresa and produto_id = cartela.id
        and lote = conversao.lote and validade = conversao.validade for update;
    if not found or lote_destino.quantidade < total_cartelas then
      raise exception 'O lote tem cartelas insuficientes para desfazer a conversão.';
    end if;
  end if;

  motivo := pg_catalog.format('Estorno de conversão de embalagens %s', p_id);
  insert into public.produto_movimentacoes (empresa_id, produto_id, tipo, quantidade, custo_unitario, motivo)
    values (p_empresa, cartela.id, 'saida', total_cartelas, cartela.preco_custo, motivo),
           (p_empresa, caixa.id, 'entrada', conversao.caixas, caixa.preco_custo, motivo);
  if not exists (select 1 from public.produtos where empresa_id = p_empresa and id = cartela.id
      and estoque_atual = cartela.estoque_atual - total_cartelas)
     or not exists (select 1 from public.produtos where empresa_id = p_empresa and id = caixa.id
      and estoque_atual = coalesce(caixa.estoque_atual, 0) + conversao.caixas) then
    raise exception 'O estoque não foi atualizado conforme o estorno.';
  end if;

  if conversao.lote_id is not null then
    if lote_destino.quantidade = total_cartelas then
      delete from public.evolux_lotes_validade where id = lote_destino.id;
    else
      update public.evolux_lotes_validade set quantidade = quantidade - total_cartelas
        where id = lote_destino.id;
    end if;
    insert into public.evolux_lotes_validade as lote_origem (empresa_id, produto_id, lote, validade, quantidade)
      values (p_empresa, caixa.id, conversao.lote, conversao.validade, conversao.caixas)
      on conflict (empresa_id, produto_id, lote, validade) do update
        set quantidade = lote_origem.quantidade + excluded.quantidade;
  end if;

  update public.evolux_conversoes_embalagem
    set estornado_em = now(), estornado_por = p_operador
    where empresa_id = p_empresa and id = p_id;
end;
$$;

grant update on public.evolux_conversoes_embalagem to service_role;
revoke all on function public.evolux_converter_embalagem_automatica(uuid,uuid,uuid,uuid,uuid,integer,integer) from public, anon, authenticated;
grant execute on function public.evolux_converter_embalagem_automatica(uuid,uuid,uuid,uuid,uuid,integer,integer) to service_role;
revoke all on function public.evolux_estornar_conversao_embalagem(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.evolux_estornar_conversao_embalagem(uuid,uuid,uuid) to service_role;
notify pgrst, 'reload schema';
commit;
