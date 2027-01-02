-- O preço de cada unidade e o jeito da assistente atender em cada número.
--
-- `clinic_procedures` segue sendo a lista de produtos da clínica, com o preço
-- da unidade principal. Aqui fica só o que MUDA em outra unidade: sem linha,
-- vale o preço da principal (e a tela mostra de onde ele veio).
create table if not exists public.precos_da_unidade (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  unit_id uuid not null references public.clinic_units(id) on delete cascade,
  -- Nulo = item que só existe nesta unidade; aí o nome é obrigatório.
  procedure_id uuid references public.clinic_procedures(id) on delete cascade,
  nome text,
  preco numeric check (preco is null or preco > 0),
  -- Faixa ("de 250 a 350").
  preco_ate numeric check (preco_ate is null or preco_ate > 0),
  a_partir_de boolean not null default false,
  -- Dito à pessoa junto do valor ("em 3x, ou R$ 700 no Pix").
  condicao text,
  -- [{nome, preco}]; nulo = as variações da principal.
  variantes jsonb,
  -- Só para a equipe; a assistente não lê.
  nota text,
  -- Falso = esta unidade não oferece, e a assistente não cita.
  oferecido boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (procedure_id is not null or length(btrim(coalesce(nome, ''))) > 0)
);
create unique index if not exists precos_da_unidade_produto
  on public.precos_da_unidade (unit_id, procedure_id);
create index if not exists precos_da_unidade_dono on public.precos_da_unidade (owner_id, unit_id);

-- Como a assistente atende pelo número de uma unidade. Ligar é em
-- `ai_agents.luna_nas_unidades`; aqui é só o jeito.
create table if not exists public.luna_da_unidade (
  unit_id uuid primary key references public.clinic_units(id) on delete cascade,
  owner_id uuid not null,
  -- As dentistas que ela pode oferecer.
  dentistas uuid[] not null default '{}',
  so_de_anuncio boolean not null default false,
  so_para_nao_paciente boolean not null default false,
  so_para_conversa_nova boolean not null default false,
  -- Depois da última fala da equipe, quantas horas ela fica quieta.
  horas_da_equipe integer not null default 72 check (horas_da_equipe between 1 and 720),
  updated_at timestamptz not null default now()
);

alter table public.precos_da_unidade enable row level security;
alter table public.luna_da_unidade enable row level security;

create policy precos_da_unidade_ler on public.precos_da_unidade for select to authenticated
  using (owner_id = (select public.current_owner_id())
         and ((select public.is_clinic_admin())
              or unit_id = any ((select public.minhas_unidades())::uuid[])));
create policy precos_da_unidade_admin on public.precos_da_unidade for all to authenticated
  using (owner_id = (select public.current_owner_id()) and (select public.is_clinic_admin()))
  with check (owner_id = (select public.current_owner_id()) and (select public.is_clinic_admin())
              and exists (select 1 from public.clinic_units u
                           where u.id = unit_id and u.owner_id = precos_da_unidade.owner_id));
create policy luna_da_unidade_admin on public.luna_da_unidade for all to authenticated
  using (owner_id = (select public.current_owner_id()) and (select public.is_clinic_admin()))
  with check (owner_id = (select public.current_owner_id()) and (select public.is_clinic_admin())
              and exists (select 1 from public.clinic_units u
                           where u.id = unit_id and u.owner_id = luna_da_unidade.owner_id));

revoke all on public.precos_da_unidade, public.luna_da_unidade from anon;
