-- Year resolutions, and every step taken towards them.
--
-- PRIVACY: like goals, workouts and travel, this is the visitor's own
-- data. Both policies are scoped to auth.uid(), anon is granted nothing,
-- and no row is readable across accounts. Keep it that way.
--
-- Shape: a resolution is always "this, so many times". Something done
-- once is a target of 1 rather than a kind of its own, so there is one
-- way to make progress and one way to have finished.

create table public.resolutions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  year smallint not null check (year between 2000 and 2200),
  title text not null check (length(title) between 1 and 300),
  -- Why it matters, in the words of whoever will have forgotten by March.
  why text check (length(why) <= 1000),
  -- Numeric, not integer: "run 500 km" is counted in 7.5s.
  target numeric(12, 2) not null default 1 check (target > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- What the composite key below points at.
  unique (id, user_id)
);

create index resolutions_user_year on public.resolutions (user_id, year, created_at);

-- One row per step rather than a running total: the date of each is what
-- makes pace, the month graph and undo possible.
create table public.resolution_marks (
  id uuid primary key default gen_random_uuid(),
  resolution_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  done_on date not null,
  amount numeric(12, 2) not null default 1 check (amount > 0),
  created_at timestamptz not null default now(),
  -- Both columns, so a mark can only hang off a resolution of the same
  -- account. Row-level security hides a stranger's row but does not stop
  -- a plain foreign key from pointing at it.
  foreign key (resolution_id, user_id)
    references public.resolutions (id, user_id) on delete cascade
);

create index resolution_marks_resolution on public.resolution_marks (resolution_id, user_id);
create index resolution_marks_user on public.resolution_marks (user_id, done_on);

alter table public.resolutions enable row level security;
alter table public.resolution_marks enable row level security;

create policy resolutions_own on public.resolutions
  for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy resolution_marks_own on public.resolution_marks
  for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Revoke BEFORE granting, and never assume the default; see 0008 and 0022.
revoke all on public.resolutions from anon, authenticated;
revoke all on public.resolution_marks from anon, authenticated;
grant select, insert, update, delete on public.resolutions to authenticated;
-- No update: a mark is made or taken back, never rewritten.
grant select, insert, delete on public.resolution_marks to authenticated;
