-- Cada pessoa vê só as conversas do WhatsApp das unidades dela (01/01/2027).
--
-- Com um número por unidade, a caixa de entrada passou a misturar Florianópolis
-- e Porto Alegre. A unidade de uma conversa está na marca do id dela (ver
-- `_shared/conversa-por-numero.ts`): sem marca, é a do número principal.
--
-- Quem administra vê tudo. Os outros veem as unidades do cadastro deles
-- (`clinic_member_units` + `clinic_members.unit_id`). Unidade que nunca teve
-- número próprio fala pelo principal, então quem é dela vê as do principal.

create or replace function public.marca_da_unidade(_unidade uuid)
returns text language sql immutable set search_path to 'public' as $$
  select 'u' || translate(left(replace(_unidade::text, '-', ''), 8), '0123456789abcdef', 'abcdefghijklmnop')
$$;

create or replace function public.marca_da_conversa(_conversa text)
returns text language sql immutable set search_path to 'public' as $$
  select coalesce(substring(_conversa from ':(u[a-p]{8})@'), '')
$$;

-- As marcas que esta matrícula pode ver. '' = o número principal.
create or replace function public.marcas_do_membro(_membro uuid)
returns text[] language sql stable security definer set search_path to 'public' as $$
  with m as (select id, owner_id, unit_id from public.clinic_members where id = _membro),
  unidades as (
    select u.id, u.is_default
      from m join public.clinic_units u on u.owner_id = m.owner_id
     where u.id = m.unit_id
        or exists (select 1 from public.clinic_member_units mu where mu.member_id = m.id and mu.unit_id = u.id)
  )
  select coalesce(
    (select array_agg(distinct case
        when u.is_default or not exists (select 1 from public.wa_instances i where i.unit_id = u.id) then ''
        else public.marca_da_unidade(u.id) end) from unidades u),
    -- Sem unidade no cadastro: só o número principal, nunca o de outra unidade.
    array['']::text[])
$$;

-- NULL = vê todas (quem administra, e a plataforma em visita).
create or replace function public.marcas_visiveis()
returns text[] language sql stable security definer set search_path to 'public' as $$
  select case
    when public.suporte_owner_ativo() is not null or public.is_clinic_admin() then null
    else coalesce(
      (select public.marcas_do_membro(m.id) from public.clinic_members m
        where m.user_id = auth.uid() and m.status = 'active' limit 1),
      '{}'::text[])
  end
$$;

-- Para o servidor conferir ANTES de mandar: o envio sai com a chave do sistema,
-- que passa por cima da RLS.
create or replace function public.posso_ver_conversa(_conversa text)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.pode_ver_area('atendimentos')
     and (public.marcas_visiveis() is null
          or public.marca_da_conversa(_conversa) = any (public.marcas_visiveis()))
$$;

-- Quem recebe no celular o aviso de mensagem desta conversa. Só o sistema chama.
create or replace function public.quem_ve_conversa(_owner uuid, _conversa text)
returns setof uuid language sql stable security definer set search_path to 'public' as $$
  select m.user_id from public.clinic_members m
   where m.owner_id = _owner and m.status = 'active' and m.user_id is not null
     and (m.role = 'admin'
          or ((m.role = 'reception' or (m.role <> 'tenant' and 'atendimentos' = any (coalesce(m.acessos_extras, '{}'))))
              and public.marca_da_conversa(_conversa) = any (public.marcas_do_membro(m.id))))
$$;

revoke all on function public.marcas_do_membro(uuid) from public, anon, authenticated;
revoke all on function public.quem_ve_conversa(uuid, text) from public, anon, authenticated;
revoke all on function public.marcas_visiveis() from public, anon;
revoke all on function public.posso_ver_conversa(text) from public, anon;
grant execute on function public.quem_ve_conversa(uuid, text) to service_role;
grant execute on function public.marcas_do_membro(uuid) to service_role;
grant execute on function public.marcas_visiveis() to authenticated, service_role;
grant execute on function public.posso_ver_conversa(text) to authenticated, service_role;

-- As travas somam às que já existem (RESTRICTIVE).
drop policy if exists conversa_da_minha_unidade on public.wa_conversations;
create policy conversa_da_minha_unidade on public.wa_conversations as restrictive for select to authenticated
  using ((select public.marcas_visiveis()) is null
         or public.marca_da_conversa(crm_conversation_id) = any ((select public.marcas_visiveis())::text[]));

drop policy if exists conversa_da_minha_unidade on public.wa_messages;
create policy conversa_da_minha_unidade on public.wa_messages as restrictive for select to authenticated
  using ((select public.marcas_visiveis()) is null
         or public.marca_da_conversa(crm_conversation_id) = any ((select public.marcas_visiveis())::text[]));

drop policy if exists conversa_da_minha_unidade on public.conversa_fichas;
create policy conversa_da_minha_unidade on public.conversa_fichas as restrictive for select to authenticated
  using ((select public.marcas_visiveis()) is null
         or public.marca_da_conversa(conversation_id) = any ((select public.marcas_visiveis())::text[]));

drop policy if exists conversa_da_minha_unidade on public.ai_agent_sessions;
create policy conversa_da_minha_unidade on public.ai_agent_sessions as restrictive for select to authenticated
  using ((select public.marcas_visiveis()) is null
         or public.marca_da_conversa(conversation_id) = any ((select public.marcas_visiveis())::text[]));

drop policy if exists conversa_da_minha_unidade on public.ai_agent_messages;
create policy conversa_da_minha_unidade on public.ai_agent_messages as restrictive for select to authenticated
  using ((select public.marcas_visiveis()) is null
         or exists (select 1 from public.ai_agent_sessions s where s.id = session_id));

drop policy if exists conversa_da_minha_unidade on public.whatsapp_broadcast_targets;
create policy conversa_da_minha_unidade on public.whatsapp_broadcast_targets as restrictive for select to authenticated
  using ((select public.marcas_visiveis()) is null or conversation_id is null
         or public.marca_da_conversa(conversation_id) = any ((select public.marcas_visiveis())::text[]));

-- SECURITY DEFINER passa por cima da RLS: a mesma conferência aqui dentro.
create or replace function public.wa_marcar_lidas(_owner uuid, _conversas text[])
returns integer language plpgsql security definer set search_path to 'public' as $$
declare
  v_quantas integer;
  v_marcas text[] := public.marcas_visiveis();
begin
  if not public.can_access_row(_owner) then
    raise exception 'sem acesso a estas conversas';
  end if;
  update public.wa_conversations
     set read_at = now(), unread_count = 0
   where owner_id = _owner
     and crm_conversation_id = any (_conversas)
     and (v_marcas is null or public.marca_da_conversa(crm_conversation_id) = any (v_marcas));
  get diagnostics v_quantas = row_count;
  return v_quantas;
end $$;

-- De quem é o aparelho que recebe os avisos: sem isto não há como mandar o
-- aviso de uma conversa só para quem pode vê-la.
alter table public.push_subscriptions add column if not exists user_id uuid;
