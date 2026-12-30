-- Reserva de cadeira: segura uma cadeira para uma profissional por um período.
-- Mora em `blocked_times`, ao lado do compromisso, com um tipo próprio.
alter table public.blocked_times
  add column if not exists tipo text not null default 'compromisso';

alter table public.blocked_times drop constraint if exists blocked_times_tipo_check;
alter table public.blocked_times add constraint blocked_times_tipo_check
  check (tipo in ('compromisso', 'reserva'));

-- Reserva sem cadeira ou sem dona não seguraria nada.
alter table public.blocked_times drop constraint if exists blocked_times_reserva_completa;
alter table public.blocked_times add constraint blocked_times_reserva_completa
  check (tipo <> 'reserva' or (room_id is not null and professional_id is not null));
