-- O nome que a clínica deu ao contato (11/12), editado no painel do chat.
-- Fica separado de `name` porque `name` é reescrito pelo WhatsApp a cada
-- mensagem (o nome do perfil da pessoa). Quando existe, vale mais que ele.
alter table public.wa_contacts add column if not exists nome_definido text;
