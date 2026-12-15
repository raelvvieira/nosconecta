-- Avisos de atualização dos produtos (16/12): a Leitura percebe, nas
-- mensagens da equipe, uma explicação de procedimento ou um preço diferente
-- do cadastrado, e sugere. Nada muda sozinho: o administrador aceita, edita
-- e aceita, ou descarta.

create table if not exists public.produto_atualizacoes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  procedure_id uuid not null references public.clinic_procedures(id) on delete cascade,
  campo text not null check (campo in ('preco', 'descricao', 'como_e_feito', 'cuidados', 'perguntas_frequentes')),
  valor_atual text,
  valor_sugerido text not null,
  evidencia text not null,
  fone text,
  conversation_id text,
  estado text not null default 'pendente' check (estado in ('pendente', 'aceita', 'descartada')),
  decidida_em timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists produto_atualizacoes_owner_idx
  on public.produto_atualizacoes (owner_id, estado, created_at desc);
-- Uma sugestão pendente por produto e campo: a mais nova substitui a outra.
create unique index if not exists produto_atualizacoes_pendente_uniq
  on public.produto_atualizacoes (owner_id, procedure_id, campo) where estado = 'pendente';

alter table public.produto_atualizacoes enable row level security;

drop policy if exists produto_atualizacoes_admin on public.produto_atualizacoes;
create policy produto_atualizacoes_admin on public.produto_atualizacoes
  for all using (owner_id = public.current_owner_id() and public.is_clinic_admin())
  with check (owner_id = public.current_owner_id() and public.is_clinic_admin());
