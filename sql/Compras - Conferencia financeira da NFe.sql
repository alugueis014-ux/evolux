BEGIN;
ALTER TABLE public.nfe_entradas ADD COLUMN IF NOT EXISTS motivo_ajuste_financeiro text, ADD COLUMN IF NOT EXISTS duplicatas_confirmadas jsonb, ADD COLUMN IF NOT EXISTS ajuste_financeiro_por uuid;
CREATE OR REPLACE FUNCTION public.evolux_finalizar_entrada_xml_seletiva_v183(p_empresa_id uuid,p_fornecedor_id uuid,p_chave text,p_numero text,p_serie text,p_emissao text,p_valor_total numeric,p_modelo text,p_itens jsonb,p_precos jsonb,p_xml text,p_duplicatas jsonb,p_ignorados jsonb,p_motivo_financeiro text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_id uuid; d jsonb; total numeric; f text; cat uuid;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.empresa_usuarios WHERE empresa_id=p_empresa_id AND usuario_id=auth.uid() AND papel='administrador') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
 IF jsonb_typeof(p_duplicatas) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Parcelas inválidas'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_duplicatas) x WHERE nullif(btrim(x->>'parcela'),'') IS NULL OR coalesce(x->>'vencimento','') !~ '^\d{4}-\d{2}-\d{2}$' OR coalesce((x->>'valor')::numeric,0)<=0 OR (x->>'valor')::numeric<>round((x->>'valor')::numeric,2)) THEN RAISE EXCEPTION 'Confira as parcelas'; END IF;
 IF (SELECT count(DISTINCT btrim(x->>'parcela')) FROM jsonb_array_elements(p_duplicatas) x)<>jsonb_array_length(p_duplicatas) THEN RAISE EXCEPTION 'Parcelas repetidas'; END IF;
 SELECT coalesce(sum((x->>'valor')::numeric),0) INTO total FROM jsonb_array_elements(p_duplicatas) x;
 IF jsonb_array_length(p_duplicatas)>0 AND total<>p_valor_total AND nullif(btrim(p_motivo_financeiro),'') IS NULL THEN RAISE EXCEPTION 'Justifique a diferença financeira'; END IF;
 v_id:=public.evolux_finalizar_entrada_xml_seletiva(p_empresa_id,p_fornecedor_id,p_chave,p_numero,p_serie,p_emissao,p_valor_total,p_modelo,p_itens,p_precos,p_xml,'[]'::jsonb,p_ignorados);
 UPDATE public.nfe_entradas SET motivo_ajuste_financeiro=nullif(btrim(p_motivo_financeiro),''),duplicatas_confirmadas=p_duplicatas,ajuste_financeiro_por=auth.uid() WHERE id=v_id AND empresa_id=p_empresa_id;
 IF jsonb_array_length(p_duplicatas)>0 THEN
 SELECT razao_social INTO STRICT f FROM public.fornecedores WHERE id=p_fornecedor_id AND empresa_id=p_empresa_id;
 INSERT INTO public.despesa_categorias(empresa_id,nome) VALUES(p_empresa_id,'Compra de mercadorias') ON CONFLICT DO NOTHING;
 SELECT id INTO cat FROM public.despesa_categorias WHERE empresa_id=p_empresa_id AND lower(btrim(nome))='compra de mercadorias' AND ativo LIMIT 1;
 IF cat IS NULL THEN RAISE EXCEPTION 'Ative a categoria Compra de mercadorias'; END IF;
 FOR d IN SELECT value FROM jsonb_array_elements(p_duplicatas) LOOP
 INSERT INTO public.evolux_contas_pagar(empresa_id,descricao,valor,vencimento,fornecedor,documento,parcela,emissao,nfe_entrada_id,categoria_id) VALUES(p_empresa_id,'Compra de mercadorias — NF-e '||p_numero,(d->>'valor')::numeric,(d->>'vencimento')::date,f,p_numero,btrim(d->>'parcela'),nullif(p_emissao,'')::timestamptz::date,v_id,cat);
 END LOOP;
 END IF;
 RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.evolux_finalizar_entrada_xml_seletiva_v183(uuid,uuid,text,text,text,text,numeric,text,jsonb,jsonb,text,jsonb,jsonb,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.evolux_finalizar_entrada_xml_seletiva_v183(uuid,uuid,text,text,text,text,numeric,text,jsonb,jsonb,text,jsonb,jsonb,text) TO authenticated;
COMMIT;
