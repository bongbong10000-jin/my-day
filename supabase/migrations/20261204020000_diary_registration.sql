-- Keep any pre-existing rows unassigned until their owner can be verified.
alter table public.diaries add column user_id uuid references auth.users(id);
alter table public.diaries alter column user_id set default auth.uid();
alter table public.diaries add column created_at timestamptz not null default now();

-- Accept every option in the form and retain legacy values already stored.
alter table public.diaries
  drop constraint diaries_mood_check,
  drop constraint diaries_weather_check,
  add constraint diaries_mood_check check (mood in ('아주 좋음', '좋음', '보통', '걱정됨', '슬픔', '화남', '나쁨')),
  add constraint diaries_weather_check check (weather in ('맑음', '구름 조금', '구름조금', '흐림', '비', '뇌우', '눈', '안개', '강풍'));

create index diaries_user_id_idx on public.diaries (user_id);

alter table public.diaries enable row level security;

create policy diaries_owner_access on public.diaries for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
