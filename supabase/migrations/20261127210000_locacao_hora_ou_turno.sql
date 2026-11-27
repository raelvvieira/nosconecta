-- O locatário escolhe locar por hora ou por turno. O valor quem controla é a
-- clínica, na confirmação (por hora ou por turno), e o locatário não vê preço.
ALTER TABLE public.locacoes
  ADD COLUMN IF NOT EXISTS modo text NOT NULL DEFAULT 'hora' CHECK (modo IN ('hora','turno')),
  ADD COLUMN IF NOT EXISTS turno text CHECK (turno IS NULL OR turno IN ('manha','tarde','noite')),
  ADD COLUMN IF NOT EXISTS cobranca text CHECK (cobranca IS NULL OR cobranca IN ('hora','turno'));
