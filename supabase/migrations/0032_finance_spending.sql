-- Spending: monobank payments, and what the owner says each shop is.

/*
 * The cards and jars payments are read from, and how far that has got.
 * The id is monobank's own name for one, not a card number; it is needed
 * to ask for payments and is no use without the token.
 */
create table public.finance_statements (
  id text primary key check (id ~ '^[A-Za-z0-9_-]+$'),
  kind text not null check (kind in ('card', 'jar')),
  currency text not null check (currency in ('USD', 'EUR', 'UAH')),
  -- False once monobank no longer lists it. Its payments stay.
  open boolean not null default true,
  -- Every payment between these two is saved. Null before the first read.
  covered_from timestamptz,
  covered_to timestamptz,
  -- Days to ask for at once: halved when a reply comes back full.
  span_days numeric not null default 31 check (span_days > 0 and span_days <= 31),
  last_attempt_at timestamptz,
  -- A SyncErrorCode, as in finance_accounts.
  last_error text check (last_error in (
    'not_configured', 'key_expired', 'key_rejected', 'key_not_read_only',
    'location_refused', 'report_rejected', 'provider_unavailable', 'bad_reply'
  )),
  check ((covered_from is null) = (covered_to is null))
);

create table public.finance_payments (
  source text not null references public.finance_statements (id) on delete restrict,
  id text not null,
  paid_at timestamptz not null,
  -- The day in Kyiv.
  day date not null,
  -- In the card's currency; negative is money going out.
  amount numeric not null,
  mcc integer not null,
  -- As the bank words it. For a transfer it can be a person's name.
  description text not null check (char_length(description) <= 200),
  -- Not settled yet, so it may still change or disappear.
  hold boolean not null,
  primary key (source, id)
);

create index finance_payments_paid_at on public.finance_payments (paid_at, source, id);

-- One choice for every payment described the same way, past and future.
create table public.finance_shops (
  -- shopKey() in src/lib/finance/spending.ts.
  key text primary key check (char_length(key) between 1 and 200),
  -- MUST match CATEGORIES in the same file.
  category text not null check (category in (
    'groceries', 'eatingOut', 'transport', 'home', 'bills', 'shopping', 'health', 'fun',
    'travel', 'education', 'charity', 'people', 'cash', 'other', 'own'
  ))
);

alter table public.finance_statements enable row level security;
alter table public.finance_payments enable row level security;
alter table public.finance_shops enable row level security;

create policy finance_statements_owner on public.finance_statements
  for select to authenticated using (public.is_owner());
create policy finance_payments_owner on public.finance_payments
  for select to authenticated using (public.is_owner());
create policy finance_shops_owner on public.finance_shops
  for all to authenticated using (public.is_owner()) with check (public.is_owner());

revoke all on public.finance_statements from anon, authenticated, service_role;
revoke all on public.finance_payments from anon, authenticated, service_role;
revoke all on public.finance_shops from anon, authenticated, service_role;
grant select on public.finance_statements to authenticated;
grant select on public.finance_payments to authenticated;
grant select, insert, update, delete on public.finance_shops to authenticated;
grant select, insert, update on public.finance_statements to service_role;
grant select, insert, update, delete on public.finance_payments to service_role;

/*
 * Saves one reply and how far it got, together or not at all: payments
 * without the progress would only be read again, but progress without the
 * payments would leave a hole nobody sees.
 *
 * A held payment that is no longer in the reply was cancelled, or settled
 * under another id, so it goes.
 */
create function public.finance_save_statement(
  p_source text,
  p_from timestamptz,
  p_to timestamptz,
  p_covered_from timestamptz,
  p_covered_to timestamptz,
  p_payments jsonb
) returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from public.finance_payments
   where source = p_source and hold and paid_at between p_from and p_to;

  insert into public.finance_payments (source, id, paid_at, day, amount, mcc, description, hold)
  select p_source, p.id, p.paid_at, p.day, p.amount, p.mcc, p.description, p.hold
    from jsonb_to_recordset(p_payments) as p(
      id text, paid_at timestamptz, day date, amount numeric, mcc integer, description text, hold boolean
    )
  on conflict (source, id) do update
    set paid_at = excluded.paid_at, day = excluded.day, amount = excluded.amount,
        mcc = excluded.mcc, description = excluded.description, hold = excluded.hold;

  update public.finance_statements
     set covered_from = p_covered_from, covered_to = p_covered_to, last_error = null
   where id = p_source;
  if not found then
    raise exception 'unknown source';
  end if;
end;
$$;

revoke all on function public.finance_save_statement(text, timestamptz, timestamptz, timestamptz, timestamptz, jsonb)
  from public, anon, authenticated;
grant execute on function public.finance_save_statement(text, timestamptz, timestamptz, timestamptz, timestamptz, jsonb)
  to service_role;

/*
 * Every two minutes, because monobank answers once a minute. It calls the
 * function only while there is something to read: after 05:00 UTC each
 * day, and until the history reaches 1 January 2026. The function decides
 * what exactly; this only spares it from being called for nothing.
 */
select cron.schedule(
  'finance-statements',
  '*/2 * * * *',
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
    body := '{"job": "statements"}'::jsonb,
    timeout_milliseconds := 30000
  )
  where exists (
    select 1 from public.finance_statements
     where open
       and (last_error is null or last_attempt_at < now() - interval '1 hour')
       and (
         covered_to is null
         or covered_from > '2025-12-31T22:00:00Z'
         or covered_to < (date_trunc('day', now() at time zone 'UTC' - interval '5 hours')
                          + interval '5 hours') at time zone 'UTC'
       )
  );
  $$
);

-- A line is kept for every run, which for this job is 720 a day.
select cron.schedule(
  'finance-tidy',
  '30 3 * * *',
  $$
  delete from cron.job_run_details
   where end_time < now() - interval '14 days'
     and jobid in (select jobid from cron.job where jobname = 'finance-statements')
  $$
);
