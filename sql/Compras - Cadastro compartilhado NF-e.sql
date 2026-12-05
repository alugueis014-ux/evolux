BEGIN;
CREATE OR REPLACE FUNCTION public.evolux_criar_produto_xml_vinculado_v182(p_empresa_id uuid,p_fornecedor_id uuid,p_codigo_fornecedor text,p_descricao text,p_codigo_barras text,p_unidade text,p_preco_custo numeric,p_preco_venda numeric,p_preco_custo_st numeric,p_ativo boolean) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_id uuid;
BEGIN
 IF p_preco_custo_st IS NOT NULL AND p_preco_custo_st<p_preco_custo THEN RAISE EXCEPTION 'Custo com ST inválido'; END IF;
 IF p_ativo IS DISTINCT FROM true THEN RAISE EXCEPTION 'Produto da NF-e deve estar ativo'; END IF;
 v_id:=public.evolux_criar_produto_xml_vinculado(p_empresa_id,p_fornecedor_id,p_codigo_fornecedor,p_descricao,p_codigo_barras,p_unidade,p_preco_custo,p_preco_venda);
 UPDATE public.produtos SET preco_custo_st=p_preco_custo_st WHERE id=v_id AND empresa_id=p_empresa_id;
 RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.evolux_criar_produto_xml_vinculado_v182(uuid,uuid,text,text,text,text,numeric,numeric,numeric,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.evolux_criar_produto_xml_vinculado_v182(uuid,uuid,text,text,text,text,numeric,numeric,numeric,boolean) TO authenticated;
COMMIT;
