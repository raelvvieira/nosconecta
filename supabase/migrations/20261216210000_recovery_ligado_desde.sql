-- O Recovery ligado só envia para conversas que pararam DEPOIS de ele ser
-- ligado. As que já estavam paradas continuam só avaliadas (como em sombra),
-- para ninguém receber retomada de conversa antiga de surpresa.
alter table public.clinicas add column if not exists recovery_ligado_desde timestamptz;
