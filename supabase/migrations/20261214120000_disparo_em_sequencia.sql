-- Disparo em sequência (14/12): a primeira mensagem continua em `message`; as
-- seguintes (até 3) ficam aqui, na ordem, e saem logo depois para o mesmo
-- contato, com alguns segundos entre elas — como numa conversa.
alter table public.whatsapp_broadcasts
  add column if not exists sequencia jsonb not null default '[]'::jsonb;
