-- A faxina dos produtos (16/12): sugestões para o dono aprovar uma a uma.
-- Nada é apagado ao aplicar: o que é juntado vira variação do produto que
-- fica, e os outros são desativados (o histórico de agenda e financeiro
-- continua apontando para eles).

create table if not exists public.produto_sugestoes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  tipo text not null check (tipo in ('juntar', 'sem_preco', 'repetido')),
  titulo text not null,
  motivo text,
  dados jsonb not null default '{}'::jsonb,
  estado text not null default 'pendente' check (estado in ('pendente', 'aplicada', 'descartada')),
  quem_sugeriu text not null default 'regra' check (quem_sugeriu in ('regra', 'ia')),
  decidida_em timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists produto_sugestoes_owner_idx
  on public.produto_sugestoes (owner_id, estado, created_at desc);

alter table public.produto_sugestoes enable row level security;

drop policy if exists produto_sugestoes_admin on public.produto_sugestoes;
create policy produto_sugestoes_admin on public.produto_sugestoes
  for all using (owner_id = public.current_owner_id() and public.is_clinic_admin())
  with check (owner_id = public.current_owner_id() and public.is_clinic_admin());
