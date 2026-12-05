-- Modelo das rotinas de bastidor.
--
-- A conversa com o paciente (a Luna) usa o modelo de `ai_agents.model`, o mais
-- caprichado. As rotinas que só leem e organizam — hoje, a Inteligência do
-- Lead, que monta o funil — passam a usar um modelo mais barato, escolhido
-- aqui. Vazio = usa o mesmo da Luna, como antes.
ALTER TABLE public.ai_agents ADD COLUMN IF NOT EXISTS modelo_rotinas text;

UPDATE public.ai_agents
SET modelo_rotinas = 'gpt-4.1-nano'
WHERE modelo_rotinas IS NULL AND api_key IS NOT NULL AND btrim(api_key) <> '';
