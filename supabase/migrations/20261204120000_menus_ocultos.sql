-- Menus escondidos por consultório.
--
-- Para contas de teste e de terceiros, a plataforma esconde módulos que o
-- cliente não usa (Financeiro, Estoque, Agente de IA, Locações) e entrega uma
-- versão mais simples. Quem administra a plataforma, ao entrar na conta,
-- continua vendo tudo. A regra mora em `src/lib/auth/niveis-de-acesso.ts`.
ALTER TABLE public.clinicas
  ADD COLUMN IF NOT EXISTS menus_ocultos text[] NOT NULL DEFAULT '{}';
