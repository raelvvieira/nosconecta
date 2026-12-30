-- Uma anotação pode apontar vários dentes ("restauração do 14, 15 e 26").
--
-- `regiao` continua existindo com o PRIMEIRO dente: quem ainda lê só ela segue
-- funcionando. `regioes` é a lista inteira; nula nas anotações antigas de um
-- dente só, que o código lê a partir de `regiao`.
ALTER TABLE public.patient_notes ADD COLUMN IF NOT EXISTS regioes text[];
UPDATE public.patient_notes SET regioes = ARRAY[regiao] WHERE regiao IS NOT NULL AND regioes IS NULL;
NOTIFY pgrst, 'reload schema';
