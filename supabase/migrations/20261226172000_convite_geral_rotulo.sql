-- Nome do link geral, só para quem administra. Separado de `convidado_nome`
-- porque aquele aparece na página pública do convite.
ALTER TABLE public.clinic_invites ADD COLUMN IF NOT EXISTS rotulo text;
