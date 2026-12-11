-- Sem cadastro duplicado (11/12).
--
-- Ao cadastrar um paciente, o servidor procura antes na clínica inteira (CPF,
-- ou telefone + nome). Se ele já existe, usa o mesmo cadastro.
--
-- Isso vale também para a profissional parceira, que não enxerga a lista da
-- clínica. Para ela não ganhar acesso à ficha de um paciente antigo só por
-- digitar o telefone dele, a regra fica:
--   • paciente que ELA cadastrou: visível assim que ela agenda;
--   • paciente que já era da clínica: visível quando a clínica aprova o
--     horário (ou quando a própria recepção agenda com ela).
alter table public.patients
  add column if not exists cadastrado_por_profissional uuid;

drop policy if exists patients_da_profissional on public.patients;
create policy patients_da_profissional on public.patients
  as restrictive for all to authenticated
  using (not (select public.agenda_restrita()) or exists (
    select 1 from public.appointments a
    where a.patient_id = patients.id
      and a.professional_id = (select public.meu_profissional_id())
      and (not a.aguarda_aprovacao
           or patients.cadastrado_por_profissional = (select public.meu_profissional_id()))))
  with check (not (select public.agenda_restrita()) or exists (
    select 1 from public.appointments a
    where a.patient_id = patients.id
      and a.professional_id = (select public.meu_profissional_id())
      and (not a.aguarda_aprovacao
           or patients.cadastrado_por_profissional = (select public.meu_profissional_id()))));

-- O cadastro que já existe para esta pessoa, se houver: mesmo CPF, ou mesmo
-- telefone com o mesmo nome (primeiro e último nome, sem acento). Telefone
-- sozinho não basta: mãe e filho costumam dividir o número.
create or replace function public.paciente_existente(
  p_owner uuid, p_cpf text, p_fone text, p_nome text)
returns uuid
language sql stable security definer set search_path = public
as $$
  with alvo as (
    select nullif(regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g'), '') cpf,
           public.fone_canonico(nullif(p_fone, '')) fone,
           regexp_split_to_array(btrim(lower(translate(coalesce(p_nome, ''),
             'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ',
             'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC'))), '\s+') nome
  ), pacientes as (
    select p.id, p.created_at,
           nullif(regexp_replace(coalesce(p.cpf, ''), '\D', '', 'g'), '') cpf,
           public.fone_canonico(p.phone) fone,
           regexp_split_to_array(btrim(lower(translate(coalesce(p.name, ''),
             'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ',
             'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC'))), '\s+') nome
    from public.patients p where p.owner_id = p_owner
  )
  select p.id from pacientes p, alvo a
  where (a.cpf is not null and length(a.cpf) = 11 and p.cpf = a.cpf)
     or (a.fone is not null and p.fone = a.fone
         and a.nome[1] <> '' and p.nome[1] = a.nome[1]
         and p.nome[array_length(p.nome, 1)] = a.nome[array_length(a.nome, 1)])
  order by (a.cpf is not null and p.cpf = a.cpf) desc, p.created_at asc
  limit 1
$$;
revoke all on function public.paciente_existente(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.paciente_existente(uuid, text, text, text) to service_role;
