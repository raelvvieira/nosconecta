-- Fim dos planos de assinatura (decisão de 01/12).
--
-- Não há mais plano Básico/Com IA, período de teste nem cobrança pelo Asaas:
-- todo consultório tem tudo. Sobra só a pausa manual (`situacao = 'suspensa'`),
-- feita pela plataforma.
--
-- As colunas e tabelas antigas ficam onde estão (histórico de pagamentos,
-- cupons, preços): nada é apagado. Um gatilho garante que nenhuma ficha volte
-- a ficar "em teste" ou "básica", venha de onde vier — inclusive de
-- `criar_clinica`, que no cadastro aberto ainda pede 14 dias de teste.

CREATE OR REPLACE FUNCTION public.clinicas_sem_plano()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.plano := 'ia';
  IF NEW.situacao IS DISTINCT FROM 'suspensa' THEN
    NEW.situacao := 'ativa';
  END IF;
  NEW.teste_ate := NULL;
  NEW.pago_ate := NULL;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS clinicas_sem_plano ON public.clinicas;
CREATE TRIGGER clinicas_sem_plano
  BEFORE INSERT OR UPDATE ON public.clinicas
  FOR EACH ROW EXECUTE FUNCTION public.clinicas_sem_plano();

-- Acerta as fichas que já existem (o gatilho faz o trabalho).
UPDATE public.clinicas SET situacao = situacao;

-- Links de convite ainda não usados: sem teste, completos.
UPDATE public.convites_de_consultorio
SET plano = 'ia', dias_de_teste = 0
WHERE usado_em IS NULL;
