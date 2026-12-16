-- Cadência inteligente: a IA do Recovery pode pedir para olhar a conversa de
-- novo num momento escolhido por ela (fora da tabela fixa de momentos).
alter table public.recovery_avaliacoes add column if not exists proxima_em timestamptz;
