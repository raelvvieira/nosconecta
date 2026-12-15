-- O Recovery unificado (15/12): follow-up, retomada e reativação são um motor
-- só. Cada avaliação vira uma linha aqui: o que ele decidiu, por quê e, quando
-- decidiu mandar, a mensagem. Em modo sombra nada é enviado; a linha é o
-- registro do que ele teria feito, para a equipe conferir.

create table if not exists public.recovery_avaliacoes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  fone text not null,
  crm_contact_id text,
  conversation_id text,
  ficha_id uuid references public.conversa_fichas(id) on delete set null,
  -- O ciclo: a hora da última mensagem da conversa quando ela parou.
  parada_em timestamptz not null,
  momento_min integer not null,
  fase text not null check (fase in ('continuidade', 'retomada', 'reativacao')),
  ritmo text not null,
  prioridade integer not null default 0,
  decisao text not null check (decisao in ('mandar', 'nao_mandar', 'chamar_equipe', 'pausar', 'parar')),
  -- 'regra' quando uma trava decidiu sem IA; 'ia' quando a IA leu e decidiu.
  quem_decidiu text not null default 'ia' check (quem_decidiu in ('regra', 'ia')),
  motivo text,
  abordagem text,
  mensagem text,
  modo text not null default 'sombra' check (modo in ('sombra', 'ligado')),
  enviada_em timestamptz,
  -- A conferência humana, como nas fichas.
  conferencia text check (conferencia in ('boa', 'ruim')),
  conferencia_nota text,
  conferida_em timestamptz,
  modelo text,
  tokens_entrada integer,
  tokens_saida integer,
  versao text,
  created_at timestamptz not null default now(),
  unique (owner_id, fone, parada_em, momento_min)
);

create index if not exists recovery_avaliacoes_dono_data
  on public.recovery_avaliacoes (owner_id, created_at desc);
create index if not exists recovery_avaliacoes_dono_fone
  on public.recovery_avaliacoes (owner_id, fone, parada_em);

alter table public.recovery_avaliacoes enable row level security;

-- Mostra mensagem que iria para pacientes, com o motivo: só o administrador.
drop policy if exists recovery_avaliacoes_ler on public.recovery_avaliacoes;
create policy recovery_avaliacoes_ler on public.recovery_avaliacoes for select to authenticated
  using (owner_id = (select public.current_owner_id()) and (select public.is_clinic_admin()));
drop policy if exists recovery_avaliacoes_conferir on public.recovery_avaliacoes;
create policy recovery_avaliacoes_conferir on public.recovery_avaliacoes for update to authenticated
  using (owner_id = (select public.current_owner_id()) and (select public.is_clinic_admin()))
  with check (owner_id = (select public.current_owner_id()) and (select public.is_clinic_admin()));

-- O modo do Recovery por conta. 'ligado' desliga o motor antigo
-- (agente-followup) para a mesma pessoa não receber mensagem em dobro.
alter table public.clinicas
  add column if not exists recovery_modo text not null default 'desligado'
    check (recovery_modo in ('desligado', 'sombra', 'ligado'));

update public.clinicas set recovery_modo = 'sombra'
  where owner_id = 'a206246b-a797-48af-93f7-7dc6db3a266d' and recovery_modo = 'desligado';

-- De 10 em 10 minutos, no mesmo molde das outras rotinas.
select cron.unschedule(jobid) from cron.job where jobname = 'recovery';
select cron.schedule('recovery', '*/10 * * * *', $$select public.chamar_rotina('recovery')$$);
