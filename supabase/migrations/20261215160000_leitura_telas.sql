-- As telas da Leitura da conversa (15/12).

-- A ficha mais recente de cada pessoa: o que o chat e o Pipeline mostram.
create or replace function public.fichas_atuais(p_owner uuid)
returns table (fone text, ficha jsonb, lida_ate timestamptz, marcas text[])
language sql stable security definer set search_path = public
as $$
  select distinct on (f.fone) f.fone, f.ficha, f.lida_ate, f.marcas
  from public.conversa_fichas f
  where f.owner_id = p_owner
  order by f.fone, f.created_at desc
$$;
revoke all on function public.fichas_atuais(uuid) from public, anon, authenticated;
grant execute on function public.fichas_atuais(uuid) to service_role;

-- A conferência humana de cada ficha: o critério de "pronto" do Passo 1 é
-- 30 fichas conferidas contra a conversa.
alter table public.conversa_fichas
  add column if not exists conferencia text check (conferencia in ('certa', 'errada')),
  add column if not exists conferencia_nota text,
  add column if not exists conferida_em timestamptz,
  add column if not exists conferida_por uuid;

drop policy if exists conversa_fichas_conferir on public.conversa_fichas;
create policy conversa_fichas_conferir on public.conversa_fichas for update to authenticated
  using (owner_id = (select public.current_owner_id()) and (select public.is_clinic_admin()))
  with check (owner_id = (select public.current_owner_id()) and (select public.is_clinic_admin()));

-- As perguntas do dono, respondidas em toda leitura: [{ "id", "texto" }].
alter table public.clinicas
  add column if not exists perguntas_da_leitura jsonb not null default '[]'::jsonb;

create index if not exists conversa_fichas_dono_data on public.conversa_fichas (owner_id, created_at desc);
