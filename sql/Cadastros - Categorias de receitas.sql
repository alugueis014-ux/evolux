-- EVOLUX | Cadastro de categorias de receitas
BEGIN;

CREATE TABLE IF NOT EXISTS public.receita_categorias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  nome text NOT NULL CHECK (length(btrim(nome)) BETWEEN 2 AND 100),
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Impede duplicação por empresa, ignorando maiúsculas e espaços externos.
CREATE UNIQUE INDEX IF NOT EXISTS receita_categorias_empresa_nome_uq
  ON public.receita_categorias (empresa_id, lower(btrim(nome)));
CREATE INDEX IF NOT EXISTS receita_categorias_empresa_ativo_idx
  ON public.receita_categorias (empresa_id, ativo);

CREATE OR REPLACE FUNCTION public.evolux_receita_categoria_atualizar_data()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS evolux_receita_categoria_atualizar_data ON public.receita_categorias;
CREATE TRIGGER evolux_receita_categoria_atualizar_data
BEFORE UPDATE ON public.receita_categorias
FOR EACH ROW EXECUTE FUNCTION public.evolux_receita_categoria_atualizar_data();

-- Acesso limitado a administradores e supervisores da mesma empresa.
ALTER TABLE public.receita_categorias ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.receita_categorias FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.receita_categorias TO authenticated;

DROP POLICY IF EXISTS receita_categorias_consultar ON public.receita_categorias;
CREATE POLICY receita_categorias_consultar ON public.receita_categorias
FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.empresa_usuarios eu
          WHERE eu.empresa_id = receita_categorias.empresa_id
            AND eu.usuario_id = (SELECT auth.uid())
            AND eu.papel IN ('administrador', 'supervisor'))
);
DROP POLICY IF EXISTS receita_categorias_inserir ON public.receita_categorias;
CREATE POLICY receita_categorias_inserir ON public.receita_categorias
FOR INSERT TO authenticated WITH CHECK (
  EXISTS (SELECT 1 FROM public.empresa_usuarios eu
          WHERE eu.empresa_id = receita_categorias.empresa_id
            AND eu.usuario_id = (SELECT auth.uid())
            AND eu.papel IN ('administrador', 'supervisor'))
);
DROP POLICY IF EXISTS receita_categorias_editar ON public.receita_categorias;
CREATE POLICY receita_categorias_editar ON public.receita_categorias
FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.empresa_usuarios eu
              WHERE eu.empresa_id = receita_categorias.empresa_id
                AND eu.usuario_id = (SELECT auth.uid())
                AND eu.papel IN ('administrador', 'supervisor')))
WITH CHECK (EXISTS (SELECT 1 FROM public.empresa_usuarios eu
                   WHERE eu.empresa_id = receita_categorias.empresa_id
                     AND eu.usuario_id = (SELECT auth.uid())
                     AND eu.papel IN ('administrador', 'supervisor')));

-- Cada nova empresa recebe categorias iniciais independentes.
CREATE OR REPLACE FUNCTION public.evolux_criar_receitas_padrao()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.receita_categorias (empresa_id, nome)
  SELECT NEW.id, v.nome
  FROM (VALUES
    ('Prestação de serviços'), ('Comissões'), ('Outras receitas'), ('Correspondente bancário')
  ) AS v(nome)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.evolux_criar_receitas_padrao() FROM PUBLIC;
DROP TRIGGER IF EXISTS evolux_criar_receitas_padrao ON public.empresas;
CREATE TRIGGER evolux_criar_receitas_padrao
AFTER INSERT ON public.empresas
FOR EACH ROW EXECUTE FUNCTION public.evolux_criar_receitas_padrao();

-- Também popula as empresas que já existem, sem repetir categorias.
INSERT INTO public.receita_categorias (empresa_id, nome)
SELECT e.id, v.nome FROM public.empresas e
CROSS JOIN (VALUES
  ('Prestação de serviços'), ('Comissões'), ('Outras receitas'), ('Correspondente bancário')
) AS v(nome)
ON CONFLICT DO NOTHING;

NOTIFY pgrst, 'reload schema';
COMMIT;
