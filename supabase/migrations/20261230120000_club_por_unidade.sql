-- O NÓS Club passa a ser ligado por unidade: nem toda unidade participa.
alter table public.clinic_units
  add column if not exists club_ativo boolean not null default true;

comment on column public.clinic_units.club_ativo is
  'A unidade participa do NÓS Club? Falso esconde o Club dos pacientes, dos agendamentos e da equipe dela.';
