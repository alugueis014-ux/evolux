BEGIN;
ALTER TABLE public.evolux_contas_pagar ADD COLUMN IF NOT EXISTS categoria_id uuid REFERENCES public.despesa_categorias(id);
GRANT SELECT ON public.despesa_categorias TO service_role;
INSERT INTO public.despesa_categorias(empresa_id,nome)
SELECT id,'Compra de mercadorias' FROM public.empresas ON CONFLICT DO NOTHING;
CREATE OR REPLACE FUNCTION public.evolux_boleto_operacao(p_empresa uuid,p_operador uuid,p_acao text,p_dados jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE a public.evolux_contas_pagar%ROWTYPE; b public.evolux_contas_pagar%ROWTYPE; v numeric; j numeric; m numeric; d numeric; cat uuid;
BEGIN
IF NOT EXISTS(SELECT 1 FROM evolux_funcionarios WHERE id=p_operador AND empresa_id=p_empresa AND ativo AND papel='administrador') THEN RAISE EXCEPTION 'Acesso restrito'; END IF;
IF p_acao IN ('novo','editar') THEN
cat=nullif(p_dados->>'categoria_id','')::uuid;
IF cat IS NULL OR NOT EXISTS(SELECT 1 FROM public.despesa_categorias WHERE id=cat AND empresa_id=p_empresa AND ativo) THEN RAISE EXCEPTION 'Selecione uma categoria ativa da empresa'; END IF;
v=(p_dados->>'valor')::numeric; IF v IS NULL OR v<=0 OR coalesce(trim(p_dados->>'descricao'),'')='' OR coalesce(trim(p_dados->>'fornecedor'),'')='' THEN RAISE EXCEPTION 'Preencha fornecedor, descrição e valor'; END IF;
IF p_acao='novo' THEN INSERT INTO evolux_contas_pagar(empresa_id,descricao,valor,vencimento,fornecedor,documento,linha_digitavel,parcela,emissao,observacoes,categoria_id) VALUES(p_empresa,p_dados->>'descricao',v,(p_dados->>'vencimento')::date,p_dados->>'fornecedor',p_dados->>'documento',nullif(regexp_replace(coalesce(p_dados->>'linha_digitavel',''),'[^0-9]','','g'),''),p_dados->>'parcela',nullif(p_dados->>'emissao','')::date,p_dados->>'observacoes',cat) RETURNING * INTO b;
ELSE SELECT * INTO a FROM evolux_contas_pagar WHERE id=(p_dados->>'id')::uuid AND empresa_id=p_empresa FOR UPDATE; IF NOT FOUND OR a.situacao<>'pendente' THEN RAISE EXCEPTION 'Boleto não editável'; END IF;
UPDATE evolux_contas_pagar SET descricao=p_dados->>'descricao',valor=v,vencimento=(p_dados->>'vencimento')::date,fornecedor=p_dados->>'fornecedor',documento=p_dados->>'documento',linha_digitavel=nullif(regexp_replace(coalesce(p_dados->>'linha_digitavel',''),'[^0-9]','','g'),''),parcela=p_dados->>'parcela',emissao=nullif(p_dados->>'emissao','')::date,observacoes=p_dados->>'observacoes',categoria_id=cat WHERE id=a.id RETURNING * INTO b; END IF;
ELSE SELECT * INTO a FROM evolux_contas_pagar WHERE id=(p_dados->>'id')::uuid AND empresa_id=p_empresa FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Boleto inexistente'; END IF;
IF p_acao='baixar' AND a.situacao='pendente' THEN j=coalesce((p_dados->>'juros')::numeric,0);m=coalesce((p_dados->>'multa')::numeric,0);d=coalesce((p_dados->>'desconto')::numeric,0); IF j<0 OR m<0 OR d<0 OR a.valor+j+m-d<=0 OR coalesce(p_dados->>'forma_pagamento','') NOT IN ('PIX','Dinheiro','Débito','Crédito','Transferência','Boleto','Outros') OR (p_dados->>'pago_em')::date IS NULL OR (p_dados->>'pago_em')::date>(now() AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'Pagamento inválido'; END IF;
UPDATE evolux_contas_pagar SET situacao='pago',pago_em=(p_dados->>'pago_em')::date,forma_pagamento=p_dados->>'forma_pagamento',juros=j,multa=m,desconto=d,valor_pago=a.valor+j+m-d WHERE id=a.id RETURNING * INTO b;
ELSIF p_acao='estornar' AND a.situacao='pago' THEN UPDATE evolux_contas_pagar SET situacao='pendente',pago_em=NULL,forma_pagamento=NULL,valor_pago=NULL,juros=NULL,multa=NULL,desconto=NULL WHERE id=a.id RETURNING * INTO b;
ELSIF p_acao='cancelar' AND a.situacao='pendente' THEN UPDATE evolux_contas_pagar SET situacao='cancelado' WHERE id=a.id RETURNING * INTO b;
ELSE RAISE EXCEPTION 'Operação inválida para a situação atual'; END IF; END IF;
INSERT INTO evolux_boleto_auditoria(empresa_id,boleto_id,operador_id,acao,anterior,posterior) VALUES(p_empresa,b.id,p_operador,p_acao,to_jsonb(a),to_jsonb(b)); END; $$;
REVOKE ALL ON FUNCTION public.evolux_boleto_operacao(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.evolux_boleto_operacao(uuid,uuid,text,jsonb) TO service_role;
COMMIT;
