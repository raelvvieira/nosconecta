-- Produtos como base única (16/12): o que a IA sabe de cada procedimento mora
-- no próprio produto, e as variações (ex.: limpeza + 1, 2, 3 ou 4 sessões de
-- clareamento) moram dentro dele, cada uma com o seu preço.

alter table public.clinic_procedures
  add column if not exists descricao text,
  add column if not exists como_e_feito text,
  add column if not exists cuidados text,
  add column if not exists perguntas_frequentes text;

create table if not exists public.procedure_variants (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  procedure_id uuid not null references public.clinic_procedures(id) on delete cascade,
  nome text not null,
  preco numeric not null default 0,
  duracao_minutos integer,
  ordem integer not null default 0,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists procedure_variants_procedure_idx
  on public.procedure_variants (procedure_id, ordem);
create index if not exists procedure_variants_owner_idx
  on public.procedure_variants (owner_id);

alter table public.procedure_variants enable row level security;

drop policy if exists procedure_variants_scoped on public.procedure_variants;
create policy procedure_variants_scoped on public.procedure_variants
  for all using (public.can_access_row(owner_id)) with check (public.can_access_row(owner_id));
