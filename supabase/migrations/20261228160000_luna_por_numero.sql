-- Em quais números de unidade a Luna responde (28/12).
--
-- O número principal é sempre dela (o interruptor de sempre, `enabled`).
-- O número de outra unidade só ganha Luna quando a unidade entra nesta lista
-- — e isso só acontece depois de os preços, o manual e os horários de lá
-- estarem prontos. Vazio = ela fica calada nos números de unidade.
alter table public.ai_agents
  add column if not exists luna_nas_unidades uuid[] not null default '{}';
