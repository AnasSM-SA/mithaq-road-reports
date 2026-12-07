begin;

create table public.mvp_guest_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  contact_email text not null check (
    length(contact_email) between 3 and 254 and contact_email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
  ),
  contact_email_verified_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.mvp_guest_profiles enable row level security;
revoke all on public.mvp_guest_profiles from public, anon, authenticated;
grant select on public.mvp_guest_profiles to authenticated;
grant select, insert on public.mvp_guest_profiles to service_role;
create policy "MVP guests can read their own profile"
  on public.mvp_guest_profiles for select to authenticated
  using ((select auth.uid()) = user_id);

create table private.mithaq_guest_login_budget (
  singleton boolean primary key check (singleton),
  window_started_at timestamptz not null,
  requests integer not null check (requests between 1 and 120)
);

create function public.reserve_mithaq_guest_login()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.mithaq_guest_login_budget as budget (singleton, window_started_at, requests)
    values (true, date_trunc('hour', statement_timestamp()), 1)
  on conflict (singleton) do update
    set window_started_at = excluded.window_started_at,
        requests = case when budget.window_started_at < excluded.window_started_at
                        then 1 else budget.requests + 1 end
    where budget.window_started_at < excluded.window_started_at or budget.requests < 120;
  return found;
end;
$$;

revoke all on function public.reserve_mithaq_guest_login() from public, anon, authenticated;
grant execute on function public.reserve_mithaq_guest_login() to service_role;

commit;
