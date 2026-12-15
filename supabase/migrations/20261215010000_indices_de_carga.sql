-- CONCURRENTLY: não trava a gravação de mensagens enquanto o índice é criado.
-- Ainda NÃO aplicada: o banco estava sem responder em 15/12.
-- Banco sobrecarregado em 14–15/12: consultas que rodam a toda hora sem índice.
--
-- "Última mensagem recebida" (aviso da conexão, a cada 5 min por pessoa
-- logada) varria as mensagens da clínica inteira: 3,8 s em média.
create index concurrently if not exists idx_wa_messages_recebidas
  on public.wa_messages (owner_id, sent_at desc)
  where not from_me;

-- Busca e nome dos pacientes lidos por dono e nome.
create index concurrently if not exists idx_patients_dono_nome
  on public.patients (owner_id, name);
