-- "Entrar na conta": quem administra a plataforma abre o sistema de um
-- consultório parceiro como se fosse o administrador dele (suporte e
-- configuração). Acesso com prazo, e cada entrada fica registrada.
--
-- Como funciona: toda a segurança do banco decide por `current_owner_id()`.
-- Enquanto houver um acesso de suporte ATIVO para quem está logado, essa função
-- devolve o consultório visitado em vez do próprio — e a pessoa enxerga
-- exatamente o que o administrador de lá enxerga, por todas as políticas que já
-- existem. Só o servidor cria e encerra esses acessos, depois de conferir que a
-- pessoa administra a plataforma; nenhum login escreve nesta tabela.

CREATE TABLE IF NOT EXISTS public.plataforma_acessos_de_suporte (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  owner_id uuid NOT NULL,
  iniciado_em timestamptz NOT NULL DEFAULT now(),
  expira_em timestamptz NOT NULL,
  encerrado_em timestamptz
);
CREATE INDEX IF NOT EXISTS plataforma_acessos_de_suporte_user
  ON public.plataforma_acessos_de_suporte (user_id, expira_em DESC);

-- RLS ligada e sem política: nenhum login lê ou grava. Só a chave de serviço.
ALTER TABLE public.plataforma_acessos_de_suporte ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.plataforma_acessos_de_suporte FROM anon, authenticated;

-- O consultório que quem está logado está visitando agora, ou nulo. Exige que
-- a pessoa AINDA administre a plataforma: tirar alguém de `plataforma_admins`
-- encerra o acesso na hora.
CREATE OR REPLACE FUNCTION public.suporte_owner_ativo()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT s.owner_id
  FROM public.plataforma_acessos_de_suporte s
  WHERE s.user_id = auth.uid()
    AND s.encerrado_em IS NULL
    AND s.expira_em > now()
    AND EXISTS (SELECT 1 FROM public.plataforma_admins a WHERE a.user_id = s.user_id)
  ORDER BY s.iniciado_em DESC
  LIMIT 1
$$;
REVOKE EXECUTE ON FUNCTION public.suporte_owner_ativo() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.suporte_owner_ativo() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.current_owner_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE(
    public.suporte_owner_ativo(),
    (SELECT owner_id FROM public.clinic_members
      WHERE user_id = auth.uid() AND status = 'active' AND role IS DISTINCT FROM 'tenant'
      LIMIT 1)
  )
$$;

-- Em visita, sem unidade própria: como o administrador, vê todas.
CREATE OR REPLACE FUNCTION public.current_unit_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE WHEN public.suporte_owner_ativo() IS NOT NULL THEN NULL ELSE (
    SELECT unit_id FROM public.clinic_members
    WHERE user_id = auth.uid() AND status = 'active' AND role IS DISTINCT FROM 'tenant'
    LIMIT 1
  ) END
$$;

CREATE OR REPLACE FUNCTION public.is_clinic_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.suporte_owner_ativo() IS NOT NULL OR EXISTS (
    SELECT 1 FROM public.clinic_members m
    WHERE m.user_id = auth.uid() AND m.status = 'active' AND m.role = 'admin'
  )
$$;

-- Em visita, as áreas são as do administrador.
CREATE OR REPLACE FUNCTION public.areas_do_membro()
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE WHEN public.suporte_owner_ativo() IS NOT NULL THEN
    ARRAY['inicio','gestao','agenda','pacientes','atendimentos','financeiro','agente_ia','club','estoque','configuracoes','equipe']
  ELSE (
    SELECT
      CASE m.role
        WHEN 'admin' THEN ARRAY['inicio','gestao','agenda','pacientes','atendimentos','financeiro','agente_ia','club','estoque','configuracoes','equipe']
        WHEN 'reception' THEN ARRAY['inicio','agenda','pacientes','atendimentos','agente_ia','club','estoque','configuracoes']
        WHEN 'dentist' THEN ARRAY['inicio','agenda','pacientes']
        WHEN 'finance' THEN ARRAY['inicio','financeiro']
        WHEN 'tenant' THEN ARRAY['locacao']
        ELSE ARRAY['inicio']
      END || CASE WHEN m.role = 'tenant' THEN '{}'::text[] ELSE COALESCE(m.acessos_extras, '{}') END
    FROM public.clinic_members m
    WHERE m.user_id = auth.uid() AND m.status = 'active'
    LIMIT 1
  ) END
$$;
