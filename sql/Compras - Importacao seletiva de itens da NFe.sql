BEGIN;
ALTER TABLE public.nfe_entradas ADD COLUMN IF NOT EXISTS itens_ignorados jsonb NOT NULL DEFAULT '[]'::jsonb;
CREATE OR REPLACE FUNCTION public.evolux_finalizar_entrada_xml_seletiva(p_empresa_id uuid,p_fornecedor_id uuid,p_chave text,p_numero text,p_serie text,p_emissao text,p_valor_total numeric,p_modelo text,p_itens jsonb,p_precos jsonb,p_xml text,p_duplicatas jsonb,p_ignorados jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_id uuid;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.empresa_usuarios WHERE empresa_id=p_empresa_id AND usuario_id=auth.uid() AND papel='administrador') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
 IF jsonb_typeof(p_ignorados) IS DISTINCT FROM 'array' OR jsonb_typeof(p_itens) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Itens inválidos'; END IF;
 IF jsonb_array_length(p_itens)=0 THEN RAISE EXCEPTION 'Selecione ao menos um item'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_ignorados) x WHERE coalesce(x->>'numero','') !~ '^[0-9]+$') OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_ignorados) x JOIN jsonb_array_elements(p_itens) y ON x->>'numero'=y->>'numero') THEN RAISE EXCEPTION 'Itens ignorados inválidos ou repetidos na importação'; END IF;
 IF (SELECT count(DISTINCT x->>'numero') FROM jsonb_array_elements(p_ignorados) x)<>jsonb_array_length(p_ignorados) THEN RAISE EXCEPTION 'Itens ignorados repetidos'; END IF;
 v_id:=public.evolux_finalizar_entrada_xml_v181(p_empresa_id,p_fornecedor_id,p_chave,p_numero,p_serie,p_emissao,p_valor_total,p_modelo,p_itens,p_precos,p_xml,p_duplicatas);
 UPDATE public.nfe_entradas SET itens_ignorados=p_ignorados WHERE id=v_id AND empresa_id=p_empresa_id;
 RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.evolux_finalizar_entrada_xml_seletiva(uuid,uuid,text,text,text,text,numeric,text,jsonb,jsonb,text,jsonb,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.evolux_finalizar_entrada_xml_seletiva(uuid,uuid,text,text,text,text,numeric,text,jsonb,jsonb,text,jsonb,jsonb) TO authenticated;
COMMIT;
