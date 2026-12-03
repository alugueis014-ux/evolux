BEGIN;

ALTER TABLE public.caixa_fechamentos ADD COLUMN IF NOT EXISTS crediario_dinheiro numeric(14,2) NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS crediario_pix numeric(14,2) NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS crediario_cartao numeric(14,2) NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS evolux_crediario_recebimentos_turno_idx ON public.evolux_crediario_recebimentos(caixa_turno_id);

CREATE OR REPLACE FUNCTION public.evolux_caixa_decidir_individual(p_revisao_id bigint, p_aprovar boolean, p_parecer text, p_supervisor_funcionario_id uuid, p_usuario_auth_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 r public.evolux_caixa_revisoes%ROWTYPE;
 t public.caixa_turnos%ROWTYPE;
 resumo jsonb;
 esperado_d numeric;
 esperado_p numeric;
 esperado_c numeric;
 resultado jsonb;
BEGIN
 IF p_aprovar IS NULL OR p_revisao_id IS NULL THEN
  RAISE EXCEPTION 'Decisao invalida';
 END IF;
 IF length(coalesce(p_parecer,'')) > 1000 THEN
  RAISE EXCEPTION 'Parecer muito longo';
 END IF;
 IF p_supervisor_funcionario_id IS NULL OR p_usuario_auth_id IS NULL THEN
  RAISE EXCEPTION 'Identidade do administrador obrigatoria';
 END IF;

 SELECT caixa_turno_id INTO r.caixa_turno_id
 FROM public.evolux_caixa_revisoes WHERE id=p_revisao_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Contagem nao encontrada'; END IF;

 SELECT * INTO t FROM public.caixa_turnos
 WHERE id=r.caixa_turno_id FOR UPDATE;
 IF NOT FOUND OR t.situacao <> 'aberto' OR t.fechado_em IS NOT NULL THEN
  RAISE EXCEPTION 'Turno indisponivel';
 END IF;

 SELECT * INTO r FROM public.evolux_caixa_revisoes
 WHERE id=p_revisao_id FOR UPDATE;
 IF r.status <> 'pendente' OR r.empresa_id <> t.empresa_id THEN
  RAISE EXCEPTION 'Solicitacao nao esta pendente';
 END IF;
 IF EXISTS (
  SELECT 1 FROM public.evolux_caixa_revisoes posterior
  WHERE posterior.caixa_turno_id=t.id AND posterior.tentativa>r.tentativa
 ) THEN RAISE EXCEPTION 'Existe uma contagem posterior'; END IF;

 IF NOT EXISTS (
  SELECT 1 FROM public.evolux_funcionarios f
  JOIN public.empresa_usuarios eu ON eu.empresa_id=f.empresa_id
  WHERE f.id=p_supervisor_funcionario_id
    AND f.empresa_id=t.empresa_id AND f.ativo=true
    AND lower(f.papel)='administrador'
    AND eu.usuario_id=p_usuario_auth_id
    AND lower(eu.papel) IN ('administrador','supervisor')
 ) THEN RAISE EXCEPTION 'Administrador sem permissao'; END IF;

 IF r.funcionario_id IS NULL OR t.funcionario_id IS NULL THEN
  RAISE EXCEPTION 'Turno antigo sem identificacao individual: use a regularizacao supervisionada';
 END IF;
 IF r.funcionario_id <> t.funcionario_id THEN
  RAISE EXCEPTION 'Responsavel pela contagem diverge do turno';
 END IF;
 -- Regra aprovada: administrador pode decidir inclusive o proprio caixa.
 -- O papel administrativo e conferido acima, com identidade individual.
 IF NOT p_aprovar AND nullif(btrim(coalesce(p_parecer,'')),'') IS NULL THEN
  RAISE EXCEPTION 'Justificativa obrigatoria para devolucao';
 END IF;

 resumo:=public.evolux_resumo_caixa(t.id);
 esperado_d:=coalesce((resumo->>'saldo_esperado')::numeric,0);
 esperado_p:=coalesce((resumo->>'vendas_pix')::numeric,0)+coalesce((resumo->>'crediario_pix')::numeric,0)
   +coalesce((resumo->>'trocas_pix')::numeric,0)
   -coalesce((resumo->>'reembolsos_pix')::numeric,0);
 esperado_c:=coalesce((resumo->>'vendas_cartao')::numeric,0)+coalesce((resumo->>'crediario_cartao')::numeric,0)
   +coalesce((resumo->>'trocas_cartao')::numeric,0)
   -coalesce((resumo->>'reembolsos_cartao')::numeric,0);

 IF p_aprovar AND (
  r.dinheiro IS DISTINCT FROM esperado_d OR
  r.pix IS DISTINCT FROM esperado_p OR
  r.cartao IS DISTINCT FROM esperado_c
 ) AND nullif(btrim(coalesce(p_parecer,'')),'') IS NULL THEN
  RAISE EXCEPTION 'Justificativa obrigatoria para divergencias';
 END IF;

 IF p_aprovar THEN
  -- Nao depende de auth.uid() na conexao service_role.
  -- A identidade foi validada pela API e checada contra o cadastro acima.
  resultado:=evolux_private.finalizar_caixa_aprovado_legado(
    t.id,r.dinheiro,p_parecer,p_usuario_auth_id
  );
  UPDATE public.evolux_caixa_revisoes
  SET status='aprovado',supervisor_id=p_usuario_auth_id,
      supervisor_funcionario_id=p_supervisor_funcionario_id,
      parecer=nullif(btrim(p_parecer),''),decidido_em=now()
  WHERE id=r.id;
  RETURN jsonb_build_object('status','aprovado','fechamento',resultado);
 END IF;

 UPDATE public.evolux_caixa_revisoes
 SET status='devolvido',supervisor_id=p_usuario_auth_id,
     supervisor_funcionario_id=p_supervisor_funcionario_id,
     parecer=nullif(btrim(p_parecer),''),decidido_em=now()
 WHERE id=r.id;
 RETURN jsonb_build_object('status','devolvido');
END $function$
;

CREATE OR REPLACE FUNCTION public.evolux_decidir_caixa(p_revisao_id bigint, p_aprovar boolean, p_parecer text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE r public.evolux_caixa_revisoes%ROWTYPE; t public.caixa_turnos%ROWTYPE; resultado jsonb;
 esperado_d numeric; esperado_p numeric; esperado_c numeric; resumo jsonb;
BEGIN
 IF p_aprovar IS NULL THEN RAISE EXCEPTION 'Decisão inválida'; END IF;
 IF length(coalesce(p_parecer,''))>1000 THEN RAISE EXCEPTION 'Parecer muito longo'; END IF;
 -- Trava primeiro o turno, mesma ordem do envio, evitando deadlocks.
 SELECT caixa_turno_id INTO r.caixa_turno_id FROM public.evolux_caixa_revisoes WHERE id=p_revisao_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Contagem não encontrada'; END IF;
 SELECT * INTO t FROM public.caixa_turnos WHERE id=r.caixa_turno_id FOR UPDATE;
 IF NOT FOUND OR t.situacao<>'aberto' OR t.fechado_em IS NOT NULL THEN RAISE EXCEPTION 'Turno indisponível'; END IF;
 SELECT * INTO r FROM public.evolux_caixa_revisoes WHERE id=p_revisao_id FOR UPDATE;
 IF r.status<>'pendente' OR r.empresa_id<>t.empresa_id THEN RAISE EXCEPTION 'Solicitação não está pendente'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.empresa_usuarios eu WHERE eu.empresa_id=r.empresa_id AND eu.usuario_id=auth.uid() AND lower(eu.papel) IN ('administrador','supervisor'))
 THEN RAISE EXCEPTION 'Acesso restrito à supervisão'; END IF;
 IF p_aprovar AND r.operador_id=auth.uid() THEN RAISE EXCEPTION 'Não é permitido aprovar o próprio caixa'; END IF;
 IF NOT p_aprovar AND nullif(trim(coalesce(p_parecer,'')),'') IS NULL THEN RAISE EXCEPTION 'Justificativa obrigatória para devolução'; END IF;
 resumo:=public.evolux_resumo_caixa(t.id);
 esperado_d:=coalesce((resumo->>'saldo_esperado')::numeric,0);
 esperado_p:=coalesce((resumo->>'vendas_pix')::numeric,0)+coalesce((resumo->>'crediario_pix')::numeric,0)+coalesce((resumo->>'trocas_pix')::numeric,0)-coalesce((resumo->>'reembolsos_pix')::numeric,0);
 esperado_c:=coalesce((resumo->>'vendas_cartao')::numeric,0)+coalesce((resumo->>'crediario_cartao')::numeric,0)+coalesce((resumo->>'trocas_cartao')::numeric,0)-coalesce((resumo->>'reembolsos_cartao')::numeric,0);
 IF p_aprovar AND (r.dinheiro<>esperado_d OR r.pix<>esperado_p OR r.cartao<>esperado_c)
 AND nullif(trim(coalesce(p_parecer,'')),'') IS NULL THEN RAISE EXCEPTION 'Justificativa obrigatória para divergências'; END IF;
 IF p_aprovar THEN
   resultado:=evolux_private.finalizar_caixa_aprovado(t.id,r.dinheiro,p_parecer);
   UPDATE public.evolux_caixa_revisoes SET status='aprovado',supervisor_id=auth.uid(),parecer=nullif(trim(p_parecer),''),decidido_em=now()
   WHERE id=r.id;
   RETURN jsonb_build_object('status','aprovado','fechamento',resultado);
 END IF;
 UPDATE public.evolux_caixa_revisoes SET status='devolvido',supervisor_id=auth.uid(),parecer=nullif(trim(p_parecer),''),decidido_em=now() WHERE id=r.id;
 RETURN jsonb_build_object('status','devolvido');
END $function$
;

CREATE OR REPLACE FUNCTION public.evolux_listar_caixas_supervisao(p_empresa_id uuid)
 RETURNS TABLE(id bigint, caixa_turno_id uuid, numero bigint, operador_id uuid, tentativa integer, criado_em timestamp with time zone, justificativa text, dinheiro numeric, pix numeric, cartao numeric, dinheiro_esperado numeric, pix_esperado numeric, cartao_esperado numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.empresa_usuarios eu WHERE eu.empresa_id=p_empresa_id AND eu.usuario_id=auth.uid() AND lower(eu.papel) IN ('administrador','supervisor'))
 THEN RAISE EXCEPTION 'Acesso restrito à supervisão'; END IF;
 RETURN QUERY SELECT r.id,r.caixa_turno_id,t.numero::bigint,r.operador_id,r.tentativa,r.criado_em,r.justificativa,
 r.dinheiro::numeric,r.pix::numeric,r.cartao::numeric,
 coalesce((s.resumo->>'saldo_esperado')::numeric,0),
 coalesce((s.resumo->>'vendas_pix')::numeric,0)+coalesce((s.resumo->>'crediario_pix')::numeric,0)+coalesce((s.resumo->>'trocas_pix')::numeric,0)-coalesce((s.resumo->>'reembolsos_pix')::numeric,0),
 coalesce((s.resumo->>'vendas_cartao')::numeric,0)+coalesce((s.resumo->>'crediario_cartao')::numeric,0)+coalesce((s.resumo->>'trocas_cartao')::numeric,0)-coalesce((s.resumo->>'reembolsos_cartao')::numeric,0)
 FROM public.evolux_caixa_revisoes r JOIN public.caixa_turnos t ON t.id=r.caixa_turno_id
 CROSS JOIN LATERAL (SELECT public.evolux_resumo_caixa(r.caixa_turno_id) AS resumo) s
 WHERE r.empresa_id=p_empresa_id AND r.status='pendente' AND t.situacao='aberto' ORDER BY r.criado_em;
END $function$
;

CREATE OR REPLACE FUNCTION public.evolux_regularizar_caixa_legado(p_revisao_id bigint, p_aprovar boolean, p_parecer text, p_supervisor_funcionario_id uuid, p_usuario_auth_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 r public.evolux_caixa_revisoes%ROWTYPE;
 t public.caixa_turnos%ROWTYPE;
 resumo jsonb; esperado_d numeric; esperado_p numeric; esperado_c numeric;
 resultado jsonb; nota text;
BEGIN
 IF p_aprovar IS NULL OR p_revisao_id IS NULL THEN RAISE EXCEPTION 'Decisão inválida'; END IF;
 IF nullif(btrim(coalesce(p_parecer,'')),'') IS NULL OR length(p_parecer)>900 THEN
   RAISE EXCEPTION 'Justificativa obrigatória (máximo 900 caracteres)'; END IF;
 IF p_usuario_auth_id IS NULL OR p_supervisor_funcionario_id IS NULL THEN
   RAISE EXCEPTION 'Identidade de supervisão obrigatória'; END IF;
 SELECT caixa_turno_id INTO r.caixa_turno_id FROM public.evolux_caixa_revisoes WHERE id=p_revisao_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Contagem não encontrada'; END IF;
 SELECT * INTO t FROM public.caixa_turnos WHERE id=r.caixa_turno_id FOR UPDATE;
 IF NOT FOUND OR t.situacao<>'aberto' OR t.fechado_em IS NOT NULL THEN
   RAISE EXCEPTION 'Turno indisponível'; END IF;
 SELECT * INTO r FROM public.evolux_caixa_revisoes WHERE id=p_revisao_id FOR UPDATE;
 IF r.status<>'pendente' OR r.empresa_id<>t.empresa_id THEN
   RAISE EXCEPTION 'Contagem não está pendente'; END IF;
 IF t.funcionario_id IS NOT NULL OR r.funcionario_id IS NOT NULL THEN
   RAISE EXCEPTION 'Use o fluxo normal para turnos identificados'; END IF;
 IF EXISTS (SELECT 1 FROM public.evolux_caixa_revisoes r2
    WHERE r2.caixa_turno_id=t.id AND r2.tentativa>r.tentativa) THEN
   RAISE EXCEPTION 'Existe contagem posterior para este turno'; END IF;
 IF NOT EXISTS (
  SELECT 1 FROM public.evolux_funcionarios f
  JOIN public.empresa_usuarios eu ON eu.empresa_id=f.empresa_id
  WHERE f.id=p_supervisor_funcionario_id AND f.empresa_id=t.empresa_id
    AND f.ativo=true AND lower(f.papel)='administrador'
    AND eu.usuario_id=p_usuario_auth_id AND lower(eu.papel) IN ('administrador','supervisor')
 ) THEN RAISE EXCEPTION 'Administrador não autorizado'; END IF;
 -- Não atribui o turno a nenhum funcionário. O supervisor fica identificado na revisão.
 nota:='[REGULARIZAÇÃO SUPERVISIONADA DE TURNO LEGADO] '||btrim(p_parecer);
 IF p_aprovar THEN
   resumo:=public.evolux_resumo_caixa(t.id);
   esperado_d:=coalesce((resumo->>'saldo_esperado')::numeric,0);
   esperado_p:=coalesce((resumo->>'vendas_pix')::numeric,0)+coalesce((resumo->>'crediario_pix')::numeric,0)
       +coalesce((resumo->>'trocas_pix')::numeric,0)-coalesce((resumo->>'reembolsos_pix')::numeric,0);
   esperado_c:=coalesce((resumo->>'vendas_cartao')::numeric,0)+coalesce((resumo->>'crediario_cartao')::numeric,0)
       +coalesce((resumo->>'trocas_cartao')::numeric,0)-coalesce((resumo->>'reembolsos_cartao')::numeric,0);
   -- A diferença financeira é preservada pela função original; não é corrigida automaticamente.
   resultado:=evolux_private.finalizar_caixa_aprovado_legado(t.id,r.dinheiro,nota,p_usuario_auth_id);
   UPDATE public.evolux_caixa_revisoes SET status='aprovado',
     supervisor_id=p_usuario_auth_id,supervisor_funcionario_id=p_supervisor_funcionario_id,
     parecer=nota,decidido_em=now() WHERE id=r.id;
   RETURN jsonb_build_object('status','aprovado','legado',true,'fechamento',resultado,
     'divergencia_dinheiro',r.dinheiro-esperado_d,
     'divergencia_pix',r.pix-esperado_p,'divergencia_cartao',r.cartao-esperado_c);
 END IF;
 UPDATE public.evolux_caixa_revisoes SET status='devolvido',
   supervisor_id=p_usuario_auth_id,supervisor_funcionario_id=p_supervisor_funcionario_id,
   parecer=nota,decidido_em=now() WHERE id=r.id;
 RETURN jsonb_build_object('status','devolvido','legado',true);
END $function$
;

CREATE OR REPLACE FUNCTION public.evolux_resumo_caixa(p_caixa_turno_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_turno public.caixa_turnos%ROWTYPE;
    v_usuario uuid := auth.uid();

    v_dinheiro numeric(14,2) := 0;
    v_pix numeric(14,2) := 0;
    v_cartao numeric(14,2) := 0;
    v_troco numeric(14,2) := 0;

    v_sangrias numeric(14,2) := 0;
    v_suprimentos numeric(14,2) := 0;

    v_trocas_dinheiro numeric(14,2) := 0;
    v_trocas_pix numeric(14,2) := 0;
    v_trocas_cartao numeric(14,2) := 0;

    v_reembolsos_dinheiro numeric(14,2) := 0;
    v_reembolsos_pix numeric(14,2) := 0;
    v_reembolsos_cartao numeric(14,2) := 0;

    v_saldo_esperado numeric(14,2);
 v_cred_dinheiro numeric(14,2):=0;
 v_cred_pix numeric(14,2):=0;
 v_cred_cartao numeric(14,2):=0;
BEGIN
    IF v_usuario IS NULL THEN
        RAISE EXCEPTION 'Usuário não autenticado';
    END IF;

    SELECT *
    INTO v_turno
    FROM public.caixa_turnos
    WHERE id = p_caixa_turno_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Turno não encontrado';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.empresa_usuarios eu
        WHERE eu.empresa_id = v_turno.empresa_id
          AND eu.usuario_id = v_usuario
    ) THEN
        RAISE EXCEPTION 'Usuário sem acesso à empresa';
    END IF;

    SELECT
        COALESCE(SUM(vp.valor)
            FILTER (WHERE vp.forma = 'dinheiro'), 0),
        COALESCE(SUM(vp.valor)
            FILTER (WHERE vp.forma = 'pix'), 0),
        COALESCE(SUM(vp.valor)
            FILTER (WHERE vp.forma = 'cartao'), 0)
    INTO v_dinheiro, v_pix, v_cartao
    FROM public.vendas v
    JOIN public.venda_pagamentos vp
      ON vp.venda_id = v.id
    WHERE v.caixa_turno_id = v_turno.id
      AND v.empresa_id = v_turno.empresa_id
      AND v.situacao = 'concluida';

    SELECT COALESCE(SUM(troco), 0)
    INTO v_troco
    FROM public.vendas
    WHERE caixa_turno_id = v_turno.id
      AND empresa_id = v_turno.empresa_id
      AND situacao = 'concluida';

    SELECT
        COALESCE(SUM(valor)
            FILTER (WHERE tipo = 'sangria'), 0),
        COALESCE(SUM(valor)
            FILTER (WHERE tipo = 'suprimento'), 0)
    INTO v_sangrias, v_suprimentos
    FROM public.caixa_movimentacoes
    WHERE caixa_turno_id = v_turno.id
      AND empresa_id = v_turno.empresa_id;

    SELECT
        COALESCE(SUM(valor)
            FILTER (WHERE forma = 'dinheiro'), 0),
        COALESCE(SUM(valor)
            FILTER (WHERE forma = 'pix'), 0),
        COALESCE(SUM(valor)
            FILTER (WHERE forma = 'cartao'), 0)
    INTO
        v_trocas_dinheiro,
        v_trocas_pix,
        v_trocas_cartao
    FROM public.troca_pagamentos_diferenca
    WHERE caixa_turno_id = v_turno.id
      AND empresa_id = v_turno.empresa_id;

    SELECT
        COALESCE(SUM(valor)
            FILTER (WHERE forma = 'dinheiro'), 0),
        COALESCE(SUM(valor)
            FILTER (WHERE forma = 'pix'), 0),
        COALESCE(SUM(valor)
            FILTER (WHERE forma = 'cartao'), 0)
    INTO
        v_reembolsos_dinheiro,
        v_reembolsos_pix,
        v_reembolsos_cartao
    FROM public.troca_reembolsos
    WHERE caixa_turno_id = v_turno.id
      AND empresa_id = v_turno.empresa_id
      AND situacao = 'confirmado';


 SELECT coalesce(sum(r.valor) FILTER (WHERE r.forma='dinheiro'),0), coalesce(sum(r.valor) FILTER (WHERE r.forma='pix'),0), coalesce(sum(r.valor) FILTER (WHERE r.forma='cartao'),0) INTO v_cred_dinheiro,v_cred_pix,v_cred_cartao FROM public.evolux_crediario_recebimentos r JOIN public.evolux_crediario d ON d.venda_id=r.venda_id WHERE r.caixa_turno_id=v_turno.id AND d.empresa_id=v_turno.empresa_id;
    v_saldo_esperado :=
        v_turno.saldo_inicial
        + v_dinheiro + v_cred_dinheiro
        - v_troco
        + v_suprimentos
        - v_sangrias
        + v_trocas_dinheiro
        - v_reembolsos_dinheiro;

    RETURN jsonb_build_object(
        'turno_id', v_turno.id,
        'numero', v_turno.numero,
        'situacao', v_turno.situacao,
        'aberto_em', v_turno.aberto_em,
        'saldo_inicial', v_turno.saldo_inicial,
        'vendas_dinheiro', v_dinheiro,
        'vendas_pix', v_pix,
        'vendas_cartao', v_cartao,
        'troco', v_troco,
        'sangrias', v_sangrias,
        'suprimentos', v_suprimentos,
        'trocas_dinheiro', v_trocas_dinheiro,
        'trocas_pix', v_trocas_pix,
        'trocas_cartao', v_trocas_cartao,
        'reembolsos_dinheiro', v_reembolsos_dinheiro,
        'reembolsos_pix', v_reembolsos_pix,
        'reembolsos_cartao', v_reembolsos_cartao,
        'crediario_dinheiro',v_cred_dinheiro,
'crediario_pix',v_cred_pix,
'crediario_cartao',v_cred_cartao,
'saldo_esperado', v_saldo_esperado
    );
END;
$function$
;

CREATE OR REPLACE FUNCTION evolux_private.finalizar_caixa_aprovado(p_caixa_turno_id uuid, p_saldo_informado numeric, p_observacoes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_usuario uuid := auth.uid();
 v_turno public.caixa_turnos%ROWTYPE;
 v_dinheiro numeric(14,2):=0; v_pix numeric(14,2):=0; v_cartao numeric(14,2):=0;
 v_troco numeric(14,2):=0; v_sangrias numeric(14,2):=0; v_suprimentos numeric(14,2):=0;
 v_trocas_dinheiro numeric(14,2):=0; v_trocas_pix numeric(14,2):=0; v_trocas_cartao numeric(14,2):=0;
 v_reembolsos_dinheiro numeric(14,2):=0; v_reembolsos_pix numeric(14,2):=0; v_reembolsos_cartao numeric(14,2):=0;
 v_esperado numeric(14,2); v_diferenca numeric(14,2); v_fechamento uuid;
 v_cred_dinheiro numeric(14,2):=0;
 v_cred_pix numeric(14,2):=0;
 v_cred_cartao numeric(14,2):=0;
BEGIN
 IF v_usuario IS NULL THEN RAISE EXCEPTION 'Usuário não autenticado'; END IF;
 IF p_caixa_turno_id IS NULL OR p_saldo_informado IS NULL OR p_saldo_informado < 0
    OR p_saldo_informado <> round(p_saldo_informado,2) THEN
    RAISE EXCEPTION 'Saldo informado inválido';
 END IF;
 IF length(coalesce(p_observacoes,'')) > 1000 THEN RAISE EXCEPTION 'Observação muito longa'; END IF;
 SELECT * INTO v_turno FROM public.caixa_turnos WHERE id=p_caixa_turno_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Turno não encontrado'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.empresa_usuarios eu WHERE eu.empresa_id=v_turno.empresa_id AND eu.usuario_id=v_usuario AND lower(eu.papel) IN ('administrador','supervisor')) THEN RAISE EXCEPTION 'Somente supervisor ou administrador pode aprovar'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.empresa_usuarios eu WHERE eu.empresa_id=v_turno.empresa_id AND eu.usuario_id=v_usuario) THEN
   RAISE EXCEPTION 'Operador sem vínculo com a empresa';
 END IF;
 IF v_turno.situacao <> 'aberto' OR v_turno.fechado_em IS NOT NULL THEN RAISE EXCEPTION 'Turno já encerrado'; END IF;
 IF EXISTS (SELECT 1 FROM public.caixa_fechamentos WHERE caixa_turno_id=v_turno.id AND reaberto_em IS NULL) THEN
   RAISE EXCEPTION 'Este turno já possui fechamento';
 END IF;
 -- Cancelamentos criam estorno pendente; não fechar até serem conciliados.
 IF EXISTS (SELECT 1 FROM public.vendas WHERE caixa_turno_id=v_turno.id AND situacao='cancelada') THEN
   RAISE EXCEPTION 'Turno possui venda cancelada: concilie o estorno antes do fechamento';
 END IF;
 IF EXISTS (SELECT 1 FROM public.troca_reembolsos WHERE caixa_turno_id=v_turno.id AND situacao='pendente') THEN
   RAISE EXCEPTION 'Turno possui reembolso pendente: confirme ou cancele antes do fechamento';
 END IF;
 SELECT coalesce(sum(vp.valor) FILTER(WHERE vp.forma='dinheiro'),0),
        coalesce(sum(vp.valor) FILTER(WHERE vp.forma='pix'),0),
        coalesce(sum(vp.valor) FILTER(WHERE vp.forma='cartao'),0)
 INTO v_dinheiro,v_pix,v_cartao FROM public.vendas v
 JOIN public.venda_pagamentos vp ON vp.venda_id=v.id
 WHERE v.caixa_turno_id=v_turno.id AND v.empresa_id=v_turno.empresa_id AND v.situacao='concluida';
 SELECT coalesce(sum(troco),0) INTO v_troco FROM public.vendas
 WHERE caixa_turno_id=v_turno.id AND empresa_id=v_turno.empresa_id AND situacao='concluida';
 IF v_troco > v_dinheiro THEN RAISE EXCEPTION 'Troco maior que pagamentos em dinheiro'; END IF;
 SELECT coalesce(sum(valor) FILTER(WHERE tipo='sangria'),0),coalesce(sum(valor) FILTER(WHERE tipo='suprimento'),0)
 INTO v_sangrias,v_suprimentos FROM public.caixa_movimentacoes
 WHERE caixa_turno_id=v_turno.id AND empresa_id=v_turno.empresa_id;
 SELECT coalesce(sum(valor) FILTER(WHERE forma='dinheiro'),0),
        coalesce(sum(valor) FILTER(WHERE forma='pix'),0),
        coalesce(sum(valor) FILTER(WHERE forma='cartao'),0)
 INTO v_trocas_dinheiro,v_trocas_pix,v_trocas_cartao FROM public.troca_pagamentos_diferenca
 WHERE caixa_turno_id=v_turno.id AND empresa_id=v_turno.empresa_id;
 SELECT coalesce(sum(valor) FILTER(WHERE forma='dinheiro'),0),
        coalesce(sum(valor) FILTER(WHERE forma='pix'),0),
        coalesce(sum(valor) FILTER(WHERE forma='cartao'),0)
 INTO v_reembolsos_dinheiro,v_reembolsos_pix,v_reembolsos_cartao FROM public.troca_reembolsos
 WHERE caixa_turno_id=v_turno.id AND empresa_id=v_turno.empresa_id AND situacao='confirmado';

 SELECT coalesce(sum(r.valor) FILTER (WHERE r.forma='dinheiro'),0), coalesce(sum(r.valor) FILTER (WHERE r.forma='pix'),0), coalesce(sum(r.valor) FILTER (WHERE r.forma='cartao'),0) INTO v_cred_dinheiro,v_cred_pix,v_cred_cartao FROM public.evolux_crediario_recebimentos r JOIN public.evolux_crediario d ON d.venda_id=r.venda_id WHERE r.caixa_turno_id=v_turno.id AND d.empresa_id=v_turno.empresa_id;
 v_esperado:=v_turno.saldo_inicial+v_dinheiro+v_cred_dinheiro-v_troco+v_suprimentos-v_sangrias+v_trocas_dinheiro-v_reembolsos_dinheiro;
 v_diferenca:=p_saldo_informado-v_esperado;
 INSERT INTO public.caixa_fechamentos(
 empresa_id,caixa_turno_id,operador_id,saldo_inicial,vendas_dinheiro,vendas_pix,vendas_cartao,
 crediario_dinheiro,crediario_pix,crediario_cartao,suprimentos,sangrias,entradas_trocas,reembolsos_trocas,saldo_esperado,saldo_informado,diferenca,observacoes
 ) VALUES (
 v_turno.empresa_id,v_turno.id,v_turno.operador_id,v_turno.saldo_inicial,v_dinheiro,v_pix,v_cartao,
 v_cred_dinheiro,v_cred_pix,v_cred_cartao,v_suprimentos,v_sangrias,v_trocas_dinheiro+v_trocas_pix+v_trocas_cartao,
 v_reembolsos_dinheiro+v_reembolsos_pix+v_reembolsos_cartao,
 v_esperado,p_saldo_informado,v_diferenca,nullif(trim(p_observacoes),'')
 ) RETURNING id INTO v_fechamento;
 UPDATE public.caixa_turnos SET situacao='fechado',fechado_em=now() WHERE id=v_turno.id;
 RETURN jsonb_build_object('sucesso',true,'fechamento_id',v_fechamento,'turno_id',v_turno.id,
 'numero',v_turno.numero,'saldo_esperado',v_esperado,'saldo_informado',p_saldo_informado,
 'diferenca',v_diferenca,'vendas_dinheiro',v_dinheiro,'vendas_pix',v_pix,'vendas_cartao',v_cartao,
 'crediario_dinheiro',v_cred_dinheiro,
'crediario_pix',v_cred_pix,
'crediario_cartao',v_cred_cartao,'troco',v_troco,'sangrias',v_sangrias,'suprimentos',v_suprimentos,
 'trocas_dinheiro',v_trocas_dinheiro,'trocas_pix',v_trocas_pix,'trocas_cartao',v_trocas_cartao,
 'reembolsos_dinheiro',v_reembolsos_dinheiro,'reembolsos_pix',v_reembolsos_pix,'reembolsos_cartao',v_reembolsos_cartao);
END $function$
;

CREATE OR REPLACE FUNCTION evolux_private.finalizar_caixa_aprovado_legado(p_caixa_turno_id uuid, p_saldo_informado numeric, p_observacoes text, p_usuario_auth_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_usuario uuid := p_usuario_auth_id;
 v_turno public.caixa_turnos%ROWTYPE;
 v_dinheiro numeric(14,2):=0; v_pix numeric(14,2):=0; v_cartao numeric(14,2):=0;
 v_troco numeric(14,2):=0; v_sangrias numeric(14,2):=0; v_suprimentos numeric(14,2):=0;
 v_trocas_dinheiro numeric(14,2):=0; v_trocas_pix numeric(14,2):=0; v_trocas_cartao numeric(14,2):=0;
 v_reembolsos_dinheiro numeric(14,2):=0; v_reembolsos_pix numeric(14,2):=0; v_reembolsos_cartao numeric(14,2):=0;
 v_esperado numeric(14,2); v_diferenca numeric(14,2); v_fechamento uuid;
 v_cred_dinheiro numeric(14,2):=0;
 v_cred_pix numeric(14,2):=0;
 v_cred_cartao numeric(14,2):=0;
BEGIN
 IF v_usuario IS NULL THEN RAISE EXCEPTION 'Usuário não autenticado'; END IF;
 IF p_caixa_turno_id IS NULL OR p_saldo_informado IS NULL OR p_saldo_informado < 0
    OR p_saldo_informado <> round(p_saldo_informado,2) THEN
    RAISE EXCEPTION 'Saldo informado inválido';
 END IF;
 IF length(coalesce(p_observacoes,'')) > 1000 THEN RAISE EXCEPTION 'Observação muito longa'; END IF;
 SELECT * INTO v_turno FROM public.caixa_turnos WHERE id=p_caixa_turno_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Turno não encontrado'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.empresa_usuarios eu WHERE eu.empresa_id=v_turno.empresa_id AND eu.usuario_id=v_usuario AND lower(eu.papel) IN ('administrador','supervisor')) THEN RAISE EXCEPTION 'Somente supervisor ou administrador pode aprovar'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.empresa_usuarios eu WHERE eu.empresa_id=v_turno.empresa_id AND eu.usuario_id=v_usuario) THEN
   RAISE EXCEPTION 'Operador sem vínculo com a empresa';
 END IF;
 IF v_turno.situacao <> 'aberto' OR v_turno.fechado_em IS NOT NULL THEN RAISE EXCEPTION 'Turno já encerrado'; END IF;
 IF EXISTS (SELECT 1 FROM public.caixa_fechamentos WHERE caixa_turno_id=v_turno.id AND reaberto_em IS NULL) THEN
   RAISE EXCEPTION 'Este turno já possui fechamento';
 END IF;
 -- Cancelamentos criam estorno pendente; não fechar até serem conciliados.
 IF EXISTS (
            SELECT 1
            FROM public.vendas v
            WHERE v.caixa_turno_id = v_turno.id
            AND v.empresa_id = v_turno.empresa_id
            AND v.situacao = 'cancelada'
            AND NOT EXISTS (
                SELECT 1
                FROM public.venda_cancelamentos c
                WHERE c.venda_id = v.id
                AND c.empresa_id = v.empresa_id
                AND c.situacao_estorno = 'realizado'
            )
        ) THEN
   RAISE EXCEPTION 'Turno possui venda cancelada: concilie o estorno antes do fechamento';
 END IF;
 IF EXISTS (SELECT 1 FROM public.troca_reembolsos WHERE caixa_turno_id=v_turno.id AND situacao='pendente') THEN
   RAISE EXCEPTION 'Turno possui reembolso pendente: confirme ou cancele antes do fechamento';
 END IF;
 SELECT coalesce(sum(vp.valor) FILTER(WHERE vp.forma='dinheiro'),0),
        coalesce(sum(vp.valor) FILTER(WHERE vp.forma='pix'),0),
        coalesce(sum(vp.valor) FILTER(WHERE vp.forma='cartao'),0)
 INTO v_dinheiro,v_pix,v_cartao FROM public.vendas v
 JOIN public.venda_pagamentos vp ON vp.venda_id=v.id
 WHERE v.caixa_turno_id=v_turno.id AND v.empresa_id=v_turno.empresa_id AND v.situacao='concluida';
 SELECT coalesce(sum(troco),0) INTO v_troco FROM public.vendas
 WHERE caixa_turno_id=v_turno.id AND empresa_id=v_turno.empresa_id AND situacao='concluida';
 IF v_troco > v_dinheiro THEN RAISE EXCEPTION 'Troco maior que pagamentos em dinheiro'; END IF;
 SELECT coalesce(sum(valor) FILTER(WHERE tipo='sangria'),0),coalesce(sum(valor) FILTER(WHERE tipo='suprimento'),0)
 INTO v_sangrias,v_suprimentos FROM public.caixa_movimentacoes
 WHERE caixa_turno_id=v_turno.id AND empresa_id=v_turno.empresa_id;
 SELECT coalesce(sum(valor) FILTER(WHERE forma='dinheiro'),0),
        coalesce(sum(valor) FILTER(WHERE forma='pix'),0),
        coalesce(sum(valor) FILTER(WHERE forma='cartao'),0)
 INTO v_trocas_dinheiro,v_trocas_pix,v_trocas_cartao FROM public.troca_pagamentos_diferenca
 WHERE caixa_turno_id=v_turno.id AND empresa_id=v_turno.empresa_id;
 SELECT coalesce(sum(valor) FILTER(WHERE forma='dinheiro'),0),
        coalesce(sum(valor) FILTER(WHERE forma='pix'),0),
        coalesce(sum(valor) FILTER(WHERE forma='cartao'),0)
 INTO v_reembolsos_dinheiro,v_reembolsos_pix,v_reembolsos_cartao FROM public.troca_reembolsos
 WHERE caixa_turno_id=v_turno.id AND empresa_id=v_turno.empresa_id AND situacao='confirmado';

 SELECT coalesce(sum(r.valor) FILTER (WHERE r.forma='dinheiro'),0), coalesce(sum(r.valor) FILTER (WHERE r.forma='pix'),0), coalesce(sum(r.valor) FILTER (WHERE r.forma='cartao'),0) INTO v_cred_dinheiro,v_cred_pix,v_cred_cartao FROM public.evolux_crediario_recebimentos r JOIN public.evolux_crediario d ON d.venda_id=r.venda_id WHERE r.caixa_turno_id=v_turno.id AND d.empresa_id=v_turno.empresa_id;
 v_esperado:=v_turno.saldo_inicial+v_dinheiro+v_cred_dinheiro-v_troco+v_suprimentos-v_sangrias+v_trocas_dinheiro-v_reembolsos_dinheiro;
 v_diferenca:=p_saldo_informado-v_esperado;
 INSERT INTO public.caixa_fechamentos(
 empresa_id,caixa_turno_id,operador_id,saldo_inicial,vendas_dinheiro,vendas_pix,vendas_cartao,
 crediario_dinheiro,crediario_pix,crediario_cartao,suprimentos,sangrias,entradas_trocas,reembolsos_trocas,saldo_esperado,saldo_informado,diferenca,observacoes
 ) VALUES (
 v_turno.empresa_id,v_turno.id,v_turno.operador_id,v_turno.saldo_inicial,v_dinheiro,v_pix,v_cartao,
 v_cred_dinheiro,v_cred_pix,v_cred_cartao,v_suprimentos,v_sangrias,v_trocas_dinheiro+v_trocas_pix+v_trocas_cartao,
 v_reembolsos_dinheiro+v_reembolsos_pix+v_reembolsos_cartao,
 v_esperado,p_saldo_informado,v_diferenca,nullif(trim(p_observacoes),'')
 ) RETURNING id INTO v_fechamento;
 UPDATE public.caixa_turnos SET situacao='fechado',fechado_em=now() WHERE id=v_turno.id;
 RETURN jsonb_build_object('sucesso',true,'fechamento_id',v_fechamento,'turno_id',v_turno.id,
 'numero',v_turno.numero,'saldo_esperado',v_esperado,'saldo_informado',p_saldo_informado,
 'diferenca',v_diferenca,'vendas_dinheiro',v_dinheiro,'vendas_pix',v_pix,'vendas_cartao',v_cartao,
 'crediario_dinheiro',v_cred_dinheiro,
'crediario_pix',v_cred_pix,
'crediario_cartao',v_cred_cartao,'troco',v_troco,'sangrias',v_sangrias,'suprimentos',v_suprimentos,
 'trocas_dinheiro',v_trocas_dinheiro,'trocas_pix',v_trocas_pix,'trocas_cartao',v_trocas_cartao,
 'reembolsos_dinheiro',v_reembolsos_dinheiro,'reembolsos_pix',v_reembolsos_pix,'reembolsos_cartao',v_reembolsos_cartao);
END $function$
;

CREATE OR REPLACE FUNCTION public.evolux_receber_parcela(p_empresa uuid,p_operador uuid,p_usuario uuid,p_turno uuid,p_parcela uuid,p_id uuid,p_valor numeric,p_forma text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p record; principal numeric; pagos numeric; dias integer; encargos numeric; parte numeric; BEGIN
 SELECT x.* INTO p FROM public.evolux_crediario_parcelas x JOIN public.evolux_crediario c ON c.venda_id=x.venda_id WHERE x.id=p_parcela AND c.empresa_id=p_empresa FOR UPDATE OF x;
 IF NOT FOUND THEN RAISE EXCEPTION 'Parcela inválida'; END IF;
 IF EXISTS(SELECT 1 FROM public.evolux_crediario_recebimentos WHERE id=p_id AND parcela_id=p_parcela AND valor=p_valor AND forma=p_forma AND funcionario_id=p_operador AND caixa_turno_id=p_turno) THEN RETURN; END IF;
 PERFORM 1 FROM public.caixa_turnos WHERE id=p_turno AND empresa_id=p_empresa AND funcionario_id=p_operador AND operador_id=p_usuario AND situacao='aberto' AND fechado_em IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Abra seu turno de caixa'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.evolux_funcionarios f JOIN public.empresa_usuarios eu ON eu.empresa_id=f.empresa_id WHERE f.id=p_operador AND f.empresa_id=p_empresa AND f.ativo AND eu.usuario_id=p_usuario) THEN RAISE EXCEPTION 'Funcionário sem vínculo ativo'; END IF;
 IF (SELECT status FROM public.evolux_caixa_revisoes WHERE caixa_turno_id=p_turno ORDER BY tentativa DESC LIMIT 1) IN ('pendente','aprovado') THEN RAISE EXCEPTION 'Caixa em conferência'; END IF;
 SELECT p.valor-coalesce(sum(r.principal),0),coalesce(sum(r.encargos),0) INTO principal,pagos FROM public.evolux_crediario_recebimentos r WHERE r.parcela_id=p_parcela;
 dias:=greatest(0,(now() AT TIME ZONE 'America/Sao_Paulo')::date-p.vencimento);
 encargos:=CASE WHEN dias>0 AND principal>0 THEN greatest(0,round(p.valor*0.02+p.valor*0.01*dias/30,2)-pagos) ELSE 0 END;
 IF p_valor IS NULL OR p_valor<=0 OR p_valor<>round(p_valor,2) OR p_valor>principal+encargos OR p_forma IS NULL OR p_forma NOT IN ('dinheiro','pix','cartao') THEN RAISE EXCEPTION 'Valor inválido'; END IF;
 parte:=least(encargos,p_valor);
 INSERT INTO public.evolux_crediario_recebimentos(id,venda_id,funcionario_id,valor,forma,parcela_id,caixa_turno_id,principal,encargos) VALUES(p_id,p.venda_id,p_operador,p_valor,p_forma,p_parcela,p_turno,p_valor-parte,parte);
END $$;


REVOKE ALL ON FUNCTION public.evolux_receber_parcela(uuid,uuid,uuid,uuid,uuid,uuid,numeric,text) FROM PUBLIC,anon,authenticated;

GRANT EXECUTE ON FUNCTION public.evolux_receber_parcela(uuid,uuid,uuid,uuid,uuid,uuid,numeric,text) TO service_role;

COMMIT;