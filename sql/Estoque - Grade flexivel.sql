begin;

alter table public.produto_variacoes add column if not exists descricao text;
alter table public.produto_variacoes add column if not exists preco_venda_legado numeric;

update public.produto_variacoes
set preco_venda_legado = coalesce(preco_venda_legado, preco_venda), preco_venda = null
where preco_venda is not null;

create index if not exists evolux_grade_codigo_busca
  on public.produto_variacoes (empresa_id, btrim(codigo_barras));

create index if not exists evolux_produto_codigo_busca
  on public.produtos (empresa_id, btrim(codigo_barras));

-- Os códigos antigos permanecem registrados. Novos códigos são reservados por empresa,
-- inclusive em variações inativas, e são comparados com as duas tabelas.
create or replace function public.evolux_validar_codigo_grade()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_codigo_barras text := nullif(btrim(new.codigo_barras), '');
begin
  if tg_op = 'UPDATE' then
    if new.empresa_id = old.empresa_id and v_codigo_barras is not distinct from nullif(btrim(old.codigo_barras), '') then
      return new;
    end if;
  end if;
  new.codigo_barras := v_codigo_barras;
  if v_codigo_barras is null then return new; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.empresa_id::text || ':' || v_codigo_barras, 0));

  if tg_table_name = 'produto_variacoes' then
    if exists (select 1 from public.produtos p where p.id = new.produto_id
               and p.empresa_id = new.empresa_id and btrim(p.codigo_barras) = v_codigo_barras) then
      raise exception 'O código de barras da variação deve ser diferente do código do produto principal.'
        using errcode = '23505';
    end if;
  elsif exists (select 1 from public.produto_variacoes v where v.produto_id = new.id
                and v.empresa_id = new.empresa_id and btrim(v.codigo_barras) = v_codigo_barras) then
    raise exception 'O código de barras do produto principal deve ser diferente do código das suas variações.'
      using errcode = '23505';
  end if;

  if exists (select 1 from public.produtos p
             where p.empresa_id = new.empresa_id and btrim(p.codigo_barras) = v_codigo_barras
             and (tg_table_name <> 'produtos' or p.id <> new.id))
     or exists (select 1 from public.produto_variacoes v
                where v.empresa_id = new.empresa_id and btrim(v.codigo_barras) = v_codigo_barras
                and (tg_table_name <> 'produto_variacoes' or v.id <> new.id)) then
    raise exception 'Código de barras já cadastrado nesta empresa.' using errcode = '23505';
  end if;
  return new;
end;
$$;

revoke all on function public.evolux_validar_codigo_grade() from public;
drop trigger if exists evolux_validar_codigo_grade on public.produto_variacoes;
create trigger evolux_validar_codigo_grade
  before insert or update of codigo_barras, empresa_id on public.produto_variacoes
  for each row execute function public.evolux_validar_codigo_grade();
drop trigger if exists evolux_validar_codigo_grade on public.produtos;
create trigger evolux_validar_codigo_grade
  before insert or update of codigo_barras, empresa_id on public.produtos
  for each row execute function public.evolux_validar_codigo_grade();

create table if not exists public.evolux_grade_ajustes_estoque (
  id bigint generated always as identity primary key,
  empresa_id uuid not null,
  produto_id uuid not null,
  variacao_id uuid not null,
  codigo_barras text,
  estoque_anterior numeric not null,
  estoque_novo numeric not null,
  usuario_id uuid,
  criado_em timestamptz not null default now()
);

create index if not exists evolux_grade_ajustes_por_produto
  on public.evolux_grade_ajustes_estoque (empresa_id, produto_id, criado_em desc);

alter table public.evolux_grade_ajustes_estoque enable row level security;
revoke all on public.evolux_grade_ajustes_estoque from anon, authenticated;
grant select on public.evolux_grade_ajustes_estoque to authenticated, service_role;
drop policy if exists evolux_grade_ajustes_leitura on public.evolux_grade_ajustes_estoque;
create policy evolux_grade_ajustes_leitura on public.evolux_grade_ajustes_estoque for select to authenticated
  using (exists (select 1 from public.produtos p
                where p.empresa_id = evolux_grade_ajustes_estoque.empresa_id
                  and p.id = evolux_grade_ajustes_estoque.produto_id));

create or replace function public.evolux_auditar_estoque_grade()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  anterior numeric := 0;
begin
  if tg_op = 'UPDATE' then anterior := coalesce(old.estoque_atual, 0); end if;
  if anterior is distinct from coalesce(new.estoque_atual, 0) then
    insert into public.evolux_grade_ajustes_estoque
      (empresa_id, produto_id, variacao_id, codigo_barras, estoque_anterior, estoque_novo, usuario_id)
    values (new.empresa_id, new.produto_id, new.id, new.codigo_barras,
            anterior, coalesce(new.estoque_atual, 0), auth.uid());
  end if;
  return new;
end;
$$;

revoke all on function public.evolux_auditar_estoque_grade() from public;
drop trigger if exists evolux_auditar_estoque_grade on public.produto_variacoes;
create trigger evolux_auditar_estoque_grade
  after insert or update of estoque_atual on public.produto_variacoes
  for each row execute function public.evolux_auditar_estoque_grade();

-- As rotinas legadas de entrada podem gravar o preço pela variação vinculada.
create or replace function public.evolux_compartilhar_preco_grade()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.preco_venda is not null then
    update public.produtos
    set preco_venda = new.preco_venda
    where empresa_id = new.empresa_id and id = new.produto_id;
    if not found then
      raise exception 'Sem permissão para atualizar o preço do produto principal.' using errcode = '42501';
    end if;
    new.preco_venda := null;
  end if;
  return new;
end;
$$;

drop trigger if exists evolux_compartilhar_preco_grade on public.produto_variacoes;
create trigger evolux_compartilhar_preco_grade
  before insert or update of preco_venda on public.produto_variacoes
  for each row execute function public.evolux_compartilhar_preco_grade();

create sequence if not exists public.evolux_codigo_barra_grade_seq maxvalue 9999999999;
revoke all on sequence public.evolux_codigo_barra_grade_seq from public, anon;
grant usage on sequence public.evolux_codigo_barra_grade_seq to authenticated;

create or replace function public.evolux_gravar_grade_flexivel(
  p_empresa_id uuid, p_produto_id uuid, p_variacao_id uuid, p_codigo_barras text,
  p_descricao text, p_estoque numeric, p_estoque_anterior numeric, p_ativo boolean
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  v public.produto_variacoes%rowtype;
  v_codigo_barras text := nullif(btrim(p_codigo_barras), '');
  descricao_nova text := nullif(btrim(p_descricao), '');
  base_codigo text;
  digito_codigo integer;
begin
  if p_variacao_id is not null then
    select * into v from public.produto_variacoes
    where empresa_id = p_empresa_id and produto_id = p_produto_id and id = p_variacao_id for update;
    if not found then raise exception 'Variação não localizada.'; end if;
  end if;

  if p_ativo is not null then
    if p_variacao_id is null then raise exception 'Variação não localizada.'; end if;
    update public.produto_variacoes set ativo = p_ativo
    where empresa_id = p_empresa_id and produto_id = p_produto_id and id = p_variacao_id;
    if not found then raise exception 'Sem permissão para alterar a variação.' using errcode = '42501'; end if;
    return;
  end if;

  if v_codigo_barras is null or descricao_nova is null then
    raise exception 'Preencha o código de barras e a descrição.';
  end if;
  if p_estoque is not null and
    (p_estoque::text in ('NaN', 'Infinity', '-Infinity') or p_estoque < 0 or p_estoque <> round(p_estoque, 3)) then
    raise exception 'Informe uma quantidade válida, com até três casas decimais.';
  end if;
  if p_variacao_id is not null and p_estoque is not null and v.estoque_atual is distinct from p_estoque_anterior then
    raise exception 'O estoque mudou durante a edição. Reabra a aba e confira a quantidade atual.';
  end if;

  -- Mantém a rotina de estoque já usada pelo cadastro da grade.
  perform public.evolux_salvar_variacao(
    p_empresa_id => p_empresa_id, p_produto_id => p_produto_id, p_variacao_id => p_variacao_id,
    p_atributos => coalesce(v.atributos, jsonb_build_object('Descrição', descricao_nova, 'Código de barras', v_codigo_barras)),
    p_codigo_barras => v_codigo_barras, p_preco_venda => null,
    p_estoque => coalesce(p_estoque, v.estoque_atual, 0), p_ativo => coalesce(v.ativo, true)
  );

  update public.produto_variacoes set descricao = descricao_nova
  where empresa_id = p_empresa_id and produto_id = p_produto_id
    and (id = p_variacao_id or (p_variacao_id is null and codigo_barras = v_codigo_barras));
  if not found then raise exception 'Sem permissão para gravar a descrição.' using errcode = '42501'; end if;

  -- Prefixo 29 para uso interno, seguido de sequência e dígito verificador EAN-13.
  loop
    exit when not exists (
      select 1 from public.produtos
      where empresa_id = p_empresa_id and id = p_produto_id and nullif(btrim(codigo_barras), '') is null
    );

    base_codigo := '29' || lpad(nextval('public.evolux_codigo_barra_grade_seq'::regclass)::text, 10, '0');
    select (10 - sum(substr(base_codigo, pos, 1)::integer * case when pos % 2 = 0 then 3 else 1 end) % 10) % 10
      into digito_codigo from generate_series(1, 12) as g(pos);

    begin
      update public.produtos set codigo_barras = base_codigo || digito_codigo::text
      where empresa_id = p_empresa_id and id = p_produto_id and nullif(btrim(codigo_barras), '') is null;
      if not found and exists (
        select 1 from public.produtos
        where empresa_id = p_empresa_id and id = p_produto_id and nullif(btrim(codigo_barras), '') is null
      ) then
        raise exception 'Sem permissão para gerar o código de barras do produto principal.' using errcode = '42501';
      end if;
      exit;
    exception when unique_violation then
      -- O gatilho de unicidade verifica produtos e variações.
      continue;
    end;
  end loop;
end;
$$;

revoke all on function public.evolux_gravar_grade_flexivel(uuid,uuid,uuid,text,text,numeric,numeric,boolean) from public, anon;
grant execute on function public.evolux_gravar_grade_flexivel(uuid,uuid,uuid,text,text,numeric,numeric,boolean) to authenticated;

notify pgrst, 'reload schema';
commit;