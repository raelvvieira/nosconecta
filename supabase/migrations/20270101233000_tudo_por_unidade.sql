-- Separação de unidades no sistema inteiro.
--
-- A agenda e as fichas já eram travadas por unidade. Faltavam:
--   1. as sócias da unidade verem as CONVERSAS da unidade delas (área nova
--      `conversas`: só o chat, sem funil, campanhas e automações, que são da
--      clínica inteira);
--   2. os CONTATOS do WhatsApp, a leitura do lead e os AVISOS do sino, que toda
--      a equipe lia, seguirem a unidade;
--   3. o paciente atendido nas duas unidades ficar MARCADO nas duas sozinho.

-- ── 1. Conversas da unidade ───────────────────────────────────────────────
create or replace function public.areas_do_membro()
returns text[] language sql stable security definer set search_path to 'public'
as $$
  SELECT CASE WHEN public.suporte_owner_ativo() IS NOT NULL THEN
    ARRAY['inicio','gestao','agenda','pacientes','atendimentos','financeiro','agente_ia','club','estoque','configuracoes','equipe']
  ELSE (
    SELECT
      CASE m.role
        WHEN 'admin' THEN ARRAY['inicio','gestao','agenda','pacientes','atendimentos','financeiro','agente_ia','club','estoque','configuracoes','equipe']
        WHEN 'socia' THEN ARRAY['inicio','agenda','pacientes','conversas','financeiro']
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

create or replace function public.posso_ver_conversa(_conversa text)
returns boolean language sql stable security definer set search_path to 'public'
as $$
  select public.ve_alguma_area(array['atendimentos','conversas'])
     and (public.marcas_visiveis() is null
          or public.marca_da_conversa(_conversa) = any (public.marcas_visiveis()))
$$;

create or replace function public.quem_ve_conversa(_owner uuid, _conversa text)
returns setof uuid language sql stable security definer set search_path to 'public'
as $$
  select m.user_id from public.clinic_members m
   where m.owner_id = _owner and m.status = 'active' and m.user_id is not null
     and (m.role = 'admin'
          or ((m.role in ('reception', 'socia')
               or (m.role <> 'tenant' and 'atendimentos' = any (coalesce(m.acessos_extras, '{}'))))
              and public.marca_da_conversa(_conversa) = any (public.marcas_do_membro(m.id))))
$$;

/* Quem trabalha numa unidade: para o aviso no aparelho, que leva nome de paciente. */
create or replace function public.quem_ve_unidade(_owner uuid, _unidade uuid)
returns setof uuid language sql stable security definer set search_path to 'public'
as $$
  select m.user_id from public.clinic_members m
   where m.owner_id = _owner and m.status = 'active' and m.user_id is not null
     and (m.role = 'admin'
          or (m.role in ('reception', 'socia')
              and (m.unit_id = _unidade
                   or exists (select 1 from public.clinic_member_units mu
                               where mu.member_id = m.id and mu.unit_id = _unidade))))
$$;
revoke all on function public.quem_ve_unidade(uuid, uuid) from public, anon, authenticated;
grant execute on function public.quem_ve_unidade(uuid, uuid) to service_role;

alter policy trava_conversas on public.wa_conversations
  using ((select ve_alguma_area(array['atendimentos','conversas']) or (pode_ver_area('financeiro') and not financeiro_so_do_profissional())))
  with check ((select ve_alguma_area(array['atendimentos','conversas']) or (pode_ver_area('financeiro') and not financeiro_so_do_profissional())));
alter policy trava_conversas on public.wa_messages
  using ((select ve_alguma_area(array['atendimentos','conversas']) or (pode_ver_area('financeiro') and not financeiro_so_do_profissional())))
  with check ((select ve_alguma_area(array['atendimentos','conversas']) or (pode_ver_area('financeiro') and not financeiro_so_do_profissional())));
alter policy conversa_fichas_ler on public.conversa_fichas
  using (owner_id = (select current_owner_id())
         and (select ve_alguma_area(array['atendimentos','conversas']))
         and not (select agenda_restrita()));

-- ── 2. Contatos do WhatsApp ───────────────────────────────────────────────
-- De que números o contato é. Vazio = do número principal (como tudo que já
-- existia); a mesma pessoa pode estar nos dois.
alter table public.wa_contacts add column if not exists marcas text[] not null default '{}';

create or replace function public.marcar_contato(_owner uuid, _contato text, _marca text)
returns void language sql security definer set search_path to 'public'
as $$
  update public.wa_contacts
     set marcas = array(select distinct e from unnest(marcas || _marca) e order by 1)
   where owner_id = _owner and crm_contact_id = _contato and not (_marca = any (marcas))
$$;
revoke all on function public.marcar_contato(uuid, text, text) from public, anon, authenticated;
grant execute on function public.marcar_contato(uuid, text, text) to service_role;

create or replace function public.contato_herda_marca_da_conversa()
returns trigger language plpgsql security definer set search_path to 'public'
as $$
begin
  if new.crm_contact_id is not null then
    perform public.marcar_contato(new.owner_id, new.crm_contact_id, public.marca_da_conversa(new.crm_conversation_id));
  end if;
  return new;
end $$;
drop trigger if exists contato_herda_marca on public.wa_conversations;
create trigger contato_herda_marca
  after insert or update of crm_contact_id, crm_conversation_id on public.wa_conversations
  for each row execute function public.contato_herda_marca_da_conversa();

-- O contato pode nascer DEPOIS da conversa.
create or replace function public.contato_nasce_com_marca()
returns trigger language plpgsql security definer set search_path to 'public'
as $$
begin
  if cardinality(new.marcas) = 0 then
    new.marcas := coalesce((select array_agg(distinct public.marca_da_conversa(c.crm_conversation_id))
                              from public.wa_conversations c
                             where c.owner_id = new.owner_id and c.crm_contact_id = new.crm_contact_id), '{}');
  end if;
  return new;
end $$;
drop trigger if exists contato_nasce_com_marca on public.wa_contacts;
create trigger contato_nasce_com_marca before insert on public.wa_contacts
  for each row execute function public.contato_nasce_com_marca();

-- O que já existe: quem tem conversa no outro número ganha a marca dele; quem
-- já era contato antes de o outro número entrar continua também no principal.
update public.wa_contacts c
   set marcas = array(select distinct e from unnest(
         v.m || case when c.created_at < v.desde then array[''] else '{}'::text[] end) e order by 1)
  from (select owner_id, crm_contact_id,
               array_agg(distinct public.marca_da_conversa(crm_conversation_id)) m,
               timestamptz '2027-01-01 22:39+00' desde
          from public.wa_conversations
         group by 1, 2
        having bool_or(public.marca_da_conversa(crm_conversation_id) <> '')) v
 where v.owner_id = c.owner_id and v.crm_contact_id = c.crm_contact_id;

-- A agenda de contatos que o aparelho de Porto Alegre mandou ao conectar.
update public.wa_contacts c
   set marcas = array[public.marca_da_unidade('11c590d5-ba8a-43f0-812c-965b5ed7ad6c')]
 where c.owner_id = 'a206246b-a797-48af-93f7-7dc6db3a266d'
   and c.created_at >= '2027-01-01 22:39+00' and c.created_at < '2027-01-01 22:45+00'
   and cardinality(c.marcas) = 0
   and not exists (select 1 from public.wa_conversations v
                    where v.owner_id = c.owner_id and v.crm_contact_id = c.crm_contact_id);

drop policy if exists contato_da_minha_unidade on public.wa_contacts;
create policy contato_da_minha_unidade on public.wa_contacts as restrictive for select
  using ((select public.marcas_visiveis()) is null
      or marcas && (select public.marcas_visiveis())::text[]
      or (cardinality(marcas) = 0 and '' = any ((select public.marcas_visiveis())::text[])));

drop policy if exists lead_da_minha_unidade on public.lead_inteligencia;
create policy lead_da_minha_unidade on public.lead_inteligencia as restrictive for select
  using ((select public.marcas_visiveis()) is null
      or public.marca_da_conversa(coalesce(conversation_id, '')) = any ((select public.marcas_visiveis())::text[]));

drop policy if exists cartao_da_minha_unidade on public.funnel_cards;
create policy cartao_da_minha_unidade on public.funnel_cards as restrictive for all
  using ((select public.marcas_visiveis()) is null
      or public.marca_da_conversa(coalesce(conversation_id, '')) = any ((select public.marcas_visiveis())::text[]))
  with check (true);

-- ── 3. Avisos do sino ─────────────────────────────────────────────────────
alter table public.clinic_notifications
  add column if not exists unit_id uuid references public.clinic_units(id) on delete set null;

create or replace function public.unidade_da_conversa(_owner uuid, _conversa text)
returns uuid language sql stable security definer set search_path to 'public'
as $$
  select u.id from public.clinic_units u
   where u.owner_id = _owner
     and case when public.marca_da_conversa(_conversa) = '' then u.is_default
              else public.marca_da_unidade(u.id) = public.marca_da_conversa(_conversa) end
   limit 1
$$;
revoke all on function public.unidade_da_conversa(uuid, text) from public, anon, authenticated;
grant execute on function public.unidade_da_conversa(uuid, text) to service_role;

create or replace function public.aviso_herda_unidade()
returns trigger language plpgsql security definer set search_path to 'public'
as $$
begin
  if new.unit_id is null and new.appointment_id is not null then
    select a.unit_id into new.unit_id from public.appointments a where a.id = new.appointment_id;
  end if;
  -- Paciente de uma unidade só. Quem é das duas fica sem unidade no aviso, e
  -- quem abre a ficha vê o aviso.
  if new.unit_id is null and new.patient_id is not null then
    select p.unit_id into new.unit_id from public.patients p
     where p.id = new.patient_id and cardinality(p.unidades_extras) = 0;
  end if;
  return new;
end $$;
drop trigger if exists aviso_herda_unidade on public.clinic_notifications;
create trigger aviso_herda_unidade before insert on public.clinic_notifications
  for each row execute function public.aviso_herda_unidade();

update public.clinic_notifications n set unit_id = a.unit_id
  from public.appointments a where a.id = n.appointment_id and n.unit_id is null;
update public.clinic_notifications n set unit_id = p.unit_id
  from public.patients p
 where p.id = n.patient_id and n.unit_id is null and cardinality(p.unidades_extras) = 0;

drop policy if exists aviso_da_minha_unidade on public.clinic_notifications;
create policy aviso_da_minha_unidade on public.clinic_notifications as restrictive for all
  using ((select public.is_clinic_admin())
      or (unit_id is not null and public.can_access_row(owner_id, unit_id))
      or (unit_id is null and patient_id is not null
          and exists (select 1 from public.patients p where p.id = patient_id))
      -- Aviso solto, sem unidade: é do número principal (é como era antes).
      or (unit_id is null and patient_id is null
          and (select public.pode_ver_area('atendimentos'))
          and '' = any ((select public.marcas_visiveis())::text[])))
  with check (true);

-- ── 4. Paciente atendido nas duas unidades ────────────────────────────────
create or replace function public.trava_unidades_do_paciente()
returns trigger language plpgsql set search_path to 'public'
as $$
begin
  if auth.uid() is null or public.is_clinic_admin() then return new; end if;
  -- O próprio banco, ao ver um atendimento marcado em outra unidade.
  if current_setting('nos.marca_unidade', true) = new.id::text then return new; end if;
  if tg_op = 'INSERT' then
    new.unidades_extras := '{}';
  elsif new.unidades_extras is distinct from old.unidades_extras
     or (new.unit_id is distinct from old.unit_id and cardinality(old.unidades_extras) > 0) then
    raise exception 'Só a administração muda as unidades de um paciente.';
  end if;
  return new;
end $$;

-- Marcou um atendimento em outra unidade: a ficha passa a ser das duas.
-- Pedido esperando aprovação não conta: conta quando a clínica aprova.
create or replace function public.paciente_ganha_unidade_do_atendimento()
returns trigger language plpgsql security definer set search_path to 'public'
as $$
declare p record;
begin
  if new.patient_id is null or new.unit_id is null or new.aguarda_aprovacao
     or new.status = 'cancelled' then return new; end if;
  select id, owner_id, unit_id, unidades_extras into p
    from public.patients where id = new.patient_id and owner_id = new.owner_id;
  if p.id is null or p.unit_id is null or p.unit_id = new.unit_id
     or new.unit_id = any (p.unidades_extras) then return new; end if;
  -- Quem marca precisa já abrir a ficha: um id solto não dá acesso a ninguém.
  -- A exceção é a aprovação de um pedido, que já foi conferido por quem aprova.
  if auth.uid() is not null
     and not public.pode_abrir_ficha(p.owner_id, p.unit_id, p.unidades_extras)
     and not (tg_op = 'UPDATE' and old.aguarda_aprovacao and old.patient_id = new.patient_id)
  then return new; end if;
  perform set_config('nos.marca_unidade', p.id::text, true);
  update public.patients set unidades_extras = unidades_extras || new.unit_id where id = p.id;
  perform set_config('nos.marca_unidade', '', true);
  return new;
end $$;
drop trigger if exists paciente_ganha_unidade on public.appointments;
create trigger paciente_ganha_unidade
  after insert or update of patient_id, unit_id, aguarda_aprovacao, status on public.appointments
  for each row execute function public.paciente_ganha_unidade_do_atendimento();

update public.patients p
   set unidades_extras = p.unidades_extras || x.faltam
  from (select a.patient_id, array_agg(distinct a.unit_id) faltam
          from public.appointments a join public.patients q on q.id = a.patient_id and q.owner_id = a.owner_id
         where a.status <> 'cancelled' and not a.aguarda_aprovacao and a.unit_id is not null
           and q.unit_id is not null and a.unit_id <> q.unit_id and not a.unit_id = any (q.unidades_extras)
         group by 1) x
 where p.id = x.patient_id;
