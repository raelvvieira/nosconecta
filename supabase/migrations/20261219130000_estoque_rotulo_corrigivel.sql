-- O movimento de estoque continua imutável no que conta (item, unidade, tipo,
-- quantidade, custo, data). Marca, lote e validade são o que estava escrito
-- no rótulo: dá para completar ou corrigir depois, sem mexer no saldo.
CREATE OR REPLACE FUNCTION public.estoque_movimento_imutavel()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND (to_jsonb(NEW) - 'marca' - 'lote' - 'validade')
       = (to_jsonb(OLD) - 'marca' - 'lote' - 'validade') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Movimento de estoque não pode ser alterado nem apagado: lance um ajuste.';
END;
$$;
