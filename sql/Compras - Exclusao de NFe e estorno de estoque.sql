BEGIN;
CREATE TABLE IF NOT EXISTS public.evolux_nfe_exclusoes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid NOT NULL, nota_id uuid NOT NULL UNIQUE,
 usuario_id uuid NOT NULL, operador_id uuid NOT NULL, motivo text NOT NULL, dados jsonb NOT NULL, criado_em timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.evolux_nfe_exclusoes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.evolux_nfe_exclusoes FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.evolux_excluir_nfe_teste(p_empresa uuid,p_nota uuid,p_usuario uuid,p_operador uuid,p_motivo text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n public.nfe_entradas%ROWTYPE; r record; p public.produtos%ROWTYPE; anterior record;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.empresa_usuarios WHERE empresa_id=p_empresa AND usuario_id=p_usuario AND papel='administrador') OR NOT EXISTS(SELECT 1 FROM public.evolux_funcionarios WHERE id=p_operador AND empresa_id=p_empresa AND ativo AND papel='administrador') OR nullif(btrim(p_motivo),'') IS NULL THEN RAISE EXCEPTION 'Sem autorização'; END IF;
 SELECT * INTO STRICT n FROM public.nfe_entradas WHERE id=p_nota AND empresa_id=p_empresa FOR UPDATE;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_empresa::text||n.chave_acesso,0));
 IF NOT EXISTS(SELECT 1 FROM public.nfe_entrada_itens WHERE entrada_id=n.id) THEN RAISE EXCEPTION 'Nota sem itens'; END IF;
 IF EXISTS(SELECT 1 FROM public.nfe_entrada_itens WHERE entrada_id=n.id AND (empresa_id<>p_empresa OR variacao_id IS NOT NULL OR quantidade_estoque IS NULL OR quantidade_estoque<=0)) THEN RAISE EXCEPTION 'Nota com grade ou conversão não comprovada: estorno bloqueado'; END IF;
 PERFORM 1 FROM public.evolux_contas_pagar WHERE nfe_entrada_id=n.id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.evolux_contas_pagar WHERE nfe_entrada_id=n.id AND (empresa_id<>p_empresa OR situacao<>'pendente' OR pago_em IS NOT NULL OR coalesce(valor_pago,0)<>0)) THEN RAISE EXCEPTION 'Conta vinculada já movimentada'; END IF;
 IF EXISTS(SELECT 1 FROM public.evolux_contas_pagar WHERE empresa_id=p_empresa AND documento=n.numero AND nfe_entrada_id IS NULL) THEN RAISE EXCEPTION 'Possível boleto manual: confira antes de excluir'; END IF;
 INSERT INTO public.evolux_nfe_exclusoes(empresa_id,nota_id,usuario_id,operador_id,motivo,dados) VALUES(p_empresa,n.id,p_usuario,p_operador,p_motivo,jsonb_build_object('nota',to_jsonb(n),'itens',(SELECT jsonb_agg(to_jsonb(i)) FROM public.nfe_entrada_itens i WHERE entrada_id=n.id),'contas',(SELECT jsonb_agg(to_jsonb(c)) FROM public.evolux_contas_pagar c WHERE nfe_entrada_id=n.id)));
 FOR r IN SELECT produto_id,sum(quantidade_estoque) qtd FROM public.nfe_entrada_itens WHERE entrada_id=n.id GROUP BY produto_id ORDER BY produto_id LOOP
 SELECT * INTO STRICT p FROM public.produtos WHERE id=r.produto_id AND empresa_id=p_empresa FOR UPDATE;
 IF p.estoque_atual<r.qtd OR EXISTS(SELECT 1 FROM public.produto_variacoes WHERE produto_id=p.id) THEN RAISE EXCEPTION 'Estoque insuficiente ou grade: %',p.descricao; END IF;
 IF EXISTS(SELECT 1 FROM public.evolux_lotes_validade WHERE empresa_id=p_empresa AND produto_id=p.id) THEN RAISE EXCEPTION 'Produto com lotes registrados: %',p.descricao; END IF;
 IF EXISTS(SELECT 1 FROM public.produto_movimentacoes WHERE empresa_id=p_empresa AND produto_id=p.id AND tipo='saida' AND created_at>=n.created_at) OR EXISTS(SELECT 1 FROM public.produto_ajustes_estoque WHERE empresa_id=p_empresa AND produto_id=p.id AND created_at>=n.created_at) THEN RAISE EXCEPTION 'Produto movimentado após a entrada: %',p.descricao; END IF;
 IF (SELECT coalesce(sum(quantidade),0) FROM public.produto_movimentacoes WHERE empresa_id=p_empresa AND produto_id=p.id AND tipo='entrada' AND created_at>=n.created_at AND motivo='Entrada NF-e '||n.chave_acesso)<>r.qtd THEN RAISE EXCEPTION 'Movimentação original divergente: %',p.descricao; END IF;
 INSERT INTO public.produto_movimentacoes(empresa_id,produto_id,tipo,quantidade,custo_unitario,custo_unitario_st,numero_nota,motivo) VALUES(p_empresa,p.id,'saida',r.qtd,p.preco_custo,p.preco_custo_st,n.numero,'Estorno NF-e '||n.chave_acesso);
 -- Mantém preço comercial. Restaura custo apenas quando existe compra anterior comprovada e nenhuma entrada posterior.
 IF NOT EXISTS(SELECT 1 FROM public.produto_movimentacoes WHERE empresa_id=p_empresa AND produto_id=p.id AND tipo='entrada' AND created_at>=n.created_at AND motivo IS DISTINCT FROM 'Entrada NF-e '||n.chave_acesso) THEN
 SELECT custo_unitario,custo_unitario_st INTO anterior FROM public.produto_movimentacoes WHERE empresa_id=p_empresa AND produto_id=p.id AND tipo='entrada' AND created_at<n.created_at AND motivo LIKE 'Entrada NF-e %' AND NOT EXISTS(SELECT 1 FROM public.evolux_nfe_exclusoes e WHERE e.empresa_id=p_empresa AND e.dados->'nota'->>'chave_acesso'=substring(produto_movimentacoes.motivo from 15)) ORDER BY created_at DESC,id DESC LIMIT 1;
 IF FOUND AND anterior.custo_unitario IS NOT NULL THEN UPDATE public.produtos SET preco_custo=anterior.custo_unitario,preco_custo_st=anterior.custo_unitario_st WHERE id=p.id; ELSE UPDATE public.produtos SET preco_custo_st=NULL WHERE id=p.id; END IF;
 END IF;
 END LOOP;
 DELETE FROM public.evolux_contas_pagar WHERE nfe_entrada_id=n.id;
 DELETE FROM public.nfe_entrada_itens WHERE entrada_id=n.id;
 DELETE FROM public.nfe_entradas WHERE id=n.id;
END $$;
REVOKE ALL ON FUNCTION public.evolux_excluir_nfe_teste(uuid,uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.evolux_excluir_nfe_teste(uuid,uuid,uuid,uuid,text) TO service_role;
COMMIT;
