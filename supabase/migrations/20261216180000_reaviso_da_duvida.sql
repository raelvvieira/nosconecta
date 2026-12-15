-- Reaviso da dúvida encaminhada (16/12).
--
-- A assistente encaminha a dúvida e a equipe recebe um aviso. Se ninguém fala
-- na conversa depois disso, o sistema avisa de novo, no máximo duas vezes e só
-- no horário de atendimento. Desligado por padrão: liga quando
-- `ai_agents.reaviso_minutos` tem valor.

alter table public.ai_agents
  add column if not exists reaviso_minutos integer
    check (reaviso_minutos is null or (reaviso_minutos between 5 and 720));

alter table public.ai_agent_sessions
  add column if not exists duvida_reavisos integer not null default 0,
  add column if not exists duvida_reaviso_em timestamptz,
  -- A última fala de alguém da equipe na conversa. É o que para o reaviso.
  add column if not exists equipe_falou_em timestamptz;

create index if not exists ai_agent_sessions_duvida_aberta_idx
  on public.ai_agent_sessions (owner_id, duvida_pendente_em)
  where duvida_pendente is not null;

-- NÓS: ligado com 30 minutos, a pedido do Rael em 16/12.
update public.ai_agents
   set reaviso_minutos = 30
 where owner_id = 'a206246b-a797-48af-93f7-7dc6db3a266d'
   and reaviso_minutos is null;
