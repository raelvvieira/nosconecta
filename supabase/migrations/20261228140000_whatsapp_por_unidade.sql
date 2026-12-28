-- WhatsApp por unidade, parte 1 (28/12).
--
-- Cada número passa a atender uma unidade. O número que a NÓS já usa é o de
-- Florianópolis. O envio escolhe o número pela unidade de quem vai receber;
-- quem ainda não informa a unidade segue a regra de antes (um número aberto
-- atende, dois travam), então nada muda enquanto só houver um número.
alter table public.wa_instances add column if not exists unit_id uuid references public.clinic_units(id);

update public.wa_instances
   set unit_id = '1165e982-616f-4ecd-a555-27f9b64e9134'
 where owner_id = 'a206246b-a797-48af-93f7-7dc6db3a266d'
   and instance_name = 'nos-teste'
   and unit_id is null;
