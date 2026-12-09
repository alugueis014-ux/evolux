begin;

create table if not exists public.evolux_conversoes_embalagem (
  empresa_id uuid not null,
  id uuid not null,
  operador_id uuid not null,
  caixa_id uuid not null,
  cartela_id uuid not null,
  lote_id uuid not null,
  lote text not null,
  validade date not null,
  caixas integer not null,
  cartelas_por_caixa integer not null,
  criado_em timestamptz not null default now(),
  primary key (empresa_id, id)
);
alter table public.evolux_conversoes_embalagem enable row level security;
revoke all on public.evolux_conversoes_embalagem from public, anon, authenticated;
grant select, insert on public.evolux_conversoes_embalagem to service_role;

create or replace function public.evolux_converter_embalagem(
  p_empresa uuid, p_operador uuid, p_id uuid, p_caixa uuid, p_cartela uuid,
  p_lote uuid, p_caixas integer, p_fator integer
) returns void language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  origem public.produtos%rowtype;
  destino public.produtos%rowtype;
  lote_origem public.evolux_lotes_validade%rowtype;
  anterior public.evolux_conversoes_embalagem%rowtype;
  cartelas integer;
  motivo text;
begin
  if p_empresa is null or p_id is null or p_operador is null or p_lote is null
     or p_caixa is null or p_cartela is null or p_caixa = p_cartela
     or p_caixas is null or p_caixas not between 1 and 10000
     or p_fator is null or p_fator not between 1 and 1000 then
    raise exception 'Confira os produtos, o lote e as quantidades.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_empresa::text || p_id::text, 0));
  select * into anterior from public.evolux_conversoes_embalagem where empresa_id = p_empresa and id = p_id;
  if found then
    if row(anterior.caixa_id, anterior.cartela_id, anterior.lote_id, anterior.caixas, anterior.cartelas_por_caixa)
       is distinct from row(p_caixa, p_cartela, p_lote, p_caixas, p_fator) then
      raise exception 'Esta conversão já foi registrada com outros dados.';
    end if;
    return;
  end if;

  perform id from public.produtos
    where empresa_id = p_empresa and id in (p_caixa, p_cartela) order by id for update;
  select * into origem from public.produtos where empresa_id = p_empresa and id = p_caixa and ativo;
  select * into destino from public.produtos where empresa_id = p_empresa and id = p_cartela and ativo;
  if origem.id is null or destino.id is null then raise exception 'Selecione dois produtos ativos da loja.'; end if;
  if exists (select 1 from public.produto_variacoes where empresa_id = p_empresa and produto_id in (p_caixa, p_cartela) and ativo) then
    raise exception 'Use cadastros com estoque próprio e sem variações ativas.';
  end if;
  if coalesce(origem.estoque_atual, 0) < p_caixas then raise exception 'Estoque de caixas insuficiente.'; end if;

  select * into lote_origem from public.evolux_lotes_validade
    where empresa_id = p_empresa and produto_id = p_caixa and id = p_lote for update;
  if not found or lote_origem.validade < (now() at time zone 'America/Sao_Paulo')::date
     or lower(trim(lote_origem.lote)) = 'sem lote informado' then
    raise exception 'Selecione um lote identificado e dentro da validade.';
  end if;
  if lote_origem.quantidade < p_caixas then raise exception 'Quantidade insuficiente no lote selecionado.'; end if;

  cartelas := p_caixas * p_fator;
  motivo := format('Conversão de embalagens %s · %s caixa(s) → %s cartela(s) · lote %s',
                   p_id, p_caixas, cartelas, lote_origem.lote);
  insert into public.evolux_conversoes_embalagem
    (empresa_id, id, operador_id, caixa_id, cartela_id, lote_id, lote, validade, caixas, cartelas_por_caixa)
    values (p_empresa, p_id, p_operador, p_caixa, p_cartela, p_lote, lote_origem.lote, lote_origem.validade, p_caixas, p_fator);

  insert into public.produto_movimentacoes (empresa_id, produto_id, tipo, quantidade, custo_unitario, motivo)
    values (p_empresa, p_caixa, 'saida', p_caixas, origem.preco_custo, motivo),
           (p_empresa, p_cartela, 'entrada', cartelas, destino.preco_custo, motivo);
  if not exists (select 1 from public.produtos where id = p_caixa and estoque_atual = origem.estoque_atual - p_caixas)
     or not exists (select 1 from public.produtos where id = p_cartela and estoque_atual = coalesce(destino.estoque_atual, 0) + cartelas) then
    raise exception 'O estoque não foi atualizado conforme a conversão.';
  end if;
  if lote_origem.quantidade = p_caixas then
    delete from public.evolux_lotes_validade where id = p_lote;
  else
    update public.evolux_lotes_validade set quantidade = quantidade - p_caixas where id = p_lote;
  end if;
  insert into public.evolux_lotes_validade as destino_lote (empresa_id, produto_id, lote, validade, quantidade)
    values (p_empresa, p_cartela, lote_origem.lote, lote_origem.validade, cartelas)
    on conflict (empresa_id, produto_id, lote, validade) do update
      set quantidade = destino_lote.quantidade + excluded.quantidade;
end;
$$;

revoke all on function public.evolux_converter_embalagem(uuid,uuid,uuid,uuid,uuid,uuid,integer,integer) from public, anon, authenticated;
grant execute on function public.evolux_converter_embalagem(uuid,uuid,uuid,uuid,uuid,uuid,integer,integer) to service_role;
notify pgrst, 'reload schema';
commit;
