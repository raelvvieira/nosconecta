-- Financeiro por profissional (28/12).
--
-- Na NÓS Porto Alegre cada dentista tem o próprio caixa: a receita de um
-- atendimento é 100% de quem atendeu, e não há repasse para a empresa. A
-- locação de sala, ao contrário, é da empresa.
--
-- A regra mora no banco, no nível Sócia da unidade: ela vê e lança só o que
-- tem o cadastro de profissional dela (`professional_id`). A receita do
-- atendimento já nasce com o profissional do agendamento, e a da locação nasce
-- sem profissional — então fica com a empresa, que o administrador vê.
--
-- Nada muda para os outros níveis: as travas são RESTRICTIVE e só valem para
-- quem é 'socia'.

-- A pessoa logada vê só o próprio financeiro?
create or replace function public.financeiro_so_do_profissional()
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.suporte_owner_ativo() is null and exists (
    select 1 from public.clinic_members m
    where m.user_id = auth.uid() and m.status = 'active' and m.role = 'socia'
  )
$$;

-- ── Lançamentos: só os dela ──────────────────────────────────────────────
drop policy if exists financeiro_da_profissional on public.financial_transactions;
create policy financeiro_da_profissional on public.financial_transactions
  as restrictive for all to authenticated
  using (not (select public.financeiro_so_do_profissional())
         or professional_id = (select public.meu_profissional_id()))
  with check (not (select public.financeiro_so_do_profissional())
         or professional_id = (select public.meu_profissional_id()));

-- O que ela lança (uma despesa, um recebimento avulso) é dela sem precisar
-- escolher: o profissional entra sozinho quando vem vazio. Roda antes da
-- checagem da RLS, então a linha já chega válida.
create or replace function public.financeiro_marca_profissional()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.professional_id is null and public.financeiro_so_do_profissional() then
    new.professional_id := public.meu_profissional_id();
  end if;
  return new;
end
$$;
drop trigger if exists financeiro_marca_profissional on public.financial_transactions;
create trigger financeiro_marca_profissional
  before insert on public.financial_transactions
  for each row execute function public.financeiro_marca_profissional();

-- ── Contas, cartões, faturas e o grupo do WhatsApp: da empresa ───────────
-- Não têm dono por profissional. A sócia não lê nem grava.
do $$
declare t text;
begin
  foreach t in array array['financial_accounts','credit_cards','card_invoices','financeiro_grupos']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists %I on public.%I', t || '_fora_da_socia', t);
      execute format(
        'create policy %I on public.%I as restrictive for all to authenticated
           using (not (select public.financeiro_so_do_profissional()))
           with check (not (select public.financeiro_so_do_profissional()))',
        t || '_fora_da_socia', t);
    end if;
  end loop;
end $$;

-- ── Os totais do painel ──────────────────────────────────────────────────
-- Rodam como SECURITY DEFINER (passam por cima da RLS), então recebem o
-- profissional como parâmetro. Nulo = todos, como antes.
drop function if exists public.finance_revenue_by_category(uuid, uuid, date, date);
create or replace function public.finance_revenue_by_category(
  p_owner_id uuid, p_unit_id uuid, p_from date, p_to date, p_professional_id uuid default null)
returns table(category_id uuid, name text, total numeric)
language sql stable security definer set search_path = public
as $$
  SELECT c.id, c.name, COALESCE(SUM(t.amount),0) AS total
  FROM public.financial_categories c
  LEFT JOIN public.financial_transactions t
    ON t.category_id = c.id
   AND t.owner_id = p_owner_id
   AND (p_unit_id IS NULL OR t.unit_id = p_unit_id)
   AND (p_professional_id IS NULL OR t.professional_id = p_professional_id)
   AND t.type='receivable' AND t.status='paid'
   AND t.paid_date BETWEEN p_from AND p_to
  WHERE c.owner_id = p_owner_id AND c.type='income'
  GROUP BY c.id, c.name
  ORDER BY total DESC;
$$;

drop function if exists public.finance_revenue_by_professional(uuid, uuid, date, date);
create or replace function public.finance_revenue_by_professional(
  p_owner_id uuid, p_unit_id uuid, p_from date, p_to date, p_professional_id uuid default null)
returns table(professional_id uuid, name text, total numeric, commission_pct numeric)
language sql stable security definer set search_path = public
as $$
  SELECT p.id, p.name, COALESCE(SUM(t.amount),0), p.commission_pct
  FROM public.professionals p
  LEFT JOIN public.financial_transactions t
    ON t.professional_id = p.id
   AND t.owner_id = p_owner_id
   AND (p_unit_id IS NULL OR t.unit_id = p_unit_id)
   AND t.type='receivable' AND t.status='paid'
   AND t.paid_date BETWEEN p_from AND p_to
  WHERE p.owner_id = p_owner_id AND (p_unit_id IS NULL OR p.unit_id = p_unit_id)
    AND (p_professional_id IS NULL OR p.id = p_professional_id)
  GROUP BY p.id, p.name, p.commission_pct
  ORDER BY 3 DESC;
$$;

drop function if exists public.finance_cash_flow_series(uuid, uuid, date, date, text);
create or replace function public.finance_cash_flow_series(
  p_owner_id uuid, p_unit_id uuid, p_from date, p_to date, p_granularity text,
  p_professional_id uuid default null)
returns table(bucket date, income numeric, expense numeric, future_receivable numeric, future_payable numeric)
language plpgsql stable security definer set search_path = public
as $$
DECLARE
  v_unit text := CASE p_granularity WHEN 'weekly' THEN 'week' WHEN 'monthly' THEN 'month' ELSE 'day' END;
BEGIN
  RETURN QUERY
  SELECT
    CAST(date_trunc(v_unit, d.day) AS date) AS bucket,
    COALESCE(SUM(CASE WHEN t.type='receivable' AND t.status='paid'    AND t.paid_date = d.day THEN t.amount END),0) AS income,
    COALESCE(SUM(CASE WHEN t.type='payable'    AND t.status='paid'    AND t.paid_date = d.day THEN t.amount END),0) AS expense,
    COALESCE(SUM(CASE WHEN t.type='receivable' AND t.status='pending' AND t.due_date  = d.day THEN t.amount END),0) AS future_receivable,
    COALESCE(SUM(CASE WHEN t.type='payable'    AND t.status='pending' AND t.due_date  = d.day THEN t.amount END),0) AS future_payable
  FROM generate_series(p_from, p_to, interval '1 day') AS d(day)
  LEFT JOIN public.financial_transactions t
    ON t.owner_id = p_owner_id
   AND (p_unit_id IS NULL OR t.unit_id = p_unit_id)
   AND (p_professional_id IS NULL OR t.professional_id = p_professional_id)
   -- Compra no cartão não é caixa: quem é caixa é a fatura. Vai no ON, nunca
   -- num WHERE — no WHERE o LEFT JOIN vira INNER e os dias vazios somem.
   AND t.card_invoice_id IS NULL
   AND ((t.status='paid' AND t.paid_date = d.day) OR (t.status='pending' AND t.due_date = d.day))
  GROUP BY 1
  ORDER BY 1;
END;
$$;

-- ── Áreas: a sócia ganha o Financeiro (o dela) ───────────────────────────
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
        WHEN 'socia' THEN ARRAY['inicio','agenda','pacientes','financeiro']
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

-- Como antes: só o servidor chama os totais (passam por cima da RLS).
revoke all on function public.finance_revenue_by_category(uuid, uuid, date, date, uuid) from public, anon, authenticated;
revoke all on function public.finance_revenue_by_professional(uuid, uuid, date, date, uuid) from public, anon, authenticated;
revoke all on function public.finance_cash_flow_series(uuid, uuid, date, date, text, uuid) from public, anon, authenticated;
grant execute on function public.finance_revenue_by_category(uuid, uuid, date, date, uuid) to service_role;
grant execute on function public.finance_revenue_by_professional(uuid, uuid, date, date, uuid) to service_role;
grant execute on function public.finance_cash_flow_series(uuid, uuid, date, date, text, uuid) to service_role;
