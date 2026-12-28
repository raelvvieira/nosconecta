-- Convite geral de colaborador: um mesmo link serve para várias pessoas.
-- O convite individual (uso único, entra ativo) continua exatamente como era:
-- todas as colunas novas têm padrão que preserva o comportamento antigo.

ALTER TABLE public.clinic_invites
  ADD COLUMN IF NOT EXISTS uso_geral boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS max_usos integer,
  ADD COLUMN IF NOT EXISTS usos integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS status_ao_entrar text NOT NULL DEFAULT 'pending';

COMMENT ON COLUMN public.clinic_invites.uso_geral IS 'true = link geral, aceita várias pessoas até max_usos; false = convite individual de uso único.';
COMMENT ON COLUMN public.clinic_invites.max_usos IS 'Limite de pessoas do link geral. Nulo = sem limite (vale só a validade).';
COMMENT ON COLUMN public.clinic_invites.usos IS 'Quantas pessoas já entraram por este link geral.';
COMMENT ON COLUMN public.clinic_invites.status_ao_entrar IS 'Situação de quem entra por link geral: pending (aguarda aprovação), disabled ou active. Não vale para convite individual.';

ALTER TABLE public.clinic_invites
  DROP CONSTRAINT IF EXISTS clinic_invites_geral_valido,
  ADD CONSTRAINT clinic_invites_geral_valido CHECK (
    status_ao_entrar IN ('pending', 'disabled', 'active')
    AND (max_usos IS NULL OR max_usos > 0)
    AND usos >= 0
    -- Link geral nunca dá nível de administrador.
    AND (NOT uso_geral OR role <> 'admin')
  );

-- Por qual convite a pessoa entrou (preenchido daqui em diante).
ALTER TABLE public.clinic_members
  ADD COLUMN IF NOT EXISTS convite_id uuid REFERENCES public.clinic_invites(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.aceitar_convite(_token text, _nome text, _telefone text, _unidades uuid[], _atende boolean DEFAULT false, _cro text DEFAULT NULL::text, _especialidades text[] DEFAULT '{}'::text[], _cor text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  c public.clinic_invites%ROWTYPE;
  _uid uuid := auth.uid();
  _email text;
  _novo uuid;
  _principal uuid;
  _ficha uuid;
  _geral boolean;
  _status text;
BEGIN
  IF _uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'motivo', 'sem_sessao');
  END IF;

  SELECT * INTO c
  FROM public.clinic_invites
  WHERE token = _token
    AND used_at IS NULL
    AND revoked_at IS NULL
    AND expires_at > now()
  -- Trava a linha: dois cliques no mesmo link, de duas abas, não podem criar
  -- dois acessos com o mesmo convite. No link geral, a mesma trava garante
  -- que a contagem de usos não passa do limite.
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'motivo', 'convite_invalido');
  END IF;

  _geral := COALESCE(c.uso_geral, false);

  -- Link geral: nunca administrador, e respeita o limite de pessoas.
  IF _geral AND (c.role = 'admin' OR (c.max_usos IS NOT NULL AND c.usos >= c.max_usos)) THEN
    RETURN jsonb_build_object('ok', false, 'motivo', 'convite_invalido');
  END IF;

  -- Convite individual entra ativo, como sempre. Link geral entra na situação
  -- definida no convite (por padrão, aguardando aprovação do administrador).
  _status := CASE WHEN _geral THEN COALESCE(c.status_ao_entrar, 'pending') ELSE 'active' END;

  IF EXISTS (SELECT 1 FROM public.clinic_members WHERE user_id = _uid) THEN
    RETURN jsonb_build_object('ok', false, 'motivo', 'ja_tem_acesso');
  END IF;

  SELECT email INTO _email FROM auth.users WHERE id = _uid;

  -- A unidade principal é a primeira das escolhidas que existe NA CLÍNICA do
  -- convite. Quem é administrador fica sem unidade principal, como já era:
  -- `null` ali significa "enxerga a clínica inteira".
  SELECT u.id INTO _principal
  FROM public.clinic_units u
  WHERE u.owner_id = c.owner_id AND u.active AND u.id = ANY(_unidades)
  ORDER BY u.is_default DESC, u.name
  LIMIT 1;

  -- A ficha clínica, quando a pessoa disse que atende.
  --
  -- A comissão NÃO entra aqui: nasce em zero e quem define é a clínica, na
  -- tela Pessoal. É combinação comercial, não dado de quem se cadastra.
  -- O locatário nunca vira profissional da clínica: ele não entra na agenda dela.
  -- Quem entra por link geral e ainda não foi aprovado tem a ficha criada
  -- desativada, para não aparecer na agenda antes da aprovação.
  IF _atende AND c.role <> 'tenant' THEN
    INSERT INTO public.professionals (
      owner_id, unit_id, name, specialty, specialties,
      registration_number, phone, email, color, commission_pct, active
    )
    VALUES (
      c.owner_id,
      COALESCE(_principal, (
        SELECT u.id FROM public.clinic_units u
        WHERE u.owner_id = c.owner_id AND u.active
        ORDER BY u.is_default DESC, u.name LIMIT 1
      )),
      COALESCE(NULLIF(btrim(_nome), ''), _email),
      NULLIF(array_to_string(COALESCE(_especialidades, '{}'), ' · '), ''),
      COALESCE(_especialidades, '{}'),
      NULLIF(btrim(COALESCE(_cro, '')), ''),
      NULLIF(btrim(COALESCE(_telefone, '')), ''),
      _email,
      COALESCE(NULLIF(btrim(COALESCE(_cor, '')), ''), '#8B5CF6'),
      0,
      (_status = 'active')
    )
    RETURNING id INTO _ficha;
  END IF;

  INSERT INTO public.clinic_members (
    owner_id, user_id, name, email, phone, role, status,
    unit_id, professional_id, approved_at, approved_by, convite_id
  )
  VALUES (
    c.owner_id, _uid, COALESCE(NULLIF(btrim(_nome), ''), _email), _email,
    NULLIF(btrim(_telefone), ''), c.role, _status,
    CASE WHEN c.role = 'admin' THEN NULL ELSE _principal END,
    _ficha,
    CASE WHEN _status = 'active' THEN now() END,
    CASE WHEN _status = 'active' THEN c.created_by END,
    c.id
  )
  RETURNING id INTO _novo;

  -- Acessos personalizados que o administrador marcou ao gerar o convite.
  UPDATE public.clinic_members
  SET acessos_extras = COALESCE(c.acessos_extras, '{}')
  WHERE id = _novo;

  -- Só unidades da clínica do convite. Um id de outra clínica vindo no array
  -- simplesmente não casa — e é por isso que o filtro é por `owner_id` aqui
  -- dentro, e não confiando no que veio.
  INSERT INTO public.clinic_member_units (owner_id, member_id, unit_id)
  SELECT c.owner_id, _novo, u.id
  FROM public.clinic_units u
  WHERE u.owner_id = c.owner_id AND u.active AND u.id = ANY(_unidades)
  ON CONFLICT (member_id, unit_id) DO NOTHING;

  IF _geral THEN
    -- Link geral: conta mais um uso e só se encerra ao atingir o limite.
    UPDATE public.clinic_invites
    SET usos = usos + 1,
        used_by = _uid,
        used_at = CASE WHEN max_usos IS NOT NULL AND usos + 1 >= max_usos THEN now() ELSE NULL END
    WHERE id = c.id;
  ELSE
    UPDATE public.clinic_invites
    SET used_at = now(), used_by = _uid
    WHERE id = c.id;
  END IF;

  RETURN jsonb_build_object('ok', true, 'nivel', c.role, 'ficha', _ficha IS NOT NULL, 'pendente', _status <> 'active');
END;
$function$;
