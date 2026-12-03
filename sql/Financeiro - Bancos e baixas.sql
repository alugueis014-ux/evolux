BEGIN;
CREATE TABLE IF NOT EXISTS public.evolux_bancos (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid NOT NULL REFERENCES public.empresas(id), nome text NOT NULL, agencia text NOT NULL DEFAULT '', conta text NOT NULL DEFAULT '', tipo text NOT NULL DEFAULT 'corrente', saldo_inicial numeric(14,2) NOT NULL DEFAULT 0, data_inicial date NOT NULL, ativo boolean NOT NULL DEFAULT true, UNIQUE(empresa_id,id)
);
CREATE TABLE IF NOT EXISTS public.evolux_banco_movimentos (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid NOT NULL, banco_id uuid NOT NULL, boleto_id uuid REFERENCES public.evolux_contas_pagar(id), operador_id uuid NOT NULL REFERENCES public.evolux_funcionarios(id), data date NOT NULL, descricao text NOT NULL, valor numeric(14,2) NOT NULL CHECK(valor<>0), criado_em timestamptz NOT NULL DEFAULT now(), FOREIGN KEY(empresa_id,banco_id) REFERENCES public.evolux_bancos(empresa_id,id)
);
CREATE INDEX IF NOT EXISTS evolux_banco_movimentos_conta ON public.evolux_banco_movimentos(empresa_id,banco_id,data);
ALTER TABLE public.evolux_bancos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evolux_banco_movimentos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.evolux_bancos,public.evolux_banco_movimentos FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.evolux_bancos,public.evolux_banco_movimentos TO service_role;
ALTER TABLE public.evolux_contas_pagar ADD COLUMN IF NOT EXISTS banco_id uuid;
CREATE OR REPLACE FUNCTION public.evolux_banco_operacao(p_empresa uuid,p_operador uuid,p_acao text,p_dados jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.evolux_bancos%ROWTYPE; t public.evolux_contas_pagar%ROWTYPE; v numeric; dt date; destino uuid;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.evolux_funcionarios WHERE id=p_operador AND empresa_id=p_empresa AND ativo AND papel='administrador') THEN RAISE EXCEPTION 'Acesso restrito'; END IF;
 IF p_acao='novo' THEN
 IF nullif(trim(p_dados->>'nome'),'') IS NULL OR (p_dados->>'data_inicial')::date IS NULL THEN RAISE EXCEPTION 'Informe banco e data inicial'; END IF;
 INSERT INTO public.evolux_bancos(empresa_id,nome,agencia,conta,tipo,saldo_inicial,data_inicial) VALUES(p_empresa,trim(p_dados->>'nome'),coalesce(p_dados->>'agencia',''),coalesce(p_dados->>'conta',''),coalesce(p_dados->>'tipo','corrente'),coalesce((p_dados->>'saldo_inicial')::numeric,0),(p_dados->>'data_inicial')::date); RETURN;
 END IF;
 IF p_acao IN ('baixar','estornar') THEN
 SELECT * INTO t FROM public.evolux_contas_pagar WHERE empresa_id=p_empresa AND id=(p_dados->>'id')::uuid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Boleto inexistente'; END IF;
 IF p_acao='baixar' THEN
 SELECT * INTO b FROM public.evolux_bancos WHERE empresa_id=p_empresa AND id=(p_dados->>'banco_id')::uuid AND ativo FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Selecione uma conta ativa'; END IF;
 dt=(p_dados->>'pago_em')::date; IF dt<b.data_inicial THEN RAISE EXCEPTION 'Pagamento anterior ao saldo inicial'; END IF;
 PERFORM public.evolux_boleto_operacao(p_empresa,p_operador,p_acao,p_dados);
 UPDATE public.evolux_contas_pagar SET banco_id=b.id WHERE id=t.id RETURNING * INTO t;
 INSERT INTO public.evolux_banco_movimentos(empresa_id,banco_id,boleto_id,operador_id,data,descricao,valor) VALUES(p_empresa,b.id,t.id,p_operador,dt,'Pagamento: '||t.descricao,-t.valor_pago);
 ELSE
 PERFORM public.evolux_boleto_operacao(p_empresa,p_operador,p_acao,p_dados);
 IF t.banco_id IS NOT NULL THEN
 INSERT INTO public.evolux_banco_movimentos(empresa_id,banco_id,boleto_id,operador_id,data,descricao,valor) VALUES(p_empresa,t.banco_id,t.id,p_operador,(now() AT TIME ZONE 'America/Sao_Paulo')::date,'Estorno: '||t.descricao,t.valor_pago);
 UPDATE public.evolux_contas_pagar SET banco_id=NULL WHERE id=t.id;
 END IF;
 END IF; RETURN;
 END IF;
 IF p_acao NOT IN ('entrada','saida','transferencia') THEN RAISE EXCEPTION 'Operação inválida'; END IF;
 v=(p_dados->>'valor')::numeric; dt=(p_dados->>'data')::date; destino=nullif(p_dados->>'destino','')::uuid;
 IF v IS NULL OR v<=0 OR v<>round(v,2) OR dt IS NULL OR dt>(now() AT TIME ZONE 'America/Sao_Paulo')::date OR nullif(trim(p_dados->>'descricao'),'') IS NULL THEN RAISE EXCEPTION 'Movimentação inválida'; END IF;
 PERFORM id FROM public.evolux_bancos WHERE empresa_id=p_empresa AND id IN ((p_dados->>'banco_id')::uuid,destino) ORDER BY id FOR UPDATE;
 SELECT * INTO b FROM public.evolux_bancos WHERE empresa_id=p_empresa AND id=(p_dados->>'banco_id')::uuid AND ativo;
 IF NOT FOUND OR dt<b.data_inicial THEN RAISE EXCEPTION 'Conta ou data inválida'; END IF;
 IF p_acao='transferencia' AND (destino IS NULL OR destino=b.id OR NOT EXISTS(SELECT 1 FROM public.evolux_bancos WHERE empresa_id=p_empresa AND id=destino AND ativo AND data_inicial<=dt)) THEN RAISE EXCEPTION 'Destino inválido'; END IF;
 INSERT INTO public.evolux_banco_movimentos(empresa_id,banco_id,operador_id,data,descricao,valor) VALUES(p_empresa,b.id,p_operador,dt,p_dados->>'descricao',CASE WHEN p_acao='entrada' THEN v ELSE -v END);
 IF p_acao='transferencia' THEN INSERT INTO public.evolux_banco_movimentos(empresa_id,banco_id,operador_id,data,descricao,valor) VALUES(p_empresa,destino,p_operador,dt,p_dados->>'descricao',v); END IF;
END $$;
REVOKE ALL ON FUNCTION public.evolux_banco_operacao(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.evolux_banco_operacao(uuid,uuid,text,jsonb) TO service_role;
COMMIT;
