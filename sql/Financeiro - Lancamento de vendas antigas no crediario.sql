BEGIN;

-- O UUID venda_id continua sendo a chave interna usada pelas parcelas e pelos recebimentos.
-- Para uma venda antiga, ele identifica somente a conta de crediario: nenhuma linha e criada em public.vendas.
DO $$
DECLARE v_conname text;
BEGIN
  FOR v_conname IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'public.evolux_crediario'::regclass
       AND confrelid = 'public.vendas'::regclass
       AND contype = 'f'
  LOOP
    EXECUTE format('ALTER TABLE public.evolux_crediario DROP CONSTRAINT %I', v_conname);
  END LOOP;
END $$;

ALTER TABLE public.evolux_crediario
  ADD COLUMN IF NOT EXISTS origem text NOT NULL DEFAULT 'pdv',
  ADD COLUMN IF NOT EXISTS valor_original numeric(14,2),
  ADD COLUMN IF NOT EXISTS valor_pago_anterior numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS data_venda date,
  ADD COLUMN IF NOT EXISTS referencia_externa text,
  ADD COLUMN IF NOT EXISTS observacoes text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.evolux_crediario'::regclass
       AND conname = 'evolux_crediario_valores_historicos_check'
  ) THEN
    ALTER TABLE public.evolux_crediario
      ADD CONSTRAINT evolux_crediario_valores_historicos_check
      CHECK (valor_pago_anterior >= 0 AND (valor_original IS NULL OR valor_original >= valor_pago_anterior));
  END IF;
END $$;

UPDATE public.evolux_crediario
   SET valor_original = valor
 WHERE valor_original IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.evolux_crediario'::regclass
       AND conname = 'evolux_crediario_origem_check'
  ) THEN
    ALTER TABLE public.evolux_crediario
      ADD CONSTRAINT evolux_crediario_origem_check CHECK (origem IN ('pdv','legado'));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.evolux_lancar_crediario_legado(
  p_id uuid,
  p_empresa uuid,
  p_cliente uuid,
  p_operador uuid,
  p_usuario uuid,
  p_valor_original numeric,
  p_valor_pago_anterior numeric,
  p_parcelas integer,
  p_primeiro_vencimento date,
  p_data_venda date,
  p_referencia text,
  p_observacoes text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_saldo numeric(14,2);
  v_centavos bigint;
  v_base_centavos bigint;
  v_resto integer;
  v_numero integer;
  v_valor_parcela numeric(14,2);
  v_vencimento date;
  v_existente public.evolux_crediario%ROWTYPE;
BEGIN
  IF p_id IS NULL OR p_empresa IS NULL OR p_cliente IS NULL OR p_operador IS NULL OR p_usuario IS NULL THEN
    RAISE EXCEPTION 'Identificação incompleta';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.empresa_usuarios eu
     WHERE eu.empresa_id = p_empresa AND eu.usuario_id = p_usuario
  ) THEN
    RAISE EXCEPTION 'Usuário não pertence à empresa';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.evolux_funcionarios f
     WHERE f.id = p_operador AND f.empresa_id = p_empresa
       AND f.papel = 'administrador' AND f.ativo = true
  ) THEN
    RAISE EXCEPTION 'Somente administrador ativo pode cadastrar saldo antigo';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.clientes c
     WHERE c.id = p_cliente AND c.empresa_id = p_empresa AND c.ativo = true
  ) THEN
    RAISE EXCEPTION 'Cliente ativo não encontrado nesta empresa';
  END IF;
  IF p_valor_original IS NULL OR p_valor_original <= 0 OR p_valor_original <> round(p_valor_original, 2)
     OR p_valor_pago_anterior IS NULL OR p_valor_pago_anterior < 0
     OR p_valor_pago_anterior <> round(p_valor_pago_anterior, 2)
     OR p_valor_pago_anterior >= p_valor_original THEN
    RAISE EXCEPTION 'Valor original, valor recebido antes e saldo em aberto inválidos';
  END IF;
  IF p_parcelas IS NULL OR p_parcelas NOT BETWEEN 1 AND 60
     OR p_primeiro_vencimento IS NULL OR p_primeiro_vencimento < DATE '1900-01-01'
     OR p_primeiro_vencimento > DATE '2200-12-31' THEN
    RAISE EXCEPTION 'Quantidade de parcelas ou vencimento inválido';
  END IF;
  IF p_data_venda IS NOT NULL AND (p_data_venda < DATE '1900-01-01' OR p_data_venda > (now() AT TIME ZONE 'America/Sao_Paulo')::date) THEN
    RAISE EXCEPTION 'Data da venda antiga inválida';
  END IF;
  IF length(coalesce(p_referencia,'')) > 100 OR length(coalesce(p_observacoes,'')) > 500 THEN
    RAISE EXCEPTION 'Referência ou observação muito longa';
  END IF;

  v_saldo := p_valor_original - p_valor_pago_anterior;
  v_centavos := round(v_saldo * 100)::bigint;
  IF v_centavos < p_parcelas THEN
    RAISE EXCEPTION 'Cada parcela precisa ser de pelo menos R$ 0,01';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_empresa::text || ':' || p_id::text, 0));
  SELECT * INTO v_existente
    FROM public.evolux_crediario
   WHERE venda_id = p_id;
  IF FOUND THEN
    IF v_existente.empresa_id = p_empresa AND v_existente.cliente_id = p_cliente
       AND v_existente.origem = 'legado' AND v_existente.valor = v_saldo
       AND v_existente.valor_original = p_valor_original
       AND v_existente.valor_pago_anterior = p_valor_pago_anterior
       AND v_existente.vencimento = p_primeiro_vencimento
       AND v_existente.data_venda IS NOT DISTINCT FROM p_data_venda
       AND v_existente.referencia_externa IS NOT DISTINCT FROM nullif(btrim(p_referencia),'')
       AND v_existente.observacoes IS NOT DISTINCT FROM nullif(btrim(p_observacoes),'')
       AND (SELECT count(*) FROM public.evolux_crediario_parcelas p WHERE p.venda_id=p_id) = p_parcelas THEN
      RETURN jsonb_build_object('sucesso', true, 'duplicada', true, 'crediario_id', p_id, 'saldo', v_saldo);
    END IF;
    RAISE EXCEPTION 'Identificador da operação já utilizado';
  END IF;

  INSERT INTO public.evolux_crediario
    (venda_id, empresa_id, cliente_id, funcionario_id, vencimento, valor, origem,
     valor_original, valor_pago_anterior, data_venda, referencia_externa, observacoes)
  VALUES
    (p_id, p_empresa, p_cliente, p_operador, p_primeiro_vencimento, v_saldo, 'legado',
     p_valor_original, p_valor_pago_anterior, p_data_venda, nullif(btrim(p_referencia),''), nullif(btrim(p_observacoes),''));

  v_base_centavos := v_centavos / p_parcelas;
  v_resto := v_centavos % p_parcelas;
  FOR v_numero IN 1..p_parcelas LOOP
    v_vencimento := (p_primeiro_vencimento + make_interval(months => v_numero - 1))::date;
    v_valor_parcela := (v_base_centavos + CASE WHEN v_numero <= v_resto THEN 1 ELSE 0 END)::numeric / 100;
    INSERT INTO public.evolux_crediario_parcelas(venda_id, numero, vencimento, valor)
    VALUES (p_id, v_numero, v_vencimento, v_valor_parcela);
  END LOOP;

  RETURN jsonb_build_object('sucesso', true, 'duplicada', false, 'crediario_id', p_id,
    'saldo', v_saldo, 'parcelas', p_parcelas);
END;
$$;

REVOKE ALL ON FUNCTION public.evolux_lancar_crediario_legado(uuid,uuid,uuid,uuid,uuid,numeric,numeric,integer,date,date,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evolux_lancar_crediario_legado(uuid,uuid,uuid,uuid,uuid,numeric,numeric,integer,date,date,text,text)
  TO service_role;

COMMIT;
