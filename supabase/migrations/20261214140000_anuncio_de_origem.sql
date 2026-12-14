-- O anúncio que trouxe cada pessoa (14/12), pelo título que o WhatsApp manda
-- junto da primeira mensagem de quem clica num anúncio ("Nós Verão: condições
-- especiais", "Combo de fim de ano…"). Fica o anúncio MAIS RECENTE de cada
-- telefone: é a campanha que a trouxe desta vez.
create or replace function public.anuncios_por_fone(p_owner uuid)
returns table (fone text, titulo text, em timestamptz)
language sql stable security definer set search_path = public
as $$
  select distinct on (f.fone) f.fone, f.titulo, f.sent_at
  from (
    select public.fone_canonico(split_part(m.crm_conversation_id, '@', 1)) fone,
           nullif(btrim(coalesce(
             m.payload->'contextInfo'->'externalAdReply'->>'title',
             m.payload->'message'->'extendedTextMessage'->'contextInfo'->'externalAdReply'->>'title')), '') titulo,
           m.sent_at
    from public.wa_messages m
    where m.owner_id = p_owner and not m.from_me
      and m.crm_conversation_id like '%@s.whatsapp.net'
      and (m.payload->'contextInfo'->'externalAdReply' is not null
        or m.payload->'message'->'extendedTextMessage'->'contextInfo'->'externalAdReply' is not null)
  ) f
  where f.fone is not null and f.titulo is not null
  order by f.fone, f.sent_at desc
$$;
revoke all on function public.anuncios_por_fone(uuid) from public, anon, authenticated;
grant execute on function public.anuncios_por_fone(uuid) to service_role;

-- Só as mensagens que vieram de anúncio (uma fração mínima): a consulta acima
-- deixa de varrer o histórico inteiro a cada atualização do Pipeline.
create index if not exists wa_messages_vindas_de_anuncio
  on public.wa_messages (owner_id, sent_at)
  where not from_me
    and (payload->'contextInfo'->'externalAdReply' is not null
      or payload->'message'->'extendedTextMessage'->'contextInfo'->'externalAdReply' is not null);
