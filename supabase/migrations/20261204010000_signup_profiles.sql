create table public.profiles (
  id uuid primary key,
  phone text not null unique check (phone ~ '^[+]?[0-9]{1,15}$'),
  constraint profiles_user_fkey foreign key (id) references auth.users(id)
    on delete cascade deferrable initially deferred
);

alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;
grant select on public.profiles to authenticated;

create policy profiles_read_own on public.profiles for select to authenticated
  using ((select auth.uid()) = id);

create function public.create_signup_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  submitted_phone text := trim(coalesce(new.raw_user_meta_data ->> 'signup_phone', ''));
  normalized_phone text;
begin
  if new.email is null or new.raw_app_meta_data ->> 'provider' is distinct from 'email' then
    return new;
  end if;

  if trim(coalesce(new.raw_user_meta_data ->> 'display_name', '')) = '' then
    raise exception 'Display name is required' using errcode = '23514';
  end if;

  if submitted_phone !~ '^[+]?[0-9()[:space:]-]+$' then
    raise exception 'Phone is required' using errcode = '23514';
  end if;

  normalized_phone := regexp_replace(submitted_phone, '[^+0-9]', '', 'g');
  if normalized_phone ~ '^\+8210[0-9]{8}$' then
    normalized_phone := '0' || substr(normalized_phone, 4);
  end if;

  -- The deferred FK allows insertion before the Auth row, while the trigger
  -- removes the transient phone field from the metadata before it is stored.
  insert into public.profiles (id, phone) values (new.id, normalized_phone);
  new.raw_user_meta_data := new.raw_user_meta_data - 'signup_phone';
  return new;
end;
$$;

revoke all on function public.create_signup_profile() from public, anon, authenticated;

create trigger create_signup_profile
  before insert on auth.users
  for each row execute function public.create_signup_profile();

-- Auth copies signup metadata to the email identity as well.
create function public.strip_signup_phone_from_identity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.identity_data := new.identity_data - 'signup_phone';
  return new;
end;
$$;

revoke all on function public.strip_signup_phone_from_identity() from public, anon, authenticated;

create trigger strip_signup_phone_from_identity
  before insert on auth.identities
  for each row when (new.provider = 'email' and new.identity_data ? 'signup_phone')
  execute function public.strip_signup_phone_from_identity();

-- The app fails closed if its database migration is missing.
create function public.signup_profiles_ready()
returns boolean
language sql
stable
set search_path = ''
as $$
  select count(*) = 2 and to_regclass('public.profiles') is not null
  from pg_catalog.pg_trigger as trigger
  join pg_catalog.pg_class as relation on relation.oid = trigger.tgrelid
  join pg_catalog.pg_namespace as namespace on namespace.oid = relation.relnamespace
  where namespace.nspname = 'auth'
    and ((relation.relname = 'users' and trigger.tgname = 'create_signup_profile')
      or (relation.relname = 'identities' and trigger.tgname = 'strip_signup_phone_from_identity'))
    and trigger.tgenabled in ('O', 'A');
$$;

revoke all on function public.signup_profiles_ready() from public;
grant execute on function public.signup_profiles_ready() to anon, authenticated;
