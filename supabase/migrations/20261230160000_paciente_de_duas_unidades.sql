-- Paciente atendido em mais de uma unidade.
--
-- `unit_id` continua sendo a unidade principal da ficha. `unidades_extras` diz
-- quais OUTRAS unidades também abrem essa ficha: a pessoa é uma só, e quem a
-- atende na segunda cidade precisa do prontuário inteiro. Consultas e valores
-- não mudam de regra: cada um segue a própria unidade.
set local lock_timeout = '3s';

alter table public.patients
  add column if not exists unidades_extras uuid[] not null default '{}';

create or replace function public.pode_abrir_ficha(_owner uuid, _unit uuid, _extras uuid[])
returns boolean language sql stable set search_path to 'public' as $$
  select public.can_access_row(_owner, _unit)
    or (cardinality(_extras) > 0
        and exists (select 1 from unnest(_extras) e where public.can_access_row(_owner, e)))
$$;

drop policy if exists patients_scoped on public.patients;
create policy patients_scoped on public.patients for all
  using (public.pode_abrir_ficha(owner_id, unit_id, unidades_extras))
  with check (public.pode_abrir_ficha(owner_id, unit_id, unidades_extras));

-- Abrir a ficha não é poder apagá-la: excluir é só da unidade principal.
drop policy if exists patients_excluir_na_principal on public.patients;
create policy patients_excluir_na_principal on public.patients as restrictive for delete
  using (public.can_access_row(owner_id, unit_id));

drop policy if exists patient_notes_scoped on public.patient_notes;
create policy patient_notes_scoped on public.patient_notes for all
  using (exists (select 1 from public.patients p where p.id = patient_notes.patient_id
    and public.pode_abrir_ficha(p.owner_id, p.unit_id, p.unidades_extras)))
  with check (exists (select 1 from public.patients p where p.id = patient_notes.patient_id
    and public.pode_abrir_ficha(p.owner_id, p.unit_id, p.unidades_extras)));
drop policy if exists patient_anamnesis_scoped on public.patient_anamnesis;
create policy patient_anamnesis_scoped on public.patient_anamnesis for all
  using (exists (select 1 from public.patients p where p.id = patient_anamnesis.patient_id
    and public.pode_abrir_ficha(p.owner_id, p.unit_id, p.unidades_extras)))
  with check (exists (select 1 from public.patients p where p.id = patient_anamnesis.patient_id
    and public.pode_abrir_ficha(p.owner_id, p.unit_id, p.unidades_extras)));
drop policy if exists patient_files_scoped on public.patient_files;
create policy patient_files_scoped on public.patient_files for all
  using (exists (select 1 from public.patients p where p.id = patient_files.patient_id
    and public.pode_abrir_ficha(p.owner_id, p.unit_id, p.unidades_extras)))
  with check (exists (select 1 from public.patients p where p.id = patient_files.patient_id
    and public.pode_abrir_ficha(p.owner_id, p.unit_id, p.unidades_extras)));
drop policy if exists treatment_plans_scoped on public.treatment_plans;
create policy treatment_plans_scoped on public.treatment_plans for all
  using (exists (select 1 from public.patients p where p.id = treatment_plans.patient_id
    and public.pode_abrir_ficha(p.owner_id, p.unit_id, p.unidades_extras)))
  with check (exists (select 1 from public.patients p where p.id = treatment_plans.patient_id
    and public.pode_abrir_ficha(p.owner_id, p.unit_id, p.unidades_extras)));
drop policy if exists treatment_items_scoped on public.treatment_items;
create policy treatment_items_scoped on public.treatment_items for all
  using (exists (select 1 from public.treatment_plans tp join public.patients p on p.id = tp.patient_id
    where tp.id = treatment_items.plan_id
      and public.pode_abrir_ficha(p.owner_id, p.unit_id, p.unidades_extras)))
  with check (exists (select 1 from public.treatment_plans tp join public.patients p on p.id = tp.patient_id
    where tp.id = treatment_items.plan_id
      and public.pode_abrir_ficha(p.owner_id, p.unit_id, p.unidades_extras)));

-- Só a administração decide em que unidades a ficha aparece. `auth.uid()` nulo
-- é o servidor (importação, robôs), que já valida por conta própria.
create or replace function public.trava_unidades_do_paciente()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if auth.uid() is null or public.is_clinic_admin() then return new; end if;
  if tg_op = 'INSERT' then
    new.unidades_extras := '{}';
  elsif new.unidades_extras is distinct from old.unidades_extras
     or (new.unit_id is distinct from old.unit_id and cardinality(old.unidades_extras) > 0) then
    raise exception 'Só a administração muda as unidades de um paciente.';
  end if;
  return new;
end $$;

drop trigger if exists patients_trava_unidades on public.patients;
create trigger patients_trava_unidades before insert or update of unit_id, unidades_extras
  on public.patients for each row execute function public.trava_unidades_do_paciente();
