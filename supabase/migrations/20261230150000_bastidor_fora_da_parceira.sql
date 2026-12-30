-- O que é bastidor da clínica some para quem não trabalha nele.
--
-- Estas tabelas só conferiam a CLÍNICA de quem lê, não o nível. As telas já
-- não mostravam nada disso à profissional parceira, à sócia da unidade ou ao
-- locatário, mas o banco respondia a quem perguntasse direto: conversas da IA
-- com pacientes, disparos, histórico de leads, automações e faturas de cartão.
--
-- Políticas RESTRITIVAS: somam uma trava às que existem, sem tirar nenhuma.
-- As rotinas automáticas usam a chave de serviço e não passam por aqui.

-- Se uma tabela estiver ocupada, desiste em vez de fazer fila atrás dela.
SET LOCAL lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public.ve_alguma_area(_areas text[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ SELECT COALESCE(public.areas_do_membro() && _areas, false) $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'agente_modulos','ai_agent_casos','ai_agent_licoes','ai_agent_messages','ai_agent_procedures',
    'ai_agent_rules','ai_agent_sessions','ai_olho_relatorios','ai_playbook_sources','ai_sales_playbooks',
    'automation_pending_actions','automation_rules','automation_runs','campanhas','crm_campaign_sends',
    'lead_inteligencia_historico','lead_origem','lead_posicao_manual','leads_perdidos','meta_capi_events',
    'pipeline_deal_events','pipeline_deals','wa_eventos_vistos','whatsapp_broadcast_targets','whatsapp_broadcasts',
    'appointment_notification_replies'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS trava_bastidor ON public.%I', t);
    EXECUTE format($p$CREATE POLICY trava_bastidor ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
      USING ((SELECT public.ve_alguma_area(ARRAY['atendimentos','agente_ia','configuracoes','gestao'])))
      WITH CHECK ((SELECT public.ve_alguma_area(ARRAY['atendimentos','agente_ia','configuracoes','gestao'])))$p$, t);
  END LOOP;

  -- A leitura de nota do estoque usa a configuração da IA e registra o gasto.
  FOREACH t IN ARRAY ARRAY['ai_agents','ai_uso'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS trava_bastidor ON public.%I', t);
    EXECUTE format($p$CREATE POLICY trava_bastidor ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
      USING ((SELECT public.ve_alguma_area(ARRAY['atendimentos','agente_ia','configuracoes','gestao','estoque'])))
      WITH CHECK ((SELECT public.ve_alguma_area(ARRAY['atendimentos','agente_ia','configuracoes','gestao','estoque'])))$p$, t);
  END LOOP;

  FOREACH t IN ARRAY ARRAY['card_invoices','credit_cards'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS trava_area_financeiro ON public.%I', t);
    EXECUTE format($p$CREATE POLICY trava_area_financeiro ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
      USING ((SELECT public.pode_ver_area('financeiro'))) WITH CHECK ((SELECT public.pode_ver_area('financeiro')))$p$, t);
  END LOOP;

  -- O WhatsApp é um só por clínica: a sócia de uma unidade não lê as conversas
  -- da outra. O financeiro continua, porque lê o grupo de despesas.
  FOREACH t IN ARRAY ARRAY['wa_conversations','wa_messages'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS trava_conversas ON public.%I', t);
    EXECUTE format($p$CREATE POLICY trava_conversas ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
      USING ((SELECT public.pode_ver_area('atendimentos') OR (public.pode_ver_area('financeiro') AND NOT public.financeiro_so_do_profissional())))
      WITH CHECK ((SELECT public.pode_ver_area('atendimentos') OR (public.pode_ver_area('financeiro') AND NOT public.financeiro_so_do_profissional())))$p$, t);
  END LOOP;
END $$;

-- Visitante sem login não tem o que fazer na tabela que guarda a chave da IA.
REVOKE ALL ON public.ai_agents FROM anon;
