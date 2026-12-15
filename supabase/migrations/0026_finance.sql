-- Finance: what the owner has, place by place and day by day.
--
-- PRIVACY: stricter than goals or workouts. This is the owner's alone, so
-- the policies ask is_admin() rather than matching a user id, and nobody
-- writes through the API, the owner included: rows come only from the
-- finance-sync function. Anon is granted nothing. Keep it that way.
--
-- No key or secret belongs in these tables. Providers' keys are Edge
-- Function secrets, and the schedule's own secret is in Vault.

create table public.finance_accounts (
  id uuid primary key default gen_random_uuid(),
  -- What the sync function knows the account by.
  slug text not null unique,
  name text not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  -- Why the latest attempt failed; null when it did not. A code rather
  -- than the provider's words, which can quote the key. MUST stay in step
  -- with SyncErrorCode in supabase/functions/_shared/bybit.ts.
  last_error text check (last_error in (
    'not_configured', 'key_expired', 'key_rejected', 'key_not_read_only',
    'location_refused', 'provider_unavailable', 'bad_reply'
  )),
  key_expires_at timestamptz
);

create table public.finance_snapshots (
  -- RESTRICT: history cannot be rebuilt, so an account that has any is
  -- not deleted in passing.
  account_id uuid not null references public.finance_accounts (id) on delete restrict,
  -- The day in Kyiv, not in UTC.
  day date not null,
  amount numeric not null,
  -- [{"name": "earn", "amount": "12.34"}]
  parts jsonb not null default '[]',
  taken_at timestamptz not null,
  -- One figure a day: syncing again replaces it.
  primary key (account_id, day)
);

alter table public.finance_accounts enable row level security;
alter table public.finance_snapshots enable row level security;

create policy finance_accounts_owner on public.finance_accounts
  for select to authenticated using (public.is_admin());

create policy finance_snapshots_owner on public.finance_snapshots
  for select to authenticated using (public.is_admin());

-- Revoke BEFORE granting, and never assume the default (see 0008, 0016).
revoke all on public.finance_accounts from anon, authenticated, service_role;
revoke all on public.finance_snapshots from anon, authenticated, service_role;
grant select on public.finance_accounts to authenticated;
grant select on public.finance_snapshots to authenticated;
grant select, insert, update on public.finance_accounts to service_role;
grant select, insert, update on public.finance_snapshots to service_role;

insert into public.finance_accounts (slug, name, currency) values ('bybit', 'Bybit', 'USD');

/*
 * The morning sync: 05:00 UTC, which is 07:00 in Kyiv in winter and
 * 08:00 in summer.
 *
 * The address and the secret are read from Vault when the job runs, so
 * neither is written here. pg_net keeps request headers in a table for a
 * moment, which is why this secret is one that can only start a sync and
 * not the project's own key.
 */
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'finance-sync-daily',
  '0 5 * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'finance_project_url')
           || '/functions/v1/finance-sync',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-region', 'eu-central-1',
      'x-sync-secret',
      (select decrypted_secret from vault.decrypted_secrets where name = 'finance_sync_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);
