-- Leave existing rows unassigned until their owner can be verified.
alter table public.todos add column user_id uuid references auth.users(id);
alter table public.todos alter column user_id set default auth.uid();

create index todos_user_id_idx on public.todos (user_id);

alter table public.todos enable row level security;

create policy todos_owner_access on public.todos for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
