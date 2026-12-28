-- WhatsApp por unidade, parte 2 (28/12): a conversa sabe de qual unidade é.
--
-- O id da conversa de um número de outra unidade ganha a marca dela (ver
-- `supabase/functions/_shared/conversa-por-numero.ts`); esta coluna guarda a
-- unidade para a caixa de entrada poder filtrar sem decifrar o id.
--
-- Tudo o que existe hoje veio do número de Florianópolis.
alter table public.wa_conversations add column if not exists unit_id uuid references public.clinic_units(id);

update public.wa_conversations
   set unit_id = '1165e982-616f-4ecd-a555-27f9b64e9134'
 where owner_id = 'a206246b-a797-48af-93f7-7dc6db3a266d'
   and unit_id is null;

create index if not exists idx_wa_conversations_unidade on public.wa_conversations (owner_id, unit_id);
