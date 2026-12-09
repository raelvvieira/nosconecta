-- O empenho da recepção, dia a dia, contado nas conversas do WhatsApp.
--
-- "Chamada": a recepção escreveu para a pessoa naquele dia. Não contam as
-- mensagens da IA (ai_agent_messages) nem os lembretes automáticos (saem pelo
-- sistema coladas num appointment_notifications do mesmo paciente).
-- "Atendida": além disso, a pessoa escreveu no mesmo dia: houve conversa.
-- "Da base": o telefone já era de um paciente cadastrado antes daquele dia.
--
-- Só o servidor chama (com o owner_id do contexto): a função ignora a RLS.
create or replace function public.atendimentos_por_dia(p_owner uuid, p_de date, p_ate date)
returns table (dia date, chamadas int, atendidas int, novos int, da_base int, agendamentos int)
language sql
stable
security definer
set search_path = public
as $$
  with dias as (select d::date dia from generate_series(p_de, p_ate, interval '1 day') d),
  pac as (
    select id, right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 8) f8,
           (created_at at time zone 'America/Sao_Paulo')::date criado
    from patients
    where owner_id = p_owner and length(regexp_replace(coalesce(phone, ''), '\D', '', 'g')) >= 8
  ),
  msgs as (
    select m.crm_conversation_id c,
           right(regexp_replace(split_part(m.crm_conversation_id, '@', 1), '\D', '', 'g'), 8) f8,
           (m.sent_at at time zone 'America/Sao_Paulo')::date dia,
           m.from_me, m.sent_at, m.payload->>'source' src,
           exists (select 1 from ai_agent_messages ai
                   where ai.owner_id = m.owner_id and ai.wa_message_id in (m.id::text, m.crm_message_id)) ia
    from wa_messages m
    where m.owner_id = p_owner
      and m.crm_conversation_id like '%@s.whatsapp.net'
      and m.sent_at >= (p_de::timestamp at time zone 'America/Sao_Paulo')
      and m.sent_at < ((p_ate + 1)::timestamp at time zone 'America/Sao_Paulo')
  ),
  m2 as (
    select msgs.*,
           (from_me and src = 'web' and not ia and exists (
              select 1 from appointment_notifications n
              join appointments a on a.id = n.appointment_id
              join pac p on p.id = a.patient_id
              where n.owner_id = p_owner and n.channel = 'whatsapp' and p.f8 = msgs.f8
                and abs(extract(epoch from (n.sent_at - msgs.sent_at))) < 120)) auto
    from msgs
  ),
  conv as (
    select dia, c, f8,
           bool_or(from_me and not ia and not auto) humano,
           bool_or(not from_me) respondeu
    from m2 group by 1, 2, 3
  ),
  por_dia as (
    select conv.dia,
           count(*) filter (where humano) chamadas,
           count(*) filter (where humano and respondeu) atendidas,
           count(*) filter (where humano and exists (select 1 from pac p where p.f8 = conv.f8 and p.criado < conv.dia)) da_base
    from conv group by 1
  ),
  ag as (
    select (created_at at time zone 'America/Sao_Paulo')::date dia, count(*) n
    from appointments
    where owner_id = p_owner
      and created_at >= (p_de::timestamp at time zone 'America/Sao_Paulo')
      and created_at < ((p_ate + 1)::timestamp at time zone 'America/Sao_Paulo')
    group by 1
  )
  select d.dia,
         coalesce(p.chamadas, 0)::int,
         coalesce(p.atendidas, 0)::int,
         (coalesce(p.chamadas, 0) - coalesce(p.da_base, 0))::int,
         coalesce(p.da_base, 0)::int,
         coalesce(ag.n, 0)::int
  from dias d
  left join por_dia p on p.dia = d.dia
  left join ag on ag.dia = d.dia
  order by d.dia;
$$;

revoke all on function public.atendimentos_por_dia(uuid, date, date) from public, anon, authenticated;
grant execute on function public.atendimentos_por_dia(uuid, date, date) to service_role;
