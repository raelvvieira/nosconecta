-- O Pipeline parou de abrir: a leitura dos leads levava 11,5 s e o banco corta
-- em 8 s. A causa é a regra de acesso das tabelas do WhatsApp, que chamava
-- can_access_row(owner_id) LINHA A LINHA — e cada chamada consulta os membros
-- e os acessos de suporte de novo. Com 32 mil mensagens e 9 mil contatos, isso
-- vira segundos.
--
-- Mesma regra, escrita para o banco calcular o dono UMA vez por consulta:
-- `(select current_owner_id())` vira uma constante antes de ler a tabela.
-- Quem vê o quê não muda.
drop policy if exists wa_contacts_clinica_read on public.wa_contacts;
create policy wa_contacts_clinica_read on public.wa_contacts
  for select to authenticated
  using (owner_id = (select public.current_owner_id()));

drop policy if exists wa_conversations_clinica_read on public.wa_conversations;
create policy wa_conversations_clinica_read on public.wa_conversations
  for select to authenticated
  using (owner_id = (select public.current_owner_id()));

drop policy if exists wa_messages_clinica_read on public.wa_messages;
create policy wa_messages_clinica_read on public.wa_messages
  for select to authenticated
  using (owner_id = (select public.current_owner_id()));

drop policy if exists lead_inteligencia_ler on public.lead_inteligencia;
create policy lead_inteligencia_ler on public.lead_inteligencia
  for select to authenticated
  using (owner_id = (select public.current_owner_id()));
