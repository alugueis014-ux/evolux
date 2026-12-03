BEGIN;
CREATE TABLE IF NOT EXISTS public.evolux_crediario_parcelas(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),venda_id uuid NOT NULL REFERENCES public.evolux_crediario(venda_id),numero integer NOT NULL,vencimento date NOT NULL,valor numeric(14,2) NOT NULL CHECK(valor>0),UNIQUE(venda_id,numero));
ALTER TABLE public.evolux_crediario_parcelas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.evolux_crediario_parcelas FROM anon,authenticated;
GRANT SELECT,INSERT ON public.evolux_crediario_parcelas TO service_role;
INSERT INTO public.evolux_crediario_parcelas(venda_id,numero,vencimento,valor) SELECT venda_id,1,vencimento,valor FROM public.evolux_crediario c WHERE NOT EXISTS(SELECT 1 FROM public.evolux_crediario_parcelas p WHERE p.venda_id=c.venda_id);
ALTER TABLE public.evolux_crediario_recebimentos ADD COLUMN IF NOT EXISTS parcela_id uuid REFERENCES public.evolux_crediario_parcelas(id), ADD COLUMN IF NOT EXISTS caixa_turno_id uuid REFERENCES public.caixa_turnos(id), ADD COLUMN IF NOT EXISTS principal numeric(14,2), ADD COLUMN IF NOT EXISTS encargos numeric(14,2) DEFAULT 0;
UPDATE public.evolux_crediario_recebimentos r SET parcela_id=p.id,principal=r.valor FROM public.evolux_crediario_parcelas p WHERE p.venda_id=r.venda_id AND p.numero=1 AND r.parcela_id IS NULL;
CREATE OR REPLACE FUNCTION public.evolux_finalizar_crediario(p_empresa_id uuid, p_caixa_turno_id uuid, p_cliente_id uuid, p_chave_operacao uuid, p_itens jsonb, p_pagamentos jsonb, p_desconto numeric, p_usuario uuid, p_operador uuid, p_vencimento date, p_crediario numeric, p_parcelas integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_usuario uuid;
    v_dados jsonb;
    v_admin uuid;
    v_venda_id uuid;
    v_numero bigint;
    v_existente record;
    v_item record;
    v_produto record;
    v_subtotal numeric(14,2) := 0;
    v_total numeric(14,2);
    v_desconto numeric(14,2);
    v_dinheiro numeric(14,2);
    v_pix numeric(14,2);
    v_cartao numeric(14,2);
    v_debito numeric(14,2) := 0;
    v_credito numeric(14,2) := 0;
    v_detalhe jsonb;
    v_modalidade_atual text;
    v_valor_atual numeric(14,2);
    v_recebido numeric(14,2);
    v_troco numeric(14,2);
    v_qtd_itens integer := 0;
    v_cartao_detalhes jsonb;
    v_pagamentos_cartao jsonb;
    v_modalidade text;
    v_bandeira text;
    v_parcelas integer;
    v_taxa numeric(8,4);
    v_taxa_valor numeric(14,2);
    v_taxa_ativa boolean;
BEGIN
    IF p_parcelas IS NULL OR p_parcelas NOT BETWEEN 1 AND 60 OR p_crediario*100<p_parcelas THEN RAISE EXCEPTION 'Parcelamento inválido'; END IF;
    v_usuario := p_usuario;
    IF p_cliente_id IS NULL OR p_vencimento IS NULL OR p_vencimento < (now() AT TIME ZONE 'America/Sao_Paulo')::date OR p_crediario IS NULL OR p_crediario <= 0 OR p_crediario <> round(p_crediario,2) THEN RAISE EXCEPTION 'Cliente, vencimento e valor do crediário obrigatórios'; END IF;

    IF v_usuario IS NULL THEN
        RAISE EXCEPTION 'Usuário não autenticado';
    END IF;

    IF p_empresa_id IS NULL
       OR p_caixa_turno_id IS NULL
       OR p_chave_operacao IS NULL THEN
        RAISE EXCEPTION 'Identificação da operação incompleta';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.empresa_usuarios eu
        WHERE eu.empresa_id = p_empresa_id
          AND eu.usuario_id = v_usuario
    ) THEN
        RAISE EXCEPTION 'Usuário não pertence à empresa';
    END IF;

    -- Serializa tentativas com a mesma chave.
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(
            p_empresa_id::text || ':' || p_chave_operacao::text,
            0
        )
    );

    SELECT id, numero
      INTO v_existente
    FROM public.vendas
    WHERE empresa_id = p_empresa_id
      AND chave_operacao = p_chave_operacao
      AND caixa_turno_id = p_caixa_turno_id
      AND operador_id = p_usuario;

    IF FOUND THEN
        IF NOT EXISTS (SELECT 1 FROM public.evolux_crediario WHERE venda_id=v_existente.id AND funcionario_id=p_operador) THEN RAISE EXCEPTION 'Operação já utilizada'; END IF;
        RETURN jsonb_build_object(
            'sucesso', true,
            'duplicada', true,
            'venda_id', v_existente.id,
            'numero', v_existente.numero, 'parcelas', (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.numero) FROM public.evolux_crediario_parcelas p WHERE p.venda_id=v_existente.id)
        );
    END IF;

    -- Bloqueia o turno durante a finalização.
    PERFORM 1
    FROM public.caixa_turnos ct
    WHERE ct.id = p_caixa_turno_id
      AND ct.empresa_id = p_empresa_id
      AND ct.operador_id = v_usuario
      AND ct.funcionario_id = p_operador
      AND ct.situacao = 'aberto'
      AND ct.fechado_em IS NULL
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Caixa não está aberto para este operador';
    END IF;

    IF p_cliente_id IS NOT NULL AND NOT EXISTS (
        SELECT 1
        FROM public.clientes c
        WHERE c.id = p_cliente_id
          AND c.empresa_id = p_empresa_id
          AND c.ativo = true
    ) THEN
        RAISE EXCEPTION 'Cliente inválido para esta empresa';
    END IF;

    IF jsonb_typeof(p_itens) IS DISTINCT FROM 'array'
       OR jsonb_array_length(p_itens) = 0 THEN
        RAISE EXCEPTION 'A venda precisa ter produtos';
    END IF;

    IF jsonb_typeof(p_pagamentos) IS DISTINCT FROM 'object'
       OR (p_pagamentos - 'dinheiro' - 'pix' - 'cartao' - 'cartao_detalhes' - 'cartoes') <> '{}'::jsonb THEN
        RAISE EXCEPTION 'Formas de pagamento inválidas';
    END IF;

    -- Compatibilidade: a chave antiga cartao_detalhes continua aceita.
    -- O formato novo usa cartoes.debito e cartoes.credito, cada qual com valor, bandeira e parcelas.
    v_pagamentos_cartao := p_pagamentos->'cartoes';
    v_cartao_detalhes := p_pagamentos->'cartao_detalhes';
    IF v_pagamentos_cartao IS NOT NULL AND v_cartao_detalhes IS NOT NULL THEN
        RAISE EXCEPTION 'Não misture os formatos de cartão';
    END IF;
    IF v_pagamentos_cartao IS NOT NULL THEN
        IF jsonb_typeof(v_pagamentos_cartao) <> 'object'
           OR (v_pagamentos_cartao - 'debito' - 'credito') <> '{}'::jsonb
           OR COALESCE((p_pagamentos->>'cartao')::numeric, 0) <> 0 THEN
            RAISE EXCEPTION 'Formato dos cartões inválido';
        END IF;
        FOR v_modalidade_atual, v_detalhe IN
            SELECT key, value FROM jsonb_each(v_pagamentos_cartao)
        LOOP
            IF jsonb_typeof(v_detalhe) <> 'object'
               OR (v_detalhe - 'valor' - 'bandeira' - 'parcelas') <> '{}'::jsonb
               OR jsonb_typeof(v_detalhe->'valor') <> 'number'
               OR (v_detalhe->>'valor') !~ '^[0-9]+([.][0-9]{1,2})?$'
               OR (v_detalhe->>'valor')::numeric <= 0
               OR (v_detalhe->>'valor')::numeric > 9999999999 THEN
                RAISE EXCEPTION 'Valor do cartão inválido';
            END IF;
            IF v_modalidade_atual = 'debito' THEN
                v_debito := (v_detalhe->>'valor')::numeric;
            ELSIF v_modalidade_atual = 'credito' THEN
                v_credito := (v_detalhe->>'valor')::numeric;
            ELSE
                RAISE EXCEPTION 'Modalidade inválida';
            END IF;
        END LOOP;
    ELSIF v_cartao_detalhes IS NOT NULL THEN
        IF jsonb_typeof(v_cartao_detalhes) <> 'object'
           OR (v_cartao_detalhes - 'modalidade' - 'bandeira' - 'parcelas') <> '{}'::jsonb
           OR COALESCE((p_pagamentos->>'cartao')::numeric, 0) <= 0 THEN
            RAISE EXCEPTION 'Detalhes do cartão inválidos';
        END IF;
        v_modalidade := v_cartao_detalhes->>'modalidade';
        v_bandeira := v_cartao_detalhes->>'bandeira';
        IF v_modalidade NOT IN ('debito','credito') OR v_modalidade IS NULL
           OR v_bandeira NOT IN ('visa','mastercard','elo','amex','diners') OR v_bandeira IS NULL
           OR jsonb_typeof(v_cartao_detalhes->'parcelas') <> 'number'
           OR (v_cartao_detalhes->>'parcelas') !~ '^[1-3]$' THEN
            RAISE EXCEPTION 'Detalhes do cartão inválidos';
        END IF;
        v_parcelas := (v_cartao_detalhes->>'parcelas')::integer;
        IF (v_modalidade = 'debito' AND v_parcelas <> 1)
           OR (v_modalidade = 'debito' AND v_bandeira IN ('amex','diners')) THEN
            RAISE EXCEPTION 'Cartão de débito inválido';
        END IF;
        SELECT t.taxa_percentual, t.ativo INTO v_taxa, v_taxa_ativa
        FROM public.evolux_formas_pagamento_taxas t
        WHERE t.empresa_id = p_empresa_id AND t.forma = v_modalidade
          AND t.bandeira = v_bandeira
          AND t.parcelas = CASE WHEN v_modalidade = 'debito' THEN 0 ELSE v_parcelas END
        LIMIT 1;
        IF NOT FOUND OR v_taxa_ativa IS DISTINCT FROM TRUE
           OR v_taxa IS NULL OR v_taxa < 0 OR v_taxa > 100 THEN
            RAISE EXCEPTION 'Taxa de cartão não cadastrada ou inativa';
        END IF;
    END IF;

    -- Confere e soma os produtos pelo preço do banco.
    FOR v_item IN
        SELECT
            (item->>'produto_id')::uuid AS produto_id,
            SUM((item->>'quantidade')::numeric) AS quantidade
        FROM jsonb_array_elements(p_itens) AS item
        GROUP BY (item->>'produto_id')::uuid
        ORDER BY (item->>'produto_id')::uuid
    LOOP
        IF v_item.produto_id IS NULL
           OR v_item.quantidade IS NULL
           OR v_item.quantidade <> trunc(v_item.quantidade)
           OR v_item.quantidade <= 0
           OR v_item.quantidade > 99999 THEN
            RAISE EXCEPTION 'Quantidade ou produto inválido';
        END IF;

        SELECT *
          INTO v_produto
        FROM public.produtos
        WHERE id = v_item.produto_id
          AND empresa_id = p_empresa_id
          AND ativo = true
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Produto indisponível';
        END IF;

        IF v_produto.estoque_atual < v_item.quantidade THEN
            RAISE EXCEPTION 'Estoque insuficiente: %',v_produto.descricao;
        END IF;

        IF v_produto.preco_venda < 0
           OR v_produto.preco_venda <> round(v_produto.preco_venda, 2) THEN
            RAISE EXCEPTION 'Preço inválido: %',
                v_produto.descricao;
        END IF;

        v_subtotal := v_subtotal +
            v_produto.preco_venda * v_item.quantidade;

        v_qtd_itens := v_qtd_itens + 1;
    END LOOP;

    v_desconto := COALESCE(p_desconto, 0);

    IF v_desconto < 0
       OR v_desconto > v_subtotal
       OR v_desconto <> round(v_desconto, 2) THEN
        RAISE EXCEPTION 'Desconto inválido';
    END IF;

    v_total := v_subtotal - v_desconto;

    v_dinheiro := COALESCE((p_pagamentos->>'dinheiro')::numeric, 0);
    v_pix := COALESCE((p_pagamentos->>'pix')::numeric, 0);
    v_cartao := COALESCE((p_pagamentos->>'cartao')::numeric, 0) + v_debito + v_credito;

    IF v_dinheiro < 0 OR v_pix < 0 OR v_cartao < 0
       OR v_dinheiro <> round(v_dinheiro, 2)
       OR v_pix <> round(v_pix, 2)
       OR v_cartao <> round(v_cartao, 2) THEN
        RAISE EXCEPTION 'Valores de pagamento inválidos';
    END IF;

    v_recebido := v_dinheiro + v_pix + v_cartao + p_crediario;

    IF v_recebido < v_total THEN
        RAISE EXCEPTION 'Pagamento insuficiente';
    END IF;

    -- PIX e cartão não podem gerar troco.
    IF v_pix + v_cartao + p_crediario > v_total THEN
        RAISE EXCEPTION 'PIX e cartão ultrapassam o total da venda';
    END IF;

    v_troco := v_recebido - v_total;

    IF v_troco > v_dinheiro THEN
        RAISE EXCEPTION 'Troco maior que o dinheiro recebido';
    END IF;

    INSERT INTO public.vendas (
        empresa_id, cliente_id, operador_id,
        caixa_turno_id, chave_operacao,
        subtotal, desconto, total, troco, situacao
    )
    VALUES (
        p_empresa_id, p_cliente_id, v_usuario,
        p_caixa_turno_id, p_chave_operacao,
        v_subtotal, v_desconto, v_total,
        v_troco, 'concluida'
    )
    RETURNING id, numero INTO v_venda_id, v_numero;

    -- Itens e movimentações de estoque.
    FOR v_item IN
        SELECT
            (item->>'produto_id')::uuid AS produto_id,
            SUM((item->>'quantidade')::numeric) AS quantidade
        FROM jsonb_array_elements(p_itens) AS item
        GROUP BY (item->>'produto_id')::uuid
        ORDER BY (item->>'produto_id')::uuid
    LOOP
        SELECT *
          INTO v_produto
        FROM public.produtos
        WHERE id = v_item.produto_id
          AND empresa_id = p_empresa_id;

        INSERT INTO public.venda_itens (
            venda_id, produto_id, descricao,
            quantidade, preco_unitario, subtotal, custo_unitario
        )
        VALUES (
            v_venda_id, v_item.produto_id,
            v_produto.descricao, v_item.quantidade,
            v_produto.preco_venda,
            v_produto.preco_venda * v_item.quantidade,
            v_produto.preco_custo
        );

        -- O trigger existente desconta o estoque.
        -- Não atualizar produtos.estoque_atual aqui.
        INSERT INTO public.produto_movimentacoes (
            empresa_id, produto_id, tipo,
            quantidade, custo_unitario,
            numero_nota, motivo
        )
        VALUES (
            p_empresa_id, v_item.produto_id,
            'saida', v_item.quantidade,
            v_produto.preco_custo,
            v_numero::text,
            'Venda PDV #' || v_numero::text
        );
    END LOOP;

    IF v_dinheiro > 0 THEN
        INSERT INTO public.venda_pagamentos(venda_id, forma, valor)
        VALUES (v_venda_id, 'dinheiro', v_dinheiro);
    END IF;

    IF v_pix > 0 THEN
        INSERT INTO public.venda_pagamentos(venda_id, forma, valor)
        VALUES (v_venda_id, 'pix', v_pix);
    END IF;

    IF v_pagamentos_cartao IS NOT NULL THEN
        -- Calcula cada modalidade exclusivamente sobre seu valor, nunca sobre o total da venda.
        FOR v_modalidade_atual, v_detalhe IN
            SELECT key, value FROM jsonb_each(v_pagamentos_cartao)
        LOOP
            v_valor_atual := (v_detalhe->>'valor')::numeric;
            v_bandeira := v_detalhe->>'bandeira';
            IF v_bandeira NOT IN ('visa','mastercard','elo','amex','diners') OR v_bandeira IS NULL
               OR jsonb_typeof(v_detalhe->'parcelas') <> 'number'
               OR (v_detalhe->>'parcelas') !~ '^[1-3]$' THEN
                RAISE EXCEPTION 'Bandeira ou parcelas inválidas';
            END IF;
            v_parcelas := (v_detalhe->>'parcelas')::integer;
            IF (v_modalidade_atual = 'debito' AND v_parcelas <> 1)
               OR (v_modalidade_atual = 'debito' AND v_bandeira IN ('amex','diners')) THEN
                RAISE EXCEPTION 'Cartão de débito inválido';
            END IF;
            SELECT t.taxa_percentual, t.ativo INTO v_taxa, v_taxa_ativa
            FROM public.evolux_formas_pagamento_taxas t
            WHERE t.empresa_id = p_empresa_id AND t.forma = v_modalidade_atual
              AND t.bandeira = v_bandeira
              AND t.parcelas = CASE WHEN v_modalidade_atual = 'debito' THEN 0 ELSE v_parcelas END
            LIMIT 1;
            IF NOT FOUND OR v_taxa_ativa IS DISTINCT FROM TRUE
               OR v_taxa IS NULL OR v_taxa < 0 OR v_taxa > 100 THEN
                RAISE EXCEPTION 'Taxa de cartão não cadastrada ou inativa';
            END IF;
            v_taxa_valor := round(v_valor_atual * v_taxa / 100, 2);
            INSERT INTO public.venda_pagamentos
              (venda_id, forma, valor, modalidade, bandeira, parcelas,
               taxa_percentual, taxa_valor, valor_liquido)
            VALUES (v_venda_id, 'cartao', v_valor_atual, v_modalidade_atual, v_bandeira,
                    v_parcelas, v_taxa, v_taxa_valor, v_valor_atual - v_taxa_valor);
        END LOOP;
    ELSIF v_cartao > 0 THEN
        IF v_cartao_detalhes IS NOT NULL THEN
            v_taxa_valor := round(v_cartao * v_taxa / 100, 2);
            INSERT INTO public.venda_pagamentos
              (venda_id, forma, valor, modalidade, bandeira, parcelas,
               taxa_percentual, taxa_valor, valor_liquido)
            VALUES (v_venda_id, 'cartao', v_cartao, v_modalidade, v_bandeira,
                    v_parcelas, v_taxa, v_taxa_valor, v_cartao - v_taxa_valor);
        ELSE
            INSERT INTO public.venda_pagamentos(venda_id, forma, valor)
            VALUES (v_venda_id, 'cartao', v_cartao);
        END IF;
    END IF;

    INSERT INTO public.venda_pagamentos(venda_id,forma,valor) VALUES(v_venda_id,'crediario',p_crediario);
    INSERT INTO public.evolux_crediario(venda_id,empresa_id,cliente_id,funcionario_id,vencimento,valor) VALUES(v_venda_id,p_empresa_id,p_cliente_id,p_operador,p_vencimento,p_crediario);
    INSERT INTO public.evolux_crediario_parcelas(venda_id,numero,vencimento,valor)
    SELECT v_venda_id,i,(p_vencimento+make_interval(months=>i-1))::date,(floor(p_crediario*100/p_parcelas)+CASE WHEN i<=mod(p_crediario*100,p_parcelas) THEN 1 ELSE 0 END)/100 FROM generate_series(1,p_parcelas) i;
    RETURN jsonb_build_object(
        'parcelas',(SELECT jsonb_agg(to_jsonb(p) ORDER BY p.numero) FROM public.evolux_crediario_parcelas p WHERE p.venda_id=v_venda_id),
        'sucesso', true,
        'duplicada', false,
        'venda_id', v_venda_id,
        'numero', v_numero,
        'subtotal', v_subtotal,
        'desconto', v_desconto,
        'total', v_total,
        'recebido', v_recebido,
        'troco', v_troco,
        'itens', v_qtd_itens
    );
END;
$function$;
REVOKE ALL ON FUNCTION public.evolux_finalizar_crediario(uuid,uuid,uuid,uuid,jsonb,jsonb,numeric,uuid,uuid,date,numeric,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.evolux_finalizar_crediario(uuid,uuid,uuid,uuid,jsonb,jsonb,numeric,uuid,uuid,date,numeric,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.evolux_receber_parcela(p_empresa uuid,p_operador uuid,p_usuario uuid,p_turno uuid,p_parcela uuid,p_id uuid,p_valor numeric,p_forma text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p record; principal numeric; pagos numeric; dias integer; encargos numeric; parte numeric; BEGIN
 SELECT x.* INTO p FROM public.evolux_crediario_parcelas x JOIN public.evolux_crediario c ON c.venda_id=x.venda_id WHERE x.id=p_parcela AND c.empresa_id=p_empresa FOR UPDATE OF x;
 IF NOT FOUND THEN RAISE EXCEPTION 'Parcela inválida'; END IF;
 IF EXISTS(SELECT 1 FROM public.evolux_crediario_recebimentos WHERE id=p_id AND parcela_id=p_parcela AND valor=p_valor AND forma=p_forma AND funcionario_id=p_operador) THEN RETURN; END IF;
 PERFORM 1 FROM public.caixa_turnos WHERE id=p_turno AND empresa_id=p_empresa AND funcionario_id=p_operador AND operador_id=p_usuario AND situacao='aberto' AND fechado_em IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Abra seu turno de caixa'; END IF;
 SELECT p.valor-coalesce(sum(r.principal),0),coalesce(sum(r.encargos),0) INTO principal,pagos FROM public.evolux_crediario_recebimentos r WHERE r.parcela_id=p_parcela;
 dias:=greatest(0,(now() AT TIME ZONE 'America/Sao_Paulo')::date-p.vencimento);
 encargos:=CASE WHEN dias>0 AND principal>0 THEN greatest(0,round(p.valor*0.02+p.valor*0.01*dias/30,2)-pagos) ELSE 0 END;
 IF p_valor IS NULL OR p_valor<=0 OR p_valor<>round(p_valor,2) OR p_valor>principal+encargos OR p_forma NOT IN ('dinheiro','pix','cartao') THEN RAISE EXCEPTION 'Valor inválido'; END IF;
 parte:=least(encargos,p_valor);
 INSERT INTO public.evolux_crediario_recebimentos(id,venda_id,funcionario_id,valor,forma,parcela_id,caixa_turno_id,principal,encargos) VALUES(p_id,p.venda_id,p_operador,p_valor,p_forma,p_parcela,p_turno,p_valor-parte,parte);
END $$;
REVOKE ALL ON FUNCTION public.evolux_receber_parcela(uuid,uuid,uuid,uuid,uuid,uuid,numeric,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.evolux_receber_parcela(uuid,uuid,uuid,uuid,uuid,uuid,numeric,text) TO service_role;
REVOKE EXECUTE ON FUNCTION public.evolux_receber_crediario(uuid,uuid,uuid,uuid,numeric,text) FROM service_role;
REVOKE EXECUTE ON FUNCTION public.evolux_finalizar_crediario(uuid,uuid,uuid,uuid,jsonb,jsonb,numeric,uuid,uuid,date,numeric) FROM service_role;
COMMIT;
