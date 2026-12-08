create schema if not exists private;

create table private.region_lookup_limits (
  bucket text primary key,
  expires_at timestamptz not null,
  calls integer not null
);

alter table private.region_lookup_limits enable row level security;
revoke all on table private.region_lookup_limits from public, anon, authenticated;

create function public.region_lookup_limit(p_user uuid default null, p_block boolean default false)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_time_kst timestamp := pg_catalog.timezone('Asia/Seoul', pg_catalog.statement_timestamp());
  day_end timestamptz := (date_trunc('day', current_time_kst) + interval '1 day') at time zone 'Asia/Seoul';
  month_end timestamptz := (date_trunc('month', current_time_kst) + interval '1 month') at time zone 'Asia/Seoul';
  minute_end timestamptz := (date_trunc('minute', current_time_kst) + interval '1 minute') at time zone 'Asia/Seoul';
  actor text := coalesce(p_user::text, 'guest');
begin
  -- Serialize reservations across Edge Function instances. All counters advance together.
  perform pg_catalog.pg_advisory_xact_lock(7806120901);
  delete from private.region_lookup_limits where expires_at <= statement_timestamp();

  if p_block then
    insert into private.region_lookup_limits values ('blocked', month_end, 1)
    on conflict (bucket) do update set expires_at = excluded.expires_at;
    return false;
  end if;

  if exists (
    select 1 from private.region_lookup_limits
    where bucket = 'blocked'
       or (bucket = 'daily' and calls >= 1000)
       or (bucket = 'day:' || actor and calls >= case when p_user is null then 30 else 50 end)
       or (bucket = 'minute:' || actor and calls >= case when p_user is null then 3 else 10 end)
  ) then
    return false;
  end if;

  insert into private.region_lookup_limits values
    ('daily', day_end, 1), ('day:' || actor, day_end, 1), ('minute:' || actor, minute_end, 1)
  on conflict (bucket) do update set calls = private.region_lookup_limits.calls + 1;
  return true;
end;
$$;

revoke all on function public.region_lookup_limit(uuid, boolean) from public, anon, authenticated;
grant execute on function public.region_lookup_limit(uuid, boolean) to service_role;
