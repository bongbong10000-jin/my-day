create function public.guard_pending_profile_phone_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if nullif(new.phone_change, '') is null then
    return new;
  end if;

  -- GoTrue resolves phone-change verification by the pending number.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.phone_change, 341));
  if exists (
    select 1 from auth.users as account
    where account.id <> new.id and account.phone_change = new.phone_change
  ) then
    raise exception 'Phone change unavailable' using errcode = '23505';
  end if;
  return new;
end;
$$;

create trigger guard_pending_profile_phone_change
  before update of phone_change, phone_change_sent_at on auth.users
  for each row execute function public.guard_pending_profile_phone_change();

create function public.sync_verified_profile_phone_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  verified_phone text;
begin
  if new.phone is null
    or old.phone_change is distinct from new.phone
    or nullif(new.phone_change, '') is not null
    or new.phone_confirmed_at is null
    or new.phone_confirmed_at is not distinct from old.phone_confirmed_at then
    return new;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.phone, 341));
  if exists (
    select 1 from auth.users as account
    where account.id <> new.id and account.phone_change = new.phone
  ) then
    raise exception 'Phone change unavailable' using errcode = '23505';
  end if;

  verified_phone := '+' || ltrim(new.phone, '+');
  if verified_phone ~ '^\+8210[0-9]{8}$' then
    verified_phone := '0' || substr(verified_phone, 4);
  end if;

  insert into public.profiles (id, phone) values (new.id, verified_phone)
  on conflict (id) do update set phone = excluded.phone;
  return new;
end;
$$;

create trigger sync_verified_profile_phone_change
  after update of phone, phone_confirmed_at on auth.users
  for each row execute function public.sync_verified_profile_phone_change();

create function public.profile_phone_changes_ready()
returns boolean
language sql
stable
set search_path = ''
as $$
  select count(*) = 2
  from pg_catalog.pg_trigger
  where tgrelid = 'auth.users'::pg_catalog.regclass
    and tgname in ('guard_pending_profile_phone_change', 'sync_verified_profile_phone_change')
    and tgenabled in ('O', 'A');
$$;

revoke all on function public.guard_pending_profile_phone_change() from public, anon, authenticated;
revoke all on function public.sync_verified_profile_phone_change() from public, anon, authenticated;
revoke all on function public.profile_phone_changes_ready() from public, anon, authenticated;
grant execute on function public.profile_phone_changes_ready() to authenticated;
