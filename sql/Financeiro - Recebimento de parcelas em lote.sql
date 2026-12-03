BEGIN;
CREATE OR REPLACE FUNCTION public.evolux_receber_lote(p_empresa uuid,p_operador uuid,p_usuario uuid,p_turno uuid,p_forma text,p_itens jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item record;
BEGIN
 IF jsonb_typeof(p_itens) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Lista inválida'; END IF;
 IF jsonb_array_length(p_itens) NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'Quantidade inválida'; END IF;
 IF (SELECT count(DISTINCT x.parcela) FROM jsonb_to_recordset(p_itens) AS x(id uuid,parcela uuid,valor numeric)) <> jsonb_array_length(p_itens) OR (SELECT count(DISTINCT x.id) FROM jsonb_to_recordset(p_itens) AS x(id uuid,parcela uuid,valor numeric)) <> jsonb_array_length(p_itens) THEN RAISE EXCEPTION 'Parcelas ou protocolos duplicados'; END IF;
 FOR item IN SELECT * FROM jsonb_to_recordset(p_itens) AS x(id uuid,parcela uuid,valor numeric) ORDER BY parcela LOOP
   PERFORM public.evolux_receber_parcela(p_empresa,p_operador,p_usuario,p_turno,item.parcela,item.id,item.valor,p_forma);
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.evolux_receber_lote(uuid,uuid,uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.evolux_receber_lote(uuid,uuid,uuid,uuid,text,jsonb) TO service_role;
COMMIT;
