BEGIN;
ALTER TABLE public.nfe_entrada_itens ADD COLUMN IF NOT EXISTS custo_sem_st_original numeric, ADD COLUMN IF NOT EXISTS custo_com_st_original numeric, ADD COLUMN IF NOT EXISTS custo_ajustado_por uuid;
CREATE OR REPLACE FUNCTION public.evolux_finalizar_entrada_xml_v181(p_empresa_id uuid,p_fornecedor_id uuid,p_chave text,p_numero text,p_serie text,p_emissao text,p_valor_total numeric,p_modelo text,p_itens jsonb,p_precos jsonb,p_xml text,p_duplicatas jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_id uuid; i jsonb; d jsonb; r record; a numeric; b numeric; v numeric; f text; cat uuid;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.empresa_usuarios WHERE empresa_id=p_empresa_id AND usuario_id=auth.uid() AND papel='administrador') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
 IF jsonb_typeof(p_duplicatas) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Duplicatas inválidas'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_duplicatas) x WHERE nullif(btrim(x->>'parcela'),'') IS NULL OR nullif(x->>'vencimento','') IS NULL OR coalesce((x->>'valor')::numeric,0)<=0) THEN RAISE EXCEPTION 'Confira as duplicatas'; END IF;
 IF (SELECT coalesce(sum((x->>'valor')::numeric),0) FROM jsonb_array_elements(p_duplicatas) x)>p_valor_total THEN RAISE EXCEPTION 'Duplicatas superiores ao total da nota'; END IF;
 v_id:=public.evolux_finalizar_entrada_xml_com_precos(p_empresa_id,p_fornecedor_id,p_chave,p_numero,p_serie,p_emissao,p_valor_total,p_modelo,p_itens,p_precos);
 UPDATE public.nfe_entradas SET xml_original=p_xml WHERE id=v_id;
 FOR i IN SELECT value FROM jsonb_array_elements(p_itens) LOOP
  a:=round((i->>'custo_sem_st')::numeric,4); b:=round((i->>'custo_com_st')::numeric,4);
  IF a IS NULL OR b IS NULL OR a<0 OR b<a THEN RAISE EXCEPTION 'Custos inválidos; reimporte o XML'; END IF;
  SELECT * INTO STRICT r FROM public.nfe_entrada_itens WHERE entrada_id=v_id AND numero_item=(i->>'numero')::integer;
  SELECT (x->>'preco')::numeric INTO v FROM jsonb_array_elements(p_precos) x WHERE x->>'codigo'=i->>'codigo' LIMIT 1;
  UPDATE public.nfe_entrada_itens SET custo_sem_st=a,custo_com_st=b,preco_venda_entrada=v,custo_sem_st_original=round((i->>'custo_sem_st_original')::numeric,4),custo_com_st_original=round((i->>'custo_com_st_original')::numeric,4),custo_ajustado_por=CASE WHEN a IS DISTINCT FROM round((i->>'custo_sem_st_original')::numeric,4) OR b IS DISTINCT FROM round((i->>'custo_com_st_original')::numeric,4) THEN auth.uid() ELSE NULL END WHERE id=r.id;
  UPDATE public.produtos SET preco_custo=round(a,2),preco_custo_st=round(b,2),updated_at=now() WHERE id=r.produto_id AND empresa_id=p_empresa_id;
  IF r.variacao_id IS NULL THEN
   IF (SELECT count(*) FROM public.nfe_entrada_itens WHERE entrada_id=v_id AND produto_id=r.produto_id AND variacao_id IS NULL)=1 THEN
    UPDATE public.produto_movimentacoes SET custo_unitario=round(a,2),custo_unitario_st=round(b,2) WHERE empresa_id=p_empresa_id AND produto_id=r.produto_id AND motivo='Entrada NF-e '||p_chave;
   END IF;
  END IF;
 END LOOP;
 SELECT razao_social INTO f FROM public.fornecedores WHERE id=p_fornecedor_id AND empresa_id=p_empresa_id;
 IF jsonb_array_length(p_duplicatas)>0 THEN
 INSERT INTO public.despesa_categorias(empresa_id,nome) VALUES(p_empresa_id,'Compra de mercadorias') ON CONFLICT DO NOTHING;
 SELECT id INTO cat FROM public.despesa_categorias WHERE empresa_id=p_empresa_id AND lower(btrim(nome))='compra de mercadorias' AND ativo LIMIT 1;
 IF cat IS NULL THEN RAISE EXCEPTION 'Ative a categoria Compra de mercadorias'; END IF;
 END IF;
 FOR d IN SELECT value FROM jsonb_array_elements(p_duplicatas) LOOP
  INSERT INTO public.evolux_contas_pagar(empresa_id,descricao,valor,vencimento,fornecedor,documento,parcela,emissao,nfe_entrada_id,categoria_id) VALUES(p_empresa_id,'Compra de mercadorias — NF-e '||p_numero,(d->>'valor')::numeric,(d->>'vencimento')::date,f,p_numero,d->>'parcela',nullif(p_emissao,'')::timestamptz::date,v_id,cat);
 END LOOP;
 RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.evolux_finalizar_entrada_xml_v181(uuid,uuid,text,text,text,text,numeric,text,jsonb,jsonb,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.evolux_finalizar_entrada_xml_v181(uuid,uuid,text,text,text,text,numeric,text,jsonb,jsonb,text,jsonb) TO authenticated;
COMMIT;
