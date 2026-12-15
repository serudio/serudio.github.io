-- What Bybit Earn has paid out, and things the owner has sold.

/*
 * One row for each payout, kept because Bybit only promises the last
 * three months. Not part of any balance: payouts are already inside the
 * Earn balance they were paid into.
 */
create table public.finance_earnings (
  account_id uuid not null references public.finance_accounts (id) on delete cascade,
  id text not null,
  paid_at timestamptz not null,
  coin text not null,
  amount numeric not null,
  -- Its value that day. Null when there was no price for the coin.
  usd numeric,
  primary key (account_id, id)
);

create index finance_earnings_paid_at on public.finance_earnings (account_id, paid_at);

alter table public.finance_earnings enable row level security;

create policy finance_earnings_owner on public.finance_earnings
  for select to authenticated using (public.is_owner());

revoke all on public.finance_earnings from anon, authenticated, service_role;
grant select on public.finance_earnings to authenticated;
grant select, insert, update on public.finance_earnings to service_role;

/*
 * Things sold. A list the owner keeps, not a balance, so the owner may
 * write it directly; the money itself shows up in cash or a bank account.
 */
create table public.finance_sales (
  id uuid primary key default gen_random_uuid(),
  item text not null check (item = btrim(item) and char_length(item) between 1 and 200),
  category text check (category = btrim(category) and char_length(category) between 1 and 50),
  amount numeric not null check (amount > 0 and amount < 1e12),
  currency text not null check (currency in ('USD', 'EUR', 'UAH')),
  sold_on date not null check (sold_on between '2000-01-01' and '2100-01-01'),
  -- How much of the currency made one dollar.
  rate numeric not null check (rate > 0 and rate < 1e6),
  created_at timestamptz not null default now(),
  check (currency <> 'USD' or rate = 1)
);

alter table public.finance_sales enable row level security;

create policy finance_sales_owner on public.finance_sales
  for all to authenticated using (public.is_owner()) with check (public.is_owner());

revoke all on public.finance_sales from anon, authenticated, service_role;
grant select, delete on public.finance_sales to authenticated;
grant insert (item, category, amount, currency, sold_on, rate) on public.finance_sales to authenticated;
grant update (item, category, amount, currency, sold_on, rate) on public.finance_sales to authenticated;
