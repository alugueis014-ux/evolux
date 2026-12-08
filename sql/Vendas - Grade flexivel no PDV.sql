begin;

alter table public.venda_itens
  add column if not exists variacao_id uuid references public.produto_variacoes(id);

-- As rotinas legadas de estorno e troca movimentam o produto principal.
create or replace function public.evolux_proteger_estorno_venda_grade()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'vendas' then
    if old.situacao is distinct from new.situacao and new.situacao = 'cancelada'
       and exists (select 1 from public.venda_itens i where i.venda_id = old.id and i.variacao_id is not null) then
      raise exception 'Esta venda tem variações. O estorno por variação ainda não está disponível.';
    end if;
  elsif new.venda_item_id is not null
        and exists (select 1 from public.venda_itens i where i.id = new.venda_item_id and i.variacao_id is not null) then
    raise exception 'A devolução de itens de grade ainda não está disponível.';
  end if;
  return new;
end;
$$;
revoke all on function public.evolux_proteger_estorno_venda_grade() from public, anon, authenticated;

drop trigger if exists evolux_proteger_cancelamento_grade on public.vendas;
create trigger evolux_proteger_cancelamento_grade before update of situacao on public.vendas
  for each row execute function public.evolux_proteger_estorno_venda_grade();

drop trigger if exists evolux_proteger_devolucao_grade on public.venda_troca_itens;
create trigger evolux_proteger_devolucao_grade before insert on public.venda_troca_itens
  for each row execute function public.evolux_proteger_estorno_venda_grade();


CREATE OR REPLACE FUNCTION public.evolux_finalizar_venda_grade(p_empresa_id uuid, p_caixa_turno_id uuid, p_cliente_id uuid, p_chave_operacao uuid, p_itens jsonb, p_pagamentos jsonb, p_desconto numeric DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_usuario uuid;
    v_venda_id uuid;
    v_numero bigint;
    v_existente record;
    v_item record;
    v_produto record;
    v_variacao public.produto_variacoes%rowtype;
    v_descricao_item text;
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
    v_usuario := (SELECT auth.uid());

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
      AND chave_operacao = p_chave_operacao;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'sucesso', true,
            'duplicada', true,
            'venda_id', v_existente.id,
            'numero', v_existente.numero
        );
    END IF;

    -- Bloqueia o turno durante a finalização.
    PERFORM 1
    FROM public.caixa_turnos ct
    WHERE ct.id = p_caixa_turno_id
      AND ct.empresa_id = p_empresa_id
      AND ct.operador_id = v_usuario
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
               OR (v_detalhe->>'valor') !~ '^\d+(\.\d{1,2})?$'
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
            (item->>'variacao_id')::uuid AS variacao_id,
            SUM((item->>'quantidade')::numeric) AS quantidade
        FROM jsonb_array_elements(p_itens) AS item
        GROUP BY (item->>'produto_id')::uuid, (item->>'variacao_id')::uuid
        ORDER BY (item->>'produto_id')::uuid, (item->>'variacao_id')::uuid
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

        IF v_item.variacao_id IS NOT NULL THEN
            SELECT v.* INTO v_variacao
            FROM public.produto_variacoes v
            WHERE v.id = v_item.variacao_id AND v.produto_id = v_item.produto_id
              AND v.empresa_id = p_empresa_id AND v.ativo = true
            FOR UPDATE;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'Variação indisponível: %', v_produto.descricao;
            END IF;
            IF coalesce(v_variacao.estoque_atual, 0) < v_item.quantidade THEN
                RAISE EXCEPTION 'Estoque insuficiente: %', format('%s · %s', v_produto.descricao, coalesce(v_variacao.descricao, v_variacao.codigo_barras));
            END IF;
        ELSIF v_produto.estoque_atual < v_item.quantidade THEN
            RAISE EXCEPTION 'Estoque insuficiente: %', v_produto.descricao;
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

    v_recebido := v_dinheiro + v_pix + v_cartao;

    IF v_recebido < v_total THEN
        RAISE EXCEPTION 'Pagamento insuficiente';
    END IF;

    -- PIX e cartão não podem gerar troco.
    IF v_pix + v_cartao > v_total THEN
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
            (item->>'variacao_id')::uuid AS variacao_id,
            SUM((item->>'quantidade')::numeric) AS quantidade
        FROM jsonb_array_elements(p_itens) AS item
        GROUP BY (item->>'produto_id')::uuid, (item->>'variacao_id')::uuid
        ORDER BY (item->>'produto_id')::uuid, (item->>'variacao_id')::uuid
    LOOP
        SELECT *
          INTO v_produto
        FROM public.produtos
        WHERE id = v_item.produto_id
          AND empresa_id = p_empresa_id;

        v_descricao_item := v_produto.descricao;
        IF v_item.variacao_id IS NOT NULL THEN
            SELECT v.* INTO STRICT v_variacao
            FROM public.produto_variacoes v
            WHERE v.id = v_item.variacao_id AND v.produto_id = v_item.produto_id AND v.empresa_id = p_empresa_id;

            v_descricao_item := concat_ws(' · ', v_produto.descricao, coalesce(
                nullif(v_variacao.descricao, ''),
                (SELECT string_agg(format('%s: %s', a.key, a.value), ' · ' ORDER BY a.key)
                 FROM jsonb_each_text(v_variacao.atributos) a),
                v_variacao.codigo_barras
            ));
        END IF;

        INSERT INTO public.venda_itens (
            venda_id, produto_id, variacao_id, descricao,
            quantidade, preco_unitario, subtotal, custo_unitario
        )
        VALUES (
            v_venda_id, v_item.produto_id, v_item.variacao_id,
            v_descricao_item, v_item.quantidade,
            v_produto.preco_venda,
            v_produto.preco_venda * v_item.quantidade,
            v_produto.preco_custo
        );

        IF v_item.variacao_id IS NOT NULL THEN
            -- A auditoria da grade registra automaticamente o ajuste da variação.
            UPDATE public.produto_variacoes v
            SET estoque_atual = v.estoque_atual - v_item.quantidade
            WHERE v.id = v_item.variacao_id AND v.produto_id = v_item.produto_id
              AND v.empresa_id = p_empresa_id;
        ELSE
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
        END IF;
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

    RETURN jsonb_build_object(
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

revoke all on function public.evolux_finalizar_venda_grade(uuid,uuid,uuid,uuid,jsonb,jsonb,numeric) from public, anon;
grant execute on function public.evolux_finalizar_venda_grade(uuid,uuid,uuid,uuid,jsonb,jsonb,numeric) to authenticated;

notify pgrst, 'reload schema';
commit;
