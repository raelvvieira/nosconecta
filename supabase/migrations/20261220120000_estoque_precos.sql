-- Preços de fornecedores (cotações, listas de preço). Só guardam preço: não
-- mexem no saldo. Cada linha é um registro com data, nunca sobrescrito, para
-- o histórico de preços de cada item.
CREATE TABLE IF NOT EXISTS public.estoque_precos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  item_id uuid NOT NULL REFERENCES public.estoque_itens(id) ON DELETE CASCADE,
  fornecedor text,
  marca text,
  -- O preço de `unidades` peças do item (normalmente uma caixa).
  preco numeric(14,2) NOT NULL CHECK (preco >= 0),
  unidades numeric(14,3) NOT NULL CHECK (unidades > 0),
  custo_unitario numeric(14,4) NOT NULL CHECK (custo_unitario >= 0),
  dia date NOT NULL DEFAULT (now() AT TIME ZONE 'America/Sao_Paulo')::date,
  origem text NOT NULL DEFAULT 'manual',
  observacao text,
  criado_por uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS estoque_precos_item ON public.estoque_precos (owner_id, item_id, dia DESC);

ALTER TABLE public.estoque_precos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS estoque_precos_ler ON public.estoque_precos;
CREATE POLICY estoque_precos_ler ON public.estoque_precos
  FOR SELECT TO authenticated USING (public.can_access_row(owner_id));
DROP POLICY IF EXISTS estoque_precos_criar ON public.estoque_precos;
CREATE POLICY estoque_precos_criar ON public.estoque_precos
  FOR INSERT TO authenticated WITH CHECK (public.can_access_row(owner_id));

GRANT SELECT, INSERT ON public.estoque_precos TO authenticated;
GRANT ALL ON public.estoque_precos TO service_role;
REVOKE ALL ON public.estoque_precos FROM anon;
