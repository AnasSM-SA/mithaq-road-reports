begin;

create function public.read_mithaq_openai_secret()
returns text language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'OPENAI_API_KEY' limit 1
$$;
revoke all on function public.read_mithaq_openai_secret() from public, anon, authenticated;
grant execute on function public.read_mithaq_openai_secret() to service_role;

commit;
