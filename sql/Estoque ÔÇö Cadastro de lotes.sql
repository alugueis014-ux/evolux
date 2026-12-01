-- Executar primeiro em ambiente de teste. Não altera estoque existente.
begin;
create table if not exists public.evolux_lotes_validade (
 id uuid primary key default gen_random_uuid(), empresa_id uuid not null, produto_id uuid not null,
 lote text not null check (length(trim(lote)) between 1 and 100), validade date not null,
 quantidade numeric not null check (quantidade > 0), unique(empresa_id,produto_id,lote,validade)
);
alter table public.evolux_lotes_validade enable row level security;
revoke all on public.evolux_lotes_validade from anon, authenticated;
grant select,insert,update,delete on public.evolux_lotes_validade to service_role;
create or replace function public.evolux_registrar_lote_validade(p_empresa uuid,p_produto uuid,p_lote text,p_validade date,p_quantidade numeric) returns void language plpgsql security invoker set search_path=public as $$
declare saldo numeric; registrado numeric;
begin
 select estoque_atual into saldo from produtos where id=p_produto and empresa_id=p_empresa and ativo=true for update;
 if not found then raise exception 'Produto inválido'; end if;
 if p_quantidade is null or p_quantidade<=0 or p_quantidade>saldo or p_quantidade<>round(p_quantidade,3) then raise exception 'Quantidade inválida'; end if;
 select coalesce(sum(quantidade),0) into registrado from evolux_lotes_validade where empresa_id=p_empresa and produto_id=p_produto;
 if registrado+p_quantidade>saldo then raise exception 'Quantidade dos lotes excede o estoque atual'; end if;
 insert into evolux_lotes_validade(empresa_id,produto_id,lote,validade,quantidade) values(p_empresa,p_produto,trim(p_lote),p_validade,p_quantidade)
 on conflict(empresa_id,produto_id,lote,validade) do update set quantidade=evolux_lotes_validade.quantidade+excluded.quantidade;
end;$$;
revoke all on function public.evolux_registrar_lote_validade(uuid,uuid,text,date,numeric) from public,anon,authenticated;
grant execute on function public.evolux_registrar_lote_validade(uuid,uuid,text,date,numeric) to service_role;
commit;
