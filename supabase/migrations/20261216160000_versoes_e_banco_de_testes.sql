-- Versões do manual e banco de testes da assistente (16/12).
--
-- Duas redes de segurança para mexer no manual sem regredir:
--   1. toda vez que o manual muda, o texto novo fica guardado, e dá para
--      voltar a qualquer versão anterior;
--   2. um conjunto fixo de conversas roda pela simulação e mostra se alguma
--      resposta piorou.

-- ── 1. Versões do manual ────────────────────────────────────────────────

create table if not exists public.ai_manual_versoes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  texto text not null,
  -- Guardados à parte para a lista não precisar baixar o texto inteiro.
  titulo text,
  tamanho integer not null default 0,
  criado_por uuid,
  created_at timestamptz not null default now()
);

create index if not exists ai_manual_versoes_owner_idx
  on public.ai_manual_versoes (owner_id, created_at desc);

alter table public.ai_manual_versoes enable row level security;

-- Só leitura, e só para o administrador: quem escreve é o gatilho abaixo.
drop policy if exists ai_manual_versoes_admin on public.ai_manual_versoes;
create policy ai_manual_versoes_admin on public.ai_manual_versoes
  for select using (owner_id = public.current_owner_id() and public.is_clinic_admin());

-- O gatilho guarda o texto que ENTROU. Assim a linha mais nova é sempre o
-- manual no ar, e qualquer caminho que grave o manual (tela, script, SQL)
-- deixa rastro sem depender de quem gravou lembrar disso.
create or replace function public.guardar_versao_do_manual()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.instrucao_base is null or btrim(new.instrucao_base) = '' then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.instrucao_base is not distinct from old.instrucao_base then
    return new;
  end if;
  insert into public.ai_manual_versoes (owner_id, texto, titulo, tamanho, criado_por)
  values (
    new.owner_id,
    new.instrucao_base,
    left(btrim(split_part(btrim(new.instrucao_base), E'\n', 1), '# '), 160),
    char_length(new.instrucao_base),
    auth.uid()
  );
  return new;
end;
$$;

drop trigger if exists ai_agents_guardar_versao_do_manual on public.ai_agents;
create trigger ai_agents_guardar_versao_do_manual
  after insert or update of instrucao_base on public.ai_agents
  for each row execute function public.guardar_versao_do_manual();

-- O manual que está no ar hoje vira a primeira versão guardada.
insert into public.ai_manual_versoes (owner_id, texto, titulo, tamanho)
select a.owner_id,
       a.instrucao_base,
       left(btrim(split_part(btrim(a.instrucao_base), E'\n', 1), '# '), 160),
       char_length(a.instrucao_base)
from public.ai_agents a
where a.instrucao_base is not null
  and btrim(a.instrucao_base) <> ''
  and not exists (select 1 from public.ai_manual_versoes v where v.owner_id = a.owner_id);

-- ── 2. Banco de testes ──────────────────────────────────────────────────

create table if not exists public.ai_testes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  titulo text not null,
  historico jsonb not null default '[]'::jsonb,
  mensagem text not null,
  publico text not null default 'atendimento'
    check (publico in ('atendimento', 'paciente_modelo', 'mentoria')),
  deve_conter text[] not null default '{}',
  nao_pode_conter text[] not null default '{}',
  ordem integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists ai_testes_owner_idx on public.ai_testes (owner_id, ordem, created_at);

alter table public.ai_testes enable row level security;

drop policy if exists ai_testes_admin on public.ai_testes;
create policy ai_testes_admin on public.ai_testes
  for all using (owner_id = public.current_owner_id() and public.is_clinic_admin())
  with check (owner_id = public.current_owner_id() and public.is_clinic_admin());

create table if not exists public.ai_teste_resultados (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  teste_id uuid not null references public.ai_testes(id) on delete cascade,
  -- 'atual' = o manual no ar; 'rascunho' = o texto ainda não salvo.
  manual text not null default 'atual' check (manual in ('atual', 'rascunho')),
  resposta text not null default '',
  respondeu boolean not null default false,
  motivo text,
  falhas text[] not null default '{}',
  created_at timestamptz not null default now()
);

create index if not exists ai_teste_resultados_teste_idx
  on public.ai_teste_resultados (owner_id, teste_id, created_at desc);

alter table public.ai_teste_resultados enable row level security;

drop policy if exists ai_teste_resultados_admin on public.ai_teste_resultados;
create policy ai_teste_resultados_admin on public.ai_teste_resultados
  for all using (owner_id = public.current_owner_id() and public.is_clinic_admin())
  with check (owner_id = public.current_owner_id() and public.is_clinic_admin());
