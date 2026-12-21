-- Instalar no Supabase depois de aplicar as migrations atuais da entrada de NF-e
-- e do cadastro de lotes (evolux_lotes_validade).
BEGIN;
CREATE OR REPLACE FUNCTION public.evolux_finalizar_entrada_xml_seletiva_v184(
  p_empresa_id uuid,
  p_fornecedor_id uuid,
  p_chave text,
  p_numero text,
  p_serie text,
  p_emissao text,
  p_valor_total numeric,
  p_modelo text,
  p_itens jsonb,
  p_precos jsonb,
  p_xml text,
  p_duplicatas jsonb,
  p_ignorados jsonb,
  p_motivo_financeiro text,
  p_lotes jsonb
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_id uuid;
  v_lote jsonb;
  v_item record;
  v_estoque record;
BEGIN
  IF jsonb_typeof(p_lotes) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Dados de lote inválidos';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_lotes) x
    WHERE coalesce(x->>'numero','') !~ '^[0-9]+$'
       OR nullif(btrim(x->>'lote'),'') IS NULL
       OR length(btrim(x->>'lote')) > 100
       OR coalesce(x->>'validade','') !~ '^\d{4}-\d{2}-\d{2}$'
       OR jsonb_typeof(x->'quantidade') IS DISTINCT FROM 'number'
       OR coalesce((x->>'quantidade')::numeric,0) <= 0
  ) THEN
    RAISE EXCEPTION 'Confira lote, validade e quantidade';
  END IF;

  v_id := public.evolux_finalizar_entrada_xml_seletiva_v183(
    p_empresa_id,p_fornecedor_id,p_chave,p_numero,p_serie,p_emissao,
    p_valor_total,p_modelo,p_itens,p_precos,p_xml,p_duplicatas,
    p_ignorados,p_motivo_financeiro
  );

  FOR v_item IN
    SELECT (x->>'numero')::integer AS numero, sum((x->>'quantidade')::numeric) AS quantidade
    FROM jsonb_array_elements(p_lotes) x
    GROUP BY (x->>'numero')::integer
  LOOP
    SELECT produto_id,variacao_id,quantidade_estoque
      INTO STRICT v_estoque
      FROM public.nfe_entrada_itens
     WHERE entrada_id=v_id AND numero_item=v_item.numero;
    IF v_estoque.variacao_id IS NOT NULL THEN
      RAISE EXCEPTION 'A validade por variação de grade ainda não está disponível';
    END IF;
    IF abs(v_item.quantidade-v_estoque.quantidade_estoque) > 0.000001 THEN
      RAISE EXCEPTION 'A soma das quantidades do lote não confere com o item %',v_item.numero;
    END IF;
  END LOOP;

  FOR v_lote IN SELECT value FROM jsonb_array_elements(p_lotes)
  LOOP
    SELECT produto_id INTO STRICT v_estoque
      FROM public.nfe_entrada_itens
     WHERE entrada_id=v_id AND numero_item=(v_lote->>'numero')::integer;
    INSERT INTO public.evolux_lotes_validade(empresa_id,produto_id,lote,validade,quantidade)
    VALUES(p_empresa_id,v_estoque.produto_id,btrim(v_lote->>'lote'),(v_lote->>'validade')::date,(v_lote->>'quantidade')::numeric)
    ON CONFLICT(empresa_id,produto_id,lote,validade)
    DO UPDATE SET quantidade=public.evolux_lotes_validade.quantidade+EXCLUDED.quantidade;
  END LOOP;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.evolux_finalizar_entrada_xml_seletiva_v184(uuid,uuid,text,text,text,text,numeric,text,jsonb,jsonb,text,jsonb,jsonb,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.evolux_finalizar_entrada_xml_seletiva_v184(uuid,uuid,text,text,text,text,numeric,text,jsonb,jsonb,text,jsonb,jsonb,text,jsonb) TO authenticated;
COMMIT;
