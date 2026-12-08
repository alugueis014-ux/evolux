begin;

alter table public.produto_fornecedor_vinculos
 add column if not exists ean_embalagem text
 check (ean_embalagem ~ '^[0-9]{8,14}$' and ean_embalagem !~ '^0+$'),
 add column if not exists fator_embalagem integer;

alter table public.produto_fornecedor_vinculos
 drop constraint if exists produto_fornecedor_vinculos_fator_embalagem_check;
alter table public.produto_fornecedor_vinculos
 add constraint produto_fornecedor_vinculos_fator_embalagem_check
 check (fator_embalagem between 1 and 100000);

create or replace function public.evolux_limpar_embalagem_ao_trocar_vinculo()
returns trigger language plpgsql set search_path='' as $$
begin
 if (new.produto_id,new.variacao_id) is distinct from (old.produto_id,old.variacao_id) then
  new.ean_embalagem:=null;
  new.fator_embalagem:=null;
 end if;
 return new;
end;
$$;
drop trigger if exists evolux_limpar_embalagem_ao_trocar_vinculo on public.produto_fornecedor_vinculos;
create trigger evolux_limpar_embalagem_ao_trocar_vinculo
before update of produto_id,variacao_id on public.produto_fornecedor_vinculos
for each row execute function public.evolux_limpar_embalagem_ao_trocar_vinculo();

create or replace function public.evolux_vincular_embalagem_xml(
 p_empresa_id uuid,p_fornecedor_id uuid,p_codigo_fornecedor text,p_produto_id uuid,
 p_variacao_id uuid,p_ean text,p_fator integer
) returns void language plpgsql security definer set search_path='' as $$
declare
 v_codigo text:=btrim(p_codigo_fornecedor);
 v_ean text:=btrim(p_ean);
begin
 if auth.uid() is null or not exists (
  select 1 from public.empresa_usuarios e where e.empresa_id=p_empresa_id and e.usuario_id=auth.uid()
 ) then raise exception 'Acesso restrito.'; end if;
 if v_codigo is null or v_codigo='' or v_ean is null or v_ean !~ '^[0-9]{8,14}$'
  or v_ean ~ '^0+$' or p_fator is null or p_fator not between 1 and 100000 then
  raise exception 'Confira o código do fornecedor, o EAN e a quantidade de unidades da embalagem.';
 end if;

 perform public.evolux_vincular_item_fornecedor(p_empresa_id,p_fornecedor_id,v_codigo,p_produto_id,p_variacao_id);
 update public.produto_fornecedor_vinculos v set ean_embalagem=v_ean,fator_embalagem=p_fator
 where v.empresa_id=p_empresa_id and v.fornecedor_id=p_fornecedor_id and v.codigo_fornecedor=v_codigo
  and v.produto_id=p_produto_id and v.variacao_id is not distinct from p_variacao_id;
 if not found then raise exception 'Não foi possível localizar o vínculo do fornecedor.'; end if;
end;
$$;
revoke all on function public.evolux_limpar_embalagem_ao_trocar_vinculo(),
 public.evolux_vincular_embalagem_xml(uuid,uuid,text,uuid,uuid,text,integer) from public,anon,authenticated;
grant execute on function public.evolux_vincular_embalagem_xml(uuid,uuid,text,uuid,uuid,text,integer) to authenticated;
notify pgrst,'reload schema';
commit;
