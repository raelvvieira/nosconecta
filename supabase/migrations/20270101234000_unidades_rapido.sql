-- A mesma regra de unidade, calculada uma vez por consulta e não por linha.
--
-- `can_access_row(dono, unidade)` lê três tabelas a cada linha: com 3.400
-- fichas, ler a lista de pacientes levava 5 segundos (o limite é 8). Aqui as
-- unidades da pessoa viram uma lista, lida uma vez. Quem vê o quê não muda, e
-- a conferência de quem GRAVA continua na função de sempre.
create or replace function public.minhas_unidades()
returns uuid[] language sql stable security definer set search_path to 'public'
as $$
  select coalesce(array_agg(distinct x.u) filter (where x.u is not null), '{}')
    from (
      select public.current_unit_id() u
      union all
      select mu.unit_id from public.clinic_member_units mu
        join public.clinic_members m on m.id = mu.member_id
       where m.user_id = auth.uid() and m.status = 'active'
    ) x
$$;
revoke all on function public.minhas_unidades() from public, anon;
grant execute on function public.minhas_unidades() to authenticated, service_role;

do $$
declare t text;
begin
  foreach t in array array['appointments', 'appointment_procedures', 'financial_transactions'] loop
    execute format($p$alter policy %I on public.%I using (
      owner_id = (select public.current_owner_id())
      and ((select public.is_clinic_admin()) or unit_id = any ((select public.minhas_unidades())::uuid[])))$p$,
      t || '_scoped', t);
  end loop;
end $$;

alter policy patients_scoped on public.patients using (
  owner_id = (select public.current_owner_id())
  and ((select public.is_clinic_admin())
       or unit_id = any ((select public.minhas_unidades())::uuid[])
       or unidades_extras && (select public.minhas_unidades())::uuid[]));

alter policy clinic_notifications_clinica_read on public.clinic_notifications
  using (owner_id = (select public.current_owner_id()));
alter policy clinic_notifications_clinica_update on public.clinic_notifications
  using (owner_id = (select public.current_owner_id()));
alter policy aviso_da_minha_unidade on public.clinic_notifications
  using ((select public.is_clinic_admin())
      or unit_id = any ((select public.minhas_unidades())::uuid[])
      or (unit_id is null and patient_id is not null
          and exists (select 1 from public.patients p where p.id = patient_id))
      or (unit_id is null and patient_id is null
          and (select public.pode_ver_area('atendimentos'))
          and '' = any ((select public.marcas_visiveis())::text[])));
