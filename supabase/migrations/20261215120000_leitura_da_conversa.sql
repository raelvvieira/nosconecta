-- A Leitura da conversa, v0.1 (15/12).
--
-- Uma ficha por leitura: o que a IA registrou da conversa, até qual mensagem
-- leu, o que o código descartou na conferência, o modelo e o custo. É a fonte
-- do Pipeline a partir de agora (a leitura antiga sai de cena onde a chave
-- estiver ligada).
create table if not exists public.conversa_fichas (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  fone text not null,
  crm_contact_id text,
  conversation_id text,
  lida_ate timestamptz not null,
  ficha jsonb not null,
  -- O que a conferência descartou ou corrigiu. Vazio = ficha limpa.
  marcas text[] not null default '{}',
  modelo text,
  versao text not null,
  tokens_entrada integer,
  tokens_saida integer,
  created_at timestamptz not null default now()
);
create index if not exists conversa_fichas_pessoa on public.conversa_fichas (owner_id, fone, created_at desc);
create unique index if not exists conversa_fichas_trecho on public.conversa_fichas (owner_id, fone, lida_ate);

create table if not exists public.conversa_leitura_erros (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  fone text,
  erro text not null,
  created_at timestamptz not null default now()
);
create index if not exists conversa_leitura_erros_dono on public.conversa_leitura_erros (owner_id, created_at desc);

-- Só lê quem já lê as conversas da clínica. Ninguém escreve pelo app: quem
-- grava é a rotina, com a chave de serviço.
alter table public.conversa_fichas enable row level security;
alter table public.conversa_leitura_erros enable row level security;
drop policy if exists conversa_fichas_ler on public.conversa_fichas;
create policy conversa_fichas_ler on public.conversa_fichas for select to authenticated
  using (owner_id = (select public.current_owner_id())
         and (select public.pode_ver_area('atendimentos'))
         and not (select public.agenda_restrita()));
drop policy if exists conversa_leitura_erros_ler on public.conversa_leitura_erros;
create policy conversa_leitura_erros_ler on public.conversa_leitura_erros for select to authenticated
  using (owner_id = (select public.current_owner_id()) and (select public.is_clinic_admin()));

-- A chave por consultório. Nasce desligada; liga só na NÓS.
alter table public.clinicas add column if not exists leitura_da_conversa boolean not null default false;
update public.clinicas set leitura_da_conversa = true
  where owner_id = 'a206246b-a797-48af-93f7-7dc6db3a266d';

-- Transcrição do áudio, guardada para não transcrever duas vezes.
alter table public.wa_messages add column if not exists transcricao text;
