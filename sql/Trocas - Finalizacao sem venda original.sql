BEGIN;
ALTER TABLE public.venda_trocas ADD COLUMN IF NOT EXISTS desconto_pdv numeric(14,2) NOT NULL DEFAULT 0;
ALTER TABLE public.venda_trocas ALTER COLUMN venda_id DROP NOT NULL;
CREATE OR REPLACE FUNCTION public.evolux_executar_troca_pdv(p_venda_id uuid, p_devolvidos jsonb, p_novos jsonb, p_motivo text, p_destino text DEFAULT NULL::text, p_forma text DEFAULT NULL::text, p_caixa_turno_id uuid DEFAULT NULL::uuid, p_chave_operacao uuid DEFAULT NULL::uuid, p_desconto numeric DEFAULT 0, p_pagamentos jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_venda public.vendas%ROWTYPE;
 v_item public.venda_itens%ROWTYPE;
 v_prod public.produtos%ROWTYPE;
 v_turno public.caixa_turnos%ROWTYPE;
 v_troca_id uuid;
 v_user uuid:=auth.uid();
 v_cliente uuid;
 v_reg jsonb;
 v_id uuid;
 v_qtd numeric;
 v_cond text;
 v_preco numeric;
 v_total_dev numeric:=0;
 v_total_novo numeric:=0;
 v_dif numeric;
 v_ja numeric;
 v_qtd_total numeric;
 v_valor numeric;
 v_saldo numeric;
 v_escala numeric;
 v_res jsonb;
 v_bruto numeric;
 v_pago numeric;
BEGIN
 IF v_user IS NULL THEN RAISE EXCEPTION 'Usuário não autenticado.'; END IF;
 IF p_chave_operacao IS NULL THEN RAISE EXCEPTION 'Chave da operação obrigatória.'; END IF;
 IF p_motivo IS NULL OR length(btrim(p_motivo))<5 OR length(p_motivo)>1000 THEN RAISE EXCEPTION 'Informe motivo de 5 a 1000 caracteres.'; END IF;
 IF jsonb_typeof(p_devolvidos) IS DISTINCT FROM 'array' OR jsonb_array_length(p_devolvidos)=0
    OR jsonb_typeof(p_novos) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Itens da troca inválidos.'; END IF;
 IF jsonb_array_length(p_devolvidos)>100 OR jsonb_array_length(p_novos)>100 THEN RAISE EXCEPTION 'Limite de itens excedido.'; END IF;

 -- Serializa trocas e cancelamentos sobre a venda original.
 IF p_venda_id IS NULL THEN
   SELECT * INTO v_turno FROM public.caixa_turnos WHERE id=p_caixa_turno_id FOR UPDATE;
   IF NOT FOUND OR v_turno.operador_id IS DISTINCT FROM v_user OR v_turno.situacao IS DISTINCT FROM 'aberto' OR v_turno.fechado_em IS NOT NULL THEN RAISE EXCEPTION 'Caixa indisponível'; END IF;
   v_venda.empresa_id:=v_turno.empresa_id;
 ELSE
 SELECT * INTO v_venda FROM public.vendas WHERE id=p_venda_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Venda não encontrada.'; END IF;
 END IF;
 IF NOT public.evolux_pode_realizar_troca(v_venda.empresa_id) THEN RAISE EXCEPTION 'Operador sem autorização nesta empresa.'; END IF;
 SELECT id INTO v_troca_id FROM public.venda_trocas
 WHERE empresa_id=v_venda.empresa_id AND chave_operacao=p_chave_operacao;
 IF FOUND THEN RETURN jsonb_build_object('sucesso',true,'troca_id',v_troca_id,'repetida',true); END IF;
 IF p_venda_id IS NULL THEN v_escala:=1; ELSE
 IF v_venda.situacao<>'concluida' THEN RAISE EXCEPTION 'Somente vendas concluídas podem ser trocadas.'; END IF;
 IF v_venda.subtotal<=0 OR v_venda.total<0 THEN RAISE EXCEPTION 'Valores da venda original inválidos.'; END IF;
 v_cliente:=v_venda.cliente_id;
 -- Aplica desconto original proporcionalmente aos valores devolvidos.
 v_escala:=v_venda.total/v_venda.subtotal;
 IF v_escala<0 OR v_escala>1 THEN RAISE EXCEPTION 'Desconto original incompatível com a troca.'; END IF;
 END IF;

 -- Bloqueia todos os produtos envolvidos em ordem estável para evitar estoque concorrente.
 PERFORM 1 FROM public.produtos p WHERE p.empresa_id=v_venda.empresa_id AND p.id IN (
  SELECT vi.produto_id FROM public.venda_itens vi WHERE vi.id IN
   (SELECT (j->>'venda_item_id')::uuid FROM jsonb_array_elements(p_devolvidos) j)
  UNION SELECT (j->>'produto_id')::uuid FROM jsonb_array_elements(p_devolvidos) j WHERE p_venda_id IS NULL
  UNION SELECT (j->>'produto_id')::uuid FROM jsonb_array_elements(p_novos) j
 ) ORDER BY p.id FOR UPDATE;

 -- Não permite repetir o mesmo item original dentro da mesma requisição.
 IF (SELECT count(*) FROM jsonb_array_elements(p_devolvidos)) <>
    (SELECT count(DISTINCT CASE WHEN p_venda_id IS NULL THEN j->>'produto_id' ELSE j->>'venda_item_id' END) FROM jsonb_array_elements(p_devolvidos) j) THEN
   RAISE EXCEPTION 'Item original duplicado na solicitação.';
 END IF;

 -- Validar turno se houver fluxo financeiro; não aceitar turno de outra empresa ou fechado.
 IF p_caixa_turno_id IS NOT NULL THEN
   SELECT * INTO v_turno FROM public.caixa_turnos WHERE id=p_caixa_turno_id FOR UPDATE;
   IF NOT FOUND OR v_turno.empresa_id<>v_venda.empresa_id OR v_turno.situacao<>'aberto' OR v_turno.fechado_em IS NOT NULL OR v_turno.operador_id<>v_user THEN
     RAISE EXCEPTION 'Caixa inválido, fechado ou de outro operador.';
   END IF;
 END IF;

 -- Calcular quantidades devolvidas e preços da venda original.
 FOR v_reg IN SELECT value FROM jsonb_array_elements(p_devolvidos) LOOP
   v_id:=(v_reg->>'venda_item_id')::uuid;
   v_qtd:=(v_reg->>'quantidade')::numeric;
   v_cond:=v_reg->>'condicao';
   IF v_qtd IS NULL OR v_qtd<=0 OR v_qtd>999999 OR v_cond NOT IN ('bom','danificado','analise') OR v_cond IS NULL THEN
     RAISE EXCEPTION 'Quantidade ou condição de devolução inválida.';
   END IF;
   IF p_venda_id IS NULL THEN
     SELECT * INTO v_prod FROM public.produtos WHERE id=(v_reg->>'produto_id')::uuid AND empresa_id=v_venda.empresa_id AND ativo;
     IF NOT FOUND THEN RAISE EXCEPTION 'Produto devolvido inválido'; END IF;
     v_total_dev:=v_total_dev+round(v_qtd*v_prod.preco_venda,2);
     CONTINUE;
   END IF;
   SELECT * INTO v_item FROM public.venda_itens WHERE id=v_id AND venda_id=p_venda_id;
   IF NOT FOUND THEN RAISE EXCEPTION 'Item não pertence à venda original.'; END IF;
   SELECT * INTO v_prod FROM public.produtos WHERE id=v_item.produto_id AND empresa_id=v_venda.empresa_id;
   IF NOT FOUND THEN RAISE EXCEPTION 'Produto original não pertence à empresa.'; END IF;
   SELECT coalesce(sum(ti.quantidade),0) INTO v_ja FROM public.venda_troca_itens ti
    JOIN public.venda_trocas t ON t.id=ti.troca_id
    WHERE ti.venda_item_id=v_id AND ti.tipo='devolvido' AND t.situacao='concluida' AND t.venda_id=p_venda_id;
   IF v_qtd+v_ja>v_item.quantidade THEN RAISE EXCEPTION 'Quantidade excede saldo disponível para devolução: %',v_item.descricao; END IF;
   v_total_dev:=v_total_dev + round(v_qtd*v_item.preco_unitario*v_escala,2);
 END LOOP;

 FOR v_reg IN SELECT value FROM jsonb_array_elements(p_novos) LOOP
   v_id:=(v_reg->>'produto_id')::uuid;
   v_qtd:=(v_reg->>'quantidade')::numeric;
   IF v_qtd IS NULL OR v_qtd<=0 OR v_qtd>999999 THEN RAISE EXCEPTION 'Quantidade do produto novo inválida.'; END IF;
   SELECT * INTO v_prod FROM public.produtos WHERE id=v_id AND empresa_id=v_venda.empresa_id AND ativo=true;
   IF NOT FOUND THEN RAISE EXCEPTION 'Produto novo não encontrado ou inativo.'; END IF;
   v_total_novo:=v_total_novo + round(v_qtd*v_prod.preco_venda,2);
 END LOOP;

 v_bruto:=round(v_total_novo-v_total_dev,2);
 IF p_desconto IS NULL OR p_desconto<0 OR p_desconto<>round(p_desconto,2) OR p_desconto>greatest(v_bruto,0) THEN RAISE EXCEPTION 'Desconto inválido'; END IF;
 IF p_caixa_turno_id IS NULL OR EXISTS(SELECT 1 FROM public.evolux_caixa_revisoes WHERE caixa_turno_id=p_caixa_turno_id) THEN RAISE EXCEPTION 'Turno indisponível para troca'; END IF;
 IF jsonb_typeof(p_pagamentos) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Pagamentos inválidos'; END IF;
 v_dif:=v_bruto-p_desconto;
 IF v_dif<0 THEN RAISE EXCEPTION 'Reembolso pelo PDV ainda indisponível'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_pagamentos) j WHERE coalesce(j->>'forma','') NOT IN ('dinheiro','pix') OR (j->>'valor') IS NULL OR (j->>'valor')::numeric<=0 OR (j->>'valor')::numeric<>round((j->>'valor')::numeric,2)) THEN RAISE EXCEPTION 'Pagamento inválido ou cartão ainda indisponível'; END IF;
 SELECT coalesce(sum((j->>'valor')::numeric),0) INTO v_pago FROM jsonb_array_elements(p_pagamentos) j;
 IF v_pago<>v_dif THEN RAISE EXCEPTION 'Valores da troca divergentes'; END IF;

 IF v_dif<0 THEN
   IF p_destino NOT IN ('credito','reembolso') OR p_destino IS NULL THEN RAISE EXCEPTION 'Escolha crédito ou reembolso da diferença.'; END IF;
   IF p_destino='credito' AND v_cliente IS NULL THEN RAISE EXCEPTION 'Para gerar crédito, a venda precisa ter cliente cadastrado.'; END IF;
   IF p_destino='reembolso' AND (p_forma NOT IN ('dinheiro','pix','cartao') OR p_forma IS NULL) THEN RAISE EXCEPTION 'Informe a forma de reembolso.'; END IF;
 ELSIF v_dif>0 THEN
   
   IF p_caixa_turno_id IS NULL THEN RAISE EXCEPTION 'Abra o caixa para receber a diferença.'; END IF;
 END IF;
 IF (v_dif<0 AND p_destino='reembolso' AND p_forma='dinheiro') AND p_caixa_turno_id IS NULL THEN
   RAISE EXCEPTION 'Reembolso em dinheiro exige caixa aberto.';
 END IF;

 INSERT INTO public.venda_trocas(empresa_id,venda_id,usuario_id,cliente_id,motivo,valor_devolvido,valor_novos_produtos,diferenca,destino_diferenca,situacao,concluido_em,chave_operacao)
 VALUES(v_venda.empresa_id,p_venda_id,v_user,v_cliente,btrim(p_motivo),v_total_dev,v_total_novo,v_dif,
        CASE WHEN v_dif<0 THEN p_destino ELSE NULL END,'concluida',now(),p_chave_operacao)
 RETURNING id INTO v_troca_id;
 UPDATE public.venda_trocas SET desconto_pdv=p_desconto WHERE id=v_troca_id;

 FOR v_reg IN SELECT value FROM jsonb_array_elements(p_devolvidos) LOOP
   v_id:=(v_reg->>'venda_item_id')::uuid;v_qtd:=(v_reg->>'quantidade')::numeric;v_cond:=v_reg->>'condicao';
   IF p_venda_id IS NULL THEN
     SELECT * INTO v_prod FROM public.produtos WHERE id=(v_reg->>'produto_id')::uuid AND empresa_id=v_venda.empresa_id;
     v_item.produto_id:=v_prod.id; v_item.preco_unitario:=v_prod.preco_venda; v_id:=NULL;
   ELSE
   SELECT * INTO v_item FROM public.venda_itens WHERE id=v_id;
   SELECT * INTO v_prod FROM public.produtos WHERE id=v_item.produto_id;
   END IF;
   INSERT INTO public.venda_troca_itens(empresa_id,troca_id,produto_id,tipo,quantidade,valor_unitario,condicao,venda_item_id)
   VALUES(v_venda.empresa_id,v_troca_id,v_item.produto_id,'devolvido',v_qtd,round(v_item.preco_unitario*v_escala,2),v_cond,v_id)
   RETURNING id INTO v_id;
   IF v_cond='bom' THEN
     -- A trigger existente aplica entrada ao estoque. Preservar o custo atual do produto.
     INSERT INTO public.produto_movimentacoes(empresa_id,produto_id,tipo,quantidade,custo_unitario,motivo)
     VALUES(v_venda.empresa_id,v_item.produto_id,'entrada',v_qtd,v_prod.preco_custo,'Troca '||v_troca_id::text||' - devolução de produto em boas condições');
   ELSE
     INSERT INTO public.troca_produtos_separados(empresa_id,troca_item_id,produto_id,quantidade,condicao,motivo,usuario_id)
     VALUES(v_venda.empresa_id,v_id,v_item.produto_id,v_qtd,v_cond,btrim(p_motivo),v_user);
   END IF;
 END LOOP;

 FOR v_reg IN SELECT value FROM jsonb_array_elements(p_novos) LOOP
   v_id:=(v_reg->>'produto_id')::uuid;v_qtd:=(v_reg->>'quantidade')::numeric;
   SELECT * INTO v_prod FROM public.produtos WHERE id=v_id;
   IF v_prod.estoque_atual<v_qtd THEN RAISE EXCEPTION 'Estoque insuficiente'; END IF;
   INSERT INTO public.venda_troca_itens(empresa_id,troca_id,produto_id,tipo,quantidade,valor_unitario,condicao,venda_item_id)
   VALUES(v_venda.empresa_id,v_troca_id,v_id,'novo',v_qtd,v_prod.preco_venda,NULL,NULL);
   INSERT INTO public.produto_movimentacoes(empresa_id,produto_id,tipo,quantidade,custo_unitario,motivo)
   VALUES(v_venda.empresa_id,v_id,'saida',v_qtd,v_prod.preco_custo,'Troca '||v_troca_id::text||' - produto entregue');
 END LOOP;

 IF v_dif<0 AND p_destino='credito' THEN
   INSERT INTO public.troca_creditos(empresa_id,cliente_id,troca_id,valor_original,saldo_disponivel,situacao)
   VALUES(v_venda.empresa_id,v_cliente,v_troca_id,-v_dif,-v_dif,'ativo');
 ELSIF v_dif<0 AND p_destino='reembolso' THEN
   INSERT INTO public.troca_reembolsos(empresa_id,troca_id,caixa_turno_id,valor,forma,situacao,usuario_id,observacoes)
   VALUES(v_venda.empresa_id,v_troca_id,p_caixa_turno_id,-v_dif,p_forma,'pendente',v_user,'Reembolso pendente de confirmação; nenhum pagamento realizado automaticamente.');
 ELSIF v_dif>0 THEN
   FOR v_reg IN SELECT value FROM jsonb_array_elements(p_pagamentos) LOOP
   INSERT INTO public.troca_pagamentos_diferenca(empresa_id,troca_id,caixa_turno_id,forma,valor,usuario_id)
   VALUES(v_venda.empresa_id,v_troca_id,p_caixa_turno_id,v_reg->>'forma',(v_reg->>'valor')::numeric,v_user);
   END LOOP;
 END IF;
 RETURN jsonb_build_object('sucesso',true,'troca_id',v_troca_id,'valor_devolvido',v_total_dev,'valor_novos',v_total_novo,'diferenca',v_dif,'destino',p_destino,'repetida',false);
END; $function$
;
REVOKE ALL ON FUNCTION public.evolux_executar_troca_pdv(uuid,jsonb,jsonb,text,text,text,uuid,uuid,numeric,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evolux_executar_troca_pdv(uuid,jsonb,jsonb,text,text,text,uuid,uuid,numeric,jsonb) TO authenticated;
COMMIT;
