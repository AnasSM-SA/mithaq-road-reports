begin;

create extension if not exists postgis with schema extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists supabase_vault with schema vault;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table public.districts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  lat double precision not null,
  lng double precision not null,
  bounds extensions.geometry(Polygon, 4326) not null
);
create index districts_bounds_idx on public.districts using gist (bounds);

create table public.staff_districts (
  user_id uuid references auth.users on delete cascade,
  district_id uuid references public.districts on delete cascade,
  primary key (user_id, district_id)
);
create index staff_districts_district_idx on public.staff_districts (district_id);

create table public.excavations (
  id uuid primary key default gen_random_uuid(),
  district_id uuid not null references public.districts,
  title text not null check (length(title) between 5 and 160),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  location extensions.geography(Point, 4326) generated always as
    (extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326)::extensions.geography) stored,
  road text not null check (road in ('main', 'local', 'unknown')),
  risk text not null check (risk in ('high', 'medium', 'low', 'unknown')),
  stage text not null default 'verified' check (stage in ('verified', 'scheduled', 'repairing', 'repaired', 'closed')),
  report_count integer not null default 0 check (report_count >= 0),
  crew_min integer,
  crew_max integer,
  published boolean not null default false,
  updated_at timestamptz not null default now(),
  check ((crew_min is null and crew_max is null) or
         (crew_min is not null and crew_max is not null and crew_min between 1 and 99 and crew_max between crew_min and 99))
);
create index excavations_map_idx on public.excavations using gist (location);
create index excavations_district_idx on public.excavations (district_id, updated_at desc);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  request_id uuid not null,
  reference text not null unique default ('MTH-' || upper(encode(extensions.gen_random_bytes(5), 'hex'))),
  district_id uuid not null references public.districts,
  description text not null check (length(description) between 10 and 1000),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  road text not null check (road in ('main', 'local', 'unknown')),
  review text not null default 'received' check (review in ('received', 'reviewing', 'needs_info', 'linked', 'rejected')),
  excavation_id uuid references public.excavations,
  photo_path text,
  analysis jsonb not null default '{"status":"pending"}',
  analysis_version uuid not null default gen_random_uuid(),
  analysis_started timestamptz,
  ai_consent boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, request_id),
  check ((review = 'linked') = (excavation_id is not null))
);
create index reports_user_time_idx on public.reports (user_id, created_at desc);
create index reports_district_time_idx on public.reports (district_id, created_at desc);
create index reports_excavation_idx on public.reports (excavation_id);

create table public.status_events (
  id bigint generated always as identity primary key,
  report_id uuid references public.reports on delete cascade,
  excavation_id uuid references public.excavations on delete cascade,
  status text not null,
  note text not null check (length(note) between 1 and 600),
  occurred_at timestamptz not null default now(),
  check ((report_id is null) <> (excavation_id is null))
);
create index status_events_report_idx on public.status_events (report_id, occurred_at, id);
create index status_events_excavation_idx on public.status_events (excavation_id, occurred_at, id);

alter table public.districts enable row level security;
alter table public.staff_districts enable row level security;
alter table public.excavations enable row level security;
alter table public.reports enable row level security;
alter table public.status_events enable row level security;

revoke all on public.districts, public.staff_districts, public.excavations, public.reports, public.status_events from anon, authenticated;
grant select (id, name, lat, lng) on public.districts to anon, authenticated;
grant select on public.excavations, public.status_events to anon, authenticated;
grant select on public.staff_districts to authenticated;
grant select on public.reports to authenticated;
grant all on public.districts, public.staff_districts, public.excavations, public.reports, public.status_events to service_role;
grant usage, select on sequence public.status_events_id_seq to service_role;

create policy "Read supported districts" on public.districts for select to anon, authenticated using (true);
create policy "Read own staff memberships" on public.staff_districts for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Read published excavations" on public.excavations for select to anon, authenticated
  using (published);
create policy "Read assigned excavations" on public.excavations for select to authenticated
  using (exists (select 1 from public.staff_districts s where s.district_id = excavations.district_id));
create policy "Read own or assigned reports" on public.reports for select to authenticated
  using (user_id = (select auth.uid()) or exists (select 1 from public.staff_districts s where s.district_id = reports.district_id));
create policy "Read excavation timelines" on public.status_events for select to anon, authenticated
  using (exists (select 1 from public.excavations e where e.id = status_events.excavation_id));
create policy "Read private report timelines" on public.status_events for select to authenticated
  using (exists (select 1 from public.reports r where r.id = status_events.report_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('report-photos', 'report-photos', false, 10485760, array['image/jpeg'])
on conflict (id) do nothing;

create policy "Read attached authorized photos" on storage.objects for select to authenticated
  using (bucket_id = 'report-photos' and exists (select 1 from public.reports r where r.photo_path = name));

create function public.create_excavation_report(
  p_owner uuid, p_request uuid, p_description text, p_lat double precision, p_lng double precision,
  p_road text, p_photo text, p_consent boolean
) returns public.reports language plpgsql set search_path = '' as $$
declare
  result public.reports;
  selected_district uuid;
  submitted_point extensions.geometry;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_owner::text, 0));
  select * into result from public.reports where user_id = p_owner and request_id = p_request;
  if found then return result; end if;
  if (select count(*) from public.reports where user_id = p_owner and created_at > now() - interval '1 day') >= 12 then
    raise exception 'REPORT_LIMIT';
  end if;
  submitted_point := extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326);
  select id into selected_district from public.districts where extensions.st_covers(bounds, submitted_point)
    order by extensions.st_area(bounds), id limit 1;
  if selected_district is null then raise exception 'OUTSIDE_DISTRICT'; end if;
  insert into public.reports (user_id, request_id, description, lat, lng, district_id, road, photo_path, ai_consent)
    values (p_owner, p_request, p_description, p_lat, p_lng, selected_district, p_road, p_photo, p_consent)
    returning * into result;
  insert into public.status_events (report_id, status, note)
    values (result.id, 'received', 'سُجّل البلاغ وأصبح متاحًا للمتابعة.');
  return result;
end
$$;
revoke all on function public.create_excavation_report(uuid, uuid, text, double precision, double precision, text, text, boolean) from public, anon, authenticated;
grant execute on function public.create_excavation_report(uuid, uuid, text, double precision, double precision, text, text, boolean) to service_role;

create function public.nearby_excavations(p_lat double precision, p_lng double precision)
returns table (id uuid, title text, report_count integer, distance_m integer)
language sql stable set search_path = '' as $$
  with position as (
    select extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography as location
    where p_lat between -90 and 90 and p_lng between -180 and 180
  )
  select e.id, e.title, e.report_count, round(extensions.st_distance(e.location, p.location))::integer
  from public.excavations e cross join position p
  where e.published and e.stage in ('verified', 'scheduled', 'repairing')
    and extensions.st_dwithin(e.location, p.location, 25)
  order by extensions.st_distance(e.location, p.location), e.id limit 5
$$;
revoke all on function public.nearby_excavations(double precision, double precision) from public;
grant execute on function public.nearby_excavations(double precision, double precision) to anon, authenticated;

create function public.review_excavation_report(
  p_actor uuid, p_report uuid, p_action text, p_excavation uuid, p_title text, p_risk text, p_road text,
  p_crew_min integer, p_crew_max integer, p_note text
) returns uuid language plpgsql set search_path = '' as $$
declare
  r public.reports;
  candidate public.excavations;
  chosen uuid;
  next_review text;
begin
  select * into r from public.reports where id = p_report for update;
  if not found or not exists (select 1 from public.staff_districts s where s.user_id = p_actor and s.district_id = r.district_id)
    then raise exception 'FORBIDDEN'; end if;
  if p_action in ('create', 'link') then
    if r.review = 'rejected' then raise exception 'REPORT_REJECTED'; end if;
    if p_action = 'create' then
      if r.excavation_id is not null then raise exception 'ALREADY_LINKED'; end if;
      insert into public.excavations (district_id, title, lat, lng, road, risk, crew_min, crew_max, published)
        values (r.district_id, p_title, r.lat, r.lng, p_road, p_risk, p_crew_min, p_crew_max, true)
        returning id into chosen;
      insert into public.status_events (excavation_id, status, note)
        values (chosen, 'verified', 'تم التحقق من موقع الحفرية ونشر الحالة.');
    else
      perform 1 from public.excavations where id in (p_excavation, r.excavation_id) order by id for update;
      select * into candidate from public.excavations where id = p_excavation and district_id = r.district_id
        and published and stage in ('verified', 'scheduled', 'repairing');
      if not found then raise exception 'INVALID_EXCAVATION'; end if;
      if not extensions.st_dwithin(candidate.location,
        extensions.st_setsrid(extensions.st_makepoint(r.lng, r.lat), 4326)::extensions.geography, 25)
        then raise exception 'NOT_NEARBY'; end if;
      chosen := candidate.id;
    end if;
    next_review := 'linked';
  elsif p_action in ('reviewing', 'needs_info', 'rejected') then
    next_review := p_action;
  else
    raise exception 'INVALID_ACTION';
  end if;
  if next_review = r.review and chosen is not distinct from r.excavation_id then return chosen; end if;
  perform 1 from public.excavations where id in (chosen, r.excavation_id) order by id for update;
  update public.reports set review = next_review, excavation_id = chosen where id = r.id;
  if chosen is distinct from r.excavation_id then
    if r.excavation_id is not null then
      update public.excavations set report_count = report_count - 1, updated_at = now() where id = r.excavation_id;
    end if;
    if chosen is not null then
      update public.excavations set report_count = report_count + 1, updated_at = now() where id = chosen;
    end if;
  end if;
  insert into public.status_events (report_id, status, note) values
    (r.id, next_review, coalesce(nullif(btrim(p_note), ''), 'حدّث فريق البلدية حالة البلاغ.'));
  return chosen;
end
$$;
revoke all on function public.review_excavation_report(uuid, uuid, text, uuid, text, text, text, integer, integer, text) from public, anon, authenticated;
grant execute on function public.review_excavation_report(uuid, uuid, text, uuid, text, text, text, integer, integer, text) to service_role;

create function public.update_excavation_stage(p_actor uuid, p_excavation uuid, p_stage text, p_note text)
returns void language plpgsql set search_path = '' as $$
declare
  item public.excavations;
  stages text[] := array['verified', 'scheduled', 'repairing', 'repaired', 'closed'];
begin
  select * into item from public.excavations where id = p_excavation for update;
  if not found or not exists (select 1 from public.staff_districts s where s.user_id = p_actor and s.district_id = item.district_id)
    then raise exception 'FORBIDDEN'; end if;
  if item.stage = p_stage then return; end if;
  if array_position(stages, p_stage) is null or
      (array_position(stages, p_stage) <> array_position(stages, item.stage) + 1
        and not (item.stage in ('repaired', 'closed') and p_stage = 'verified')) then
    raise exception 'INVALID_TRANSITION';
  end if;
  if length(btrim(coalesce(p_note, ''))) not between 5 and 600 then raise exception 'NOTE_REQUIRED'; end if;
  update public.excavations set stage = p_stage, updated_at = now() where id = item.id;
  insert into public.status_events (excavation_id, status, note) values (item.id, p_stage, btrim(p_note));
end
$$;
revoke all on function public.update_excavation_stage(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.update_excavation_stage(uuid, uuid, text, text) to service_role;

create function private.refresh_removed_report_count()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.excavation_id is not null then
    update public.excavations set report_count = report_count - 1, updated_at = now() where id = old.excavation_id;
  end if;
  return old;
end
$$;
create trigger remove_report_from_count after delete on public.reports
  for each row execute function private.refresh_removed_report_count();

create table public.photo_inspections (
  user_id uuid not null references auth.users on delete cascade,
  digest text not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, digest)
);
alter table public.photo_inspections enable row level security;
revoke all on public.photo_inspections from anon, authenticated;
grant all on public.photo_inspections to service_role;

create table private.ai_usage (
  user_id uuid not null references auth.users on delete cascade,
  day date not null,
  scans integer not null check (scans > 0),
  primary key (user_id, day)
);
create function public.reserve_quality_scan(p_owner uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  insert into private.ai_usage (user_id, day, scans) values (p_owner, current_date, 1)
  on conflict (user_id, day) do update set scans = private.ai_usage.scans + 1
    where private.ai_usage.scans < 15;
  return found;
end
$$;
revoke all on function public.reserve_quality_scan(uuid) from public, anon, authenticated;
grant execute on function public.reserve_quality_scan(uuid) to service_role;

create function public.read_mithaq_gemini_secret()
returns text language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'mithaq_gemini_key' limit 1
$$;
revoke all on function public.read_mithaq_gemini_secret() from public, anon, authenticated;
grant execute on function public.read_mithaq_gemini_secret() to service_role;

-- A provisional test perimeter, to be replaced with the city's approved boundary.
insert into public.districts (name, lat, lng, bounds) values
  ('حي الملقا', 24.8019, 46.6158, extensions.st_makeenvelope(46.592, 24.781, 46.638, 24.825, 4326));

commit;
