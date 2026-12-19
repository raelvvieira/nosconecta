-- Marca, lote e validade de cada entrada do estoque.
--
-- O item é o produto ("Agulha gengival curta"); a marca varia de compra para
-- compra. Guardar a marca no movimento, e não no item, é o que deixa somar
-- D Care e Descarpack no mesmo saldo e ainda saber de quem veio cada lote e
-- quando vence.
ALTER TABLE public.estoque_movimentos
  ADD COLUMN IF NOT EXISTS marca text,
  ADD COLUMN IF NOT EXISTS lote text,
  ADD COLUMN IF NOT EXISTS validade date;

CREATE INDEX IF NOT EXISTS estoque_movimentos_validade_idx
  ON public.estoque_movimentos (owner_id, validade)
  WHERE validade IS NOT NULL;
