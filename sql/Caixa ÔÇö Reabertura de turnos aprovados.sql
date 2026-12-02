BEGIN;
-- Execute em ambiente de teste antes da produção. Não altera nenhum turno existente.
ALTER TABLE public.caixa_fechamentos ADD COLUMN IF NOT EXISTS reaberto_em timestamptz;
ALTER TABLE public.caixa_fechamentos ADD COLUMN IF NOT EXISTS reaberto_por uuid REFERENCES public.evolux_funcionarios(id);
ALTER TABLE public.caixa_fechamentos ADD COLUMN IF NOT EXISTS motivo_reabertura text;
ALTER TABLE public.caixa_fechamentos ADD COLUMN IF NOT EXISTS revisao_anterior jsonb;
ALTER TABLE public.caixa_fechamentos DROP CONSTRAINT IF EXISTS caixa_fechamentos_caixa_turno_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS evolux_fechamento_ativo_unico ON public.caixa_fechamentos(caixa_turno_id) WHERE reaberto_em IS NULL;
-- Falha integralmente se houver turnos abertos duplicados.
CREATE UNIQUE INDEX IF NOT EXISTS evolux_reabertura_turno_aberto_unico ON public.caixa_turnos(empresa_id,funcionario_id) WHERE situacao='aberto' AND funcionario_id IS NOT NULL;
-- Mantém as funções existentes, alterando somente a verificação de fechamento ativo.
DO $$ DECLARE f regprocedure; d text; antigo text:='WHERE caixa_turno_id=v_turno.id)'; novo text:='WHERE caixa_turno_id=v_turno.id AND reaberto_em IS NULL)'; BEGIN
 FOREACH f IN ARRAY ARRAY['evolux_private.finalizar_caixa_aprovado(uuid,numeric,text)'::regprocedure,'evolux_private.finalizar_caixa_aprovado_legado(uuid,numeric,text,uuid)'::regprocedure] LOOP
 d:=pg_get_functiondef(f); IF strpos(d,novo)=0 THEN IF strpos(d,antigo)=0 THEN RAISE EXCEPTION 'Definição inesperada: %',f; END IF; EXECUTE replace(d,antigo,novo); END IF;
 END LOOP;
END $$;
DO $$ DECLARE f regprocedure; d text; antigo text:='WHERE cf.empresa_id=p_empresa_id AND ct.empresa_id=p_empresa_id'; novo text:='WHERE cf.empresa_id=p_empresa_id AND ct.empresa_id=p_empresa_id AND cf.reaberto_em IS NULL AND ct.situacao=''fechado'''; BEGIN
 FOREACH f IN ARRAY ARRAY['public.evolux_historico_fechamentos(uuid)'::regprocedure,'public.evolux_historico_fechamentos_v2(uuid)'::regprocedure] LOOP
 d:=pg_get_functiondef(f); IF strpos(d,novo)=0 THEN IF strpos(d,antigo)=0 THEN RAISE EXCEPTION 'Definição inesperada: %',f; END IF; EXECUTE replace(d,antigo,novo); END IF;
 END LOOP;
END $$;
CREATE OR REPLACE FUNCTION public.evolux_reabrir_caixa_individual(p_turno_id uuid,p_empresa_id uuid,p_funcionario_id uuid,p_usuario_auth_id uuid,p_motivo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t public.caixa_turnos%ROWTYPE; r public.evolux_caixa_revisoes%ROWTYPE; f public.caixa_fechamentos%ROWTYPE;
BEGIN
 IF length(btrim(coalesce(p_motivo,''))) NOT BETWEEN 5 AND 1000 THEN RAISE EXCEPTION 'Informe o motivo da reabertura'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.evolux_funcionarios a JOIN public.empresa_usuarios eu ON eu.empresa_id=a.empresa_id WHERE a.id=p_funcionario_id AND a.empresa_id=p_empresa_id AND a.ativo AND lower(a.papel)='administrador' AND eu.usuario_id=p_usuario_auth_id AND lower(eu.papel) IN ('administrador','supervisor')) THEN RAISE EXCEPTION 'Administrador sem permissão'; END IF;
 SELECT * INTO t FROM public.caixa_turnos WHERE id=p_turno_id AND empresa_id=p_empresa_id FOR UPDATE;
 IF NOT FOUND OR t.situacao<>'fechado' OR t.funcionario_id IS NULL THEN RAISE EXCEPTION 'Turno não elegível para reabertura'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.evolux_funcionarios a WHERE a.id=t.funcionario_id AND a.empresa_id=p_empresa_id AND a.ativo) THEN RAISE EXCEPTION 'Funcionário do turno não está ativo'; END IF;
 IF EXISTS(SELECT 1 FROM public.caixa_turnos x WHERE x.empresa_id=p_empresa_id AND x.funcionario_id=t.funcionario_id AND x.situacao='aberto') THEN RAISE EXCEPTION 'O funcionário já possui outro turno aberto'; END IF;
 SELECT * INTO f FROM public.caixa_fechamentos WHERE caixa_turno_id=t.id AND empresa_id=p_empresa_id AND reaberto_em IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Fechamento ativo não encontrado'; END IF;
 SELECT * INTO r FROM public.evolux_caixa_revisoes WHERE caixa_turno_id=t.id AND empresa_id=p_empresa_id ORDER BY tentativa DESC LIMIT 1 FOR UPDATE;
 IF NOT FOUND OR r.status<>'aprovado' THEN RAISE EXCEPTION 'Contagem aprovada não encontrada'; END IF;
 UPDATE public.caixa_fechamentos SET reaberto_em=now(),reaberto_por=p_funcionario_id,motivo_reabertura=btrim(p_motivo),revisao_anterior=to_jsonb(r) WHERE id=f.id;
 -- Preserva o snapshot integral da aprovação; devolvido é o estado já aceito pelo PDV e pela nova contagem.
 UPDATE public.evolux_caixa_revisoes SET status='devolvido',parecer='Caixa reaberto: '||left(btrim(p_motivo),970),supervisor_id=p_usuario_auth_id,supervisor_funcionario_id=p_funcionario_id,decidido_em=now() WHERE id=r.id;
 UPDATE public.caixa_turnos SET situacao='aberto',fechado_em=NULL WHERE id=t.id;
 RETURN jsonb_build_object('ok',true,'turno_id',t.id);
END $$;
REVOKE ALL ON FUNCTION public.evolux_reabrir_caixa_individual(uuid,uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.evolux_reabrir_caixa_individual(uuid,uuid,uuid,uuid,text) TO service_role;
COMMIT;
