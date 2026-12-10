begin;

create or replace function public.evolux_completar_fornecedor_xml(
  p_empresa_id uuid, p_fornecedor_id uuid, p_cnpj text, p_dados jsonb
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.empresa_usuarios
    where empresa_id = p_empresa_id and usuario_id = auth.uid() and papel = 'administrador'
  ) then
    raise exception 'Acesso restrito à administração.';
  end if;

  if p_cnpj is null or p_cnpj !~ '^[0-9]{14}$' or jsonb_typeof(p_dados) is distinct from 'object' then
    raise exception 'Confira os dados do emitente.';
  end if;

  update public.fornecedores f set
    nome_fantasia = case when nullif(btrim(f.nome_fantasia), '') is null
      then coalesce(nullif(btrim(p_dados->>'nome_fantasia'), ''), f.nome_fantasia) else f.nome_fantasia end,
    inscricao_estadual = case when nullif(btrim(f.inscricao_estadual), '') is null
      then coalesce(nullif(btrim(p_dados->>'inscricao_estadual'), ''), f.inscricao_estadual) else f.inscricao_estadual end,
    telefone = case when nullif(btrim(f.telefone), '') is null
      then coalesce(nullif(btrim(p_dados->>'telefone'), ''), f.telefone) else f.telefone end,
    email = case when nullif(btrim(f.email), '') is null
      then coalesce(nullif(btrim(p_dados->>'email'), ''), f.email) else f.email end,
    cep = case when nullif(btrim(f.cep), '') is null
      then coalesce(nullif(btrim(p_dados->>'cep'), ''), f.cep) else f.cep end,
    logradouro = case when nullif(btrim(f.logradouro), '') is null
      then coalesce(nullif(btrim(p_dados->>'logradouro'), ''), f.logradouro) else f.logradouro end,
    numero = case when nullif(btrim(f.numero), '') is null
      then coalesce(nullif(btrim(p_dados->>'numero'), ''), f.numero) else f.numero end,
    complemento = case when nullif(btrim(f.complemento), '') is null
      then coalesce(nullif(btrim(p_dados->>'complemento'), ''), f.complemento) else f.complemento end,
    bairro = case when nullif(btrim(f.bairro), '') is null
      then coalesce(nullif(btrim(p_dados->>'bairro'), ''), f.bairro) else f.bairro end,
    cidade = case when nullif(btrim(f.cidade), '') is null
      then coalesce(nullif(btrim(p_dados->>'cidade'), ''), f.cidade) else f.cidade end,
    uf = case when nullif(btrim(f.uf), '') is null
      then coalesce(nullif(btrim(p_dados->>'uf'), ''), f.uf) else f.uf end
  where f.empresa_id = p_empresa_id and f.id = p_fornecedor_id and f.cnpj = p_cnpj;

  if not found then raise exception 'Fornecedor não encontrado para este CNPJ.'; end if;
end;
$$;

revoke all on function public.evolux_completar_fornecedor_xml(uuid,uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.evolux_completar_fornecedor_xml(uuid,uuid,text,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
