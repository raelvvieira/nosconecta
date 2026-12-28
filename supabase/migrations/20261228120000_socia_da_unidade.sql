-- Sócia da unidade (28/12).
--
-- As donas da NÓS Porto Alegre. Diferente da profissional parceira ('dentist'),
-- ela vê a agenda inteira da unidade dela, marca sem aprovação e aprova os
-- pedidos das parceiras de lá. A unidade continua sendo o limite: a RLS por
-- unidade (`can_access_row`) já recorta, e `agenda_restrita()` só vale para
-- 'dentist', então nada muda para os outros níveis.
--
-- Financeiro, conversas e assistente ficam de fora por enquanto: o WhatsApp e
-- a IA ainda são um só por clínica, e o financeiro de Porto Alegre vai ser por
-- profissional.

alter table public.clinic_members drop constraint if exists clinic_members_role_check;
alter table public.clinic_members add constraint clinic_members_role_check
  check (role is null or role = any (array['admin','socia','reception','dentist','finance','tenant']));

alter table public.clinic_invites drop constraint if exists clinic_invites_role_valido;
alter table public.clinic_invites add constraint clinic_invites_role_valido
  check (role = any (array['admin','socia','reception','dentist','finance','tenant']));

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
        WHEN 'socia' THEN ARRAY['inicio','agenda','pacientes']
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
