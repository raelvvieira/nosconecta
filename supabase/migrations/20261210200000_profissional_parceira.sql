-- Profissional parceira: Isabelli, Jéssica e Sarita no mesmo padrão.
--
-- Combinado com a clínica em 10/12:
--   • Cada profissional vê na agenda, com nome e detalhes, só os atendimentos
--     marcados com ela. Os dos outros aparecem como horário ocupado — isso a
--     tela recebe do servidor já sem nome nem telefone.
--   • Ela vê a ficha e o prontuário de um paciente a partir do momento em que
--     ele é agendado com ela. Nenhum outro.
--   • Quando é ela quem marca, o horário fica aguardando a aprovação da
--     clínica. Quando é a recepção, entra direto.
--
-- As travas são RESTRICTIVE: somam-se às regras que já existem (dono e
-- unidade), sem afrouxar nada para os outros níveis.

alter table public.appointments
  add column if not exists aguarda_aprovacao boolean not null default false;

-- A pessoa logada é uma profissional com a agenda restrita?
-- (Quem da plataforma está "dentro da conta" age como administrador.)
create or replace function public.agenda_restrita()
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.suporte_owner_ativo() is null and exists (
    select 1 from public.clinic_members m
    where m.user_id = auth.uid() and m.status = 'active' and m.role = 'dentist'
  )
$$;

-- O cadastro de profissional dela (quem aparece como "profissional" na agenda).
create or replace function public.meu_profissional_id()
returns uuid
language sql stable security definer set search_path = public
as $$
  select m.professional_id from public.clinic_members m
  where m.user_id = auth.uid() and m.status = 'active'
  limit 1
$$;

-- ── Agenda ───────────────────────────────────────────────────────────────
drop policy if exists appointments_da_profissional on public.appointments;
create policy appointments_da_profissional on public.appointments
  as restrictive for all to authenticated
  using (not (select public.agenda_restrita()) or professional_id = (select public.meu_profissional_id()))
  with check (not (select public.agenda_restrita()) or professional_id = (select public.meu_profissional_id()));

-- O que ela marca entra aguardando aprovação.
drop policy if exists appointments_profissional_pede on public.appointments;
create policy appointments_profissional_pede on public.appointments
  as restrictive for insert to authenticated
  with check (not (select public.agenda_restrita()) or aguarda_aprovacao);

-- E ela não aprova o próprio pedido.
create or replace function public.trava_aprovacao_da_profissional()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if old.aguarda_aprovacao and not new.aguarda_aprovacao and public.agenda_restrita() then
    raise exception 'Só a clínica aprova este horário.';
  end if;
  return new;
end
$$;
drop trigger if exists trava_aprovacao_da_profissional on public.appointments;
create trigger trava_aprovacao_da_profissional
  before update of aguarda_aprovacao on public.appointments
  for each row execute function public.trava_aprovacao_da_profissional();

drop policy if exists appointment_procedures_da_profissional on public.appointment_procedures;
create policy appointment_procedures_da_profissional on public.appointment_procedures
  as restrictive for all to authenticated
  using (not (select public.agenda_restrita())
         or exists (select 1 from public.appointments a where a.id = appointment_procedures.appointment_id))
  with check (not (select public.agenda_restrita())
         or exists (select 1 from public.appointments a where a.id = appointment_procedures.appointment_id));

drop policy if exists appointment_events_da_profissional on public.appointment_events;
create policy appointment_events_da_profissional on public.appointment_events
  as restrictive for select to authenticated
  using (not (select public.agenda_restrita())
         or exists (select 1 from public.appointments a where a.id = appointment_events.appointment_id));

-- ── Pacientes e prontuário ───────────────────────────────────────────────
-- Anamnese, arquivos, anotações e planos já checam o paciente pela tabela
-- `patients`, então herdam esta trava.
drop policy if exists patients_da_profissional on public.patients;
create policy patients_da_profissional on public.patients
  as restrictive for all to authenticated
  using (not (select public.agenda_restrita()) or exists (
    select 1 from public.appointments a
    where a.patient_id = patients.id and a.professional_id = (select public.meu_profissional_id())))
  with check (not (select public.agenda_restrita()) or exists (
    select 1 from public.appointments a
    where a.patient_id = patients.id and a.professional_id = (select public.meu_profissional_id())));

-- ── O que não é dela ─────────────────────────────────────────────────────
-- Fila de espera, retornos da clínica, pacientes de outros locatários e as
-- conversas do WhatsApp: a profissional não lê nada disso.
do $$
declare t text;
begin
  foreach t in array array['waiting_list','retornos_a_agendar','locatario_pacientes',
                           'wa_messages','wa_contacts','wa_conversations','lead_inteligencia',
                           'contact_tags','funnel_cards']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists %I on public.%I', t || '_fora_da_profissional', t);
      execute format(
        'create policy %I on public.%I as restrictive for all to authenticated
           using (not (select public.agenda_restrita()))
           with check (not (select public.agenda_restrita()))',
        t || '_fora_da_profissional', t);
    end if;
  end loop;
end $$;

-- ── Áreas ────────────────────────────────────────────────────────────────
-- A profissional também aluga sala quando quiser: ganha a área de locação.
create or replace function public.areas_do_membro()
returns text[]
language sql stable security definer set search_path = public
as $$
  SELECT CASE WHEN public.suporte_owner_ativo() IS NOT NULL THEN
    ARRAY['inicio','gestao','agenda','pacientes','atendimentos','financeiro','agente_ia','club','estoque','configuracoes','equipe']
  ELSE (
    SELECT
      CASE m.role
        WHEN 'admin' THEN ARRAY['inicio','gestao','agenda','pacientes','atendimentos','financeiro','agente_ia','club','estoque','configuracoes','equipe']
        WHEN 'reception' THEN ARRAY['inicio','agenda','pacientes','atendimentos','agente_ia','club','estoque','configuracoes']
        WHEN 'dentist' THEN ARRAY['inicio','agenda','pacientes','locacao']
        WHEN 'finance' THEN ARRAY['inicio','financeiro']
        WHEN 'tenant' THEN ARRAY['locacao']
        ELSE ARRAY['inicio']
      END || CASE WHEN m.role = 'tenant' THEN '{}'::text[] ELSE COALESCE(m.acessos_extras, '{}') END
    FROM public.clinic_members m
    WHERE m.user_id = auth.uid() AND m.status = 'active'
    LIMIT 1
  ) END
$$;
