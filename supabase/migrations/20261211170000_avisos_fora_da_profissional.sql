-- Os avisos da clínica (sino) falam de pacientes e de pedidos de horário: a
-- profissional parceira não lê (11/12). Mesma trava das outras tabelas.
drop policy if exists clinic_notifications_fora_da_profissional on public.clinic_notifications;
create policy clinic_notifications_fora_da_profissional on public.clinic_notifications
  as restrictive for all to authenticated
  using (not (select public.agenda_restrita()))
  with check (not (select public.agenda_restrita()));
