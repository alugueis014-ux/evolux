BEGIN;
ALTER TABLE public.produtos ADD COLUMN IF NOT EXISTS preco_custo_st numeric CHECK (preco_custo_st >= 0);
ALTER TABLE public.produto_movimentacoes ADD COLUMN IF NOT EXISTS custo_unitario_st numeric CHECK (custo_unitario_st >= 0);
ALTER TABLE public.nfe_entrada_itens ADD COLUMN IF NOT EXISTS custo_sem_st numeric, ADD COLUMN IF NOT EXISTS custo_com_st numeric, ADD COLUMN IF NOT EXISTS preco_venda_entrada numeric;
ALTER TABLE public.nfe_entradas ADD COLUMN IF NOT EXISTS xml_original text;
ALTER TABLE public.evolux_contas_pagar ADD COLUMN IF NOT EXISTS nfe_entrada_id uuid REFERENCES public.nfe_entradas(id);
CREATE UNIQUE INDEX IF NOT EXISTS evolux_contas_pagar_nfe_parcela_uq ON public.evolux_contas_pagar(empresa_id,nfe_entrada_id,parcela) WHERE nfe_entrada_id IS NOT NULL;
COMMIT;
