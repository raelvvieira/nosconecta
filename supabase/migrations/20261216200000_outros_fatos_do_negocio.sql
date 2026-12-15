-- Outros fatos do negócio (16/12): o que não é preço, horário nem endereço e
-- o paciente pergunta mesmo assim (garantia, estacionamento, convênio, se
-- atende criança). Fica junto das políticas, no cadastro do consultório, e a
-- assistente lê dali em vez de o manual carregar uma segunda verdade.
alter table public.clinicas add column if not exists outros_fatos text;
